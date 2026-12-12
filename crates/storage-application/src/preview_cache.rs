use serde::{de::DeserializeOwned, Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime},
};
use storage_domain::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PreviewCacheSettings {
    pub max_bytes: u64,
    pub max_age_days: u32,
}

impl Default for PreviewCacheSettings {
    fn default() -> Self {
        Self {
            max_bytes: 1024 * 1024 * 1024,
            max_age_days: 30,
        }
    }
}

impl PreviewCacheSettings {
    fn validate(self) -> StorageResult<()> {
        if self.max_bytes == 0
            || self.max_bytes > 1024 * 1024 * 1024 * 1024
            || !(1..=3650).contains(&self.max_age_days)
        {
            return Err(StorageError::new(
                StorageErrorCode::InvalidConfiguration,
                "缓存空间须大于 0 且不超过 1024 GB，保留时间须为 1 到 3650 天",
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct PreviewCacheInfo {
    pub settings: PreviewCacheSettings,
    pub used_bytes: u64,
    pub directory: String,
}

const PRUNE_INTERVAL: Duration = Duration::from_secs(300);

#[derive(Clone)]
pub struct PreviewCache(Arc<Mutex<Cache>>);

struct Entry {
    size: u64,
    accessed: SystemTime,
}

struct Cache {
    root: PathBuf,
    config: PathBuf,
    settings: PreviewCacheSettings,
    entries: HashMap<String, Entry>,
    used_bytes: u64,
    generation: u64,
    last_prune: Option<SystemTime>,
}

fn cache_error(_: impl std::fmt::Display) -> StorageError {
    StorageError::new(
        StorageErrorCode::Internal,
        "无法读取或保存预览缓存，请检查应用缓存目录权限",
    )
}

// Do not cache sources that cannot expose a revision. Keys contain no readable
// source paths, and distinguish renderer versions and all preview variants.
pub(crate) fn key(entry: &StorageEntry, variant: &str) -> Option<String> {
    if entry.etag.is_none() && entry.modified_at.is_none() && entry.locator.version_id.is_none() {
        return None;
    }
    let source = serde_json::to_vec(&(
        "preview-v1",
        variant,
        &entry.locator,
        entry.size,
        &entry.modified_at,
        &entry.etag,
    ))
    .ok()?;
    Some(format!("{:x}", Sha256::digest(source)))
}

fn atomic_write(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let parent = path.parent().expect("cache paths have parents");
    fs::create_dir_all(parent)?;
    let mut file = tempfile::Builder::new()
        .prefix(".preview-")
        .tempfile_in(parent)?;
    file.write_all(bytes)?;
    file.persist(path).map_err(|error| error.error)?;
    Ok(())
}

fn remove_file_if_exists(path: &Path) -> std::io::Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn remove_files_best_effort(paths: Vec<PathBuf>) {
    for path in paths {
        let _ = remove_file_if_exists(&path);
    }
}

impl Cache {
    fn entry_path(&self, key: &str) -> PathBuf {
        self.root.join(format!("{key}.cache"))
    }

    fn is_expired(&self, entry: &Entry, now: SystemTime) -> bool {
        let age = Duration::from_secs(u64::from(self.settings.max_age_days) * 86400);
        now.duration_since(entry.accessed).unwrap_or_default() >= age
    }

    fn remove_entry(&mut self, key: &str) -> Option<PathBuf> {
        let removed = self.entries.remove(key)?;
        self.used_bytes = self.used_bytes.saturating_sub(removed.size);
        Some(self.entry_path(key))
    }

    fn should_prune(&self, now: SystemTime) -> bool {
        self.used_bytes > self.settings.max_bytes
            || self
                .last_prune
                .is_none_or(|last| now.duration_since(last).unwrap_or_default() >= PRUNE_INTERVAL)
    }

    /// Updates only the in-memory index and returns paths to delete outside the lock.
    fn plan_prune(&mut self, now: SystemTime, limit: u64, keep: Option<&str>) -> Vec<PathBuf> {
        let mut victims = Vec::new();
        let expired: Vec<_> = self
            .entries
            .iter()
            .filter(|(key, entry)| keep != Some(key.as_str()) && self.is_expired(entry, now))
            .map(|(key, _)| key.clone())
            .collect();
        for key in expired {
            if let Some(path) = self.remove_entry(&key) {
                victims.push(path);
            }
        }
        if self.used_bytes > limit {
            let mut oldest: Vec<_> = self
                .entries
                .iter()
                .filter(|(key, _)| keep != Some(key.as_str()))
                .map(|(key, entry)| (entry.accessed, key.clone()))
                .collect();
            oldest.sort_unstable();
            for (_, key) in oldest {
                if self.used_bytes <= limit {
                    break;
                }
                if let Some(path) = self.remove_entry(&key) {
                    victims.push(path);
                }
            }
        }
        self.last_prune = Some(now);
        victims
    }

    fn info(&self) -> PreviewCacheInfo {
        PreviewCacheInfo {
            settings: self.settings,
            used_bytes: self.used_bytes,
            directory: self.root.to_string_lossy().into_owned(),
        }
    }
}

impl PreviewCache {
    pub async fn open(root: PathBuf, config: PathBuf) -> StorageResult<Self> {
        tokio::task::spawn_blocking(move || {
            let settings = match fs::read(&config) {
                Ok(bytes) => {
                    serde_json::from_slice::<PreviewCacheSettings>(&bytes).map_err(cache_error)?
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    PreviewCacheSettings::default()
                }
                Err(error) => return Err(cache_error(error)),
            };
            settings.validate()?;
            fs::create_dir_all(&root).map_err(cache_error)?;
            let mut cache = Cache {
                root,
                config,
                settings,
                entries: HashMap::new(),
                used_bytes: 0,
                generation: 0,
                last_prune: None,
            };
            for entry in fs::read_dir(&cache.root).map_err(cache_error)? {
                let entry = entry.map_err(cache_error)?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with(".preview-") {
                    let _ = fs::remove_file(entry.path());
                    continue;
                }
                let Some(key) = name.strip_suffix(".cache").filter(|key| {
                    key.len() == 64 && key.bytes().all(|byte| byte.is_ascii_hexdigit())
                }) else {
                    continue;
                };
                let metadata = entry.metadata().map_err(cache_error)?;
                if !metadata.is_file() {
                    continue;
                }
                let size = metadata.len();
                cache.used_bytes += size;
                cache.entries.insert(
                    key.into(),
                    Entry {
                        size,
                        accessed: metadata.modified().map_err(cache_error)?,
                    },
                );
            }
            let victims = cache.plan_prune(SystemTime::now(), settings.max_bytes, None);
            for path in victims {
                remove_file_if_exists(&path).map_err(cache_error)?;
            }
            Ok(Self(Arc::new(Mutex::new(cache))))
        })
        .await
        .map_err(cache_error)?
    }

    pub(crate) async fn get<T: DeserializeOwned + Send + 'static>(&self, key: &str) -> Option<T> {
        let cache = self.clone();
        let key = key.to_owned();
        tokio::task::spawn_blocking(move || {
            let now = SystemTime::now();
            let (path, prev_accessed, victims) = {
                let mut guard = cache.0.lock().ok()?;
                let Some(entry) = guard.entries.get(&key) else {
                    return None;
                };
                if guard.is_expired(entry, now) {
                    let expired_path = guard.remove_entry(&key);
                    drop(guard);
                    if let Some(path) = expired_path {
                        let _ = remove_file_if_exists(&path);
                    }
                    return None;
                }
                let prev_accessed = entry.accessed;
                let path = guard.entry_path(&key);
                if let Some(entry) = guard.entries.get_mut(&key) {
                    entry.accessed = now;
                }
                let victims = if guard.should_prune(now) {
                    let limit = guard.settings.max_bytes;
                    guard.plan_prune(now, limit, Some(&key))
                } else {
                    Vec::new()
                };
                (path, prev_accessed, victims)
            };
            remove_files_best_effort(victims);

            let value = fs::read(&path)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<T>(&bytes).ok());
            if value.is_none() {
                if let Ok(mut guard) = cache.0.lock() {
                    guard.remove_entry(&key);
                }
                let _ = remove_file_if_exists(&path);
                return None;
            }
            // mtime records LRU access across restarts; update outside the lock
            // and avoid churning disk timestamps on sub-second repeat reads.
            if now.duration_since(prev_accessed).unwrap_or_default() >= Duration::from_secs(1) {
                if let Ok(file) = fs::File::options().write(true).open(&path) {
                    let _ = file.set_modified(now);
                }
            }
            value
        })
        .await
        .ok()
        .flatten()
    }

    pub(crate) async fn put<T: Serialize + Send + 'static>(&self, key: String, value: T) {
        let cache = self.clone();
        // Cache I/O is best effort. Source preview failures still propagate normally.
        let _ = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
            let bytes = serde_json::to_vec(&value)?;
            let size = bytes.len() as u64;
            let (path, generation) = {
                let guard = cache
                    .0
                    .lock()
                    .map_err(|_| std::io::Error::other("cache lock"))?;
                if size > guard.settings.max_bytes {
                    return Ok(());
                }
                (guard.entry_path(&key), guard.generation)
            };
            atomic_write(&path, &bytes)?;
            let now = SystemTime::now();
            let victims = {
                let mut guard = cache
                    .0
                    .lock()
                    .map_err(|_| std::io::Error::other("cache lock"))?;
                if guard.generation != generation || size > guard.settings.max_bytes {
                    drop(guard);
                    let _ = remove_file_if_exists(&path);
                    return Ok(());
                }
                if let Some(old) = guard.entries.insert(
                    key.clone(),
                    Entry {
                        size,
                        accessed: now,
                    },
                ) {
                    guard.used_bytes = guard.used_bytes.saturating_sub(old.size);
                }
                guard.used_bytes += size;
                if guard.should_prune(now) {
                    let limit = guard.settings.max_bytes;
                    guard.plan_prune(now, limit, Some(&key))
                } else {
                    Vec::new()
                }
            };
            remove_files_best_effort(victims);
            Ok(())
        })
        .await;
    }

    pub async fn info(&self) -> StorageResult<PreviewCacheInfo> {
        let cache = self.clone();
        tokio::task::spawn_blocking(move || {
            let (victims, info) = {
                let mut guard = cache.0.lock().map_err(cache_error)?;
                let limit = guard.settings.max_bytes;
                let victims = guard.plan_prune(SystemTime::now(), limit, None);
                (victims, guard.info())
            };
            for path in victims {
                remove_file_if_exists(&path).map_err(cache_error)?;
            }
            Ok(info)
        })
        .await
        .map_err(cache_error)?
    }

    pub async fn configure(
        &self,
        settings: PreviewCacheSettings,
    ) -> StorageResult<PreviewCacheInfo> {
        settings.validate()?;
        let cache = self.clone();
        tokio::task::spawn_blocking(move || {
            let serialized = serde_json::to_vec(&settings).map_err(cache_error)?;
            let config_path = {
                let guard = cache.0.lock().map_err(cache_error)?;
                guard.config.clone()
            };
            atomic_write(&config_path, &serialized).map_err(cache_error)?;
            let (victims, info) = {
                let mut guard = cache.0.lock().map_err(cache_error)?;
                guard.settings = settings;
                guard.generation += 1;
                let victims = guard.plan_prune(SystemTime::now(), settings.max_bytes, None);
                (victims, guard.info())
            };
            for path in victims {
                remove_file_if_exists(&path).map_err(cache_error)?;
            }
            Ok(info)
        })
        .await
        .map_err(cache_error)?
    }

    pub async fn clear(&self) -> StorageResult<PreviewCacheInfo> {
        let cache = self.clone();
        tokio::task::spawn_blocking(move || {
            let (victims, info) = {
                let mut guard = cache.0.lock().map_err(cache_error)?;
                let root = guard.root.clone();
                let victims: Vec<PathBuf> = guard
                    .entries
                    .drain()
                    .map(|(key, _)| root.join(format!("{key}.cache")))
                    .collect();
                guard.used_bytes = 0;
                guard.generation += 1;
                (victims, guard.info())
            };
            for path in victims {
                remove_file_if_exists(&path).map_err(cache_error)?;
            }
            Ok(info)
        })
        .await
        .map_err(cache_error)?
    }
}

impl crate::StorageService {
    pub fn with_preview_cache(mut self, cache: PreviewCache) -> Self {
        self.preview_cache = Some(cache);
        self
    }

    fn disk_cache(&self) -> StorageResult<&PreviewCache> {
        self.preview_cache
            .as_ref()
            .ok_or_else(|| StorageError::new(StorageErrorCode::Unsupported, "预览缓存尚未启用"))
    }

    pub async fn preview_cache_info(&self) -> StorageResult<PreviewCacheInfo> {
        self.disk_cache()?.info().await
    }
    pub async fn configure_preview_cache(
        &self,
        settings: PreviewCacheSettings,
    ) -> StorageResult<PreviewCacheInfo> {
        self.disk_cache()?.configure(settings).await
    }
    pub async fn clear_preview_cache(&self) -> StorageResult<PreviewCacheInfo> {
        self.disk_cache()?.clear().await
    }
}

#[cfg(test)]
#[path = "preview_cache_tests.rs"]
mod tests;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use storage_domain::{StorageError, StorageErrorCode, StorageResult};
use uuid::Uuid;

pub const CARD_COPY_PROGRESS_EVENT: &str = "card-copy-progress";
const COPY_BUFFER_SIZE: usize = 256 * 1024;
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(100);
// FAT32/exFAT timestamps have 2-second granularity; allow a 2s window for identical checks.
const MTIME_TOLERANCE: Duration = Duration::from_secs(2);

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct RemovableVolume {
    pub id: String,
    pub drive_letter: String,
    pub path: String,
    pub label: String,
    pub file_system: String,
    pub volume_serial: String,
    pub size: u64,
    #[serde(default)]
    pub free_bytes: u64,
    #[serde(default)]
    pub has_dcim: bool,
    #[serde(default)]
    pub removable: bool,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CardCopyConflictPolicy {
    #[default]
    SkipIdentical,
    Rename,
    Overwrite,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct CopyDirectoryResult {
    pub files: u64,
    pub bytes: u64,
    pub skipped: u64,
    pub renamed: u64,
    pub overwritten: u64,
    pub total_files: u64,
    pub total_bytes: u64,
    pub cancelled: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct CardCopyProgress {
    pub request_id: String,
    pub current_file: String,
    pub completed_files: u64,
    pub total_files: u64,
    pub copied_bytes: u64,
    pub total_bytes: u64,
    pub skipped_files: u64,
    pub done: bool,
    pub cancelled: bool,
}

#[derive(Default)]
pub struct CardCopyManager {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

struct ActiveGuard<'a> {
    manager: &'a CardCopyManager,
    request_id: String,
}

impl Drop for ActiveGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.manager.active.lock() {
            active.remove(&self.request_id);
        }
    }
}

impl CardCopyManager {
    fn register(&self, request_id: &str) -> StorageResult<(Arc<AtomicBool>, ActiveGuard<'_>)> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| StorageError::new(StorageErrorCode::Internal, "拷卡状态锁异常"))?;
        if active.contains_key(request_id) {
            return Err(StorageError::new(
                StorageErrorCode::Conflict,
                "相同请求 ID 的拷卡任务正在运行",
            ));
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        active.insert(request_id.to_owned(), cancelled.clone());
        Ok((
            cancelled,
            ActiveGuard {
                manager: self,
                request_id: request_id.to_owned(),
            },
        ))
    }

    pub fn cancel(&self, request_id: &str) -> StorageResult<()> {
        let active = self
            .active
            .lock()
            .map_err(|_| StorageError::new(StorageErrorCode::Internal, "拷卡状态锁异常"))?;
        if let Some(flag) = active.get(request_id) {
            flag.store(true, Ordering::Relaxed);
        }
        Ok(())
    }
}

fn scan_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn has_dcim_dir(root: &Path) -> bool {
    if root.join("DCIM").is_dir() {
        return true;
    }
    fs::read_dir(root)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .any(|entry| {
            entry
                .file_name()
                .to_str()
                .is_some_and(|name| name.eq_ignore_ascii_case("dcim"))
                && entry.file_type().is_ok_and(|ft| ft.is_dir())
        })
}

#[cfg(target_os = "windows")]
#[derive(Clone, Debug, Deserialize)]
struct WindowsLogicalDisk {
    #[serde(rename = "DeviceID")]
    device_id: Option<String>,
    #[serde(rename = "VolumeName")]
    volume_name: Option<String>,
    #[serde(rename = "VolumeSerialNumber")]
    volume_serial_number: Option<String>,
    #[serde(rename = "FileSystem")]
    file_system: Option<String>,
    #[serde(rename = "Size")]
    size: Option<u64>,
    #[serde(rename = "FreeSpace")]
    free_space: Option<u64>,
}

#[cfg(any(target_os = "macos", test))]
#[derive(Debug, Default, PartialEq, Eq)]
struct MacDiskInfo {
    mount_point: String,
    volume_name: String,
    file_system: String,
    volume_uuid: String,
    device_identifier: String,
    protocol: String,
    device_location: String,
    removable_media: String,
    os_use_only: bool,
    total_bytes: u64,
    free_bytes: u64,
}

#[cfg(any(target_os = "macos", test))]
fn parse_bytes_in_parens(value: &str) -> Option<u64> {
    for segment in value.split('(').skip(1) {
        if let Some(inner) = segment.split(')').next() {
            let trimmed = inner.trim();
            if let Some(num_part) = trimmed
                .strip_suffix("Bytes")
                .or_else(|| trimmed.strip_suffix("bytes"))
            {
                if let Ok(bytes) = num_part.trim().parse::<u64>() {
                    return Some(bytes);
                }
            }
        }
    }
    None
}

#[cfg(any(target_os = "macos", test))]
fn parse_diskutil_info(output: &str) -> MacDiskInfo {
    let mut info = MacDiskInfo::default();
    let mut disk_size = 0u64;
    let mut container_total = 0u64;
    let mut container_free = 0u64;
    let mut volume_available = 0u64;
    let mut partition_uuid = String::new();
    let mut fs_bundle = String::new();

    for line in output.lines() {
        let Some((key, val)) = line.split_once(':') else {
            continue;
        };
        let key = key.trim();
        let val = val.trim();
        match key {
            "Device Identifier" => info.device_identifier = val.to_owned(),
            "Volume Name" => info.volume_name = val.to_owned(),
            "Mount Point" => info.mount_point = val.to_owned(),
            "File System Personality" => info.file_system = val.to_owned(),
            "Type (Bundle)" => fs_bundle = val.to_owned(),
            "Volume UUID" => info.volume_uuid = val.to_owned(),
            "Disk / Partition UUID" => partition_uuid = val.to_owned(),
            "Protocol" => info.protocol = val.to_owned(),
            "Device Location" => info.device_location = val.to_owned(),
            "Removable Media" => info.removable_media = val.to_owned(),
            "Media OS Use Only" => info.os_use_only = val.eq_ignore_ascii_case("yes"),
            "Volume Total Space" => {
                if let Some(b) = parse_bytes_in_parens(val) {
                    info.total_bytes = b;
                }
            }
            "Container Total Space" => {
                if let Some(b) = parse_bytes_in_parens(val) {
                    container_total = b;
                }
            }
            "Disk Size" => {
                if let Some(b) = parse_bytes_in_parens(val) {
                    disk_size = b;
                }
            }
            "Volume Free Space" => {
                if let Some(b) = parse_bytes_in_parens(val) {
                    info.free_bytes = b;
                }
            }
            "Volume Available Space" => {
                if let Some(b) = parse_bytes_in_parens(val) {
                    volume_available = b;
                }
            }
            "Container Free Space" => {
                if let Some(b) = parse_bytes_in_parens(val) {
                    container_free = b;
                }
            }
            _ => {}
        }
    }
    if info.file_system.is_empty() {
        info.file_system = fs_bundle;
    }
    if info.volume_uuid.is_empty() {
        info.volume_uuid = partition_uuid;
    }
    if info.total_bytes == 0 {
        info.total_bytes = if container_total > 0 {
            container_total
        } else {
            disk_size
        };
    }
    if info.free_bytes == 0 {
        info.free_bytes = if volume_available > 0 {
            volume_available
        } else {
            container_free
        };
    }
    info
}

#[cfg(any(target_os = "macos", test))]
fn is_macos_removable_candidate(info: &MacDiskInfo, mount_path: &Path) -> bool {
    if info.os_use_only {
        return false;
    }
    if info.mount_point.is_empty()
        || info.mount_point == "/"
        || info.mount_point.starts_with("/System/")
    {
        return false;
    }
    if info.protocol.eq_ignore_ascii_case("Disk Image") {
        return false;
    }
    let name = mount_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    if is_macos_excluded_volume_name(name)
        || info
            .volume_name
            .to_ascii_lowercase()
            .contains("time machine")
        || mount_path.join("Backups.backupdb").exists()
        || mount_path.join("backup_manifest.plist").exists()
    {
        return false;
    }
    let is_removable = info.removable_media.eq_ignore_ascii_case("Removable");
    let is_external = info.device_location.eq_ignore_ascii_case("External");
    (is_removable || is_external) && info.total_bytes > 0
}

#[cfg(any(target_os = "macos", test))]
fn is_macos_excluded_volume_name(name: &str) -> bool {
    name.is_empty()
        || name.starts_with('.')
        || name.starts_with("com.apple.TimeMachine")
        || name.to_ascii_lowercase().contains("time machine")
        || matches!(
            name,
            "Recovery" | "Preboot" | "VM" | "Update" | "Macintosh HD - Data"
        )
}

pub async fn list_removable_volumes() -> StorageResult<Vec<RemovableVolume>> {
    // Serialize scans so periodic frontend polling never stacks overlapping OS queries.
    let _scan_guard = scan_lock().lock().await;

    #[cfg(target_os = "windows")]
    {
        let output = tokio::task::spawn_blocking(|| {
            use std::os::windows::process::CommandExt;

            const CREATE_NO_WINDOW: u32 = 0x08000000;

            std::process::Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    r#"$items = Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2' | Select-Object DeviceID,VolumeName,VolumeSerialNumber,FileSystem,Size,FreeSpace; if ($items) { $items | ConvertTo-Json -Compress }"#,
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
        })
        .await
        .map_err(|_| StorageError::new(StorageErrorCode::Internal, "读取可移动磁盘时任务中断"))?
        .map_err(|_| StorageError::new(StorageErrorCode::Io, "无法读取可移动磁盘"))?;
        if !output.status.success() {
            return Err(StorageError::new(
                StorageErrorCode::Io,
                "无法读取可移动磁盘",
            ));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let trimmed = stdout.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let value: serde_json::Value = serde_json::from_str(trimmed)
            .map_err(|_| StorageError::new(StorageErrorCode::Io, "可移动磁盘信息格式无效"))?;
        let items: Vec<WindowsLogicalDisk> = match value {
            serde_json::Value::Array(values) => values
                .into_iter()
                .map(|value| serde_json::from_value(value).map_err(|_| ()))
                .collect::<Result<_, _>>()
                .map_err(|_| StorageError::new(StorageErrorCode::Io, "可移动磁盘信息格式无效"))?,
            value => vec![serde_json::from_value(value)
                .map_err(|_| StorageError::new(StorageErrorCode::Io, "可移动磁盘信息格式无效"))?],
        };
        let mut volumes = items
            .into_iter()
            .filter_map(|item| {
                let device_id = item.device_id?.trim().trim_end_matches(':').to_owned();
                let size = item.size?;
                let serial = item.volume_serial_number?.trim().to_ascii_uppercase();
                if device_id.is_empty() || serial.is_empty() || size == 0 {
                    return None;
                }
                let path = format!("{device_id}:\\");
                let has_dcim = has_dcim_dir(Path::new(&path));
                Some(RemovableVolume {
                    id: format!("{serial}:{size}"),
                    drive_letter: device_id,
                    path,
                    label: item.volume_name.unwrap_or_default().trim().to_owned(),
                    file_system: item.file_system.unwrap_or_default(),
                    volume_serial: serial,
                    size,
                    free_bytes: item.free_space.unwrap_or(0),
                    has_dcim,
                    removable: true,
                })
            })
            .collect::<Vec<_>>();
        volumes.sort_by(|left, right| left.id.cmp(&right.id));
        Ok(volumes)
    }

    #[cfg(target_os = "macos")]
    {
        tokio::task::spawn_blocking(list_macos_removable_volumes)
            .await
            .map_err(|_| {
                StorageError::new(StorageErrorCode::Internal, "读取可移动磁盘时任务中断")
            })?
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Ok(Vec::new())
    }
}

#[cfg(target_os = "macos")]
fn list_macos_removable_volumes() -> StorageResult<Vec<RemovableVolume>> {
    let entries = match fs::read_dir("/Volumes") {
        Ok(entries) => entries,
        Err(_) => return Ok(Vec::new()),
    };
    let mut volumes = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_macos_excluded_volume_name(&name) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        // Skip root symlink (e.g., `/Volumes/Macintosh HD -> /`).
        if meta.file_type().is_symlink() {
            if fs::canonicalize(&path).is_ok_and(|target| target == Path::new("/")) {
                continue;
            }
            continue;
        }
        if !meta.is_dir() {
            continue;
        }
        let Ok(canonical) = fs::canonicalize(&path) else {
            continue;
        };
        if canonical == Path::new("/") || canonical.starts_with("/System/Volumes") {
            continue;
        }
        if canonical.join("Backups.backupdb").exists()
            || canonical.join("backup_manifest.plist").exists()
        {
            continue;
        }
        let output = match std::process::Command::new("diskutil")
            .env("LC_ALL", "C")
            .arg("info")
            .arg(&canonical)
            .output()
        {
            Ok(out) if out.status.success() => out,
            _ => continue,
        };
        let stdout = String::from_utf8_lossy(&output.stdout);
        let info = parse_diskutil_info(&stdout);
        if !is_macos_removable_candidate(&info, &canonical) {
            continue;
        }
        let label = if info.volume_name.is_empty() {
            name.clone()
        } else {
            info.volume_name.clone()
        };
        let serial = if !info.volume_uuid.is_empty() {
            info.volume_uuid.to_ascii_uppercase()
        } else if !info.device_identifier.is_empty() {
            info.device_identifier.to_ascii_uppercase()
        } else {
            canonical.to_string_lossy().into_owned()
        };
        let path_str = canonical.to_string_lossy().into_owned();
        let has_dcim = has_dcim_dir(&canonical);
        volumes.push(RemovableVolume {
            id: format!("{serial}:{}", info.total_bytes),
            drive_letter: label.clone(),
            path: path_str,
            label,
            file_system: info.file_system,
            volume_serial: serial,
            size: info.total_bytes,
            free_bytes: info.free_bytes,
            has_dcim,
            removable: true,
        });
    }
    volumes.sort_by(|left, right| left.id.cmp(&right.id));
    Ok(volumes)
}

pub async fn copy_local_directory<F>(
    manager: &CardCopyManager,
    source: String,
    destination: String,
    conflict_policy: CardCopyConflictPolicy,
    request_id: String,
    on_progress: F,
) -> StorageResult<CopyDirectoryResult>
where
    F: Fn(CardCopyProgress) + Send + Sync + 'static,
{
    let (cancelled, _guard) = manager.register(&request_id)?;
    let callback = Arc::new(on_progress);
    let result = tokio::task::spawn_blocking(move || {
        copy_directory_safe(
            Path::new(&source),
            Path::new(&destination),
            conflict_policy,
            &request_id,
            &cancelled,
            &*callback,
        )
    })
    .await
    .map_err(|_| StorageError::new(StorageErrorCode::Internal, "拷卡任务中断"))?;
    result
}

/// Resolve a potentially non-existent path by canonicalizing its deepest existing
/// ancestor and appending the remaining relative components. This keeps prefix
/// checks reliable on both Unix symlinks and Windows `\\?\` canonical paths.
fn resolve_destination(path: &Path) -> StorageResult<PathBuf> {
    if path.exists() {
        return fs::canonicalize(path)
            .map_err(|_| StorageError::new(StorageErrorCode::AccessDenied, "无法访问目标目录"));
    }
    let mut current = path.to_path_buf();
    let mut tail = Vec::new();
    while !current.exists() {
        let Some(name) = current.file_name() else {
            return Err(StorageError::new(
                StorageErrorCode::InvalidPath,
                "目标目录路径无效",
            ));
        };
        tail.push(name.to_os_string());
        let Some(parent) = current.parent() else {
            return Err(StorageError::new(
                StorageErrorCode::InvalidPath,
                "目标目录路径无效",
            ));
        };
        current = parent.to_path_buf();
    }
    let mut resolved = fs::canonicalize(&current)
        .map_err(|_| StorageError::new(StorageErrorCode::AccessDenied, "无法访问目标目录"))?;
    for part in tail.into_iter().rev() {
        resolved.push(part);
    }
    Ok(resolved)
}

struct PlannedFile {
    source_path: PathBuf,
    relative_path: PathBuf,
    size: u64,
    modified: Option<SystemTime>,
}

fn scan_source_tree(
    root: &Path,
    current: &Path,
    cancelled: &AtomicBool,
    dirs: &mut Vec<PathBuf>,
    files: &mut Vec<PlannedFile>,
) -> StorageResult<()> {
    if cancelled.load(Ordering::Relaxed) {
        return Err(StorageError::new(
            StorageErrorCode::Cancelled,
            "拷卡已取消，未修改目标目录",
        ));
    }
    let entries = fs::read_dir(current)
        .map_err(|e| StorageError::new(StorageErrorCode::Io, format!("无法读取源目录：{e}")))?;
    let mut sorted = Vec::new();
    for entry in entries {
        let entry = entry
            .map_err(|e| StorageError::new(StorageErrorCode::Io, format!("读取目录项失败：{e}")))?;
        sorted.push(entry);
    }
    sorted.sort_by_key(|e| e.file_name());
    for entry in sorted {
        if cancelled.load(Ordering::Relaxed) {
            return Err(StorageError::new(
                StorageErrorCode::Cancelled,
                "拷卡已取消，未修改目标目录",
            ));
        }
        let file_type = entry.file_type().map_err(|e| {
            StorageError::new(StorageErrorCode::Io, format!("读取文件类型失败：{e}"))
        })?;
        if file_type.is_symlink() {
            continue;
        }
        let path = entry.path();
        let relative = path
            .strip_prefix(root)
            .map_err(|_| StorageError::new(StorageErrorCode::InvalidPath, "源路径异常"))?
            .to_path_buf();
        if file_type.is_dir() {
            dirs.push(relative);
            scan_source_tree(root, &path, cancelled, dirs, files)?;
        } else if file_type.is_file() {
            let meta = entry.metadata().map_err(|e| {
                StorageError::new(StorageErrorCode::Io, format!("读取文件信息失败：{e}"))
            })?;
            files.push(PlannedFile {
                source_path: path,
                relative_path: relative,
                size: meta.len(),
                modified: meta.modified().ok(),
            });
        }
    }
    Ok(())
}

fn same_mtime(a: Option<SystemTime>, b: Option<SystemTime>) -> bool {
    match (a, b) {
        (Some(left), Some(right)) => {
            let diff = left
                .duration_since(right)
                .or_else(|_| right.duration_since(left))
                .unwrap_or(Duration::MAX);
            diff <= MTIME_TOLERANCE
        }
        _ => false,
    }
}

fn next_available_path(target: &Path) -> StorageResult<PathBuf> {
    let parent = target
        .parent()
        .ok_or_else(|| StorageError::new(StorageErrorCode::InvalidPath, "目标文件路径无效"))?;
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| StorageError::new(StorageErrorCode::InvalidPath, "目标文件名无效"))?;
    let (stem, ext) = match file_name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (file_name, String::new()),
    };
    for index in 1..=10_000u32 {
        let candidate = parent.join(format!("{stem} ({index}){ext}"));
        if fs::symlink_metadata(&candidate).is_err() {
            return Ok(candidate);
        }
    }
    Err(StorageError::new(
        StorageErrorCode::Conflict,
        format!("同名文件过多，无法自动改名：{file_name}"),
    ))
}

struct TempFileGuard {
    path: PathBuf,
    armed: bool,
}

impl TempFileGuard {
    fn new(path: PathBuf) -> Self {
        Self { path, armed: true }
    }
    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn clear_readonly_if_needed(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_file() {
            let mut perms = meta.permissions();
            if perms.readonly() {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    perms.set_mode(perms.mode() | 0o200);
                }
                #[cfg(not(unix))]
                {
                    #[allow(clippy::permissions_set_readonly_false)]
                    perms.set_readonly(false);
                }
                let _ = fs::set_permissions(path, perms);
            }
        }
    }
}

fn copy_directory_safe(
    source: &Path,
    destination: &Path,
    policy: CardCopyConflictPolicy,
    request_id: &str,
    cancelled: &AtomicBool,
    on_progress: &dyn Fn(CardCopyProgress),
) -> StorageResult<CopyDirectoryResult> {
    let source = fs::canonicalize(source)
        .map_err(|_| StorageError::new(StorageErrorCode::AccessDenied, "无法访问源目录"))?;
    if !source.is_dir() {
        return Err(StorageError::new(
            StorageErrorCode::InvalidPath,
            "源路径不是目录",
        ));
    }

    let destination = resolve_destination(destination)?;
    if destination.starts_with(&source) {
        return Err(StorageError::new(
            StorageErrorCode::InvalidPath,
            "目标目录不能位于源目录内部",
        ));
    }

    let mut dirs = Vec::new();
    let mut files = Vec::new();
    if let Err(err) = scan_source_tree(&source, &source, cancelled, &mut dirs, &mut files) {
        if err.code == StorageErrorCode::Cancelled {
            on_progress(CardCopyProgress {
                request_id: request_id.to_owned(),
                current_file: String::new(),
                completed_files: 0,
                total_files: 0,
                copied_bytes: 0,
                total_bytes: 0,
                skipped_files: 0,
                done: true,
                cancelled: true,
            });
            return Ok(CopyDirectoryResult {
                files: 0,
                bytes: 0,
                skipped: 0,
                renamed: 0,
                overwritten: 0,
                total_files: 0,
                total_bytes: 0,
                cancelled: true,
            });
        }
        return Err(err);
    }

    let total_files = files.len() as u64;
    let total_bytes: u64 = files.iter().map(|f| f.size).sum();

    fs::create_dir_all(&destination)
        .map_err(|_| StorageError::new(StorageErrorCode::AccessDenied, "无法创建目标目录"))?;
    for rel_dir in &dirs {
        fs::create_dir_all(destination.join(rel_dir))
            .map_err(|_| StorageError::new(StorageErrorCode::AccessDenied, "无法创建目标子目录"))?;
    }

    let mut result = CopyDirectoryResult {
        files: 0,
        bytes: 0,
        skipped: 0,
        renamed: 0,
        overwritten: 0,
        total_files,
        total_bytes,
        cancelled: false,
    };

    let mut buffer = vec![0u8; COPY_BUFFER_SIZE];
    let mut last_emit = Instant::now()
        .checked_sub(PROGRESS_EMIT_INTERVAL)
        .unwrap_or_else(Instant::now);
    let mut completed_files = 0u64;
    let mut processed_bytes = 0u64;

    on_progress(CardCopyProgress {
        request_id: request_id.to_owned(),
        current_file: String::new(),
        completed_files: 0,
        total_files,
        copied_bytes: 0,
        total_bytes,
        skipped_files: 0,
        done: false,
        cancelled: false,
    });

    for planned in &files {
        let rel_display = planned.relative_path.to_string_lossy().into_owned();
        if cancelled.load(Ordering::Relaxed) {
            result.cancelled = true;
            on_progress(CardCopyProgress {
                request_id: request_id.to_owned(),
                current_file: rel_display,
                completed_files,
                total_files,
                copied_bytes: processed_bytes,
                total_bytes,
                skipped_files: result.skipped,
                done: true,
                cancelled: true,
            });
            return Ok(result);
        }

        let base_target = destination.join(&planned.relative_path);
        let mut final_target = base_target.clone();
        let mut was_renamed = false;
        let mut was_overwritten = false;

        if let Ok(existing_meta) = fs::symlink_metadata(&base_target) {
            if !existing_meta.file_type().is_file() {
                if policy == CardCopyConflictPolicy::Rename {
                    final_target = next_available_path(&base_target)?;
                    was_renamed = true;
                } else {
                    return Err(StorageError::new(
                        StorageErrorCode::Conflict,
                        format!("目标路径被文件夹或链接占用，未覆盖：{rel_display}"),
                    ));
                }
            } else {
                match policy {
                    CardCopyConflictPolicy::SkipIdentical => {
                        if existing_meta.len() == planned.size
                            && same_mtime(planned.modified, existing_meta.modified().ok())
                        {
                            result.skipped += 1;
                            completed_files += 1;
                            processed_bytes += planned.size;
                            if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                                on_progress(CardCopyProgress {
                                    request_id: request_id.to_owned(),
                                    current_file: rel_display,
                                    completed_files,
                                    total_files,
                                    copied_bytes: processed_bytes,
                                    total_bytes,
                                    skipped_files: result.skipped,
                                    done: false,
                                    cancelled: false,
                                });
                                last_emit = Instant::now();
                            }
                            continue;
                        }
                        // Never silently overwrite a differing file under SkipIdentical.
                        final_target = next_available_path(&base_target)?;
                        was_renamed = true;
                    }
                    CardCopyConflictPolicy::Rename => {
                        final_target = next_available_path(&base_target)?;
                        was_renamed = true;
                    }
                    CardCopyConflictPolicy::Overwrite => {
                        was_overwritten = true;
                    }
                }
            }
        }

        let parent = final_target.parent().unwrap_or(&destination);
        fs::create_dir_all(parent)
            .map_err(|_| StorageError::new(StorageErrorCode::AccessDenied, "无法创建目标目录"))?;
        let target_name = final_target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file");
        let tmp_path = parent.join(format!(".{target_name}.{}.filo-tmp", Uuid::new_v4()));
        let mut tmp_guard = TempFileGuard::new(tmp_path.clone());

        let mut reader = File::open(&planned.source_path).map_err(|e| {
            StorageError::new(
                StorageErrorCode::Io,
                format!("无法读取源文件 {rel_display}：{e}"),
            )
        })?;
        let mut writer = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|e| {
                StorageError::new(
                    StorageErrorCode::Io,
                    format!("无法创建临时文件 {rel_display}：{e}"),
                )
            })?;

        let mut written = 0u64;
        loop {
            if cancelled.load(Ordering::Relaxed) {
                drop(writer);
                drop(tmp_guard);
                processed_bytes = processed_bytes.saturating_sub(written);
                result.cancelled = true;
                on_progress(CardCopyProgress {
                    request_id: request_id.to_owned(),
                    current_file: rel_display,
                    completed_files,
                    total_files,
                    copied_bytes: processed_bytes,
                    total_bytes,
                    skipped_files: result.skipped,
                    done: true,
                    cancelled: true,
                });
                return Ok(result);
            }
            let count = reader.read(&mut buffer).map_err(|e| {
                StorageError::new(
                    StorageErrorCode::Io,
                    format!("读取源文件失败 {rel_display}：{e}"),
                )
            })?;
            if count == 0 {
                break;
            }
            writer.write_all(&buffer[..count]).map_err(|e| {
                StorageError::new(
                    StorageErrorCode::Io,
                    format!("写入目标文件失败 {rel_display}：{e}"),
                )
            })?;
            written += count as u64;
            processed_bytes += count as u64;
            if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                on_progress(CardCopyProgress {
                    request_id: request_id.to_owned(),
                    current_file: rel_display.clone(),
                    completed_files,
                    total_files,
                    copied_bytes: processed_bytes,
                    total_bytes,
                    skipped_files: result.skipped,
                    done: false,
                    cancelled: false,
                });
                last_emit = Instant::now();
            }
        }

        writer.flush().map_err(|e| {
            StorageError::new(
                StorageErrorCode::Io,
                format!("刷新目标文件失败 {rel_display}：{e}"),
            )
        })?;
        if let Some(mtime) = planned.modified {
            let _ = writer.set_modified(mtime);
        }
        drop(writer);

        let tmp_size = fs::metadata(&tmp_path).map(|m| m.len()).unwrap_or(0);
        if written != planned.size || tmp_size != planned.size {
            return Err(StorageError::new(
                StorageErrorCode::Io,
                format!("文件大小校验失败，未提交目标文件：{rel_display}"),
            ));
        }

        if was_overwritten {
            clear_readonly_if_needed(&final_target);
        }

        fs::rename(&tmp_path, &final_target).map_err(|e| {
            StorageError::new(
                StorageErrorCode::Io,
                format!("提交目标文件失败 {rel_display}：{e}"),
            )
        })?;
        tmp_guard.disarm();

        result.files += 1;
        result.bytes += written;
        if was_renamed {
            result.renamed += 1;
        }
        if was_overwritten {
            result.overwritten += 1;
        }
        completed_files += 1;

        if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
            on_progress(CardCopyProgress {
                request_id: request_id.to_owned(),
                current_file: rel_display,
                completed_files,
                total_files,
                copied_bytes: processed_bytes,
                total_bytes,
                skipped_files: result.skipped,
                done: false,
                cancelled: false,
            });
            last_emit = Instant::now();
        }
    }

    on_progress(CardCopyProgress {
        request_id: request_id.to_owned(),
        current_file: String::new(),
        completed_files,
        total_files,
        copied_bytes: processed_bytes,
        total_bytes,
        skipped_files: result.skipped,
        done: true,
        cancelled: false,
    });

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex as StdMutex;

    #[test]
    fn parses_macos_diskutil_info_and_filters_system_and_dmg_mounts() {
        let internal_root = r#"
   Device Identifier:         disk3s1s1
   Volume Name:               Macintosh HD
   Mount Point:               /
   File System Personality:   APFS
   Protocol:                  Apple Fabric
   Volume UUID:               5B80C953-CD56-4F1E-BCD5-EED768AFD3F5
   Container Total Space:     2.0 TB (1995218165760 Bytes)
   Container Free Space:      399.7 GB (399730999296 Bytes)
   Device Location:           Internal
   Removable Media:           Fixed
"#;
        let parsed = parse_diskutil_info(internal_root);
        assert!(!is_macos_removable_candidate(
            &parsed,
            Path::new("/Volumes/Macintosh HD")
        ));

        let dmg_mount = r#"
   Device Identifier:         disk5s1
   Volume Name:               Installer
   Mount Point:               /Volumes/Installer
   File System Personality:   APFS
   Protocol:                  Disk Image
   Volume Total Space:        500.0 MB (500000000 Bytes)
   Volume Free Space:         100.0 MB (100000000 Bytes)
   Device Location:           External
   Removable Media:           Removable
"#;
        let parsed_dmg = parse_diskutil_info(dmg_mount);
        assert!(!is_macos_removable_candidate(
            &parsed_dmg,
            Path::new("/Volumes/Installer")
        ));

        let sd_card = r#"
   Device Identifier:         disk4s1
   Volume Name:               NIKON Z8
   Mount Point:               /Volumes/NIKON Z8
   File System Personality:   ExFAT
   Protocol:                  USB
   Volume UUID:               AAAA-BBBB
   Volume Total Space:        128.0 GB (128000000000 Bytes)
   Volume Free Space:         64.0 GB (64000000000 Bytes)
   Device Location:           External
   Removable Media:           Removable
"#;
        let parsed_sd = parse_diskutil_info(sd_card);
        assert_eq!(parsed_sd.total_bytes, 128_000_000_000);
        assert_eq!(parsed_sd.free_bytes, 64_000_000_000);
        assert_eq!(parsed_sd.volume_name, "NIKON Z8");
        assert!(is_macos_removable_candidate(
            &parsed_sd,
            Path::new("/Volumes/NIKON Z8")
        ));
        assert!(!is_macos_removable_candidate(
            &parsed_sd,
            Path::new("/Volumes/com.apple.TimeMachine.localsnapshots")
        ));
    }

    #[test]
    fn safe_card_copy_handles_skip_identical_rename_overwrite_and_atomic_tmp() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("card/DCIM/100NIKON");
        let dst = root.path().join("backup");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("DSC_0001.JPG"), b"hello-photo-1").unwrap();
        fs::write(src.join("DSC_0002.NEF"), b"raw-data-2222").unwrap();

        let progress_log = Arc::new(StdMutex::new(Vec::<CardCopyProgress>::new()));
        let log_clone = progress_log.clone();
        let cancelled = AtomicBool::new(false);

        // Initial copy
        let first = copy_directory_safe(
            &root.path().join("card"),
            &dst,
            CardCopyConflictPolicy::SkipIdentical,
            "req-1",
            &cancelled,
            &move |p| log_clone.lock().unwrap().push(p),
        )
        .unwrap();
        assert_eq!(first.files, 2);
        assert_eq!(first.skipped, 0);
        assert_eq!(first.renamed, 0);
        assert_eq!(first.bytes, 26);
        assert!(progress_log.lock().unwrap().last().unwrap().done);

        // Re-run with SkipIdentical: both identical files should be skipped (0 copied, 2 skipped)
        let second = copy_directory_safe(
            &root.path().join("card"),
            &dst,
            CardCopyConflictPolicy::SkipIdentical,
            "req-2",
            &cancelled,
            &|_| {},
        )
        .unwrap();
        assert_eq!(second.files, 0);
        assert_eq!(second.skipped, 2);
        assert_eq!(second.renamed, 0);

        // Modify source file content & size -> SkipIdentical MUST NOT overwrite existing file; it renames
        fs::write(src.join("DSC_0001.JPG"), b"modified-photo-1-longer").unwrap();
        let third = copy_directory_safe(
            &root.path().join("card"),
            &dst,
            CardCopyConflictPolicy::SkipIdentical,
            "req-3",
            &cancelled,
            &|_| {},
        )
        .unwrap();
        assert_eq!(third.files, 1);
        assert_eq!(third.skipped, 1);
        assert_eq!(third.renamed, 1);
        assert_eq!(
            fs::read(dst.join("DCIM/100NIKON/DSC_0001.JPG")).unwrap(),
            b"hello-photo-1"
        );
        assert_eq!(
            fs::read(dst.join("DCIM/100NIKON/DSC_0001 (1).JPG")).unwrap(),
            b"modified-photo-1-longer"
        );

        // Overwrite policy replaces existing file atomically
        let fourth = copy_directory_safe(
            &root.path().join("card"),
            &dst,
            CardCopyConflictPolicy::Overwrite,
            "req-4",
            &cancelled,
            &|_| {},
        )
        .unwrap();
        assert_eq!(fourth.files, 2);
        assert_eq!(fourth.overwritten, 2);
        assert_eq!(
            fs::read(dst.join("DCIM/100NIKON/DSC_0001.JPG")).unwrap(),
            b"modified-photo-1-longer"
        );

        // Ensure no lingering .filo-tmp files remain
        let leftover_tmp = fs::read_dir(dst.join("DCIM/100NIKON"))
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().ends_with(".filo-tmp"));
        assert!(!leftover_tmp);
    }

    #[test]
    fn safe_card_copy_rejects_destination_inside_source_and_supports_cancellation() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("card");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("a.jpg"), b"data").unwrap();

        let cancelled = AtomicBool::new(false);
        let err = copy_directory_safe(
            &src,
            &src.join("nested/nonexistent"),
            CardCopyConflictPolicy::SkipIdentical,
            "req-nested",
            &cancelled,
            &|_| {},
        )
        .unwrap_err();
        assert_eq!(err.code, StorageErrorCode::InvalidPath);

        let dst = root.path().join("dst");
        cancelled.store(true, Ordering::Relaxed);
        let progress_log = Arc::new(StdMutex::new(Vec::<CardCopyProgress>::new()));
        let log_clone = progress_log.clone();
        let res = copy_directory_safe(
            &src,
            &dst,
            CardCopyConflictPolicy::SkipIdentical,
            "req-cancel",
            &cancelled,
            &move |p| log_clone.lock().unwrap().push(p),
        )
        .unwrap();
        assert!(res.cancelled);
        assert_eq!(res.files, 0);
        assert!(!dst.join("a.jpg").exists());
        let last = progress_log.lock().unwrap().last().cloned().unwrap();
        assert!(last.done && last.cancelled);
    }

    #[test]
    fn safe_card_copy_mid_copy_cancellation_returns_ok_summary_and_cleans_tmp() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("card");
        let dst = root.path().join("dst");
        fs::create_dir_all(&src).unwrap();
        // Make the first file larger than COPY_BUFFER_SIZE so progress fires
        // mid-file while the `.filo-tmp` file is open and partially written.
        let large_payload = vec![0xABu8; COPY_BUFFER_SIZE * 2 + 123];
        fs::write(src.join("01.jpg"), &large_payload).unwrap();
        fs::write(src.join("02.jpg"), b"second-photo").unwrap();

        let cancelled = Arc::new(AtomicBool::new(false));
        let cancel_trigger = cancelled.clone();
        let saw_partial_tmp = Arc::new(AtomicBool::new(false));
        let saw_tmp_clone = saw_partial_tmp.clone();
        let dst_check = dst.clone();
        let progress_log = Arc::new(StdMutex::new(Vec::<CardCopyProgress>::new()));
        let log_clone = progress_log.clone();

        let res = copy_directory_safe(
            &src,
            &dst,
            CardCopyConflictPolicy::SkipIdentical,
            "req-mid-cancel",
            &cancelled,
            &move |p| {
                if p.copied_bytes > 0 && p.completed_files == 0 && !p.done {
                    let has_tmp = fs::read_dir(&dst_check)
                        .ok()
                        .into_iter()
                        .flatten()
                        .flatten()
                        .any(|e| e.file_name().to_string_lossy().ends_with(".filo-tmp"));
                    if has_tmp {
                        saw_tmp_clone.store(true, Ordering::Relaxed);
                    }
                    cancel_trigger.store(true, Ordering::Relaxed);
                }
                log_clone.lock().unwrap().push(p);
            },
        )
        .unwrap();

        assert!(
            saw_partial_tmp.load(Ordering::Relaxed),
            "test must exercise cancellation while .filo-tmp is actively being written"
        );
        assert!(res.cancelled);
        assert_eq!(res.files, 0);
        assert_eq!(res.bytes, 0);
        assert_eq!(res.total_files, 2);
        assert!(!dst.join("01.jpg").exists());
        assert!(!dst.join("02.jpg").exists());
        let leftover_tmp = fs::read_dir(&dst)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().ends_with(".filo-tmp"));
        assert!(
            !leftover_tmp,
            "cancelled copy must clean up .filo-tmp files"
        );
        let last = progress_log.lock().unwrap().last().cloned().unwrap();
        assert!(last.done && last.cancelled);
        assert_eq!(last.copied_bytes, 0);
    }

    #[test]
    fn safe_card_copy_overwrites_readonly_destination_file() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("card");
        let dst = root.path().join("dst");
        fs::create_dir_all(&src).unwrap();
        fs::create_dir_all(&dst).unwrap();
        fs::write(src.join("protected.jpg"), b"new-content").unwrap();
        let target = dst.join("protected.jpg");
        fs::write(&target, b"old-readonly-content").unwrap();

        let mut perms = fs::metadata(&target).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&target, perms).unwrap();
        assert!(fs::metadata(&target).unwrap().permissions().readonly());

        let cancelled = AtomicBool::new(false);
        let res = copy_directory_safe(
            &src,
            &dst,
            CardCopyConflictPolicy::Overwrite,
            "req-ro-overwrite",
            &cancelled,
            &|_| {},
        )
        .unwrap();

        assert!(!res.cancelled);
        assert_eq!(res.files, 1);
        assert_eq!(res.overwritten, 1);
        assert_eq!(fs::read(&target).unwrap(), b"new-content");
        let leftover_tmp = fs::read_dir(&dst)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().ends_with(".filo-tmp"));
        assert!(!leftover_tmp);
    }
}

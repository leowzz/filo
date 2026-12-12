use provider_opendal::{OpenDalLocalBackend, OpenDalS3Backend, RemoteBackend};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
};
use storage_domain::*;
use storage_provider_api::{StorageBackend, TransferLimits};
use storage_repository::Repository;
use tokio::sync::{Mutex, OnceCell, OwnedRwLockReadGuard, OwnedRwLockWriteGuard, RwLock};
use uuid::Uuid;
mod browsing;
mod preview_cache;
pub use preview_cache::{PreviewCache, PreviewCacheInfo, PreviewCacheSettings};
mod credentials;
mod errors;
pub use errors::catch_panic;
mod entries;
mod file_operations;
mod listing;
mod remote;
mod s3;
mod s3_admin;
mod volumes;
pub use credentials::{
    CredentialMode, CredentialStatus, CredentialStore, FileCredentialStore, SystemCredentialStore,
};
mod operation_planner;
pub mod photography;
mod transfers;
mod tree;
pub use transfers::TransferObserver;

#[derive(serde::Serialize)]
pub struct VolumeView {
    #[serde(flatten)]
    pub volume: StorageVolume,
    pub capabilities: StorageCapabilities,
}

#[derive(Clone)]
struct CachedBackend {
    backend: Arc<dyn StorageBackend>,
    credential_version: Option<u64>,
}

#[derive(Clone)]
pub struct StorageService {
    repository: Repository,
    listings: Arc<listing::Listings>,
    preview_slots: Arc<tokio::sync::Semaphore>,
    thumbnail_slots: Arc<tokio::sync::Semaphore>,
    nef_previews: Arc<Mutex<browsing::nef::Cache>>,
    preview_cache: Option<PreviewCache>,
    searches: Arc<Mutex<HashMap<Uuid, browsing::SearchTask>>>,
    volume_locks: Arc<Mutex<HashMap<Uuid, Arc<RwLock<()>>>>>,
    backends: Arc<RwLock<HashMap<Uuid, CachedBackend>>>,
    backend_epoch: Arc<AtomicU64>,
    local_registration_lock: Arc<Mutex<()>>,
    download_registration_lock: Arc<Mutex<()>>,
    transfer_scheduler: Arc<transfers::scheduler::TransferScheduler>,
    transfer_limits: Arc<OnceCell<Arc<TransferLimits>>>,
    settings_lock: Arc<Mutex<()>>,
    photo_lock: Arc<Mutex<()>>,
    photo_review_lock: Arc<Mutex<()>>,
    photo_review_workspace: bool,
    photo_sync_lock: Arc<Mutex<()>>,
    photo_review_sync_lock: Arc<Mutex<()>>,
    photo_catalog_cache: Arc<RwLock<Option<(i64, photography::PhotoCatalog)>>>,
    photo_review_catalog_cache: Arc<RwLock<Option<(i64, photography::PhotoCatalog)>>>,
    photo_jobs: Arc<Mutex<HashMap<Uuid, tokio_util::sync::CancellationToken>>>,
    photo_review_scans: Arc<Mutex<HashMap<Uuid, tokio_util::sync::CancellationToken>>>,
    credentials: Arc<dyn CredentialStore>,
    temporary_backends: Arc<Mutex<HashMap<Uuid, Arc<dyn StorageBackend>>>>,
    transfers: Arc<Mutex<HashMap<Uuid, transfers::ActiveTransfer>>>,
}

impl StorageService {
    /// Fill an existing connection after a restart in memory-only mode. Never
    /// return saved secrets through IPC or accept an unrelated credential ref.
    pub async fn provide_connection_credentials(
        &self,
        reference: String,
        s3: Option<S3Credentials>,
        remote: Option<RemoteCredentials>,
    ) -> StorageResult<()> {
        let connection = self
            .repository
            .list_connections()
            .await?
            .into_iter()
            .find(|c| c.credential_ref.as_deref() == Some(reference.as_str()))
            .ok_or_else(|| {
                StorageError::new(StorageErrorCode::NotFound, "未找到此连接，请刷新后重试")
            })?;
        let value = match (connection.provider, s3, remote) {
            (ProviderKind::S3, Some(value), None) => value,
            (ProviderKind::Remote, None, Some(value)) => {
                credentials::pack_remote_credentials(&value)?
            }
            _ => {
                return Err(StorageError::new(
                    StorageErrorCode::InvalidConfiguration,
                    "连接凭据类型不匹配",
                ))
            }
        };
        self.store_credentials(reference, value).await?;
        self.invalidate_all_backends().await;
        Ok(())
    }

    pub fn new(repository: Repository) -> Self {
        Self::with_credentials(repository, Arc::new(SystemCredentialStore))
    }

    pub fn with_credentials(repository: Repository, credentials: Arc<dyn CredentialStore>) -> Self {
        Self {
            credentials,
            listings: Arc::new(listing::Listings::default()),
            // Reserve capacity for interactive previews while thumbnails load.
            preview_slots: Arc::new(tokio::sync::Semaphore::new(2)),
            thumbnail_slots: Arc::new(tokio::sync::Semaphore::new(1)),
            nef_previews: Arc::new(Mutex::new(browsing::nef::Cache::default())),
            preview_cache: None,
            searches: Arc::new(Mutex::new(HashMap::new())),
            temporary_backends: Arc::new(Mutex::new(HashMap::new())),
            repository,
            volume_locks: Arc::new(Mutex::new(HashMap::new())),
            backends: Arc::new(RwLock::new(HashMap::new())),
            backend_epoch: Arc::new(AtomicU64::new(1)),
            local_registration_lock: Arc::new(Mutex::new(())),
            download_registration_lock: Arc::new(Mutex::new(())),
            transfer_scheduler: Arc::new(transfers::scheduler::TransferScheduler::default()),
            transfer_limits: Arc::new(OnceCell::new()),
            settings_lock: Arc::new(Mutex::new(())),
            photo_lock: Arc::new(Mutex::new(())),
            photo_review_lock: Arc::new(Mutex::new(())),
            photo_review_workspace: false,
            photo_sync_lock: Arc::new(Mutex::new(())),
            photo_review_sync_lock: Arc::new(Mutex::new(())),
            photo_catalog_cache: Arc::new(RwLock::new(None)),
            photo_review_catalog_cache: Arc::new(RwLock::new(None)),
            photo_jobs: Arc::new(Mutex::new(HashMap::new())),
            photo_review_scans: Arc::new(Mutex::new(HashMap::new())),
            transfers: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    async fn volume_lock(&self, volume_id: Uuid) -> Arc<RwLock<()>> {
        let mut locks = self.volume_locks.lock().await;
        locks
            .entry(volume_id)
            .or_insert_with(|| Arc::new(RwLock::new(())))
            .clone()
    }

    pub(crate) async fn read_volume(&self, volume_id: Uuid) -> OwnedRwLockReadGuard<()> {
        self.volume_lock(volume_id).await.read_owned().await
    }

    pub(crate) async fn write_volume(&self, volume_id: Uuid) -> OwnedRwLockWriteGuard<()> {
        self.volume_lock(volume_id).await.write_owned().await
    }

    pub(crate) async fn read_volumes(
        &self,
        mut volume_ids: Vec<Uuid>,
    ) -> Vec<OwnedRwLockReadGuard<()>> {
        volume_ids.sort_unstable();
        volume_ids.dedup();
        let mut guards = Vec::with_capacity(volume_ids.len());
        for id in volume_ids {
            guards.push(self.read_volume(id).await);
        }
        guards
    }

    pub async fn invalidate_backend(&self, volume_id: Uuid) {
        let mut backends = self.backends.write().await;
        self.backend_epoch.fetch_add(1, Ordering::AcqRel);
        backends.remove(&volume_id);
    }

    pub async fn invalidate_all_backends(&self) {
        let mut backends = self.backends.write().await;
        self.backend_epoch.fetch_add(1, Ordering::AcqRel);
        backends.clear();
    }

    pub async fn invalidate_photo_catalog_cache(&self) {
        *self.photo_catalog_cache.write().await = None;
        *self.photo_review_catalog_cache.write().await = None;
    }

    async fn backend(&self, id: Uuid) -> StorageResult<Arc<dyn StorageBackend>> {
        if let Some(backend) = self.temporary_backends.lock().await.get(&id).cloned() {
            return Ok(backend);
        }
        if let Some(cached) = self.backends.read().await.get(&id).cloned() {
            let valid = match cached.credential_version {
                None => true,
                Some(version) => version == self.credentials.cache_version(),
            };
            if valid {
                return Ok(cached.backend);
            }
        }
        let epoch = self.backend_epoch.load(Ordering::Acquire);
        let volume = self
            .repository
            .list_volumes()
            .await?
            .into_iter()
            .find(|v| v.id == id)
            .ok_or_else(|| StorageError::new(StorageErrorCode::NotFound, "未找到该存储空间"))?;
        let cached = match &volume.root {
            VolumeRoot::Local { .. } => CachedBackend {
                backend: Arc::new(OpenDalLocalBackend::new(&volume).await?),
                credential_version: None,
            },
            VolumeRoot::S3 { .. } => {
                let cred_version = self.credentials.cache_version();
                let connection = self.connection(volume.connection_id).await?;
                let credentials = self
                    .load_credentials(connection.credential_ref.clone())
                    .await?;
                let config = serde_json::from_value(connection.config).map_err(|_| {
                    StorageError::new(StorageErrorCode::InvalidConfiguration, "S3 配置损坏")
                })?;
                CachedBackend {
                    backend: Arc::new(
                        OpenDalS3Backend::new(&volume, &config, &credentials)?
                            .with_transfer_limits(self.transfer_limits().await?),
                    ),
                    credential_version: Some(cred_version),
                }
            }
            VolumeRoot::Remote { .. } => {
                let cred_version = self.credentials.cache_version();
                let connection = self.connection(volume.connection_id).await?;
                if connection.provider != ProviderKind::Remote {
                    return Err(StorageError::new(
                        StorageErrorCode::InvalidConfiguration,
                        "远程位置缺少匹配的连接配置",
                    ));
                }
                let config: RemoteConnectionConfig = serde_json::from_value(connection.config)
                    .map_err(|_| {
                        StorageError::new(
                            StorageErrorCode::InvalidConfiguration,
                            "远程连接配置损坏",
                        )
                    })?;
                let reference = connection.credential_ref.clone().ok_or_else(|| {
                    StorageError::new(
                        StorageErrorCode::InvalidConfiguration,
                        "缺少远程凭据引用，请编辑连接重新保存",
                    )
                })?;
                if !credentials::is_remote_reference(&reference) {
                    return Err(StorageError::new(
                        StorageErrorCode::InvalidConfiguration,
                        "远程凭据引用格式无效，请编辑连接重新保存",
                    ));
                }
                let packed = self.load_credentials(Some(reference)).await?;
                let credentials = credentials::unpack_remote_credentials(&packed)?;
                CachedBackend {
                    backend: Arc::new(RemoteBackend::new(&volume, &config, &credentials).await?),
                    credential_version: Some(cred_version),
                }
            }
        };
        {
            let mut backends = self.backends.write().await;
            if self.backend_epoch.load(Ordering::Acquire) == epoch {
                backends.insert(id, cached.clone());
            }
        }
        Ok(cached.backend)
    }

    async fn transfer_limits(&self) -> StorageResult<Arc<TransferLimits>> {
        self.transfer_limits
            .get_or_try_init(|| async {
                let limits = Arc::new(TransferLimits::default());
                limits.update(self.repository.transfer_settings().await?);
                Ok(limits)
            })
            .await
            .cloned()
    }

    pub async fn transfer_settings(&self) -> StorageResult<TransferSettings> {
        self.repository.transfer_settings().await
    }

    pub async fn save_transfer_settings(
        &self,
        settings: TransferSettings,
    ) -> StorageResult<TransferSettings> {
        settings.validate()?;
        let _guard = self.settings_lock.lock().await;
        let limits = self.transfer_limits().await?;
        self.repository.save_transfer_settings(settings).await?;
        limits.update(settings);
        Ok(settings)
    }
}

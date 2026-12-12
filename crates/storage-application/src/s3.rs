use super::*;
use std::path::PathBuf;
use storage_provider_api::{StagedWrite, StorageReader};

/// Native selection authorizes one path and, for uploaded folders, its descendants.
/// Siblings are never authorized and folder access is always read-only.
struct SelectedPathBackend {
    inner: OpenDalLocalBackend,
    path: String,
    directory: bool,
}

impl SelectedPathBackend {
    fn check(&self, locator: &StorageLocator) -> StorageResult<()> {
        let path = normalize_path(&locator.logical_path)?;
        if path != self.path && !(self.directory && path.starts_with(&format!("{}/", self.path))) {
            return Err(StorageError::new(
                StorageErrorCode::AccessDenied,
                "只允许访问选中的文件或文件夹",
            ));
        }
        Ok(())
    }
    fn denied() -> StorageError {
        StorageError::new(
            StorageErrorCode::Unsupported,
            "临时文件授权仅用于上传或下载",
        )
    }
}
#[async_trait::async_trait]
impl StorageBackend for SelectedPathBackend {
    fn storage_path(&self, locator: &StorageLocator) -> Option<(String, String)> {
        self.inner.storage_path(locator)
    }
    fn volume_id(&self) -> Uuid {
        self.inner.volume_id()
    }
    fn capabilities(&self) -> StorageCapabilities {
        StorageCapabilities {
            delete: false,
            trash: false,
            native_open: false,
            create_directory: false,
            rename: RenameSemantics::Unsupported,
            ..self.inner.capabilities()
        }
    }
    async fn stat(&self, locator: &StorageLocator) -> StorageResult<StorageEntry> {
        self.check(locator)?;
        self.inner.stat(locator).await
    }
    async fn open_read(&self, locator: &StorageLocator) -> StorageResult<StorageReader> {
        self.check(locator)?;
        self.inner.open_read(locator).await
    }
    async fn read_range(
        &self,
        entry: &StorageEntry,
        range: std::ops::Range<u64>,
    ) -> StorageResult<Vec<u8>> {
        self.check(&entry.locator)?;
        self.inner.read_range(entry, range).await
    }
    async fn stage_write(&self, locator: &StorageLocator) -> StorageResult<Box<dyn StagedWrite>> {
        self.check(locator)?;
        self.inner.stage_write(locator).await
    }
    async fn stage_replace(&self, expected: &StorageEntry) -> StorageResult<Box<dyn StagedWrite>> {
        self.check(&expected.locator)?;
        self.inner.stage_replace(expected).await
    }
    async fn list(&self, locator: &StorageLocator) -> StorageResult<Vec<StorageEntry>> {
        self.list_for_mutation(locator).await
    }
    async fn list_for_mutation(
        &self,
        locator: &StorageLocator,
    ) -> StorageResult<Vec<StorageEntry>> {
        self.check(locator)?;
        if !self.directory {
            return Err(Self::denied());
        }
        self.inner.list_for_mutation(locator).await
    }
    async fn create_dir(&self, _: &StorageLocator) -> StorageResult<()> {
        Err(Self::denied())
    }
    async fn delete(&self, _: &StorageLocator) -> StorageResult<()> {
        Err(Self::denied())
    }
    async fn rename(&self, _: &StorageLocator, _: &StorageLocator) -> StorageResult<()> {
        Err(Self::denied())
    }
}

fn configuration(message: &str) -> StorageError {
    StorageError::new(StorageErrorCode::InvalidConfiguration, message)
}
impl StorageService {
    /// Recreate only the path retained by a native transfer, without registering
    /// its parent as a generally accessible storage location.
    pub(super) async fn restore_transfer_local_backend(
        &self,
        locator: &StorageLocator,
    ) -> StorageResult<()> {
        let Some(volume) = self
            .repository
            .transfer_local_volume(locator.volume_id)
            .await?
        else {
            return Ok(());
        };
        let inner = OpenDalLocalBackend::new(&volume).await?;
        let directory =
            volume.read_only && inner.stat(locator).await?.kind == StorageEntryKind::Directory;
        self.temporary_backends.lock().await.insert(
            volume.id,
            Arc::new(SelectedPathBackend {
                inner,
                path: normalize_path(&locator.logical_path)?,
                directory,
            }),
        );
        Ok(())
    }

    pub(super) async fn connection(&self, id: Uuid) -> StorageResult<StorageConnection> {
        self.repository
            .list_connections()
            .await?
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| configuration("未找到连接配置"))
    }
    pub(super) async fn load_credentials(
        &self,
        reference: Option<String>,
    ) -> StorageResult<S3Credentials> {
        let reference =
            reference.ok_or_else(|| configuration("缺少凭据引用，请编辑连接重新保存"))?;
        let store = self.credentials.clone();
        tokio::task::spawn_blocking(move || store.get(&reference))
            .await
            .map_err(|_| configuration("凭据读取任务失败"))?
    }
    pub(super) async fn store_credentials(
        &self,
        reference: String,
        credentials: S3Credentials,
    ) -> StorageResult<()> {
        let store = self.credentials.clone();
        tokio::task::spawn_blocking(move || store.set(&reference, &credentials))
            .await
            .map_err(|_| configuration("凭据保存任务失败"))?
    }
    pub(super) async fn delete_credentials(&self, reference: String) -> StorageResult<()> {
        let store = self.credentials.clone();
        tokio::task::spawn_blocking(move || store.delete(&reference))
            .await
            .map_err(|_| configuration("凭据删除任务失败"))?
    }
    async fn prepare_s3(
        &self,
        id: Option<Uuid>,
        input: &S3StorageInput,
    ) -> StorageResult<(StorageVolume, S3Credentials)> {
        let name = input.name.trim();
        if name.is_empty() || name.chars().count() > 100 || name.chars().any(char::is_control) {
            return Err(configuration("连接名称须为 1–100 个字符，不能包含控制字符"));
        }
        let mut volume = if let Some(id) = id {
            self.repository
                .list_volumes()
                .await?
                .into_iter()
                .find(|v| v.id == id && matches!(v.root, VolumeRoot::S3 { .. }))
                .ok_or_else(|| configuration("未找到 S3 位置"))?
        } else {
            StorageVolume {
                id: Uuid::new_v4(),
                connection_id: Uuid::new_v4(),
                name: String::new(),
                root: VolumeRoot::S3 {
                    bucket: String::new(),
                    prefix: String::new(),
                },
                read_only: false,
            }
        };
        let credentials = if let Some(credentials) = &input.credentials {
            credentials.clone()
        } else if id.is_some() {
            self.load_credentials(self.connection(volume.connection_id).await?.credential_ref)
                .await?
        } else {
            return Err(configuration("请填写 S3 访问凭据"));
        };
        volume.name = name.into();
        volume.read_only = input.read_only;
        volume.root = VolumeRoot::S3 {
            bucket: input.bucket.trim().into(),
            prefix: normalize_path(&input.prefix)?,
        };
        Ok((volume, credentials))
    }
    pub async fn test_s3_connection(
        &self,
        id: Option<Uuid>,
        input: S3StorageInput,
    ) -> StorageResult<()> {
        let (volume, credentials) = self.prepare_s3(id, &input).await?;
        provider_opendal::S3Admin::new(&volume, &input.config, &credentials)?
            .test_connection()
            .await
    }
    pub async fn save_s3_storage(
        &self,
        id: Option<Uuid>,
        input: S3StorageInput,
    ) -> StorageResult<StorageVolume> {
        if let Some(id) = id {
            drop(self.idle_volume(id).await?);
        }
        // Perform validation and network connectivity test outside any volume write lock.
        let (volume, credentials) = self.prepare_s3(id, &input).await?;
        provider_opendal::S3Admin::new(&volume, &input.config, &credentials)?
            .test_connection()
            .await?;
        let _guard = if let Some(id) = id {
            Some(self.write_volume(id).await)
        } else {
            None
        };
        let _transfers = if let Some(id) = id {
            Some(self.idle_volume(id).await?)
        } else {
            None
        };
        let old_reference = if id.is_some() {
            self.connection(volume.connection_id).await?.credential_ref
        } else {
            None
        };
        // Use a new credential reference so a database failure never invalidates the old connection.
        let reference = Uuid::new_v4().to_string();
        self.store_credentials(reference.clone(), credentials)
            .await?;
        let connection = StorageConnection {
            id: volume.connection_id,
            name: volume.name.clone(),
            provider: ProviderKind::S3,
            config: serde_json::to_value(&input.config)
                .map_err(|_| configuration("配置序列化失败"))?,
            credential_ref: Some(reference.clone()),
            enabled: true,
        };
        if let Err(error) = self.repository.save_s3(&connection, &volume).await {
            let _ = self.delete_credentials(reference).await;
            return Err(error);
        }
        self.invalidate_backend(volume.id).await;
        self.nef_previews.lock().await.invalidate_volume(volume.id);
        if let Some(old) = old_reference {
            let _ = self.delete_credentials(old).await;
        }
        Ok(volume)
    }
    pub(super) async fn remove_storage_configuration(&self, id: Uuid) -> StorageResult<()> {
        self.invalidate_backend(id).await;
        self.nef_previews.lock().await.invalidate_volume(id);
        let volume = self
            .repository
            .list_volumes()
            .await?
            .into_iter()
            .find(|v| v.id == id)
            .ok_or_else(|| StorageError::new(StorageErrorCode::NotFound, "未找到该位置"))?;
        let connection = self.connection(volume.connection_id).await?;
        if let Some(reference) = connection.credential_ref {
            let credentials = match self.load_credentials(Some(reference.clone())).await {
                Ok(value) => Some(value),
                Err(error) if error.code == StorageErrorCode::CredentialsRequired => None,
                Err(error) => return Err(error),
            };
            if credentials.is_some() {
                self.delete_credentials(reference.clone()).await?;
            }
            if let Err(error) = self.repository.remove_local(id).await {
                if let Some(credentials) = credentials {
                    self.store_credentials(reference, credentials).await?;
                }
                return Err(error);
            }
            self.volume_locks.lock().await.remove(&id);
            Ok(())
        } else {
            self.repository.remove_local(id).await?;
            self.volume_locks.lock().await.remove(&id);
            Ok(())
        }
    }

    /// Check actual destination metadata, never a cached or paginated directory listing.
    pub async fn preflight_upload(
        &self,
        remote: &StorageLocator,
        paths: &[PathBuf],
    ) -> StorageResult<Vec<PathBuf>> {
        let backend = self.backend(remote.volume_id).await?;
        let prefix = normalize_path(&remote.logical_path)?;
        let mut conflicts = Vec::new();
        let mut seen = std::collections::HashMap::new();
        for path in paths {
            let parent = path
                .parent()
                .ok_or_else(|| configuration("请选择本地文件或文件夹"))?;
            let name = path
                .file_name()
                .and_then(|name| name.to_str())
                .ok_or_else(|| configuration("文件名必须是有效 UTF-8"))?;
            validate_name(name)?;
            let root = tokio::fs::canonicalize(parent)
                .await
                .map_err(|_| configuration("无法访问所选目录"))?;
            let volume = StorageVolume {
                id: Uuid::new_v4(),
                connection_id: Uuid::new_v4(),
                name: "上传预检测".into(),
                root: VolumeRoot::Local { root_path: root },
                read_only: true,
            };
            let local = OpenDalLocalBackend::new(&volume).await?;
            let locator = StorageLocator {
                volume_id: volume.id,
                logical_path: name.into(),
                version_id: None,
            };
            let entries = crate::tree::inventory(
                &local,
                &locator,
                &tokio_util::sync::CancellationToken::new(),
            )
            .await?;
            let mut blocked = Vec::<String>::new();
            for entry in entries {
                let logical = &entry.locator.logical_path;
                // A file blocking a directory is itself the conflict; its descendants
                // have no target yet. Still validate the entire local inventory above.
                if blocked
                    .iter()
                    .any(|ancestor| logical.starts_with(&format!("{ancestor}/")))
                {
                    continue;
                }
                let target = StorageLocator {
                    logical_path: if prefix.is_empty() {
                        logical.clone()
                    } else {
                        format!("{prefix}/{logical}")
                    },
                    ..remote.clone()
                };
                let incoming_directory = crate::tree::directory(&entry);
                let existing_directory = match backend.stat(&target).await {
                    Ok(existing) => Some(crate::tree::directory(&existing)),
                    Err(error) if error.code == StorageErrorCode::NotFound => None,
                    Err(error) => return Err(error),
                };
                let prior = seen.insert(target.logical_path, incoming_directory);
                if existing_directory
                    .into_iter()
                    .chain(prior)
                    .any(|directory| !directory || !incoming_directory)
                {
                    conflicts.push(parent.join(logical));
                    if incoming_directory {
                        blocked.push(logical.clone());
                    }
                }
            }
        }
        Ok(conflicts)
    }

    /// The caller authorizes this directory, such as the system Downloads folder.
    /// Reserve a free name before enqueueing while retaining single-file access.
    pub async fn download_file_to_directory(
        &self,
        directory: PathBuf,
        source: StorageLocator,
        observer: TransferObserver,
    ) -> StorageResult<TransferJob> {
        let entry = self.stat_entry(source.clone()).await?;
        if entry.kind != StorageEntryKind::File {
            return Err(configuration("请选择普通文件进行下载"));
        }
        validate_name(&entry.name)?;
        let root = tokio::fs::canonicalize(directory)
            .await
            .map_err(|_| configuration("无法访问下载目录，请检查系统权限"))?;
        let _guard = self.download_registration_lock.lock().await;
        let key = |path: &std::path::Path| {
            let value = path.to_string_lossy().into_owned();
            if cfg!(any(target_os = "macos", windows)) {
                value.to_lowercase()
            } else {
                value
            }
        };
        let mut reserved = std::collections::HashSet::new();
        for job in self.repository.list_transfers().await? {
            if !job.state.active() {
                continue;
            }
            if let Some(volume) = self
                .repository
                .transfer_local_volume(job.destination.volume_id)
                .await?
            {
                if let VolumeRoot::Local { root_path } = volume.root {
                    reserved.insert(key(&root_path.join(&job.destination.logical_path)));
                }
            }
        }
        let (stem, extension) = match entry.name.rsplit_once('.') {
            Some((stem, ext)) if !stem.is_empty() => (stem, format!(".{ext}")),
            _ => (entry.name.as_str(), String::new()),
        };
        for number in 0..=10_000 {
            let name = if number == 0 {
                entry.name.clone()
            } else {
                format!("{stem} ({number}){extension}")
            };
            let path = root.join(name);
            if reserved.contains(&key(&path)) {
                continue;
            }
            match tokio::fs::symlink_metadata(&path).await {
                Ok(_) => continue,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => return Err(configuration("无法读取下载目录，请检查系统权限")),
            }
            return self
                .transfer_selected_file_with_policy(
                    path,
                    source,
                    false,
                    ConflictPolicy::Reject,
                    observer,
                )
                .await;
        }
        Err(configuration("同名下载文件过多，请整理下载目录后重试"))
    }

    /// `path` is authorized by a native file picker or drop event in the Tauri command.
    /// Uploads accept files and folders; downloads retain single-file authorization.
    /// General access expires with this task. Persisted metadata only supports opening
    /// completed transfer results; it never becomes a browsable saved location.
    pub async fn transfer_selected_file(
        &self,
        path: PathBuf,
        remote: StorageLocator,
        upload: bool,
        observer: TransferObserver,
    ) -> StorageResult<TransferJob> {
        self.transfer_selected_file_with_policy(
            path,
            remote,
            upload,
            ConflictPolicy::Reject,
            observer,
        )
        .await
    }
    pub async fn transfer_selected_file_with_policy(
        &self,
        path: PathBuf,
        remote: StorageLocator,
        upload: bool,
        policy: ConflictPolicy,
        observer: TransferObserver,
    ) -> StorageResult<TransferJob> {
        self.transfer_selected_file_with_options(path, remote, upload, policy, observer, None)
            .await
    }

    pub async fn upload_selected_path(
        &self,
        path: PathBuf,
        remote: StorageLocator,
        policy: ConflictPolicy,
        conflicts: &[PathBuf],
        observer: TransferObserver,
    ) -> StorageResult<TransferJob> {
        let parent = path
            .parent()
            .ok_or_else(|| configuration("请选择本地文件或文件夹"))?;
        let approved = conflicts
            .iter()
            .filter(|conflict| conflict.starts_with(&path))
            .map(|conflict| {
                conflict
                    .strip_prefix(parent)
                    .unwrap()
                    .components()
                    .map(|part| {
                        part.as_os_str()
                            .to_str()
                            .ok_or_else(|| configuration("文件名必须是有效 UTF-8"))
                    })
                    .collect::<StorageResult<Vec<_>>>()
                    .map(|parts| parts.join("/"))
            })
            .collect::<StorageResult<std::collections::HashSet<_>>>()?;
        self.transfer_selected_file_with_options(
            path,
            remote,
            true,
            policy,
            observer,
            Some(approved),
        )
        .await
    }

    async fn transfer_selected_file_with_options(
        &self,
        path: PathBuf,
        remote: StorageLocator,
        upload: bool,
        policy: ConflictPolicy,
        observer: TransferObserver,
        upload_conflicts: Option<std::collections::HashSet<String>>,
    ) -> StorageResult<TransferJob> {
        if !upload && policy == ConflictPolicy::Rename {
            return Err(configuration("下载自动改名请在保存窗口中选择新的文件名"));
        }
        let parent = path
            .parent()
            .ok_or_else(|| configuration("请选择本地文件或文件夹"))?;
        let root = tokio::fs::canonicalize(parent)
            .await
            .map_err(|_| configuration("无法访问所选目录"))?;
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| configuration("文件名必须是有效 UTF-8"))?;
        validate_name(name)?;
        let volume = StorageVolume {
            id: Uuid::new_v4(),
            connection_id: Uuid::new_v4(),
            name: "所选本地项目".into(),
            root: VolumeRoot::Local { root_path: root },
            read_only: upload,
        };
        let local = StorageLocator {
            volume_id: volume.id,
            logical_path: name.into(),
            version_id: None,
        };
        let inner = OpenDalLocalBackend::new(&volume).await?;
        let directory = upload && inner.stat(&local).await?.kind == StorageEntryKind::Directory;
        let backend = Arc::new(SelectedPathBackend {
            inner,
            path: name.into(),
            directory,
        });
        let (source, destination) = if upload {
            let prefix = normalize_path(&remote.logical_path)?;
            (
                local,
                StorageLocator {
                    logical_path: if prefix.is_empty() {
                        name.into()
                    } else {
                        format!("{prefix}/{name}")
                    },
                    ..remote
                },
            )
        } else {
            (remote, local)
        };
        // Persist before starting: even an immediate completion/restart must retain its path.
        self.repository.save_transfer_local_volume(&volume).await?;
        self.temporary_backends
            .lock()
            .await
            .insert(volume.id, backend);
        let result = self
            .start_transfer_with_options(
                TransferKind::Copy,
                source,
                destination,
                policy,
                observer,
                upload_conflicts,
            )
            .await;
        if result.is_err() {
            self.temporary_backends.lock().await.remove(&volume.id);
            self.repository
                .remove_transfer_local_volume(volume.id)
                .await?;
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn selected_folder_authorizes_only_reading_its_tree() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("selected/nested")).unwrap();
        std::fs::write(dir.path().join("selected/nested/file"), b"child").unwrap();
        std::fs::write(dir.path().join("selected-other"), b"private").unwrap();
        let volume = StorageVolume {
            id: Uuid::new_v4(),
            connection_id: Uuid::new_v4(),
            name: "selected".into(),
            root: VolumeRoot::Local {
                root_path: std::fs::canonicalize(dir.path()).unwrap(),
            },
            read_only: true,
        };
        let backend = SelectedPathBackend {
            inner: OpenDalLocalBackend::new(&volume).await.unwrap(),
            path: "selected".into(),
            directory: true,
        };
        let locator = |path: &str| StorageLocator {
            volume_id: volume.id,
            logical_path: path.into(),
            version_id: None,
        };
        assert_eq!(backend.list(&locator("selected")).await.unwrap().len(), 1);
        assert!(backend
            .open_read(&locator("selected/nested/file"))
            .await
            .is_ok());
        for path in ["", "selected-other", "selected/../selected-other"] {
            assert!(backend.stat(&locator(path)).await.is_err());
            assert!(backend.open_read(&locator(path)).await.is_err());
            assert!(backend.list_for_mutation(&locator(path)).await.is_err());
        }
        assert!(backend.stage_write(&locator("selected/new")).await.is_err());
        assert!(backend.create_dir(&locator("selected/new")).await.is_err());
        assert!(backend
            .delete(&locator("selected/nested/file"))
            .await
            .is_err());
        assert!(!backend.capabilities().write);
    }

    #[tokio::test]
    async fn selected_file_never_authorizes_siblings_or_directory_mutations() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("selected"), b"selected").unwrap();
        std::fs::write(dir.path().join("private"), b"private").unwrap();
        let volume = StorageVolume {
            id: Uuid::new_v4(),
            connection_id: Uuid::new_v4(),
            name: "selected".into(),
            root: VolumeRoot::Local {
                root_path: std::fs::canonicalize(dir.path()).unwrap(),
            },
            read_only: false,
        };
        let backend = SelectedPathBackend {
            inner: OpenDalLocalBackend::new(&volume).await.unwrap(),
            path: "selected".into(),
            directory: false,
        };
        let selected = StorageLocator {
            volume_id: volume.id,
            logical_path: "selected".into(),
            version_id: None,
        };
        let sibling = StorageLocator {
            logical_path: "private".into(),
            ..selected.clone()
        };
        assert!(backend.stat(&selected).await.is_ok());
        let entry = backend.stat(&selected).await.unwrap();
        assert_eq!(backend.read_range(&entry, 0..3).await.unwrap(), b"sel");
        let sibling_entry = StorageEntry {
            locator: sibling.clone(),
            ..entry
        };
        assert!(backend.read_range(&sibling_entry, 0..3).await.is_err());
        assert!(backend.stat(&sibling).await.is_err());
        assert!(backend.open_read(&sibling).await.is_err());
        assert!(backend.stage_write(&sibling).await.is_err());
        assert!(backend.list(&selected).await.is_err());
        assert!(backend.delete(&selected).await.is_err());
        assert!(backend.rename(&selected, &sibling).await.is_err());
        assert!(!backend.capabilities().delete);
    }
}

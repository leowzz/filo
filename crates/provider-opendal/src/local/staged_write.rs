use super::{io_error, OpenDalLocalBackend};
use storage_domain::*;
use storage_provider_api::{StagedWrite, StorageReader};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};

struct LocalStagedWrite {
    temporary: tempfile::NamedTempFile,
    writer: tokio::fs::File,
    backend: OpenDalLocalBackend,
    target: StorageLocator,
    expected: Option<StorageEntry>,
}

#[async_trait::async_trait]
impl StagedWrite for LocalStagedWrite {
    async fn write(&mut self, bytes: &[u8]) -> StorageResult<()> {
        self.writer.write_all(bytes).await.map_err(io_error)
    }

    async fn reader(&mut self) -> StorageResult<StorageReader> {
        self.writer.flush().await.map_err(io_error)?;
        self.writer.sync_all().await.map_err(io_error)?;
        let mut reader = self.writer.try_clone().await.map_err(io_error)?;
        reader
            .seek(std::io::SeekFrom::Start(0))
            .await
            .map_err(io_error)?;
        Ok(Box::pin(reader))
    }

    async fn commit(self: Box<Self>) -> StorageResult<()> {
        let logical = self.backend.check_locator(&self.target)?;
        let target = if let Some(expected) = &self.expected {
            let (path, metadata) = self
                .backend
                .checked_path_with_metadata(&logical, false)
                .await?;
            let metadata = metadata.ok_or_else(|| {
                StorageError::new(StorageErrorCode::NotFound, "目录或文件已不存在，请刷新")
            })?;
            let current = self
                .backend
                .entry_from_metadata(&logical, &path, metadata)?;
            if current.kind != StorageEntryKind::File
                || current.size != expected.size
                || current.modified_at != expected.modified_at
            {
                return Err(StorageError::new(
                    StorageErrorCode::Conflict,
                    "目标文件已变化，未覆盖，请重新确认",
                ));
            }
            path
        } else {
            self.backend.require_absent(&logical).await?
        };
        let replace = self.expected.is_some();
        let Self {
            temporary, writer, ..
        } = *self;
        drop(writer);
        tokio::task::spawn_blocking(move || {
            (if replace {
                temporary.persist(target)
            } else {
                temporary.persist_noclobber(target)
            })
            .map(|_| ())
            .map_err(|error| io_error(error.error))
        })
        .await
        .map_err(|_| StorageError::new(StorageErrorCode::Internal, "保存文件任务意外中断"))?
    }
}

impl OpenDalLocalBackend {
    pub(super) async fn prepare_write(
        &self,
        locator: &StorageLocator,
    ) -> StorageResult<Box<dyn StagedWrite>> {
        self.prepare_write_mode(locator, None).await
    }

    pub(super) async fn prepare_write_mode(
        &self,
        locator: &StorageLocator,
        expected: Option<StorageEntry>,
    ) -> StorageResult<Box<dyn StagedWrite>> {
        Ok(Box::new(
            self.prepare_staged_write(locator, expected).await?,
        ))
    }

    pub(super) async fn prepare_copy(
        &self,
        source: &StorageLocator,
        target: &StorageLocator,
    ) -> StorageResult<Box<dyn StagedWrite>> {
        let logical = self.check_locator(source)?;
        let (from, metadata) = self.checked_path_with_metadata(&logical, false).await?;
        let metadata = metadata.ok_or_else(|| {
            StorageError::new(StorageErrorCode::NotFound, "目录或文件已不存在，请刷新")
        })?;
        if self.entry_from_metadata(&logical, &from, metadata)?.kind != StorageEntryKind::File {
            return Err(StorageError::new(
                StorageErrorCode::Unsupported,
                "仅支持复制普通文件",
            ));
        }
        let staged = self.prepare_staged_write(target, None).await?;
        tokio::fs::copy(from, staged.temporary.path())
            .await
            .map_err(io_error)?;
        Ok(Box::new(staged))
    }

    async fn prepare_staged_write(
        &self,
        locator: &StorageLocator,
        expected: Option<StorageEntry>,
    ) -> StorageResult<LocalStagedWrite> {
        let logical = self.check_locator(locator)?;
        self.writable(&logical)?;
        let path = if let Some(entry) = &expected {
            if entry.kind != StorageEntryKind::File {
                return Err(StorageError::new(
                    StorageErrorCode::Conflict,
                    "仅能用文件覆盖同名文件",
                ));
            }
            self.checked_path(&logical, true).await?
        } else {
            self.require_absent(&logical).await?
        };
        let parent = path
            .parent()
            .ok_or_else(|| StorageError::new(StorageErrorCode::InvalidPath, "无效的目标目录"))?
            .to_path_buf();
        let temporary = tokio::task::spawn_blocking(move || {
            tempfile::Builder::new()
                .prefix(".filo-transfer-")
                .tempfile_in(parent)
        })
        .await
        .map_err(|_| StorageError::new(StorageErrorCode::Internal, "无法创建传输任务"))?
        .map_err(io_error)?;
        let writer = tokio::fs::File::from_std(temporary.reopen().map_err(io_error)?);
        Ok(LocalStagedWrite {
            temporary,
            writer,
            expected,
            target: locator.clone(),
            backend: self.clone(),
        })
    }
}

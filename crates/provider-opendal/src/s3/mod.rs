use opendal::{layers::TimeoutLayer, services::S3, ErrorKind, Metadata, Operator};
use std::sync::Arc;
use storage_domain::*;
use storage_provider_api::{StagedWrite, StorageBackend, StorageReader, TransferLimits};
use uuid::Uuid;

mod checksum;
mod io;
mod listing;
use io::{publish, publish_multipart, reader};

// Alibaba OSS caps single-part CopyObject at 1 GiB (AWS S3 allows 5 GiB).
// Using 1 GiB keeps server-side renames and commits working across OSS and S3.
pub(super) const SINGLE_PART_COPY_LIMIT: u64 = 1024 * 1024 * 1024;

fn use_single_part_copy(size: u64) -> bool {
    size <= SINGLE_PART_COPY_LIMIT
}

fn is_entity_too_large<E: aws_sdk_s3::error::ProvideErrorMetadata>(
    err: &aws_sdk_s3::error::SdkError<E>,
) -> bool {
    matches!(
        err.as_service_error().and_then(|e| e.code()),
        Some("EntityTooLarge")
    )
}

#[cfg(test)]
mod tests;

#[derive(Clone)]
pub struct OpenDalS3Backend {
    volume_id: Uuid,
    read_only: bool,
    operator: Operator,
    pub(crate) s3_client: aws_sdk_s3::Client,
    bucket: String,
    namespace: String,
    prefix: String,
    limits: Arc<TransferLimits>,
}

fn error(error: opendal::Error) -> StorageError {
    // OpenDAL errors can contain signed URLs and request details. Never forward them.
    let (code, message) = match error.kind() {
        ErrorKind::NotFound => (StorageErrorCode::NotFound, "S3 对象或 Bucket 不存在"),
        ErrorKind::PermissionDenied => (
            StorageErrorCode::AccessDenied,
            "S3 拒绝访问，请检查凭据及 Bucket/Prefix 权限",
        ),
        ErrorKind::AlreadyExists | ErrorKind::ConditionNotMatch => (
            StorageErrorCode::Conflict,
            "同名对象已存在或源对象已变化，操作已停止",
        ),
        ErrorKind::Unsupported => (
            StorageErrorCode::Unsupported,
            "此 S3 服务不支持所需操作或安全写入条件",
        ),
        ErrorKind::ConfigInvalid => (StorageErrorCode::InvalidConfiguration, "S3 连接配置无效"),
        _ => (
            StorageErrorCode::Network,
            "S3 请求失败，请检查服务地址、网络或超时后重试",
        ),
    };
    let mut result = StorageError::new(code, message);
    result.retryable = error.is_temporary();
    result
}
fn invalid(message: &str) -> StorageError {
    StorageError::new(StorageErrorCode::InvalidConfiguration, message)
}

fn transport_config(config: &S3ConnectionConfig) -> S3ConnectionConfig {
    let mut transport = config.clone();
    if config.provider != Some(S3Provider::Oss) {
        return transport;
    }
    let Some(endpoint) = config.endpoint.as_deref() else {
        return transport;
    };
    let Ok(mut url) = url::Url::parse(endpoint) else {
        return transport;
    };
    // The UI stores OSS endpoints; both S3 clients require OSS's compatibility host.
    // Only translate known regional hosts, preserving custom domains and legacy URLs.
    for internal in [false, true] {
        let host = format!(
            "oss-{}{}.aliyuncs.com",
            config.region.trim(),
            if internal { "-internal" } else { "" }
        );
        if url.host_str() == Some(host.as_str()) {
            if url.set_host(Some(&format!("s3.{host}"))).is_ok() {
                transport.endpoint = Some(url.to_string());
            }
            break;
        }
    }
    transport
}

pub(crate) fn validate_and_build_client(
    volume: &StorageVolume,
    config: &S3ConnectionConfig,
    credentials: &S3Credentials,
) -> StorageResult<(S3ConnectionConfig, String, String, aws_sdk_s3::Client)> {
    let config = transport_config(config);
    let VolumeRoot::S3 { bucket, prefix } = &volume.root else {
        return Err(invalid("需要 S3 存储空间"));
    };
    if bucket.is_empty()
        || bucket.contains(['/', '\\', ':'])
        || bucket.chars().any(char::is_whitespace)
        || config.region.trim().is_empty()
        || credentials.access_key_id.is_empty()
        || credentials.secret_access_key.is_empty()
    {
        return Err(invalid("请填写有效的 Bucket、Region 和访问凭据"));
    }
    let prefix = normalize_path(prefix)?;
    if let Some(endpoint) = config.endpoint.as_deref().filter(|v| !v.is_empty()) {
        let url = url::Url::parse(endpoint)
            .map_err(|_| invalid("Endpoint 必须是完整的 HTTP(S) 地址"))?;
        if !matches!(url.scheme(), "http" | "https")
            || url.host_str().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || url.path() != "/"
        {
            return Err(invalid(
                "Endpoint 仅包含协议、主机及端口，不包含凭据、路径或查询参数",
            ));
        }
    }
    let client = listing::client(&config, credentials);
    Ok((config, bucket.clone(), prefix, client))
}

fn normalize_etag(etag: &str) -> String {
    etag.trim().trim_matches('"').to_ascii_lowercase()
}

fn is_single_part_md5_etag(etag: &str) -> bool {
    etag.len() == 32 && etag.bytes().all(|b| b.is_ascii_hexdigit())
}

impl OpenDalS3Backend {
    pub fn with_transfer_limits(mut self, limits: Arc<TransferLimits>) -> Self {
        self.limits = limits;
        self
    }
    pub fn new(
        volume: &StorageVolume,
        config: &S3ConnectionConfig,
        credentials: &S3Credentials,
    ) -> StorageResult<Self> {
        let (config, bucket, prefix, s3_client) =
            validate_and_build_client(volume, config, credentials)?;
        let mut builder = S3::default()
            .bucket(&bucket)
            .root(&prefix)
            .region(&config.region)
            .access_key_id(&credentials.access_key_id)
            .secret_access_key(&credentials.secret_access_key)
            .disable_config_load()
            .disable_ec2_metadata();
        if let Some(endpoint) = config.endpoint.as_deref().filter(|v| !v.is_empty()) {
            builder = builder.endpoint(endpoint);
        }
        if !config.force_path_style {
            builder = builder.enable_virtual_host_style();
        }
        if let Some(token) = &credentials.session_token {
            builder = builder.session_token(token);
        }
        let operator = Operator::new(builder)
            .map_err(error)?
            .layer(
                TimeoutLayer::new()
                    .with_timeout(std::time::Duration::from_secs(30))
                    .with_io_timeout(std::time::Duration::from_secs(60)),
            )
            .finish();
        Ok(Self {
            limits: Arc::new(TransferLimits::default()),
            namespace: format!(
                "s3:{}:{}",
                config
                    .endpoint
                    .as_deref()
                    .unwrap_or("https://s3.amazonaws.com")
                    .trim_end_matches('/')
                    .to_lowercase(),
                bucket
            ),
            prefix,
            volume_id: volume.id,
            read_only: volume.read_only,
            operator,
            s3_client,
            bucket,
        })
    }

    fn full_key(&self, logical: &str) -> String {
        if self.prefix.is_empty() {
            logical.to_owned()
        } else if logical.is_empty() {
            self.prefix.clone()
        } else {
            format!("{}/{logical}", self.prefix)
        }
    }

    fn encode_copy_source(&self, key: &str) -> String {
        let encoded = key
            .split('/')
            .map(|segment| {
                url::form_urlencoded::byte_serialize(segment.as_bytes())
                    .collect::<String>()
                    .replace('+', "%20")
            })
            .collect::<Vec<_>>()
            .join("/");
        format!("{}/{encoded}", self.bucket)
    }

    fn path(&self, locator: &StorageLocator, write: bool) -> StorageResult<String> {
        if locator.volume_id != self.volume_id || locator.version_id.is_some() {
            return Err(StorageError::new(
                StorageErrorCode::InvalidPath,
                "无效的存储位置或不支持的对象版本",
            ));
        }
        let path = normalize_path(&locator.logical_path)?;
        if write && (self.read_only || path.is_empty()) {
            return Err(StorageError::new(
                StorageErrorCode::AccessDenied,
                "只读位置或存储根目录不能修改",
            ));
        }
        Ok(path)
    }

    fn entry(&self, path: &str, metadata: &Metadata) -> StorageEntry {
        let path = path.trim_end_matches('/');
        let directory = metadata.is_dir();
        StorageEntry {
            locator: StorageLocator {
                volume_id: self.volume_id,
                logical_path: path.into(),
                version_id: None,
            },
            name: path.rsplit('/').next().unwrap_or_default().into(),
            kind: if directory {
                StorageEntryKind::VirtualPrefix
            } else {
                StorageEntryKind::File
            },
            size: (!directory).then(|| metadata.content_length()),
            modified_at: metadata.last_modified().map(|v| v.to_string()),
            etag: metadata.etag().map(str::to_owned),
            content_type: metadata.content_type().map(str::to_owned),
            metadata: serde_json::json!({}),
        }
    }

    async fn absent(&self, path: &str) -> StorageResult<()> {
        if self.operator.exists(path).await.map_err(error)?
            || self
                .operator
                .exists(&format!("{path}/"))
                .await
                .map_err(error)?
        {
            return Err(StorageError::new(
                StorageErrorCode::AlreadyExists,
                "同名项目已存在",
            ));
        }
        Ok(())
    }
}

#[async_trait::async_trait]
impl StorageBackend for OpenDalS3Backend {
    fn is_remote(&self) -> bool {
        true
    }
    fn volume_id(&self) -> Uuid {
        self.volume_id
    }
    fn capabilities(&self) -> StorageCapabilities {
        StorageCapabilities::s3(self.read_only)
    }
    fn storage_path(&self, locator: &StorageLocator) -> Option<(String, String)> {
        Some((
            self.namespace.clone(),
            format!("{}/{}", self.prefix, locator.logical_path)
                .trim_start_matches('/')
                .into(),
        ))
    }
    async fn open_listing(
        &self,
        parent: &StorageLocator,
    ) -> StorageResult<Box<dyn storage_provider_api::DirectoryReader>> {
        self.directory_reader(parent).await
    }
    async fn list(&self, parent: &StorageLocator) -> StorageResult<Vec<StorageEntry>> {
        self.list_checked(parent, false).await
    }
    async fn list_for_mutation(&self, parent: &StorageLocator) -> StorageResult<Vec<StorageEntry>> {
        self.list_checked(parent, true).await
    }
    async fn stat(&self, locator: &StorageLocator) -> StorageResult<StorageEntry> {
        let path = self.path(locator, false)?;
        match self.operator.stat(&path).await {
            Ok(meta) => {
                if meta.is_file()
                    && self
                        .operator
                        .exists(&format!("{path}/"))
                        .await
                        .map_err(error)?
                {
                    return Err(StorageError::new(
                        StorageErrorCode::Unsupported,
                        "此名称同时对应文件与 Prefix，请先在 S3 控制台整理",
                    ));
                }
                Ok(self.entry(&path, &meta))
            }
            Err(e) if e.kind() == ErrorKind::NotFound && !path.is_empty() => {
                let meta = self
                    .operator
                    .stat(&format!("{path}/"))
                    .await
                    .map_err(error)?;
                Ok(self.entry(&path, &meta))
            }
            Err(e) => Err(error(e)),
        }
    }
    async fn create_dir(&self, locator: &StorageLocator) -> StorageResult<()> {
        let path = self.path(locator, true)?;
        self.absent(&path).await?;
        self.operator
            .create_dir(&format!("{path}/"))
            .await
            .map_err(error)
    }
    async fn delete(&self, locator: &StorageLocator) -> StorageResult<()> {
        let path = self.path(locator, true)?;
        let entry = self.stat(locator).await?;
        if entry.kind == StorageEntryKind::VirtualPrefix {
            if !self.list_for_mutation(locator).await?.is_empty() {
                return Err(StorageError::new(
                    StorageErrorCode::Unsupported,
                    "文件夹仍有内容，未删除该文件夹",
                ));
            }
            self.operator
                .delete(&format!("{path}/"))
                .await
                .map_err(error)
        } else {
            self.operator.delete(&path).await.map_err(error)
        }
    }
    async fn rename(&self, source: &StorageLocator, target: &StorageLocator) -> StorageResult<()> {
        let from = self.path(source, true)?;
        let to = self.path(target, true)?;
        if from == to {
            return Err(StorageError::new(
                StorageErrorCode::Conflict,
                "源对象和目标对象相同",
            ));
        }
        let before = self.stat(source).await?;
        if before.kind != StorageEntryKind::File {
            return Err(StorageError::new(
                StorageErrorCode::Unsupported,
                "暂不支持 Prefix 重命名",
            ));
        }
        self.absent(&to).await?;
        let size = before.size.unwrap_or(0);
        let from_key = self.full_key(&from);
        let to_key = self.full_key(&to);

        let (copy_etag, used_single_part_copy) = if use_single_part_copy(size) {
            let mut request = self
                .s3_client
                .copy_object()
                .bucket(&self.bucket)
                .key(&to_key)
                .copy_source(self.encode_copy_source(&from_key));
            if let Some(etag) = before.etag.as_deref() {
                request = request.copy_source_if_match(etag);
            }
            match request.send().await {
                Ok(output) => (
                    output
                        .copy_object_result()
                        .and_then(|result| result.e_tag())
                        .map(normalize_etag),
                    true,
                ),
                Err(err) if is_entity_too_large(&err) => {
                    publish_multipart(&self.operator, &from, &to, &self.limits).await?;
                    (None, false)
                }
                Err(err) => return Err(crate::s3_admin::failure(err)),
            }
        } else {
            publish(&self.operator, &from, &to, size, &self.limits).await?;
            (None, false)
        };

        // Verify the copied object via HEAD metadata (content length + ETag)
        // instead of downloading the payload twice.
        let head = self
            .s3_client
            .head_object()
            .bucket(&self.bucket)
            .key(&to_key)
            .send()
            .await
            .map_err(crate::s3_admin::failure)?;
        let head_size = head
            .content_length()
            .and_then(|length| u64::try_from(length).ok());
        let head_etag = head.e_tag().map(normalize_etag);
        let before_etag = before.etag.as_deref().map(normalize_etag);
        let kms_encrypted = matches!(
            head.server_side_encryption(),
            Some(
                aws_sdk_s3::types::ServerSideEncryption::AwsKms
                    | aws_sdk_s3::types::ServerSideEncryption::AwsKmsDsse
            )
        ) || head.ssekms_key_id().is_some();

        let size_matches = head_size == Some(size);
        let copy_etag_matches = match (&copy_etag, &head_etag) {
            (Some(copied), Some(actual)) => copied == actual,
            _ => true,
        };
        let etag_matches = match (&before_etag, &head_etag) {
            (Some(src), Some(dst))
                if !kms_encrypted && used_single_part_copy && is_single_part_md5_etag(src) =>
            {
                src == dst
            }
            _ => before_etag.is_none() || head_etag.is_some(),
        };

        if !size_matches
            || !copy_etag_matches
            || !etag_matches
            || self.stat(source).await?.etag != before.etag
        {
            return Err(StorageError::new(
                StorageErrorCode::Conflict,
                "目标已保存，但校验不一致或源对象已变化，源对象已保留",
            ));
        }
        self.operator.delete(&from).await.map_err(|e| {
            let mut e = error(e);
            e.message = format!("目标已保存，源对象未能删除：{}", e.message);
            e
        })
    }
    async fn open_read(&self, locator: &StorageLocator) -> StorageResult<StorageReader> {
        reader(&self.operator, &self.path(locator, false)?, &self.limits).await
    }
    async fn read_range(
        &self,
        entry: &StorageEntry,
        range: std::ops::Range<u64>,
    ) -> StorageResult<Vec<u8>> {
        use tokio::io::AsyncReadExt;
        use tokio_util::compat::FuturesAsyncReadCompatExt;
        let length = storage_provider_api::read_range_length(entry, &range)?;
        let path = self.path(&entry.locator, false)?;
        let mut read = self.operator.reader_with(&path);
        if let Some(etag) = entry.etag.as_deref() {
            read = read.if_match(etag);
        }
        let reader = read
            .await
            .map_err(error)?
            .into_futures_async_read(range)
            .await
            .map_err(error)?
            .compat();
        let mut bytes = Vec::new();
        self.limits
            .download
            .reader(Box::pin(reader))
            .take(length)
            .read_to_end(&mut bytes)
            .await
            .map_err(|_| StorageError::new(StorageErrorCode::Network, "无法读取 S3 预览内容"))?;
        Ok(bytes)
    }
    async fn stage_replace(&self, expected: &StorageEntry) -> StorageResult<Box<dyn StagedWrite>> {
        self.prepare_write_mode(&expected.locator, Some(expected))
            .await
    }
    async fn stage_write(&self, locator: &StorageLocator) -> StorageResult<Box<dyn StagedWrite>> {
        OpenDalS3Backend::prepare_write(self, locator).await
    }

    async fn stage_copy(
        &self,
        source: &StorageLocator,
        target: &StorageLocator,
    ) -> StorageResult<Option<Box<dyn StagedWrite>>> {
        self.prepare_copy(source, target).await
    }
}

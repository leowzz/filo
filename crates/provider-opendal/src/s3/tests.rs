use super::*;

#[tokio::test]
async fn range_read_sends_only_requested_bytes_and_expected_etag() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut request = Vec::new();
        let mut buffer = [0; 4096];
        while !request.windows(4).any(|bytes| bytes == b"\r\n\r\n") {
            let n = socket.read(&mut buffer).await.unwrap();
            assert!(n > 0);
            request.extend_from_slice(&buffer[..n]);
        }
        let request = String::from_utf8(request).unwrap().to_lowercase();
        assert!(request.starts_with("get /bucket/photo.nef "));
        assert!(request.lines().any(|line| line == "range: bytes=1000-1004"));
        assert!(request
            .lines()
            .any(|line| line == "if-match: \"revision-1\""));
        socket.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Length: 5\r\nContent-Range: bytes 1000-1004/67108864\r\nETag: \"revision-1\"\r\nConnection: close\r\n\r\nhello").await.unwrap();
    });
    let volume = StorageVolume {
        id: Uuid::new_v4(),
        connection_id: Uuid::new_v4(),
        name: "fixture".into(),
        root: VolumeRoot::S3 {
            bucket: "bucket".into(),
            prefix: String::new(),
        },
        read_only: true,
    };
    let backend = OpenDalS3Backend::new(
        &volume,
        &S3ConnectionConfig {
            provider: None,
            endpoint: Some(endpoint),
            region: "us-east-1".into(),
            force_path_style: true,
        },
        &S3Credentials {
            access_key_id: "fixture".into(),
            secret_access_key: "fixture".into(),
            session_token: None,
        },
    )
    .unwrap();
    let entry = StorageEntry {
        locator: StorageLocator {
            volume_id: volume.id,
            logical_path: "photo.nef".into(),
            version_id: None,
        },
        name: "photo.nef".into(),
        kind: StorageEntryKind::File,
        size: Some(64 * 1024 * 1024),
        etag: Some("\"revision-1\"".into()),
        modified_at: None,
        content_type: None,
        metadata: Default::default(),
    };
    assert_eq!(
        tokio::time::timeout(
            std::time::Duration::from_secs(5),
            backend.read_range(&entry, 1000..1005)
        )
        .await
        .unwrap()
        .unwrap(),
        b"hello"
    );
    server.await.unwrap();
}

#[test]
fn oss_native_endpoints_use_s3_transport_without_changing_saved_config() {
    let mut config = S3ConnectionConfig {
        provider: Some(S3Provider::Oss),
        endpoint: None,
        region: "us-southeast-1".into(),
        force_path_style: false,
    };
    for (endpoint, expected) in [
        (
            "https://oss-us-southeast-1.aliyuncs.com",
            "https://s3.oss-us-southeast-1.aliyuncs.com/",
        ),
        (
            "https://oss-us-southeast-1-internal.aliyuncs.com",
            "https://s3.oss-us-southeast-1-internal.aliyuncs.com/",
        ),
        (
            "https://s3.oss-us-southeast-1.aliyuncs.com",
            "https://s3.oss-us-southeast-1.aliyuncs.com",
        ),
        ("https://storage.example.com", "https://storage.example.com"),
        (
            "https://oss-us-southeast-1.aliyuncs.com.example.com",
            "https://oss-us-southeast-1.aliyuncs.com.example.com",
        ),
    ] {
        config.endpoint = Some(endpoint.into());
        let transport = transport_config(&config);
        assert_eq!(transport.endpoint.as_deref(), Some(expected));
        assert_eq!(config.endpoint.as_deref(), Some(endpoint));
        assert_eq!(transport.region, config.region);
        assert_eq!(transport.force_path_style, config.force_path_style);
    }
    config.endpoint = Some("https://oss-us-southeast-1.aliyuncs.com".into());
    config.provider = Some(S3Provider::Generic);
    assert_eq!(transport_config(&config).endpoint, config.endpoint);
}

#[test]
fn rejects_credential_urls_and_preserves_volume_boundaries() {
    let volume = StorageVolume {
        id: Uuid::new_v4(),
        connection_id: Uuid::new_v4(),
        name: "test".into(),
        root: VolumeRoot::S3 {
            bucket: "bucket".into(),
            prefix: "allowed".into(),
        },
        read_only: true,
    };
    let credentials = S3Credentials {
        access_key_id: "access".into(),
        secret_access_key: "secret".into(),
        session_token: None,
    };
    let mut config = S3ConnectionConfig {
        provider: None,
        endpoint: Some("http://127.0.0.1:9000".into()),
        region: "us-east-1".into(),
        force_path_style: true,
    };
    let backend = OpenDalS3Backend::new(&volume, &config, &credentials).unwrap();
    let locator = StorageLocator {
        volume_id: volume.id,
        logical_path: "folder/file".into(),
        version_id: None,
    };
    assert_eq!(backend.path(&locator, false).unwrap(), "folder/file");
    assert!(backend.path(&locator, true).is_err());
    assert!(backend
        .path(
            &StorageLocator {
                volume_id: Uuid::new_v4(),
                ..locator.clone()
            },
            false
        )
        .is_err());
    assert!(backend
        .path(
            &StorageLocator {
                logical_path: "../escape".into(),
                ..locator.clone()
            },
            false
        )
        .is_err());
    assert!(backend
        .path(
            &StorageLocator {
                version_id: Some("version".into()),
                ..locator
            },
            false
        )
        .is_err());
    for endpoint in [
        "file:///tmp",
        "https://user:secret@example.com",
        "https://example.com/bucket",
        "https://example.com/?key=secret",
    ] {
        config.endpoint = Some(endpoint.into());
        assert!(OpenDalS3Backend::new(&volume, &config, &credentials).is_err());
    }
    assert!(
        !backend.capabilities().write
            && !backend.capabilities().trash
            && !backend.capabilities().native_open
    );
}

// A local S3 protocol fixture counts full object reads and can corrupt the
// published object. No real bucket or credentials are used.
struct TestS3 {
    endpoint: String,
    reads: std::sync::Arc<std::sync::Mutex<Vec<String>>>,
    copy_if_matches: std::sync::Arc<std::sync::Mutex<Vec<String>>>,
    upload_part_copies: std::sync::Arc<std::sync::Mutex<Vec<usize>>>,
    reject_single_part_copy: std::sync::Arc<std::sync::atomic::AtomicBool>,
    stopped: std::sync::Arc<std::sync::atomic::AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
}
impl TestS3 {
    fn new(corrupt: bool, corrupt_upload: bool) -> Self {
        use md5::{Digest, Md5};
        use std::io::{BufRead, Read, Write};
        use std::sync::{atomic::Ordering, Arc, Mutex};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        listener.set_nonblocking(true).unwrap();
        let reads = Arc::new(Mutex::new(Vec::new()));
        let requests = reads.clone();
        let copy_if_matches = Arc::new(Mutex::new(Vec::new()));
        let recorded_if_matches = copy_if_matches.clone();
        let upload_part_copies = Arc::new(Mutex::new(Vec::new()));
        let recorded_part_copies = upload_part_copies.clone();
        let reject_single_part_copy = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let reject_single = reject_single_part_copy.clone();
        let stopped = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop = stopped.clone();
        let thread = std::thread::spawn(move || {
            let mut objects = std::collections::HashMap::<String, Vec<u8>>::new();
            let mut etags = std::collections::HashMap::<String, String>::new();
            let mut upload_parts = std::collections::BTreeMap::<usize, Vec<u8>>::new();
            while !stop.load(Ordering::Relaxed) {
                let (mut stream, _) = match listener.accept() {
                    Ok(connection) => connection,
                    Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(std::time::Duration::from_millis(1));
                        continue;
                    }
                    Err(error) => panic!("{error}"),
                };
                stream.set_nonblocking(false).unwrap();
                stream
                    .set_read_timeout(Some(std::time::Duration::from_secs(3)))
                    .unwrap();
                let mut input = std::io::BufReader::new(&mut stream);
                let mut first = String::new();
                input.read_line(&mut first).unwrap();
                let parts: Vec<_> = first.split_whitespace().collect();
                if parts.len() < 2 {
                    continue;
                }
                let (method, uri) = (parts[0], parts[1]);
                let (path, query) = uri.split_once('?').unwrap_or((uri, ""));
                let params: std::collections::HashMap<_, _> =
                    url::form_urlencoded::parse(query.as_bytes())
                        .into_owned()
                        .collect();
                let mut headers = std::collections::HashMap::new();
                loop {
                    let mut line = String::new();
                    input.read_line(&mut line).unwrap();
                    if line == "\r\n" || line.is_empty() {
                        break;
                    }
                    if let Some((key, value)) = line.split_once(':') {
                        headers.insert(key.to_lowercase(), value.trim().to_owned());
                    }
                }
                let length = headers
                    .get("content-length")
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0);
                let mut body = vec![0; length];
                input.read_exact(&mut body).unwrap();
                drop(input);
                let mut status = "200 OK";
                let mut response_etag = None;
                let result = match method {
                    "POST" if params.contains_key("uploads") => {
                        upload_parts.clear();
                        b"<InitiateMultipartUploadResult><UploadId>test-upload</UploadId></InitiateMultipartUploadResult>".to_vec()
                    }
                    "POST" if params.contains_key("uploadId") => {
                        let mut combined = Md5::new();
                        let mut bytes = Vec::new();
                        for part in upload_parts.values() {
                            combined.update(Md5::digest(part));
                            bytes.extend_from_slice(part);
                        }
                        let etag = format!("{:x}-{}", combined.finalize(), upload_parts.len());
                        objects.insert(path.into(), bytes);
                        etags.insert(path.into(), etag.clone());
                        format!("<CompleteMultipartUploadResult><ETag>\"{etag}\"</ETag></CompleteMultipartUploadResult>").into_bytes()
                    }
                    "PUT" if params.contains_key("partNumber") => {
                        let part_num: usize = params["partNumber"].parse().unwrap();
                        if let Some(source) = headers.get("x-amz-copy-source") {
                            let source = format!("/{}", source.trim_start_matches('/'));
                            let src_bytes = &objects[&source];
                            let slice = if let Some(range) = headers.get("x-amz-copy-source-range")
                            {
                                let bounds = range.strip_prefix("bytes=").unwrap();
                                let (start, end) = bounds.split_once('-').unwrap();
                                let start: usize = start.parse().unwrap();
                                let end: usize = end.parse().unwrap();
                                src_bytes[start..=end].to_vec()
                            } else {
                                src_bytes.clone()
                            };
                            let etag = format!("{:x}", Md5::digest(&slice));
                            upload_parts.insert(part_num, slice);
                            recorded_part_copies.lock().unwrap().push(part_num);
                            response_etag = Some(etag.clone());
                            format!("<CopyPartResult><ETag>\"{etag}\"</ETag></CopyPartResult>")
                                .into_bytes()
                        } else {
                            let etag = format!("{:x}", Md5::digest(&body));
                            upload_parts.insert(part_num, body);
                            response_etag = Some(etag);
                            Vec::new()
                        }
                    }
                    "PUT" => {
                        if let Some(source) = headers.get("x-amz-copy-source") {
                            if reject_single.load(Ordering::Relaxed) {
                                status = "400 Bad Request";
                                b"<Error><Code>EntityTooLarge</Code><Message>Your proposed copy exceeds the maximum allowed size</Message></Error>".to_vec()
                            } else {
                                let source = format!("/{}", source.trim_start_matches('/'));
                                if let Some(if_match) = headers.get("x-amz-copy-source-if-match") {
                                    recorded_if_matches.lock().unwrap().push(if_match.clone());
                                    let expected = etags
                                        .get(&source)
                                        .map(|e| format!("\"{e}\""))
                                        .unwrap_or_default();
                                    if if_match != &expected {
                                        status = "412 Precondition Failed";
                                        b"<Error><Code>PreconditionFailed</Code></Error>".to_vec()
                                    } else {
                                        let mut bytes = objects[&source].clone();
                                        if corrupt && !bytes.is_empty() {
                                            bytes[0] ^= 1;
                                        }
                                        let etag = format!("{:x}", Md5::digest(&bytes));
                                        etags.insert(path.into(), etag.clone());
                                        objects.insert(path.into(), bytes);
                                        format!("<CopyObjectResult><ETag>\"{etag}\"</ETag><LastModified>2026-09-16T00:00:00Z</LastModified></CopyObjectResult>").into_bytes()
                                    }
                                } else {
                                    let mut bytes = objects[&source].clone();
                                    if corrupt && !bytes.is_empty() {
                                        bytes[0] ^= 1;
                                    }
                                    let etag = format!("{:x}", Md5::digest(&bytes));
                                    etags.insert(path.into(), etag.clone());
                                    objects.insert(path.into(), bytes);
                                    format!("<CopyObjectResult><ETag>\"{etag}\"</ETag><LastModified>2026-09-16T00:00:00Z</LastModified></CopyObjectResult>").into_bytes()
                                }
                            }
                        } else {
                            if corrupt_upload
                                && path.contains(".filo-transfer-")
                                && !body.is_empty()
                            {
                                body[0] ^= 1;
                            }
                            etags.insert(path.into(), format!("{:x}", Md5::digest(&body)));
                            objects.insert(path.into(), body);
                            Vec::new()
                        }
                    }
                    "HEAD" | "GET" => match objects.get(path) {
                        Some(bytes) => {
                            if method == "GET" {
                                requests.lock().unwrap().push(path.into());
                            }
                            bytes.clone()
                        }
                        None => {
                            status = "404 Not Found";
                            Vec::new()
                        }
                    },
                    "DELETE" => {
                        status = "204 No Content";
                        objects.remove(path);
                        etags.remove(path);
                        Vec::new()
                    }
                    _ => panic!("unexpected S3 method {method}"),
                };
                let etag = response_etag
                    .or_else(|| etags.get(path).cloned())
                    .unwrap_or_default();
                write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nETag: \"{etag}\"\r\nConnection: close\r\n\r\n", result.len()).unwrap();
                if method != "HEAD" {
                    stream.write_all(&result).unwrap();
                }
            }
        });
        Self {
            endpoint,
            reads,
            copy_if_matches,
            upload_part_copies,
            reject_single_part_copy,
            stopped,
            thread: Some(thread),
        }
    }
}
impl Drop for TestS3 {
    fn drop(&mut self) {
        self.stopped
            .store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = self.thread.take().unwrap().join();
    }
}

#[tokio::test]
async fn s3_commit_verifies_provider_hash_without_download_and_rejects_corruption() {
    for (corrupt, overwrite, large) in [
        (false, false, false),
        (true, false, false),
        (false, true, false),
        (false, false, true),
    ] {
        let server = TestS3::new(corrupt, overwrite);
        let volume = StorageVolume {
            id: Uuid::new_v4(),
            connection_id: Uuid::new_v4(),
            name: "fixture".into(),
            root: VolumeRoot::S3 {
                bucket: "bucket".into(),
                prefix: String::new(),
            },
            read_only: false,
        };
        let backend = OpenDalS3Backend::new(
            &volume,
            &S3ConnectionConfig {
                provider: None,
                endpoint: Some(server.endpoint.clone()),
                region: "us-east-1".into(),
                force_path_style: true,
            },
            &S3Credentials {
                access_key_id: "test".into(),
                secret_access_key: "test".into(),
                session_token: None,
            },
        )
        .unwrap();
        let locator = StorageLocator {
            volume_id: volume.id,
            logical_path: "target.bin".into(),
            version_id: None,
        };
        let mut writer = if overwrite {
            backend
                .operator
                .write("target.bin", "original")
                .await
                .unwrap();
            let expected = backend.stat(&locator).await.unwrap();
            backend.stage_replace(&expected).await.unwrap()
        } else {
            backend.stage_write(&locator).await.unwrap()
        };
        assert!(writer.verifies_on_commit());
        if large {
            let bytes = vec![42; 9 * 1024 * 1024 + 17];
            for chunk in bytes.chunks(256 * 1024) {
                writer.write(chunk).await.unwrap();
            }
        } else {
            writer.write(b"first chunk").await.unwrap();
            writer.write(b" and second chunk").await.unwrap();
        }
        let result = writer.commit().await;
        if corrupt || overwrite {
            assert_eq!(result.unwrap_err().code, StorageErrorCode::Io);
        } else {
            result.unwrap();
        }
        assert!(
            server.reads.lock().unwrap().is_empty(),
            "verification must use HEAD, never GET"
        );
        if overwrite {
            assert_eq!(
                backend.operator.read("target.bin").await.unwrap().to_vec(),
                b"original"
            );
        }
    }
}

#[tokio::test]
async fn s3_rename_uses_server_side_copy_without_downloading_object() {
    for corrupt in [false, true] {
        let server = TestS3::new(corrupt, false);
        let volume = StorageVolume {
            id: Uuid::new_v4(),
            connection_id: Uuid::new_v4(),
            name: "fixture".into(),
            root: VolumeRoot::S3 {
                bucket: "bucket".into(),
                prefix: "photos".into(),
            },
            read_only: false,
        };
        let backend = OpenDalS3Backend::new(
            &volume,
            &S3ConnectionConfig {
                provider: None,
                endpoint: Some(server.endpoint.clone()),
                region: "us-east-1".into(),
                force_path_style: true,
            },
            &S3Credentials {
                access_key_id: "test".into(),
                secret_access_key: "test".into(),
                session_token: None,
            },
        )
        .unwrap();
        let source = StorageLocator {
            volume_id: volume.id,
            logical_path: "album/old name.bin".into(),
            version_id: None,
        };
        let target = StorageLocator {
            volume_id: volume.id,
            logical_path: "album/new name.bin".into(),
            version_id: None,
        };
        backend
            .operator
            .write("album/old name.bin", "payload-for-server-side-rename")
            .await
            .unwrap();
        let before = backend.stat(&source).await.unwrap();

        let result = backend.rename(&source, &target).await;
        assert!(
            server.reads.lock().unwrap().is_empty(),
            "rename must use CopyObject + HEAD, never GET"
        );
        assert_eq!(
            server.copy_if_matches.lock().unwrap().as_slice(),
            &[before.etag.unwrap()]
        );
        if corrupt {
            assert_eq!(result.unwrap_err().code, StorageErrorCode::Conflict);
            assert!(backend.operator.exists("album/old name.bin").await.unwrap());
        } else {
            result.unwrap();
            assert!(!backend.operator.exists("album/old name.bin").await.unwrap());
            assert_eq!(
                backend
                    .operator
                    .read("album/new name.bin")
                    .await
                    .unwrap()
                    .to_vec(),
                b"payload-for-server-side-rename"
            );
        }
    }
}

#[tokio::test]
async fn s3_rename_handles_multipart_source_etag_without_download() {
    let server = TestS3::new(false, false);
    let volume = StorageVolume {
        id: Uuid::new_v4(),
        connection_id: Uuid::new_v4(),
        name: "fixture".into(),
        root: VolumeRoot::S3 {
            bucket: "bucket".into(),
            prefix: String::new(),
        },
        read_only: false,
    };
    let backend = OpenDalS3Backend::new(
        &volume,
        &S3ConnectionConfig {
            provider: None,
            endpoint: Some(server.endpoint.clone()),
            region: "us-east-1".into(),
            force_path_style: true,
        },
        &S3Credentials {
            access_key_id: "test".into(),
            secret_access_key: "test".into(),
            session_token: None,
        },
    )
    .unwrap();
    let source = StorageLocator {
        volume_id: volume.id,
        logical_path: "multi.bin".into(),
        version_id: None,
    };
    let target = StorageLocator {
        volume_id: volume.id,
        logical_path: "multi-renamed.bin".into(),
        version_id: None,
    };
    // Upload > 8 MiB via staged write so the source object gets a multipart ETag (`<md5>-2`).
    let mut writer = backend.stage_write(&source).await.unwrap();
    let payload = vec![7u8; 9 * 1024 * 1024 + 5];
    for chunk in payload.chunks(256 * 1024) {
        writer.write(chunk).await.unwrap();
    }
    writer.commit().await.unwrap();

    // Simulate Alibaba OSS rejecting single-part CopyObject with EntityTooLarge.
    server
        .reject_single_part_copy
        .store(true, std::sync::atomic::Ordering::Relaxed);
    backend.rename(&source, &target).await.unwrap();
    assert!(
        server.reads.lock().unwrap().is_empty(),
        "multipart rename must never GET object bytes"
    );
    assert!(!backend.operator.exists("multi.bin").await.unwrap());
    let renamed = backend.stat(&target).await.unwrap();
    assert_eq!(renamed.size, Some(payload.len() as u64));
}

#[test]
fn single_part_copy_threshold_respects_oss_1gib_limit() {
    assert_eq!(SINGLE_PART_COPY_LIMIT, 1024 * 1024 * 1024);
    assert!(use_single_part_copy(SINGLE_PART_COPY_LIMIT));
    assert!(!use_single_part_copy(SINGLE_PART_COPY_LIMIT + 1));
}

#[tokio::test]
async fn s3_rename_falls_back_to_multipart_copy_on_entity_too_large() {
    let server = TestS3::new(false, false);
    let volume = StorageVolume {
        id: Uuid::new_v4(),
        connection_id: Uuid::new_v4(),
        name: "oss-fixture".into(),
        root: VolumeRoot::S3 {
            bucket: "bucket".into(),
            prefix: String::new(),
        },
        read_only: false,
    };
    let backend = OpenDalS3Backend::new(
        &volume,
        &S3ConnectionConfig {
            provider: Some(S3Provider::Oss),
            endpoint: Some(server.endpoint.clone()),
            region: "cn-hangzhou".into(),
            force_path_style: true,
        },
        &S3Credentials {
            access_key_id: "test".into(),
            secret_access_key: "test".into(),
            session_token: None,
        },
    )
    .unwrap();
    let source = StorageLocator {
        volume_id: volume.id,
        logical_path: "large.bin".into(),
        version_id: None,
    };
    let target = StorageLocator {
        volume_id: volume.id,
        logical_path: "large-renamed.bin".into(),
        version_id: None,
    };
    // Upload > PART_SIZE (8 MiB) so multipart UploadPartCopy splits across multiple parts.
    let mut writer = backend.stage_write(&source).await.unwrap();
    let payload = vec![0x5Au8; 9 * 1024 * 1024 + 19];
    for chunk in payload.chunks(256 * 1024) {
        writer.write(chunk).await.unwrap();
    }
    writer.commit().await.unwrap();

    // Simulate Alibaba OSS rejecting single-part CopyObject with EntityTooLarge.
    server
        .reject_single_part_copy
        .store(true, std::sync::atomic::Ordering::Relaxed);
    backend.rename(&source, &target).await.unwrap();
    assert!(
        server.reads.lock().unwrap().is_empty(),
        "multipart fallback must stay server-side without GETting object bytes"
    );
    assert_eq!(
        server.upload_part_copies.lock().unwrap().len(),
        2,
        "fallback must copy via UploadPartCopy in 8 MiB parts"
    );
    assert!(!backend.operator.exists("large.bin").await.unwrap());
    let renamed = backend.stat(&target).await.unwrap();
    assert_eq!(renamed.size, Some(payload.len() as u64));
    assert_eq!(
        backend
            .operator
            .read("large-renamed.bin")
            .await
            .unwrap()
            .to_vec(),
        payload
    );
}

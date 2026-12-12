#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use storage_application::{
    PreviewCache, PreviewCacheInfo, PreviewCacheSettings, StorageService, VolumeView,
};
use storage_domain::*;
use storage_repository::Repository;
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

mod card_copy;
mod credentials;
mod diagnostics;
mod dropped_files;
mod errors;
mod photography;
mod ssh_hosts;
mod ssh_keys;

#[derive(serde::Serialize)]
struct FileTransferBatch {
    jobs: Vec<TransferJob>,
    failures: Vec<String>,
}

errors::commands! {
async fn get_preview_cache(service: State<'_, StorageService>) -> StorageResult<PreviewCacheInfo> {
    service.preview_cache_info().await
}

async fn save_preview_cache_settings(
    service: State<'_, StorageService>,
    settings: PreviewCacheSettings,
) -> StorageResult<PreviewCacheInfo> {
    service.configure_preview_cache(settings).await
}

async fn clear_preview_cache(service: State<'_, StorageService>) -> StorageResult<PreviewCacheInfo> {
    service.clear_preview_cache().await
}

async fn open_preview_cache_directory(service: State<'_, StorageService>) -> StorageResult<()> {
    let directory = service.preview_cache_info().await?.directory;
    tokio::task::spawn_blocking(move || {
        open::that(directory).map_err(|_| {
            StorageError::new(StorageErrorCode::Io, "无法打开缓存位置，请检查目录和系统权限")
        })
    })
    .await
    .map_err(|_| StorageError::new(StorageErrorCode::Internal, "打开缓存位置任务意外中断"))?
}

async fn get_transfer_settings(
    service: State<'_, StorageService>,
) -> StorageResult<TransferSettings> {
    service.transfer_settings().await
}

async fn save_transfer_settings(
    service: State<'_, StorageService>,
    settings: TransferSettings,
) -> StorageResult<TransferSettings> {
    service.save_transfer_settings(settings).await
}

async fn list_removable_volumes() -> StorageResult<Vec<card_copy::RemovableVolume>> {
    card_copy::list_removable_volumes().await
}

async fn copy_local_directory(
    app: tauri::AppHandle,
    manager: State<'_, card_copy::CardCopyManager>,
    source: String,
    destination: String,
    conflict_policy: Option<card_copy::CardCopyConflictPolicy>,
    request_id: Option<String>,
) -> StorageResult<card_copy::CopyDirectoryResult> {
    let request_id = request_id
        .filter(|id| !id.trim().is_empty())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let policy = conflict_policy.unwrap_or_default();
    card_copy::copy_local_directory(
        manager.inner(),
        source,
        destination,
        policy,
        request_id,
        move |progress| {
            let _ = app.emit(card_copy::CARD_COPY_PROGRESS_EVENT, progress);
        },
    )
    .await
}

async fn cancel_card_copy(
    manager: State<'_, card_copy::CardCopyManager>,
    request_id: String,
) -> StorageResult<()> {
    manager.cancel(&request_id)
}

async fn save_s3_storage(
    service: State<'_, StorageService>,
    volume_id: Option<uuid::Uuid>,
    input: S3StorageInput,
) -> StorageResult<StorageVolume> {
    service.save_s3_storage(volume_id, input).await
}
async fn test_s3_connection(
    service: State<'_, StorageService>,
    volume_id: Option<uuid::Uuid>,
    input: S3StorageInput,
) -> StorageResult<()> {
    service.test_s3_connection(volume_id, input).await
}
async fn save_remote_storage(
    service: State<'_, StorageService>,
    volume_id: Option<uuid::Uuid>,
    input: RemoteStorageInput,
) -> StorageResult<StorageVolume> {
    service.save_remote_storage(volume_id, input).await
}
async fn test_remote_connection(
    service: State<'_, StorageService>,
    volume_id: Option<uuid::Uuid>,
    input: RemoteStorageInput,
) -> StorageResult<()> {
    service.test_remote_connection(volume_id, input).await
}
async fn download_files(
    app: tauri::AppHandle,
    service: State<'_, StorageService>,
    sources: Vec<StorageLocator>,
    on_progress: tauri::ipc::Channel<TransferJob>,
) -> StorageResult<FileTransferBatch> {
    let directory = app.path().download_dir().map_err(|_| {
        StorageError::new(StorageErrorCode::Io, "无法定位系统下载目录")
    })?;
    tokio::fs::create_dir_all(&directory).await.map_err(|_| {
        StorageError::new(StorageErrorCode::Io, "无法访问下载目录，请检查系统权限")
    })?;
    let mut batch = FileTransferBatch { jobs: Vec::new(), failures: Vec::new() };
    for source in sources {
        let name = source.logical_path.rsplit('/').next().unwrap_or("").to_owned();
        let on_progress = on_progress.clone();
        match service.download_file_to_directory(
            directory.clone(),
            source,
            std::sync::Arc::new(move |job| { let _ = on_progress.send(job); }),
        ).await {
            Ok(job) => batch.jobs.push(job),
            Err(error) => batch.failures.push(format!("{name}：{}", error.message)),
        }
    }
    Ok(batch)
}

async fn transfer_local_file(
    app: tauri::AppHandle,
    service: State<'_, StorageService>,
    remote: StorageLocator,
    upload: bool,
    conflict_policy: Option<ConflictPolicy>,
    on_progress: tauri::ipc::Channel<TransferJob>,
) -> StorageResult<Option<FileTransferBatch>> {
    // Authorize the remote locator before opening any native picker.
    let entry = service.stat_entry(remote.clone()).await?;
    let name = entry.name;
    let selected = tauri::async_runtime::spawn_blocking(move || {
        if upload {
            app.dialog()
                .file()
                .set_title("选择上传文件")
                .blocking_pick_files()
        } else {
            app.dialog()
                .file()
                .set_title("保存下载文件")
                .set_file_name(name)
                .blocking_save_file()
                .map(|file| vec![file])
        }
    })
    .await
    .map_err(|_| StorageError::new(StorageErrorCode::Internal, "无法打开文件选择器"))?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let mut batch = FileTransferBatch {
        jobs: Vec::new(),
        failures: Vec::new(),
    };
    for selected in selected {
        let path = match selected.into_path() {
            Ok(path) => path,
            Err(_) => {
                batch.failures.push("无法读取所选文件路径".into());
                continue;
            }
        };
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let on_progress = on_progress.clone();
        match service
            .transfer_selected_file_with_policy(
                path,
                remote.clone(),
                upload,
                conflict_policy.unwrap_or_default(),
                std::sync::Arc::new(move |job| {
                    let _ = on_progress.send(job);
                }),
            )
            .await
        {
            Ok(job) => batch.jobs.push(job),
            Err(error) => batch.failures.push(format!("{name}：{}", error.message)),
        }
    }
    Ok(Some(batch))
}

async fn list_connections(
    service: State<'_, StorageService>,
) -> StorageResult<Vec<StorageConnection>> {
    service.list_connections().await
}
async fn list_volumes(service: State<'_, StorageService>) -> StorageResult<Vec<VolumeView>> {
    service.list_volumes().await
}
async fn create_local_storage(
    app: tauri::AppHandle,
    service: State<'_, StorageService>,
    read_only: bool,
) -> StorageResult<Option<StorageVolume>> {
    let selected = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("选择已有目录作为存储空间")
            .blocking_pick_folder()
    })
    .await
    .map_err(|_| StorageError::new(StorageErrorCode::Internal, "无法打开目录选择器"))?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected
        .into_path()
        .map_err(|_| StorageError::new(StorageErrorCode::InvalidPath, "请选择本地目录"))?;
    service
        .add_selected_directory(path, read_only)
        .await
        .map(Some)
}
async fn list_entries(
    service: State<'_, StorageService>,
    parent: StorageLocator,
) -> StorageResult<Vec<StorageEntry>> {
    service.list_entries(parent).await
}
async fn update_local_storage(
    app: tauri::AppHandle,
    service: State<'_, StorageService>,
    volume_id: uuid::Uuid,
    name: String,
    read_only: bool,
    change_directory: bool,
) -> StorageResult<Option<StorageVolume>> {
    let selected_root = if change_directory {
        let selected = tauri::async_runtime::spawn_blocking(move || {
            app.dialog()
                .file()
                .set_title("选择新的本地目录")
                .blocking_pick_folder()
        })
        .await
        .map_err(|_| StorageError::new(StorageErrorCode::Internal, "无法打开目录选择器"))?;
        let Some(selected) = selected else {
            return Ok(None);
        };
        Some(
            selected
                .into_path()
                .map_err(|_| StorageError::new(StorageErrorCode::InvalidPath, "请选择本地目录"))?,
        )
    } else {
        None
    };
    service
        .update_local_storage(volume_id, name, read_only, selected_root)
        .await
        .map(Some)
}
async fn start_transfer(
    service: State<'_, StorageService>,
    kind: TransferKind,
    conflict_policy: Option<ConflictPolicy>,
    source: StorageLocator,
    destination: StorageLocator,
    on_progress: tauri::ipc::Channel<TransferJob>,
) -> StorageResult<TransferJob> {
    service
        .start_transfer_with_policy(
            kind,
            source,
            destination,
            conflict_policy.unwrap_or_default(),
            std::sync::Arc::new(move |job| {
                let _ = on_progress.send(job);
            }),
        )
        .await
}
async fn list_transfers(service: State<'_, StorageService>) -> StorageResult<Vec<TransferJob>> {
    service.list_transfers().await
}
async fn cancel_transfer(
    service: State<'_, StorageService>,
    job_id: uuid::Uuid,
) -> StorageResult<()> {
    service.cancel_transfer(job_id).await
}
async fn retry_transfer(
    service: State<'_, StorageService>,
    job_id: uuid::Uuid,
    conflict_policy: Option<ConflictPolicy>,
    on_progress: tauri::ipc::Channel<TransferJob>,
) -> StorageResult<TransferJob> {
    service
        .retry_transfer(
            job_id,
            conflict_policy.unwrap_or_default(),
            std::sync::Arc::new(move |job| {
                let _ = on_progress.send(job);
            }),
        )
        .await
}
async fn remove_local_storage(
    service: State<'_, StorageService>,
    volume_id: uuid::Uuid,
    confirmed: bool,
) -> StorageResult<()> {
    service.remove_local_storage(volume_id, confirmed).await
}
async fn list_entries_page(
    service: State<'_, StorageService>,
    parent: StorageLocator,
    options: ListOptions,
    cursor: Option<String>,
    limit: Option<usize>,
) -> StorageResult<EntryPage> {
    service
        .list_entries_page(parent, options, cursor, limit.unwrap_or(200))
        .await
}
async fn stat_entry(
    service: State<'_, StorageService>,
    locator: StorageLocator,
) -> StorageResult<StorageEntry> {
    service.stat_entry(locator).await
}
async fn preflight_transfer_conflicts(
    service: State<'_, StorageService>,
    destination: StorageLocator,
    sources: Vec<StorageLocator>,
) -> StorageResult<Vec<String>> {
    service
        .preflight_transfer_conflicts(destination, sources)
        .await
}
async fn create_directory(
    service: State<'_, StorageService>,
    parent: StorageLocator,
    name: String,
) -> StorageResult<()> {
    service.create_directory(parent, name).await
}
async fn rename_entry(
    service: State<'_, StorageService>,
    source: StorageLocator,
    name: String,
    conflict_policy: Option<ConflictPolicy>,
) -> StorageResult<TransferState> {
    service
        .rename_entry_with_policy(source, name, conflict_policy.unwrap_or_default())
        .await
}
async fn open_transfer_file(
    service: State<'_, StorageService>,
    job_id: uuid::Uuid,
    directory: bool,
) -> StorageResult<Option<String>> {
    service.open_transfer_file(job_id, directory).await
}
async fn open_entry(
    service: State<'_, StorageService>,
    locator: StorageLocator,
) -> StorageResult<()> {
    service.open_entry(locator).await
}
async fn delete_entry(
    service: State<'_, StorageService>,
    locator: StorageLocator,
    mode: DeleteMode,
    confirmed: bool,
    recursive: Option<bool>,
) -> StorageResult<DeleteOutcome> {
    service
        .delete_entry_recursive(locator, mode, confirmed, recursive.unwrap_or(false))
        .await
}

async fn preview_entry(
    service: State<'_, StorageService>,
    locator: StorageLocator,
    thumbnail: bool,
) -> StorageResult<Preview> {
    service.preview_entry(locator, thumbnail).await
}
async fn directory_stamp(
    service: State<'_, StorageService>,
    parent: StorageLocator,
) -> StorageResult<String> {
    service.directory_stamp(parent).await
}
async fn start_content_search(
    service: State<'_, StorageService>,
    parent: StorageLocator,
    query: String,
    show_hidden: bool,
) -> StorageResult<uuid::Uuid> {
    service
        .start_content_search(parent, query, show_hidden)
        .await
}
async fn content_search_status(
    service: State<'_, StorageService>,
    id: uuid::Uuid,
    cancel: bool,
) -> StorageResult<ContentSearch> {
    service.content_search_status(id, cancel).await
}
async fn manage_s3(
    service: State<'_, StorageService>,
    locator: StorageLocator,
    action: S3Action,
) -> StorageResult<serde_json::Value> {
    service.manage_s3(locator, action).await
}

async fn recent_backend_errors(reports: State<'_, errors::ErrorReports>) -> StorageResult<Vec<errors::BackendError>> {
    Ok(reports.recent())
}
}

fn main() {
    let reports = errors::install();
    let setup_reports = reports.clone();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();
    let result = tauri::Builder::default()
        .manage(reports.clone())
        .manage(dropped_files::DroppedFiles::default())
        .manage(card_copy::CardCopyManager::default())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                window
                    .state::<dropped_files::DroppedFiles>()
                    .record(window.label(), paths);
            }
        })
        .on_webview_event(|webview, event| {
            if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                webview
                    .state::<dropped_files::DroppedFiles>()
                    .record(webview.window().label(), paths);
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(move |app| {
            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                window.set_decorations(false)?;
            }
            setup_reports.attach(app.handle().clone());
            let ready = errors::setup(&setup_reports, || {
                let data = app.path().app_data_dir()?;
                std::fs::create_dir_all(&data)?;
                let repository =
                    tauri::async_runtime::block_on(Repository::open(&data.join("filo.sqlite")))?;
                let credentials =
                    std::sync::Arc::new(storage_application::FileCredentialStore::new(Some(
                        data.join("credentials.json"),
                    )));
                let cache = tauri::async_runtime::block_on(PreviewCache::open(
                    app.path().app_cache_dir()?.join("previews"),
                    app.path().app_config_dir()?.join("preview-cache.json"),
                ))?;
                app.manage(
                    StorageService::with_credentials(repository, credentials.clone())
                        .with_preview_cache(cache.clone()),
                );
                tauri::async_runtime::spawn(async move {
                    let mut interval = tokio::time::interval(std::time::Duration::from_secs(3600));
                    loop {
                        interval.tick().await;
                        if let Err(error) = cache.info().await {
                            tracing::warn!("preview cache maintenance failed: {}", error.message);
                        }
                    }
                });
                app.manage(credentials);
                tracing::info!("Filo storage is ready");
                Ok(())
            });
            if !ready {
                setup_reports.show_startup_failure(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_preview_cache,
            save_preview_cache_settings,
            clear_preview_cache,
            open_preview_cache_directory,
            photography::review_catalog,
            photography::review_open,
            photography::review_open_directory,
            photography::review_scan,
            photography::review_cancel_scan,
            photography::review_load_capture_times,
            photography::review_sync,
            photography::review_restore,
            photography::photo_catalog,
            photography::photo_paths,
            photography::photo_has_active_imports,
            photography::photo_pick_directory,
            photography::photo_plan,
            photography::photo_import,
            photography::photo_cancel_import,
            photography::photo_rebind_source,
            photography::photo_exclude,
            photography::photo_resolve_date,
            photography::review_mark,
            photography::review_undo,
            photography::review_save_position,
            photography::review_preview,
            photography::review_focus,
            photography::photo_sync,
            photography::photo_restore,
            photography::review_export,
            photography::review_prepare_lrc,
            photography::review_open_raw_directory,
            photography::review_launch_lrc,
            credentials::get_credential_settings,
            credentials::save_credential_settings,
            credentials::unlock_credentials,
            credentials::reset_credentials,
            credentials::import_legacy_credentials,
            credentials::provide_connection_credentials,
            recent_backend_errors,
            preview_entry,
            directory_stamp,
            start_content_search,
            content_search_status,
            manage_s3,
            get_transfer_settings,
            save_transfer_settings,
            list_removable_volumes,
            copy_local_directory,
            cancel_card_copy,
            save_s3_storage,
            test_s3_connection,
            save_remote_storage,
            test_remote_connection,
            download_files,
            transfer_local_file,
            dropped_files::upload_dropped_files,
            dropped_files::preflight_upload,
            list_connections,
            list_volumes,
            create_local_storage,
            update_local_storage,
            remove_local_storage,
            start_transfer,
            list_transfers,
            cancel_transfer,
            retry_transfer,
            list_entries,
            list_entries_page,
            stat_entry,
            preflight_transfer_conflicts,
            create_directory,
            rename_entry,
            delete_entry,
            open_entry,
            open_transfer_file,
            ssh_keys::load_default_sftp_private_key,
            ssh_keys::pick_sftp_private_key,
            ssh_hosts::inspect_sftp_host_key
        ])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        reports.application_failed(&error);
        tracing::error!(%error, "Application failed");
        std::process::exit(1);
    }
}

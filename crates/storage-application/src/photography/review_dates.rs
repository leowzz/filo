use super::*;
use futures::{stream, StreamExt, TryStreamExt};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};

const CAPTURE_TIME_CONCURRENCY: usize = 8;

impl StorageService {
    pub(super) async fn load_capture_times(
        &self,
        session_id: Uuid,
        scan: &review_scan::ReviewScan,
    ) -> StorageResult<Vec<PhotoCaptureTime>> {
        let catalog = self.photo_catalog().await?;
        let session = &catalog.sessions[session_index(&catalog, session_id)?];
        let photos: Vec<_> = catalog
            .photos
            .iter()
            .filter(|p| !p.excluded && session.photo_ids.contains(&p.id))
            .collect();
        let pending_count = photos.iter().filter(|p| !p.capture_time_loaded).count();
        if pending_count == 0 {
            return Ok(photos
                .iter()
                .map(|p| PhotoCaptureTime {
                    id: p.id,
                    capture_time: p.capture_time.clone(),
                })
                .collect());
        }

        let mut work = Vec::with_capacity(pending_count);
        let mut volume_ids = Vec::new();
        for photo in photos.iter().filter(|p| !p.capture_time_loaded) {
            let archive = archive_for(&catalog, photo.archive_id)?;
            let mut candidates = Vec::new();
            // Prefer RAW metadata, falling back to its paired JPG when absent.
            for kind in [PhotoFileKind::Raw, PhotoFileKind::Jpg] {
                if let Some(file) = photo.files.iter().find(|f| f.kind == kind) {
                    let target = file_target(archive, file)?;
                    volume_ids.push(target.volume_id);
                    candidates.push(target);
                }
            }
            work.push((
                photo.id,
                photo.original_path.clone(),
                photo.files.clone(),
                candidates,
            ));
        }
        volume_ids.sort_unstable();
        volume_ids.dedup();

        let total_photos = photos.len();
        let updates = {
            let _mutation = scan
                .read(async { Ok(self.read_volumes(volume_ids.clone()).await) })
                .await?;
            let mut backends = HashMap::with_capacity(volume_ids.len());
            for volume_id in &volume_ids {
                let backend = scan.read(self.backend(*volume_id)).await?;
                backends.insert(*volume_id, backend);
            }
            let backends = Arc::new(backends);
            let completed = Arc::new(AtomicUsize::new(0));
            stream::iter(work)
                .map(|(photo_id, original_path, files, candidates)| {
                    let backends = backends.clone();
                    let completed = completed.clone();
                    async move {
                        scan.check()?;
                        let mut time = None;
                        for target in candidates {
                            let backend = &backends[&target.volume_id];
                            let entry = scan.read(backend.stat(&target)).await?;
                            time = scan
                                .read(metadata::read(backend.as_ref(), &entry))
                                .await?
                                .time;
                            if time.is_some() {
                                break;
                            }
                        }
                        let done = completed.fetch_add(1, Ordering::Relaxed) + 1;
                        scan.progress(
                            PhotoReviewStage::Pairing,
                            total_photos,
                            done,
                            Some(pending_count),
                            &original_path,
                        );
                        Ok::<_, StorageError>((photo_id, files, time))
                    }
                })
                .buffer_unordered(CAPTURE_TIME_CONCURRENCY)
                .try_collect::<Vec<_>>()
                .await?
        };
        scan.check()?;
        // Merge into the latest catalog so ratings, flags and progress saved
        // while headers were loading are preserved.
        let _guard = self.photo_lock.lock().await;
        scan.check()?;
        let (revision, mut catalog) = self.load_photos().await?;
        let index = session_index(&catalog, session_id)?;
        for (id, files, time) in updates {
            let photo = catalog
                .photos
                .iter_mut()
                .find(|p| p.id == id)
                .filter(|p| {
                    p.files
                        .iter()
                        .filter(|f| f.kind.primary())
                        .map(|f| f.id)
                        .eq(files.iter().filter(|f| f.kind.primary()).map(|f| f.id))
                })
                .ok_or_else(|| conflict("照片列表已变化，请重新进入审图"))?;
            if photo.capture_date.is_none() {
                photo.capture_date = time.as_deref().map(metadata::date);
            }
            photo.capture_time = time;
            photo.capture_time_loaded = true;
        }
        scan.progress(
            PhotoReviewStage::Saving,
            total_photos,
            pending_count,
            Some(pending_count),
            "",
        );
        self.save_photos_only(revision, &catalog).await?;
        Ok(catalog
            .photos
            .iter()
            .filter(|p| !p.excluded && catalog.sessions[index].photo_ids.contains(&p.id))
            .map(|p| PhotoCaptureTime {
                id: p.id,
                capture_time: p.capture_time.clone(),
            })
            .collect())
    }
}

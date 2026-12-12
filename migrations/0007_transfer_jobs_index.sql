CREATE INDEX IF NOT EXISTS idx_transfer_jobs_created_at_id
    ON transfer_jobs (created_at DESC, id DESC);

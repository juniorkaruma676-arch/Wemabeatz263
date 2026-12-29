-- Record explicit consent for collaboration enquiries without changing existing submissions.
ALTER TABLE collaboration_requests ADD COLUMN consent_accepted_at TEXT;
ALTER TABLE collaboration_requests ADD COLUMN consent_version TEXT;

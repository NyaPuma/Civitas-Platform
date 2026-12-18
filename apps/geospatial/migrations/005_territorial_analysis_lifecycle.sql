-- Asynchronous analysis lifecycle. Processing state is separate from the
-- review lifecycle: an assessment is only reviewable after its analysis has
-- completed successfully. Existing rows were analysed synchronously, so they
-- keep analysis_status = 'completed' and their current review status.
ALTER TABLE territorial_assessments
  ALTER COLUMN status DROP NOT NULL,
  ALTER COLUMN status DROP DEFAULT,
  ALTER COLUMN area_m2 DROP NOT NULL,
  ALTER COLUMN centroid_easting DROP NOT NULL,
  ALTER COLUMN centroid_northing DROP NOT NULL,
  ALTER COLUMN centroid_lon DROP NOT NULL,
  ALTER COLUMN centroid_lat DROP NOT NULL,
  ALTER COLUMN analysis DROP NOT NULL,
  ADD COLUMN analysis_status text NOT NULL DEFAULT 'completed',
  ADD COLUMN analysis_error text,
  ADD COLUMN analysis_generation integer NOT NULL DEFAULT 1,
  ADD COLUMN analysis_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN analysis_lease_until timestamptz,
  ADD COLUMN analysis_started_at timestamptz,
  ADD COLUMN analysis_completed_at timestamptz;

ALTER TABLE territorial_assessments
  DROP CONSTRAINT territorial_assessments_status_valid;
ALTER TABLE territorial_assessments
  ADD CONSTRAINT territorial_assessments_status_valid
    CHECK (status IS NULL OR status IN ('completed', 'reviewed', 'archived')),
  ADD CONSTRAINT territorial_assessments_analysis_status_valid
    CHECK (analysis_status IN ('queued', 'processing', 'completed', 'failed')),
  ADD CONSTRAINT territorial_assessments_review_requires_analysis
    CHECK (status IS NULL OR analysis_status = 'completed'),
  ADD CONSTRAINT territorial_assessments_completed_has_analysis
    CHECK (analysis_status <> 'completed' OR analysis IS NOT NULL),
  ADD CONSTRAINT territorial_assessments_analysis_generation_positive
    CHECK (analysis_generation > 0),
  ADD CONSTRAINT territorial_assessments_analysis_attempts_nonnegative
    CHECK (analysis_attempts >= 0),
  ADD CONSTRAINT territorial_assessments_error_length
    CHECK (analysis_error IS NULL OR char_length(analysis_error) <= 500);

CREATE INDEX territorial_assessments_analysis_queue_idx
  ON territorial_assessments (analysis_status, created_at)
  WHERE analysis_status IN ('queued', 'processing');

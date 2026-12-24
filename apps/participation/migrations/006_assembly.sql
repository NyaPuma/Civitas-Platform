-- Municipal assembly records: meetings, agenda items, motions with
-- append-only text versions, and aggregate voting records. Staff record the
-- official outcome of a vote; the product never conducts a per-member roll
-- call, so no member-level table exists.

CREATE TABLE assembly_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  type text NOT NULL,
  starts_at timestamptz NOT NULL,
  location text,
  status text NOT NULL DEFAULT 'draft',
  minutes_document_id uuid,
  published_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assembly_meetings_id_tenant_unique UNIQUE (id, tenant_id),
  CONSTRAINT assembly_meetings_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT assembly_meetings_description_length CHECK (
    description IS NULL OR char_length(description) <= 20000
  ),
  CONSTRAINT assembly_meetings_type_valid CHECK (
    type IN ('ordinary', 'extraordinary', 'council')
  ),
  CONSTRAINT assembly_meetings_status_valid CHECK (
    status IN ('draft', 'scheduled', 'published', 'completed', 'archived')
  ),
  CONSTRAINT assembly_meetings_location_length CHECK (
    location IS NULL OR char_length(location) <= 500
  ),
  CONSTRAINT assembly_meetings_version_positive CHECK (version > 0)
);
CREATE INDEX assembly_meetings_tenant_starts_idx
  ON assembly_meetings (tenant_id, starts_at DESC, id DESC);
CREATE INDEX assembly_meetings_tenant_status_idx
  ON assembly_meetings (tenant_id, status);

ALTER TABLE assembly_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE assembly_meetings FORCE ROW LEVEL SECURITY;
CREATE POLICY assembly_meetings_tenant_isolation ON assembly_meetings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE assembly_agenda_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  meeting_id uuid NOT NULL,
  position integer NOT NULL,
  title text NOT NULL,
  description text,
  related_proposal_id uuid,
  status text NOT NULL DEFAULT 'pending',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assembly_agenda_items_id_tenant_unique UNIQUE (id, tenant_id),
  CONSTRAINT assembly_agenda_items_meeting_tenant_fk
    FOREIGN KEY (meeting_id, tenant_id) REFERENCES assembly_meetings (id, tenant_id),
  CONSTRAINT assembly_agenda_items_proposal_tenant_fk
    FOREIGN KEY (related_proposal_id, tenant_id) REFERENCES proposals (id, tenant_id),
  CONSTRAINT assembly_agenda_items_position_positive CHECK (position > 0),
  CONSTRAINT assembly_agenda_items_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT assembly_agenda_items_description_length CHECK (
    description IS NULL OR char_length(description) <= 20000
  ),
  CONSTRAINT assembly_agenda_items_status_valid CHECK (
    status IN ('pending', 'discussed', 'decided', 'withdrawn')
  ),
  CONSTRAINT assembly_agenda_items_version_positive CHECK (version > 0)
);
CREATE INDEX assembly_agenda_items_meeting_position_idx
  ON assembly_agenda_items (tenant_id, meeting_id, position ASC, created_at ASC, id ASC);

ALTER TABLE assembly_agenda_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE assembly_agenda_items FORCE ROW LEVEL SECURITY;
CREATE POLICY assembly_agenda_items_tenant_isolation ON assembly_agenda_items
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- The motion row holds lifecycle state only; its current text is the latest
-- row of assembly_motion_versions.
CREATE TABLE assembly_motions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  agenda_item_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  decision_text text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assembly_motions_id_tenant_unique UNIQUE (id, tenant_id),
  CONSTRAINT assembly_motions_agenda_item_tenant_fk
    FOREIGN KEY (agenda_item_id, tenant_id) REFERENCES assembly_agenda_items (id, tenant_id),
  CONSTRAINT assembly_motions_status_valid CHECK (
    status IN ('draft', 'submitted', 'approved', 'rejected', 'withdrawn')
  ),
  CONSTRAINT assembly_motions_decision_length CHECK (
    decision_text IS NULL OR char_length(decision_text) <= 10000
  ),
  CONSTRAINT assembly_motions_version_positive CHECK (version > 0)
);
CREATE INDEX assembly_motions_agenda_idx
  ON assembly_motions (tenant_id, agenda_item_id, created_at ASC, id ASC);

ALTER TABLE assembly_motions ENABLE ROW LEVEL SECURITY;
ALTER TABLE assembly_motions FORCE ROW LEVEL SECURITY;
CREATE POLICY assembly_motions_tenant_isolation ON assembly_motions
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Append-only amendment history: amending a motion inserts the next version
-- number; earlier rows are immutable at the database level (the trigger
-- function is defined by migration 004).
CREATE TABLE assembly_motion_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  motion_id uuid NOT NULL,
  version_number integer NOT NULL,
  text text NOT NULL,
  editor_id uuid NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assembly_motion_versions_motion_tenant_fk
    FOREIGN KEY (motion_id, tenant_id) REFERENCES assembly_motions (id, tenant_id),
  CONSTRAINT assembly_motion_versions_number_unique UNIQUE (tenant_id, motion_id, version_number),
  CONSTRAINT assembly_motion_versions_number_positive CHECK (version_number > 0),
  CONSTRAINT assembly_motion_versions_text_length CHECK (
    char_length(text) BETWEEN 3 AND 10000
  ),
  CONSTRAINT assembly_motion_versions_reason_length CHECK (
    reason IS NULL OR char_length(reason) <= 2000
  )
);
CREATE INDEX assembly_motion_versions_motion_idx
  ON assembly_motion_versions (tenant_id, motion_id, version_number ASC);

ALTER TABLE assembly_motion_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE assembly_motion_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY assembly_motion_versions_tenant_isolation ON assembly_motion_versions
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TRIGGER assembly_motion_versions_append_only
  BEFORE UPDATE OR DELETE ON assembly_motion_versions
  FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();

-- One official aggregate record per motion. Counts are totals only.
CREATE TABLE assembly_voting_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  motion_id uuid NOT NULL,
  outcome text NOT NULL,
  votes_for integer NOT NULL,
  votes_against integer NOT NULL,
  abstentions integer NOT NULL,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CONSTRAINT assembly_voting_records_motion_tenant_fk
    FOREIGN KEY (motion_id, tenant_id) REFERENCES assembly_motions (id, tenant_id),
  CONSTRAINT assembly_voting_records_motion_unique UNIQUE (tenant_id, motion_id),
  CONSTRAINT assembly_voting_records_outcome_valid CHECK (
    outcome IN ('approved', 'rejected', 'abstained')
  ),
  CONSTRAINT assembly_voting_records_counts_nonnegative CHECK (
    votes_for >= 0 AND votes_against >= 0 AND abstentions >= 0
  )
);
CREATE INDEX assembly_voting_records_motion_idx
  ON assembly_voting_records (tenant_id, motion_id);

ALTER TABLE assembly_voting_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE assembly_voting_records FORCE ROW LEVEL SECURITY;
CREATE POLICY assembly_voting_records_tenant_isolation ON assembly_voting_records
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

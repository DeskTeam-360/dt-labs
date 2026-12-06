-- Case studies (blog) for the team: a real event (from date to date) written up as a lesson, shown under Reference to staff only.
-- case_study_reads keeps who opened each one, so an administrator can see who read it and who did not.
-- Safe to run as postgres or dtlabs, and safe to run twice. New tables are handed to dtlabs at the end.

CREATE TABLE IF NOT EXISTS case_studies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(300) NOT NULL,
  content text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}',
  incident_from date,
  incident_to date,
  release_date date,
  status varchar(20) NOT NULL DEFAULT 'draft',
  thumbnail_url text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_via varchar(60),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_studies_status_release_idx ON case_studies (status, release_date DESC);
CREATE INDEX IF NOT EXISTS case_studies_incident_idx ON case_studies (incident_from, incident_to);

CREATE TABLE IF NOT EXISTS case_study_reads (
  case_study_id uuid NOT NULL REFERENCES case_studies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_read_at timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz NOT NULL DEFAULT now(),
  read_count integer NOT NULL DEFAULT 1,
  PRIMARY KEY (case_study_id, user_id)
);

ALTER TABLE case_studies OWNER TO dtlabs;
ALTER TABLE case_study_reads OWNER TO dtlabs;

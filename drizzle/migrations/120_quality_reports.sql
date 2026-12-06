-- Quality reports (category: technical | late | non_technical | other): a mistake made by a team member, rated 1 (light) to 9 (heavy), with a reason and the day it happened.
-- A record is never deleted, only cancelled (with a reason). It may point at a ticket (the person logged time on it) or stand alone.
-- Safe to run as postgres or dtlabs, and safe to run twice. The new table is handed to dtlabs at the end.

CREATE TABLE IF NOT EXISTS quality_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  ticket_id integer,
  severity smallint NOT NULL CHECK (severity BETWEEN 1 AND 9),
  reason text NOT NULL,
  category varchar(20) NOT NULL DEFAULT 'technical',
  incident_date date NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at timestamptz,
  cancel_reason text
);
ALTER TABLE quality_reports ADD COLUMN IF NOT EXISTS category varchar(20) NOT NULL DEFAULT 'technical';
CREATE INDEX IF NOT EXISTS quality_reports_user_idx ON quality_reports (user_id, incident_date DESC);
CREATE INDEX IF NOT EXISTS quality_reports_ticket_idx ON quality_reports (ticket_id);
CREATE INDEX IF NOT EXISTS quality_reports_date_idx ON quality_reports (incident_date DESC);

ALTER TABLE quality_reports OWNER TO dtlabs;

-- Leave is now asked from the Calendar: kind, days and a reason. Any administrator or operations (HR) person decides; their own entries are approved at once.
-- Replaces the table of migrations 116-118 (test data only). Leave already put in the calendar and in availability by a test approval stays there.
-- Safe to run as postgres or dtlabs. Run once.

DROP TABLE IF EXISTS leave_requests;

CREATE TABLE leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leave_type varchar(20) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'pending',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  calendar_event_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX leave_requests_user_idx ON leave_requests (user_id, created_at DESC);
CREATE INDEX leave_requests_status_idx ON leave_requests (status);
CREATE INDEX leave_requests_range_idx ON leave_requests (start_date, end_date);

ALTER TABLE leave_requests OWNER TO dtlabs;

-- Leave requests: a team member asks one administrator or manager for days off. When the person asked approves, the leave goes into the
-- team calendar and into team availability (see lib/leave-requests.ts).
-- Safe to run as postgres or dtlabs, and safe to run twice. The new table is handed to dtlabs at the end.

CREATE TABLE IF NOT EXISTS leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_id varchar(50) NOT NULL,
  full_name varchar(255) NOT NULL,
  personal_email varchar(255) NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL,
  approver_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status varchar(20) NOT NULL DEFAULT 'pending',
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  calendar_event_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS leave_requests_user_idx ON leave_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS leave_requests_approver_idx ON leave_requests (approver_id, status);
CREATE INDEX IF NOT EXISTS leave_requests_range_idx ON leave_requests (start_date, end_date);

-- The app connects as dtlabs, so it must own the table it writes to.
ALTER TABLE leave_requests OWNER TO dtlabs;

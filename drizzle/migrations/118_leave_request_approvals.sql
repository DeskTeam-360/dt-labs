-- A leave request sent to several people needs all of them to approve (one rejection rejects it).
-- approved_by holds the people who approved so far; the leave is applied when everyone it was sent to is in the list.
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS approved_by uuid[] NOT NULL DEFAULT '{}';
-- Requests that were already approved keep working: mark their approvers as done.
UPDATE leave_requests SET approved_by = approver_ids WHERE status = 'approved' AND approved_by = '{}';

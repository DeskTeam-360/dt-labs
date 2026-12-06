-- A leave request can be sent to more than one administrator or manager; whoever decides first settles it.
-- approver_id stays as the first person chosen; approver_ids holds everyone it was sent to.
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS approver_ids uuid[] NOT NULL DEFAULT '{}';
UPDATE leave_requests SET approver_ids = ARRAY[approver_id] WHERE approver_ids = '{}';

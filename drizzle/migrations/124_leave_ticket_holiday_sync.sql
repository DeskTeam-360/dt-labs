-- 1. A leave request is told to HR with a ticket instead of an email.
ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS ticket_id integer REFERENCES tickets(id) ON DELETE SET NULL;

-- 2. Holidays entered in the Calendar before go to the one list of public holidays (Team Availability).
--    Yearly entries are copied for one year only, because many holidays move. A date that is already in the list keeps its name.
--    The old calendar entries stay in the table; the app no longer shows them.
INSERT INTO holidays (holiday_date, name, created_by)
SELECT DISTINCT ON (d.day) d.day, e.title, e.created_by
FROM calendar_events e
CROSS JOIN LATERAL (
  SELECT CASE WHEN e.repeat_yearly THEN make_interval(years => GREATEST(0, 2026 - EXTRACT(YEAR FROM e.start_date)::int)) ELSE interval '0' END AS shift
) s
CROSS JOIN LATERAL (
  SELECT g::date AS day
  FROM generate_series(e.start_date + s.shift, e.end_date + s.shift, interval '1 day') g
) d
WHERE e.type = 'holiday'
ORDER BY d.day, e.created_at
ON CONFLICT (holiday_date) DO NOTHING;

-- 3. Those days are not working days: automatic hours become 0. Days set by hand are not changed.
UPDATE user_daily_capacity c
SET hours = 0, reason = 'holiday', updated_at = now()
FROM holidays h
WHERE c.capacity_date = h.holiday_date AND c.source = 'auto' AND c.reason <> 'holiday';

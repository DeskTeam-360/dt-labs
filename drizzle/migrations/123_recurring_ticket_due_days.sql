-- Tickets made by a recurring rule are due this many days after they are created. Empty: no due date.
ALTER TABLE recurring_tickets
  ADD COLUMN IF NOT EXISTS due_in_days integer;

-- Company categories get a note that explains what the category means (shown on the Reference page for staff).
-- Safe to run as postgres or dtlabs, and safe to run twice.

ALTER TABLE company_categories ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';

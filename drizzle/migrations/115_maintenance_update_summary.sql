-- What was updated during a maintenance (WordPress core, plugins, themes: version before -> after), kept when the report is made final,
-- so the customer page keeps showing what changed then and not what the site looks like later.
-- Safe to run as postgres or dtlabs, and safe to run twice.

ALTER TABLE maintenance_reports ADD COLUMN IF NOT EXISTS update_summary jsonb;

-- A basic accessibility scan (axe-core, WCAG 2.0 and 2.1 levels A and AA) of a website's homepage and its sample pages, kept per scan.
-- Adds the checklist item "Basic accessibility scan" to the Monthly template, filled by the system. It finds only part of the accessibility
-- problems and is not a statement of legal compliance; the note in the report says so.
-- Safe to run as postgres or dtlabs, and safe to run twice.

CREATE TABLE IF NOT EXISTS accessibility_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES company_websites(id) ON DELETE CASCADE,
  url text NOT NULL,
  violations jsonb NOT NULL DEFAULT '[]'::jsonb,
  critical integer NOT NULL DEFAULT 0,
  serious integer NOT NULL DEFAULT 0,
  moderate integer NOT NULL DEFAULT 0,
  minor integer NOT NULL DEFAULT 0,
  scanned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS accessibility_scans_site_idx ON accessibility_scans (website_id, url, scanned_at DESC);

-- The app connects as dtlabs, so it must own the table it writes to.
ALTER TABLE accessibility_scans OWNER TO dtlabs;

INSERT INTO maintenance_template_items (template_id, pos, section, label, options, source)
SELECT t.id,
       COALESCE((SELECT MAX(pos) FROM maintenance_template_items WHERE template_id = t.id), 0) + 1,
       'Performance',
       'Basic accessibility scan (ADA)',
       ARRAY['Done', 'Problem found'],
       'ada_basic'
FROM maintenance_templates t
WHERE t.key = 'monthly'
  AND NOT EXISTS (SELECT 1 FROM maintenance_template_items i WHERE i.template_id = t.id AND i.source = 'ada_basic');

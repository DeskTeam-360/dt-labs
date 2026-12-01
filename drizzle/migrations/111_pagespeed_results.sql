-- PageSpeed (Google Lighthouse) score of a website's address, kept per measurement so it can be followed month by month.
-- Adds the checklist item "PageSpeed score (mobile and desktop)" to the Monthly template, filled by the system.
-- The server needs PAGESPEED_API_KEY (Google Cloud, PageSpeed Insights API, free) to measure more than a few sites a day.
-- Safe to run as postgres or dtlabs, and safe to run twice.

CREATE TABLE IF NOT EXISTS pagespeed_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES company_websites(id) ON DELETE CASCADE,
  url text NOT NULL,
  strategy varchar(10) NOT NULL,
  score integer NOT NULL,
  lcp_ms integer,
  cls_milli integer,
  tbt_ms integer,
  fcp_ms integer,
  measured_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pagespeed_results_site_idx ON pagespeed_results (website_id, strategy, measured_at DESC);

-- The app connects as dtlabs, so it must own the table it writes to.
ALTER TABLE pagespeed_results OWNER TO dtlabs;

INSERT INTO maintenance_template_items (template_id, pos, section, label, options, source)
SELECT t.id,
       COALESCE((SELECT MAX(pos) FROM maintenance_template_items WHERE template_id = t.id), 0) + 1,
       'Performance',
       'PageSpeed score (mobile and desktop)',
       ARRAY['Done', 'Problem found'],
       'pagespeed'
FROM maintenance_templates t
WHERE t.key = 'monthly'
  AND NOT EXISTS (SELECT 1 FROM maintenance_template_items i WHERE i.template_id = t.id AND i.source = 'pagespeed');

-- Adds three checklist items to the Monthly template, filled by the system:
--   "Email sender records (SPF, DKIM, DMARC)"   DNS of the domain
--   "Review administrators and 2FA"             administrators with their 2FA status and last login (WordPress Monitor)
--   "Update log (versions before and after)"    plugin, theme and WordPress versions compared with the previous crawl's snapshot
-- They go at the end of the template, in the sections "Server & Domain" and "Access & Updates". Move or rename them in Settings > Maintenance report templates.
-- Reports already made are not touched. Safe to run as postgres or dtlabs, and safe to run twice.

INSERT INTO maintenance_template_items (template_id, pos, section, label, options, source)
SELECT t.id,
       COALESCE((SELECT MAX(pos) FROM maintenance_template_items WHERE template_id = t.id), 0) + n.ord,
       n.section,
       n.label,
       ARRAY['Done', 'Problem found'],
       n.source
FROM maintenance_templates t
CROSS JOIN (VALUES
  (1, 'Server & Domain',   'Email sender records (SPF, DKIM, DMARC)',  'email_auth'),
  (2, 'Access & Updates',  'Review administrators and 2FA',            'admin_review'),
  (3, 'Access & Updates',  'Update log (versions before and after)',   'update_log')
) AS n(ord, section, label, source)
WHERE t.key = 'monthly'
  AND NOT EXISTS (SELECT 1 FROM maintenance_template_items i WHERE i.template_id = t.id AND i.source = n.source);

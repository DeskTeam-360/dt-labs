-- Adds two checklist items to the Monthly template, filled by the system:
--   "PHP version is still supported"  (PHP end of security support, from the WordPress Monitor report)
--   "Domain expiry date"              (registry lookup)
-- They go at the end of the template in a new section "Server & Domain". Move or rename them in Settings > Maintenance report templates.
-- Reports already made are not touched. Safe to run as postgres or dtlabs, and safe to run twice.

INSERT INTO maintenance_template_items (template_id, pos, section, label, options, source)
SELECT t.id,
       COALESCE((SELECT MAX(pos) FROM maintenance_template_items WHERE template_id = t.id), 0) + n.ord,
       'Server & Domain',
       n.label,
       ARRAY['Done', 'Problem found'],
       n.source
FROM maintenance_templates t
CROSS JOIN (VALUES (1, 'PHP version is still supported', 'php_eol'), (2, 'Domain expiry date', 'domain_expiry')) AS n(ord, label, source)
WHERE t.key = 'monthly'
  AND NOT EXISTS (SELECT 1 FROM maintenance_template_items i WHERE i.template_id = t.id AND i.source = n.source);

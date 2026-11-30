-- A crawl now looks at the images of its pages (up to 400, own site first) and keeps the ones that do not load.
-- broken_images: [{ url, status, error, pages: [page addresses] }]; images_checked: how many were looked at (null = a crawl made before this).
-- The checklist item about images gets the automatic source "broken_images" in the templates that have it.
-- Safe to run as postgres or dtlabs, and safe to run twice.

ALTER TABLE crawl_sessions
  ADD COLUMN IF NOT EXISTS broken_images jsonb,
  ADD COLUMN IF NOT EXISTS images_checked integer;

UPDATE maintenance_template_items
   SET source = 'broken_images'
 WHERE source IS NULL
   AND (label ILIKE 'Check all images%' OR label ILIKE 'Check all product image%');

UPDATE maintenance_template_items
   SET options = array_append(options, 'Problem found')
 WHERE source = 'broken_images' AND coalesce(array_length(options, 1), 0) = 1;

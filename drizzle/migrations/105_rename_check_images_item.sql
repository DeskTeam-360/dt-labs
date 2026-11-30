-- The checklist item "Check all product image" is used to look at every kind of image (product, blog, course ...), so it is named that way.
-- Only the templates are renamed; reports already made keep the name they were made with.
-- Safe to run as postgres or dtlabs, and safe to run twice.

UPDATE maintenance_template_items
   SET label = 'Check all images (product, blog, course, etc.)'
 WHERE label ILIKE 'Check all product image%';

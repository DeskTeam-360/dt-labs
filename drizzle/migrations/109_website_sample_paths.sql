-- Up to three pages of a website that are always photographed after a crawl and shown in the maintenance report, instead of random ones.
-- Stored as paths ("/about", "/contact"), so a move to www or another domain does not break them. Empty = random pages, as before.
-- Safe to run as postgres or dtlabs, and safe to run twice.

ALTER TABLE company_websites
  ADD COLUMN IF NOT EXISTS sample_paths text[] NOT NULL DEFAULT ARRAY[]::text[];

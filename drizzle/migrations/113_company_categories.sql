-- Company categories: a label with a short sign (up to 3 letters) and a colour. A company can have several. Staff see them as small badges
-- next to the company in tickets; customers never see them.
-- Safe to run as postgres or dtlabs, and safe to run twice. The new tables are handed to dtlabs at the end.

CREATE TABLE IF NOT EXISTS company_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title varchar(100) NOT NULL,
  special_sign varchar(3) NOT NULL,
  color varchar(20) NOT NULL DEFAULT '#1677ff',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS company_category_links (
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES company_categories(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, category_id)
);

CREATE INDEX IF NOT EXISTS company_category_links_category_idx ON company_category_links (category_id);

-- The app connects as dtlabs, so it must own the tables it writes to.
ALTER TABLE company_categories OWNER TO dtlabs;
ALTER TABLE company_category_links OWNER TO dtlabs;

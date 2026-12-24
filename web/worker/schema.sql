-- Waitlist storage (Cloudflare D1 / SQLite).
-- Submissions are append-only: anyone can type anyone's email, so a new entry
-- never overwrites an earlier one. waitlist_latest gives one row per email.
-- "intent" is self-reported and non-binding. Do not report it as committed revenue.
CREATE TABLE IF NOT EXISTS waitlist_submissions (
  id                 TEXT PRIMARY KEY,
  created_at         TEXT NOT NULL,
  email              TEXT NOT NULL,
  product_url        TEXT NOT NULL,
  country            TEXT NOT NULL,
  provider           TEXT NOT NULL,
  gmv_band           TEXT NOT NULL CHECK (gmv_band IN ('0','1-999','1000-4999','5000-9999','10000-49999','50000+')),
  active_subscribers INTEGER CHECK (active_subscribers BETWEEN 0 AND 1000000),
  target_date        TEXT,
  intent             INTEGER NOT NULL DEFAULT 0 CHECK (intent IN (0, 1)),
  lang               TEXT NOT NULL CHECK (lang IN ('vi', 'en'))
);
CREATE INDEX IF NOT EXISTS waitlist_submissions_email ON waitlist_submissions (email, created_at);

-- What was agreed to, word for word, and when. Deleted with the submission.
CREATE TABLE IF NOT EXISTS waitlist_consents (
  submission_id   TEXT PRIMARY KEY REFERENCES waitlist_submissions (id) ON DELETE CASCADE,
  granted_at      TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  consent_text    TEXT NOT NULL,
  lang            TEXT NOT NULL,
  source          TEXT NOT NULL,
  withdrawn_at    TEXT
);

CREATE VIEW IF NOT EXISTS waitlist_latest AS
SELECT s.* FROM waitlist_submissions s
JOIN waitlist_consents c ON c.submission_id = s.id AND c.withdrawn_at IS NULL
WHERE NOT EXISTS (
  SELECT 1 FROM waitlist_submissions n
  WHERE n.email = s.email AND (n.created_at > s.created_at OR (n.created_at = s.created_at AND n.id > s.id))
);

-- ==============================================================================
-- LEADIQ 2.0 - MIGRATION 004: LEGACY DATA NORMALIZATION & STRICT CHECK CONSTRAINTS
-- Idempotent migration: cleans legacy/demo formatting violations first, then
-- enforces allow-list regex CHECK constraints at the PostgreSQL layer.
-- ==============================================================================

-- 1. Clean 12 known formatting violations from legacy/demo seed rows
UPDATE users
SET phone = regexp_replace(phone, '\s+', '', 'g'),
    updated_at = NOW()
WHERE phone IS NOT NULL AND phone <> '' AND phone ~ '\s';

UPDATE teams
SET region = trim(regexp_replace(regexp_replace(region, '[^[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]+', ' ', 'g'), '\s+', ' ', 'g')),
    updated_at = NOW()
WHERE region IS NOT NULL AND region <> '' AND region !~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]{1,80}$';

UPDATE leads
SET phone = regexp_replace(phone, '\s+', '', 'g'),
    phone_e164 = COALESCE(NULLIF(regexp_replace(phone_e164, '\s+', '', 'g'), ''), regexp_replace(phone, '\s+', '', 'g')),
    updated_at = NOW()
WHERE (phone IS NOT NULL AND phone <> '' AND phone ~ '\s')
   OR (phone_e164 IS NOT NULL AND phone_e164 ~ '\s');

UPDATE leads
SET company = trim(regexp_replace(regexp_replace(replace(company, '&', ' and '), '[^[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]+', ' ', 'g'), '\s+', ' ', 'g')),
    updated_at = NOW()
WHERE company IS NOT NULL AND company <> '' AND company !~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]{1,80}$';

UPDATE leads
SET name = trim(regexp_replace(regexp_replace(name, '[^[:alpha:]\u0900-\u0DFF\u0300-\u036F _]+', ' ', 'g'), '\s+', ' ', 'g')),
    updated_at = NOW()
WHERE name IS NULL OR name !~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F _]{2,60}$';

UPDATE lead_notes
SET text = trim(regexp_replace(regexp_replace(text, '[^[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _.,]+', ' ', 'g'), '\s+', ' ', 'g'))
WHERE text IS NULL OR text !~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _.,]+$' OR char_length(text) > 1000;

UPDATE followups
SET notes = trim(regexp_replace(regexp_replace(notes, '[^[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _.,]+', ' ', 'g'), '\s+', ' ', 'g'))
WHERE notes IS NOT NULL AND notes <> '' AND (notes !~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _.,]+$' OR char_length(notes) > 1000);

-- 2. Add strict PostgreSQL CHECK constraints (NOT VALID first, then VALIDATE)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orgs_name_strict') THEN
    ALTER TABLE organizations ADD CONSTRAINT chk_orgs_name_strict
      CHECK (name ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]{1,80}$') NOT VALID;
  END IF;
  ALTER TABLE organizations VALIDATE CONSTRAINT chk_orgs_name_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_name_strict') THEN
    ALTER TABLE users ADD CONSTRAINT chk_users_name_strict
      CHECK (name ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F _]{2,60}$') NOT VALID;
  END IF;
  ALTER TABLE users VALIDATE CONSTRAINT chk_users_name_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_email_strict') THEN
    ALTER TABLE users ADD CONSTRAINT chk_users_email_strict
      CHECK (email ~* '^[a-zA-Z0-9._-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$' AND char_length(email) <= 254) NOT VALID;
  END IF;
  ALTER TABLE users VALIDATE CONSTRAINT chk_users_email_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_phone_strict') THEN
    ALTER TABLE users ADD CONSTRAINT chk_users_phone_strict
      CHECK (phone IS NULL OR phone = '' OR phone ~ '^\+?\d{10,15}$') NOT VALID;
  END IF;
  ALTER TABLE users VALIDATE CONSTRAINT chk_users_phone_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_teams_name_strict') THEN
    ALTER TABLE teams ADD CONSTRAINT chk_teams_name_strict
      CHECK (team_name ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]{1,80}$') NOT VALID;
  END IF;
  ALTER TABLE teams VALIDATE CONSTRAINT chk_teams_name_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_teams_region_strict') THEN
    ALTER TABLE teams ADD CONSTRAINT chk_teams_region_strict
      CHECK (region IS NULL OR region = '' OR region ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]{1,80}$') NOT VALID;
  END IF;
  ALTER TABLE teams VALIDATE CONSTRAINT chk_teams_region_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_leads_name_strict') THEN
    ALTER TABLE leads ADD CONSTRAINT chk_leads_name_strict
      CHECK (name ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F _]{2,60}$') NOT VALID;
  END IF;
  ALTER TABLE leads VALIDATE CONSTRAINT chk_leads_name_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_leads_email_strict') THEN
    ALTER TABLE leads ADD CONSTRAINT chk_leads_email_strict
      CHECK (email IS NULL OR email = '' OR (email ~* '^[a-zA-Z0-9._-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$' AND char_length(email) <= 254)) NOT VALID;
  END IF;
  ALTER TABLE leads VALIDATE CONSTRAINT chk_leads_email_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_leads_phone_strict') THEN
    ALTER TABLE leads ADD CONSTRAINT chk_leads_phone_strict
      CHECK (phone IS NULL OR phone = '' OR phone ~ '^\+?\d{10,15}$') NOT VALID;
  END IF;
  ALTER TABLE leads VALIDATE CONSTRAINT chk_leads_phone_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_leads_company_strict') THEN
    ALTER TABLE leads ADD CONSTRAINT chk_leads_company_strict
      CHECK (company IS NULL OR company = '' OR company ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _]{1,80}$') NOT VALID;
  END IF;
  ALTER TABLE leads VALIDATE CONSTRAINT chk_leads_company_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_lead_notes_text_strict') THEN
    ALTER TABLE lead_notes ADD CONSTRAINT chk_lead_notes_text_strict
      CHECK (text ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _.,]+$' AND char_length(text) BETWEEN 1 AND 1000) NOT VALID;
  END IF;
  ALTER TABLE lead_notes VALIDATE CONSTRAINT chk_lead_notes_text_strict;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_followups_notes_strict') THEN
    ALTER TABLE followups ADD CONSTRAINT chk_followups_notes_strict
      CHECK (notes IS NULL OR notes = '' OR (notes ~ '^[[:alpha:]\u0900-\u0DFF\u0300-\u036F0-9 _.,]+$' AND char_length(notes) BETWEEN 1 AND 1000)) NOT VALID;
  END IF;
  ALTER TABLE followups VALIDATE CONSTRAINT chk_followups_notes_strict;
END $$;

INSERT INTO schema_migrations (version) VALUES ('004_data_cleanup_and_checks') ON CONFLICT (version) DO NOTHING;

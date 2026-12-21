-- 006_platform_upgrade.sql
-- Opp Hub platform upgrade (RU/EN bilingual discovery, application tracker,
-- notifications, rich opportunity metadata, source management, security fixes).
--
-- Idempotent: safe to re-run. Works on a database that has only 001-003 applied
-- (it re-creates everything 004/005 introduced) as well as on 004+005 databases.
-- Run in Supabase SQL Editor (or `supabase db push`).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 1. opportunities: discovery pipeline + rich metadata + bilingual content
-- ============================================================================
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS confidence NUMERIC(3, 2);
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS source_id TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'ru';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS raw_excerpt TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS opportunity_type TEXT DEFAULT 'other';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS organizer TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS country TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS cost_type TEXT DEFAULT 'unknown';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS age_min INTEGER;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS age_max INTEGER;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS citizenship TEXT[] DEFAULT '{}';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS allowed_countries TEXT[] DEFAULT '{}';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS international BOOLEAN DEFAULT FALSE;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS documents TEXT[] DEFAULT '{}';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS title_en TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS title_ru TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS title_kz TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS description_en TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS description_ru TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS description_kz TEXT;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS translation_status TEXT DEFAULT 'none';
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;

-- Widen legacy school-grade constraints: the platform covers ages 14-22
-- (school grades 5-11, grade 12 = university/college students, no upper age cap on opportunities).
ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_grade_min_check;
ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_grade_max_check;
ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_format_check;
ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_status_check;

ALTER TABLE opportunities
  ADD CONSTRAINT opportunities_format_check
  CHECK (format IN ('online', 'offline', 'hybrid'));
ALTER TABLE opportunities
  ADD CONSTRAINT opportunities_grade_min_check
  CHECK (grade_min IS NULL OR (grade_min >= 1 AND grade_min <= 12));
ALTER TABLE opportunities
  ADD CONSTRAINT opportunities_grade_max_check
  CHECK (grade_max IS NULL OR (grade_max >= 1 AND grade_max <= 12));
ALTER TABLE opportunities
  ADD CONSTRAINT opportunities_status_check
  CHECK (status IN ('draft', 'approved', 'rejected', 'published'));

CREATE UNIQUE INDEX IF NOT EXISTS opportunities_source_url_key
  ON opportunities (source_url) WHERE source_url IS NOT NULL;
CREATE INDEX IF NOT EXISTS opportunities_status_idx ON opportunities (status);
CREATE INDEX IF NOT EXISTS opportunities_deadline_idx ON opportunities (deadline);
CREATE INDEX IF NOT EXISTS opportunities_category_idx ON opportunities (category);
CREATE INDEX IF NOT EXISTS opportunities_type_idx ON opportunities (opportunity_type);

ALTER TABLE opportunities ENABLE ROW LEVEL SECURITY;

-- Only moderated records are publicly readable.
DROP POLICY IF EXISTS "Opportunities are viewable by everyone" ON opportunities;
DROP POLICY IF EXISTS "Admins can manage opportunities" ON opportunities;
DROP POLICY IF EXISTS "opportunities_public_read" ON opportunities;
DROP POLICY IF EXISTS "opportunities_service_write" ON opportunities;

CREATE POLICY "opportunities_public_read"
  ON opportunities FOR SELECT
  USING (status IN ('published', 'approved'));

CREATE POLICY "opportunities_service_write"
  ON opportunities FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP TRIGGER IF EXISTS update_opportunities_updated_at ON opportunities;
CREATE TRIGGER update_opportunities_updated_at
  BEFORE UPDATE ON opportunities
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

COMMENT ON COLUMN opportunities.status IS 'draft = found by discovery, awaiting moderation; published/approved = visible in catalog; rejected = hidden';
COMMENT ON COLUMN opportunities.opportunity_type IS 'olympiad | hackathon | scholarship | program | course | other';
COMMENT ON COLUMN opportunities.confidence IS 'Calibrated confidence 0..1';

-- ============================================================================
-- 2. profiles: personalization fields for ages 14-22 (school + students)
-- ============================================================================
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS age INTEGER;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS education_level TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS course_year INTEGER;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS citizenship TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS languages TEXT[] DEFAULT '{ru}';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS country_of_residence TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_grade_check;
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_age_check;

ALTER TABLE profiles
  ADD CONSTRAINT profiles_grade_check
  CHECK (grade IS NULL OR (grade >= 1 AND grade <= 12));
ALTER TABLE profiles
  ADD CONSTRAINT profiles_age_check
  CHECK (age IS NULL OR (age >= 10 AND age <= 99));

-- Prevent privilege escalation: regular users may edit their own profile,
-- but is_admin can only be changed with the service role key.
CREATE OR REPLACE FUNCTION protect_profile_admin_flag()
RETURNS TRIGGER AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    NEW.is_admin := OLD.is_admin;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS protect_profiles_admin_flag ON profiles;
CREATE TRIGGER protect_profiles_admin_flag
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION protect_profile_admin_flag();

DROP TRIGGER IF EXISTS update_profiles_updated_at ON profiles;
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================================
-- 3. saved_opportunities & application_tracker: opportunity_id is TEXT
--    so both Supabase UUID records and discovery catalog records can be saved.
-- ============================================================================
DO $$
DECLARE c RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'saved_opportunities'
      AND column_name = 'opportunity_id' AND data_type = 'uuid'
  ) THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.saved_opportunities'::regclass
        AND contype = 'f'
        AND pg_get_constraintdef(oid) ILIKE '%opportunities%'
    LOOP
      EXECUTE format('ALTER TABLE public.saved_opportunities DROP CONSTRAINT %I', c.conname);
    END LOOP;
    ALTER TABLE public.saved_opportunities ALTER COLUMN opportunity_id TYPE TEXT USING opportunity_id::text;
  END IF;
END $$;

ALTER TABLE saved_opportunities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own saved opportunities" ON saved_opportunities;
DROP POLICY IF EXISTS "Users can save opportunities" ON saved_opportunities;
DROP POLICY IF EXISTS "Users manage own saved opportunities" ON saved_opportunities;
CREATE POLICY "Users manage own saved opportunities"
  ON saved_opportunities FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS application_tracker (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  opportunity_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'interested'
    CHECK (status IN ('interested', 'planning', 'applied', 'accepted', 'rejected')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, opportunity_id)
);

DO $$
DECLARE c RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'application_tracker'
      AND column_name = 'opportunity_id' AND data_type = 'uuid'
  ) THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.application_tracker'::regclass
        AND contype = 'f'
        AND pg_get_constraintdef(oid) ILIKE '%opportunities%'
    LOOP
      EXECUTE format('ALTER TABLE public.application_tracker DROP CONSTRAINT %I', c.conname);
    END LOOP;
    ALTER TABLE public.application_tracker ALTER COLUMN opportunity_id TYPE TEXT USING opportunity_id::text;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS application_tracker_user_idx ON application_tracker (user_id);
CREATE INDEX IF NOT EXISTS application_tracker_status_idx ON application_tracker (status);

ALTER TABLE application_tracker ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own tracker entries" ON application_tracker;
CREATE POLICY "Users manage own tracker entries"
  ON application_tracker FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP TRIGGER IF EXISTS update_application_tracker_updated_at ON application_tracker;
CREATE TRIGGER update_application_tracker_updated_at
  BEFORE UPDATE ON application_tracker
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================================
-- 4. notifications (deadline reminders / status changes / new matches)
-- ============================================================================
CREATE TABLE IF NOT EXISTS notifications (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  opportunity_id TEXT,
  type TEXT NOT NULL DEFAULT 'deadline_reminder'
    CHECK (type IN ('deadline_reminder', 'status_change', 'new_match')),
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  link TEXT,
  is_read BOOLEAN DEFAULT FALSE,
  dedupe_key TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

DO $$
DECLARE c RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications'
      AND column_name = 'opportunity_id' AND data_type = 'uuid'
  ) THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.notifications'::regclass
        AND contype = 'f'
        AND pg_get_constraintdef(oid) ILIKE '%opportunities%'
    LOOP
      EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c.conname);
    END LOOP;
    ALTER TABLE public.notifications ALTER COLUMN opportunity_id TYPE TEXT USING opportunity_id::text;
  END IF;
END $$;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, is_read);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key
  ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own notifications" ON notifications;
CREATE POLICY "Users manage own notifications"
  ON notifications FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ============================================================================
-- 5. opportunity_sources (built-in + admin-added sources, run health)
-- ============================================================================
CREATE TABLE IF NOT EXISTS opportunity_sources (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'rss'
    CHECK (kind IN ('rss', 'html', 'wp', 'telegram', 'api')),
  language TEXT NOT NULL DEFAULT 'ru',
  category_hint TEXT,
  api_config JSONB,
  max_items INTEGER NOT NULL DEFAULT 12,
  min_link_text INTEGER NOT NULL DEFAULT 20,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  builtin BOOLEAN NOT NULL DEFAULT FALSE,
  last_run_at TIMESTAMPTZ,
  last_status TEXT,
  last_error TEXT,
  items_found INTEGER DEFAULT 0,
  items_published INTEGER DEFAULT 0,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE opportunity_sources ADD COLUMN IF NOT EXISTS api_config JSONB;
ALTER TABLE opportunity_sources ADD COLUMN IF NOT EXISTS builtin BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS opportunity_sources_enabled_idx ON opportunity_sources (enabled);

ALTER TABLE opportunity_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sources_public_read" ON opportunity_sources;
DROP POLICY IF EXISTS "sources_service_write" ON opportunity_sources;
CREATE POLICY "sources_service_write"
  ON opportunity_sources FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP TRIGGER IF EXISTS update_opportunity_sources_updated_at ON opportunity_sources;
CREATE TRIGGER update_opportunity_sources_updated_at
  BEFORE UPDATE ON opportunity_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================================
-- 6. discovery_runs (pipeline monitoring)
-- ============================================================================
CREATE TABLE IF NOT EXISTS discovery_runs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  trigger TEXT DEFAULT 'manual' CHECK (trigger IN ('manual', 'cron')),
  sources_used INTEGER DEFAULT 0,
  collected INTEGER DEFAULT 0,
  classified INTEGER DEFAULT 0,
  rejected_by_ai INTEGER DEFAULT 0,
  deduplicated INTEGER DEFAULT 0,
  added_to_queue INTEGER DEFAULT 0,
  published INTEGER DEFAULT 0,
  errors TEXT,
  report JSONB
);

ALTER TABLE discovery_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "discovery_runs_service_write" ON discovery_runs;
CREATE POLICY "discovery_runs_service_write"
  ON discovery_runs FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- ============================================================================
-- 7. Keep auth signup trigger idempotent
-- ============================================================================
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data->>'full_name')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

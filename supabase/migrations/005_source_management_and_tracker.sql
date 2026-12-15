-- 005_source_management_and_tracker.sql
-- Application tracker, discovery source management, profile personalization,
-- deadline notifications and discovery run statistics.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS application_tracker (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    opportunity_id UUID REFERENCES opportunities(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'interested'
      CHECK (status IN ('interested', 'planning', 'applied', 'accepted', 'rejected')),
    notes TEXT DEFAULT '',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, opportunity_id)
);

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

CREATE TABLE IF NOT EXISTS opportunity_sources (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    source_key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'rss'
      CHECK (kind IN ('rss', 'html', 'wp', 'telegram', 'api')),
    language TEXT NOT NULL DEFAULT 'ru',
    category_hint TEXT,
    max_items INTEGER NOT NULL DEFAULT 12,
    min_link_text INTEGER NOT NULL DEFAULT 20,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_run_at TIMESTAMP WITH TIME ZONE,
    last_status TEXT,
    last_error TEXT,
    items_found INTEGER DEFAULT 0,
    items_published INTEGER DEFAULT 0,
    note TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS opportunity_sources_enabled_idx ON opportunity_sources (enabled);

ALTER TABLE opportunity_sources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sources_public_read" ON opportunity_sources;
CREATE POLICY "sources_public_read"
    ON opportunity_sources FOR SELECT
    USING (TRUE);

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
-- Profile personalization: citizenship + languages + country of residence
-- ============================================================================
ALTER TABLE profiles
    ADD COLUMN IF NOT EXISTS citizenship TEXT,
    ADD COLUMN IF NOT EXISTS languages TEXT[] DEFAULT '{ru}',
    ADD COLUMN IF NOT EXISTS country_of_residence TEXT;

-- ============================================================================
-- Deadline notifications
-- ============================================================================
CREATE TABLE IF NOT EXISTS notifications (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
    opportunity_id UUID REFERENCES opportunities(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'deadline_reminder'
      CHECK (type IN ('deadline_reminder', 'status_change', 'new_match')),
    title TEXT NOT NULL,
    body TEXT DEFAULT '',
    link TEXT,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, is_read);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own notifications" ON notifications;
CREATE POLICY "Users manage own notifications"
    ON notifications FOR ALL
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- ============================================================================
-- Discovery run statistics (monitoring per stage)
-- ============================================================================
CREATE TABLE IF NOT EXISTS discovery_runs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL,
    finished_at TIMESTAMP WITH TIME ZONE,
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


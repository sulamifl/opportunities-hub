-- 004_discovery.sql
-- Прод-хранилище для AI-конвейера: модерация (draft → approved) прямо в таблице opportunities.

ALTER TABLE opportunities
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published'
    CHECK (status IN ('draft', 'approved', 'rejected', 'published')),
  ADD COLUMN IF NOT EXISTS confidence NUMERIC(3, 2)
    CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'ru',
  ADD COLUMN IF NOT EXISTS raw_excerpt TEXT;

-- Дедупликация автосбора: один и тот же URL не должен попадать в очередь дважды
CREATE UNIQUE INDEX IF NOT EXISTS opportunities_source_url_key
  ON opportunities (source_url)
  WHERE source_url IS NOT NULL;

CREATE INDEX IF NOT EXISTS opportunities_status_idx ON opportunities (status);
CREATE INDEX IF NOT EXISTS opportunities_deadline_idx ON opportunities (deadline);
CREATE INDEX IF NOT EXISTS opportunities_category_idx ON opportunities (category);

ALTER TABLE opportunities ENABLE ROW LEVEL SECURITY;

-- В каталоге видны только прошедшие модерацию записи
DROP POLICY IF EXISTS "opportunities_public_read" ON opportunities;
CREATE POLICY "opportunities_public_read"
  ON opportunities FOR SELECT
  USING (status IN ('published', 'approved'));

-- Запись/модерация — только service_role (он обходит RLS), обычным ключом нельзя
DROP POLICY IF EXISTS "opportunities_service_write" ON opportunities;
CREATE POLICY "opportunities_service_write"
  ON opportunities FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

COMMENT ON COLUMN opportunities.status IS 'draft = найдено AI, ждёт модерации; approved/published = в каталоге';
COMMENT ON COLUMN opportunities.confidence IS 'Уверенность LLM-экстрактора, 0..1';
COMMENT ON COLUMN opportunities.source_url IS 'Первоисточник; уникальный ключ дедупликации';

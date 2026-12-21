# Opp Hub — Educational Opportunity Discovery Platform

Opp Hub helps schoolchildren and students (14–22 years old, grades 1–12 and university) in Kazakhstan/CIS and worldwide find real educational opportunities: olympiads, IT hackathons and contests, scholarships and grants, summer schools and educational programs, and free online courses.

The platform collects listings from external sources automatically, extracts structured facts, validates and deduplicates them, sends them to manual moderation, and publishes only verified entries. Everything is available in Russian, English and Kazakh (RU/EN/KZ).

Built with **Next.js 16** (App Router), **React 19**, **TypeScript**, **Tailwind CSS v4**, **next-intl**, **Supabase** (PostgreSQL + Auth), and **Vitest**.

## Key Features

### Discovery pipeline
`Discovery → Collection → Extraction → Validation → Deduplication → Moderation → Publication`

- **Source connectors** — RSS/Atom (`rss`), HTML links (`html`), WordPress REST (`wp`), Telegram public web previews (`telegram`, `t.me/s/<channel>`), and external JSON APIs (`api`, configurable field paths). Sources are managed in the admin panel (add/edit/disable/delete; built-ins can be disabled but not deleted).
- **Polite and safe collection** — `robots.txt` enforcement for `OppHubBot`, per-host throttling, timeouts and response size limits, and SSRF protection (only public HTTP(S) hosts; private/loopback/link-local/metadata/link-local IPv6 and credentials in URLs are rejected, including redirects and DNS resolution).
- **Extraction** — structured fields: title, description, category, opportunity type, organizer, country/city, format, grade/age range, citizenship/allowed countries, documents, deadlines, cost/prizes, official links, language, tags. With `QWEN_API_KEY` or `OPENAI_API_KEY` the LLM extracts JSON; without keys a deterministic rule-based fallback runs. Missing data is never invented; the original source, source text excerpt and last-check date are stored.
- **Validation** — required fields, URL checks, past deadlines, inverted ranges, grade 1–12 normalization, confidence penalties; records with blocking issues are flagged and visible to the moderator.
- **Translation** — with an AI key, titles/descriptions are translated to EN/RU/KZ (`translation_status` tracks the result); without a key the pipeline reports translation as unavailable instead of inventing text.
- **Deduplication** — URL/title keys, cross-language (RU/KZ) duplicate groups, embedding similarity when available; duplicates of published entries are not re-published.
- **Moderation** — every extracted opportunity lands in the review queue as `draft`; an admin can edit fields, approve or reject, batch-review by confidence threshold, merge/remove duplicates, purge old rejections. Nothing is auto-published without review.
- **Freshness** — a second pass enriches missing deadlines from detail pages; expired published entries are withdrawn from the catalog automatically; source health and run history are recorded.

### User-facing product
- **Catalog** (`/opportunities`) — public, no registration required. Search in RU/EN (with bilingual synonym expansion) and filters: category, opportunity type, country, age, grade, format, cost (free / free or partial / paid), language, deadline window (week / month / no deadline / expired), international availability.
- **Opportunity details** (`/opportunities/[id]`) — localized page with organizer, country/format, age and grade range, cost/prizes, citizenship/allowed countries, documents, requirements, benefits, deadline, original source link, translations, save/apply actions.
- **Profile and onboarding** (`/onboarding`, `/profile`) — age, grade 1–12 / course year, education level, country of residence, optional citizenship, languages, interests, goals, interface language.
- **Personal recommendations** — deterministic scoring by age, grade, citizenship/country, interests, goals and languages; works without AI keys (`POST /api/recommendations`).
- **Favorites** — save opportunities to your profile.
- **Application Tracker** — statuses: Interested → Planning to Apply → Applied → Accepted / Rejected, with notes; grouped board on the dashboard.
- **Notifications** — deadline reminders for tracked opportunities (0–14 days before deadline) and strong new-match notifications, deduplicated; bell with unread count in the navbar, mark read / mark all read.
- **Auth** — email sign-up / sign-in via Supabase Auth; navbar auth modal, profile menu, admin link for admins.

### Admin panel (`/discovery`)
- Access with `ADMIN_TOKEN` (Authorization: Bearer / X-Admin-Token / `?token=`) or a Supabase user whose `profiles.is_admin = true`.
- Three tabs:
  - **Queue** — review drafts with confidence, validation issues, translation status, expired/international badges; inline edit; approve/reject; threshold batch actions; recalibrate confidence; run discovery for selected sources or all.
  - **Sources** — add/edit/delete sources (name, URL, kind, language, max items, category hint, note, enabled; API adapter and field paths for `api` sources); enable/disable built-ins.
  - **Monitoring** — run history, per-source health (last run/status/error/items found/published), AI configuration status, freshness notes.
- Admin API endpoints: `GET/POST /api/discover`, `PATCH /api/discover/[id]`, `GET/POST/PUT/DELETE /api/discover/sources`, `GET /api/discover/runs`, plus `/batch`, `/dedupe`, `/purge`, `/recalibrate`, `/deadlines`.
- Cron endpoint: `GET/POST /api/cron/discover` protected by `CRON_SECRET` (in production a missing `CRON_SECRET` yields 503, a wrong one 401). Schedule is defined in `vercel.json` (daily 06:00).

### Security
- User APIs (`/api/me/*`) require a verified Supabase JWT (`auth.getUser(token)`).
- Admin APIs require `ADMIN_TOKEN` or verified JWT + `profiles.is_admin`.
- Profile update sanitizes fields: `is_admin`, `id`, `email`, `created_at` cannot be changed by a user; database trigger protects `is_admin`.
- SSRF/robots/rate limits in the discovery network layer; secrets stay server-side (service role key is never exposed to the browser).
- RLS policies allow public read of published/approved opportunities and user-owned rows only.

## Getting Started

### 1. Environment
Copy `.env.example` to `.env.local` and fill in the values. Minimum for local work without Supabase: run with the file store (`.data/`); Supabase URL/anon keys are needed for real authentication and the Supabase-backed catalog.

### 2. Database migration (required for Supabase-backed features)
Apply `supabase/migrations/006_platform_upgrade.sql` in the Supabase SQL Editor (or `supabase db push`). The migration is idempotent and self-contained: it creates the extended opportunity fields (`status`, `confidence`, `source`, translations, validation, deadlines check, etc.), `opportunity_sources`, `discovery_runs`, profiles fields + admin protection, converts `saved_opportunities`/`application_tracker` `opportunity_id` to TEXT, and creates `application_tracker` and `notifications` tables.

Until the migration is applied, the app degrades gracefully: discovery and user data fall back to files in `.data/`, and Supabase catalog reads that depend on new columns are skipped.

For production with Supabase storage set:
```
DISCOVERY_STORE=supabase
SUPABASE_SERVICE_ROLE_KEY=<service_role key>
```

### 3. Run

```bash
npm install
npm run dev        # development server
# or
npm run build && npm run start -- -p 3000
```

Open http://localhost:3000 (redirects to `/ru`, `/en` or `/kz`).

### 4. Tests and checks

```bash
npm test           # 126 Vitest tests across 12 files
npx tsc --noEmit
npm run build
```

## API Overview

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `GET /api/catalog` | public | Published opportunities; supports `q`, `category`, `type`, `country`, `format`, `cost`, `language`, `age`, `grade`, `deadline`, `international`, `sort`, `limit` |
| `GET /api/catalog/[id]` | public | Single published opportunity |
| `POST /api/recommendations` | public | Personalized recommendations for a profile payload |
| `GET /api/me/profile`, `PUT /api/me/profile` | user JWT | Profile read/update |
| `GET/POST/DELETE /api/me/favorites` | user JWT | Favorites |
| `GET/POST/PATCH/DELETE /api/me/tracker` | user JWT | Application tracker |
| `GET/PATCH /api/me/notifications` | user JWT | List / mark read / mark all read |
| `/api/discover*` | admin | Moderation, sources, runs, dedupe, purge, recalibrate, deadlines |
| `GET/POST /api/cron/discover` | `CRON_SECRET` | Scheduled discovery + deadline refresh + expiration cleanup |
| `POST /api/chat` | public | Optional AI assistant over catalog (requires AI key; returns a clear message without it) |

## Notes and Limitations

- **Paid AI keys are optional.** Without `QWEN_API_KEY`/`OPENAI_API_KEY`, extraction is deterministic rule-based, translation is reported as unavailable, and the AI assistant says it is not configured. Enable paid keys only after agreeing on cost/quotas.
- **Telegram** connectors use public web previews (`t.me/s/<channel>`); availability depends on the channel and hosting region.
- **File store** (`.data/`) is intended for local development; on serverless hosting (Vercel) use `DISCOVERY_STORE=supabase` after migration 006 so data persists.
- **Demo seed data** has placeholder `example.com` links and past (2025) deadlines, so it is hidden from the public catalog by design.
- The legacy `/admin` page (direct Supabase CRUD for courses/opportunities/users) is kept from the prototype; moderation and source management live in `/discovery`.
- Discovery pipeline details and operational notes: [`docs/DISCOVERY.md`](docs/DISCOVERY.md).

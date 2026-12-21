# Деплой на Render (простой способ)

> Render — бесплатный хостинг для веб‑сервисов (750 ч/мес на бесплатном тарифе), идеально подходит для Next.js + Supabase. Ниже минимальная инструкция.

---

## 1. Подготовка

1. **Зайдите на** <https://dashboard.render.com> → **New + → Web Service**.
2. Подключите ваш Git‑репозиторий (GitHub / GitLab / Bitbucket).
3. Render определит `package.json` и предложит настройки — соглашайтесь.

---

## 2. Настройки сервиса

| Поле | Значение |
|------|----------|
| **Name** | `opp-hub` (или любое) |
| **Region** | `Frankfurt (EU Central)` или ближайший |
| **Branch** | `main` (или ваша основная ветка) |
| **Runtime** | `Node` |
| **Build Command** | `npm install && npm run build` |
| **Start Command** | `npm run start` |
| **Plan** | `Free` (или Starter $7/мес для всегда‑онлайн) |

---

## 3. Environment Variables (Environment → Add Environment Variable)

Добавьте **по одной** (Values не показываются в логах):

| Key | Value | Примечание |
|-----|-------|------------|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project>.supabase.co` | из Supabase → Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `sb_publishable_…` | public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | `sb_secret_…` | **secret** — service role, только для сервера |
| `ADMIN_TOKEN` | *(оставьте пустым или любой строкой)* | в dev не обязателен; в prod лучше задать секрет |
| `CRON_SECRET` | *(оставьте пустым или любой строкой)* | для защиты `/api/cron/discover` |
| `QWEN_API_KEY` | *(оставьте пустым)* | не используем AI — детерминированный режим |
| `OPENAI_API_KEY` | *(оставьте пустым)* | не используем AI |
| `DISCOVERY_STORE` | `supabase` | чтобы пайплайн писал в Supabase, а не в `.data/` |

> **Важно**: `SUPABASE_SERVICE_ROLE_KEY` — **Secret**, не публикуйте её. В Render это просто переменная окружения, она не попадёт в клиентский бандл.
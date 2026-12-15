# Opp Hub — Educational Opportunity Discovery Platform

Opp Hub is a web platform that helps students (grades 8–11) discover educational opportunities: competitions, olympiads, scholarships, internships, summer schools, and courses. The system automatically collects listings from external sources, extracts key details (deadlines, eligibility, format), and presents them in a clean multilingual interface (Russian, English, Kazakh).

The platform is built with **Next.js 16**, **React 19**, and **TypeScript**, with a **Supabase PostgreSQL** backend. It includes a full discovery pipeline (source → collect → extract → deduplicate → score → store), a personalization system, and an admin panel for moderation.

## Key Features

- **Real-time source collection** from RSS feeds, HTML pages, and WordPress REST APIs (Kazakh national feed “Дарын”, opportunitiescorners.com, yessenov.foundation, etc.)
- **Deterministic extraction** of opportunity fields (title, description, category, format, grade range, deadline, language) using rule-based parsing (no LLM keys required)
- **Smart deduplication** — prevents the same opportunity from appearing twice, including cross-language duplicates (ru/kz)
- **Deadline refresh** — second pass extracts missing deadlines from detailed pages
- **Application tracker** — users can mark opportunities as *interested → planning → applied → accepted/rejected*
- **Personalized filters** — filter by category, format, grade, country, language, international participation
- **Multilingual UI** — automatic routing for ru/en/kz with translations for all strings
- **Achievements & certificates** — track student progress and completed courses
- **Course catalog** — browse and enroll in async courses with progress tracking
- **AI chat assistant** (optional) — can be enabled with Qwen or OpenAI key, but core discovery works without it

## Technology Stack

- **Frontend**: Next.js 16 (app router), React 19, TypeScript, Tailwind CSS v4, next-intl for i18n
- **State & Auth**: Supabase (PostgreSQL + Auth), React hooks (`useAuth`, `useOpportunities`, `useCourses`)
- **Backend API**: Next.js server routes (`/api/*`), Row Level Security via Supabase policies
- **Discovery pipeline**: Custom modules in `src/lib/discovery/` — collect, extract, dedupe, score, recalibrate, store, run
- **Data parsing**: Rule-based extraction from HTML/RSS/WordPress feeds; deadline/grade parsing via regex; no LLM required for core functionality
- **Search**: RAG (Retrieval-Augmented Generation) with hybrid keyword + embedding similarity; optional OpenAI/Qwen embeddings
- **UI components**: Custom cards, filters, modals, skeleton loaders, glassmorphism panels
- **Deployment**: Ready for Vercel (cron endpoint `/api/cron/discover` scheduled daily at 06:00)

## Discovery Pipeline

1. **Collect** — fetch raw items from configured sources (RSS → `parseFeed`, HTML → `parseHtmlLinks`, WordPress → `parseWpPosts`). Fair-share scheduling ensures every source gets equal budget.
2. **Extract** — deterministic rules parse each item into `ExtractedOpportunity` (title, category, format, grade range, deadline, requirements, benefits, language, confidence). Falls back to deterministic parsing when no AI key is set.
3. **Deduplicate** — groups similar titles/links; published entries always win; cross-language (ru/kz) duplicates are suppressed.
4. **Score** — confidence calibration based on presence of deadline, grade info, summary length, source quality.
5. **Recalibrate** — re-run calibration on stored records (idempotent).
6. **Store** — upsert into Supabase `opportunities` table with status `draft` → admin approves → `published/approved` visible in catalog.
7. **Run** — end-to-end job (`runDiscovery`) orchestrates steps 1‑6; can be triggered manually or via cron.

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

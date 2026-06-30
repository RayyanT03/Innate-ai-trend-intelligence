# Innate AI Trend Intelligence Dashboard

A self-hostable, AI-powered **trend intelligence dashboard** for consumer-goods
categories (Home & Beauty out of the box). It generates evidence-grounded trend
cards and rich "deep-dive" briefs from live web research, sources real imagery,
and presents everything in a polished, gated dashboard with per-user editing,
PowerPoint export, and an admin/prompt-lab control surface.

It ships with **demo content**, so it looks alive the moment you start it — no
API keys or data required just to explore the UI.

---

## Highlights

- **Two trend hubs** — Home and Beauty — organised into sections (sustained,
  emerging, point-in-time, consumer mindset, retailer trends).
- **Evidence-grounded generation** — trend cards and deep-dives are produced by
  the Claude Agent SDK with live web search, then validated against their
  citations.
- **Image sourcing + quality gate** — per-trend imagery via your chosen provider
  (Perplexity / OpenAI / Gemini), screened by an LLM quality check, with curated
  local fallbacks.
- **Per-user personalisation** — promote/hide/edit cards via a lightweight
  SQLite overlay; nothing is destructive to the base content.
- **Deep-dives & export** — expandable, fully-cited briefs and one-click
  PowerPoint export of any hub.
- **Admin & prompt lab** — manage generation prompts and run experiments.
- **Static password gates** — landing-page gate + admin gate, plus hub user
  accounts.

## Cost model — $0 to run idle

The dashboard is **on-demand only**. There are **no cron jobs or background
schedulers**. Viewing the dashboard serves cached/demo content and never calls a
paid API. LLM generation and image sourcing only run when you explicitly trigger
them (from the admin panel or the CLI scripts below) **and** have the relevant
API key set. So you can run, demo, and ship the product at zero ongoing cost.

---

## Quick start

Requirements: **Node 20+** (`.nvmrc` pins 20).

```bash
npm ci
cp .env.example .env.local      # optional for viewing; needed for generation
npm run dev                     # http://localhost:3000
```

Open:

- `/` — landing gate. With no `SITE_GATE_PASSWORD` set, the dev gate password is
  `password`.
- `/home` and `/beauty` — the trend hubs (populated with demo content).
- `/admin` — admin panel (set `ADMIN_PASSWORD` in `.env.local`).

Production build:

```bash
npm run build
npm start
```

---

## Generating real trends (opt-in)

1. Set `ANTHROPIC_API_KEY` (and optionally `PERPLEXITY_API_KEY` for imagery) in
   `.env.local`.
2. Trigger generation from the **admin panel**, or run a job from the CLI:

```bash
npm run generate:section      # generate/refresh a hub section
npm run generate:deep-dive    # generate a deep-dive brief
npm run refresh               # on-demand incremental refresh (no scheduler)
```

> Out of the box the dashboard renders from bundled demo seed content. Live
> generation works standalone via the Agent SDK's web-search path. The original
> scraped-evidence corpus is **not** included; to ground generation against your
> own source library, point the evidence paths in `.env.local`
> (`TREND_EVIDENCE_*`) at your corpus. The data-collection/scraping subsystem is
> optional and disabled by default.

---

## Configuration

All configuration is via `.env.local` — see [`.env.example`](./.env.example) for
the full annotated list. Common values:

| Variable | Purpose |
| --- | --- |
| `ANTHROPIC_API_KEY` | LLM generation (only needed when generating) |
| `IMAGE_SEARCH_PROVIDER` + `PERPLEXITY_API_KEY` | Image sourcing |
| `SITE_GATE_PASSWORD` / `ADMIN_PASSWORD` | Access gates |
| `HUB_STATE_DB_PATH` | SQLite location (defaults to `./data/cache/hub-state.sqlite`) |
| `INTERNAL_JOB_TOKEN` | Shared secret for generation job routes |

Manage hub users:

```bash
npm run hub:user:create
```

---

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 ·
better-sqlite3 · Claude Agent SDK · Zod · pptxgenjs. Unit tests run on Vitest:

```bash
npm test          # vitest run
npm run typecheck # tsc --noEmit
npm run lint
```

## Deployment

Any Node host works (`npm run build` → `npm start`). The app is stateless apart
from the SQLite DB and the `data/cache` content directory, both created on first
run. Serve behind your own reverse proxy / TLS, and set the `*_COOKIE_SECURE`
flags to `1` when on HTTPS.

## License

See [`LICENSE`](./LICENSE).

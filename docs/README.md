# CostPiolet — Self-Hosted LLM Gateway

CostPiolet routes LLM requests across providers, caches semantically similar prompts, enforces per-key quotas, and tracks spend.

> **Source of truth:** `PRD.md` > `DESIGN.md` > `ARCHITECTURE.md` > `DATABASE.md` > `API.md` > `AGENTS.md` > `IMPLEMENTATION_PLAN.md`
> **Status:** Phase 2 Complete (Database & Prisma). Ready for Phase 3 — Authentication.

## Quick Start

```bash
cp .env.example .env
# Fill .env — see .env.example. Never commit .env.
docker compose up
```

- Web: http://localhost:5173
- API: http://localhost:3000
- Health: http://localhost:3000/health

## Scripts

| Command | What |
| :--- | :--- |
| `npm run dev` | Run web + api in dev (see apps/*) |
| `npm run lint` | ESLint (web + api + shared) |
| `npm run typecheck` | TypeScript strict check |
| `npm run test` | Vitest (unit + integration) |

## Docs
See `IMPLEMENTATION_PLAN.md` Phase 1 for scaffold. Active: Phase 2 — Database + Prisma. Next: Phase 3 — Authentication.

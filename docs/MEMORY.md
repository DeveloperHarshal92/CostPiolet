# MEMORY.md — CostPiolet

> **Purpose:** Compact, durable context for AI coding agents working on CostPiolet.
> **Last reviewed:** 2026-11-04
> **Status:** Phase 2 Complete & Verified. All conflicts resolved. Ready for Phase 3.

---

## 1. Project Identity

- **Project:** CostPiolet
- **Product type:** Self-hosted LLM gateway and cost-aware router.
- **Core purpose:** Route requests across LLM providers, cache semantically similar prompts, enforce per-key quotas, provide provider fallback, and track usage/spend.
- **Primary audience:** Solo developers, small startup teams, and student/portfolio builders.
- **MVP deployment model:** Self-hosted, initially developed locally with Docker Compose.
- **Current documented status:** Phase 2 (Database Foundation & Prisma Implementation) COMPLETED. Phase 3 (Authentication) is next.

## 2. Product Goals

1. Give an application one gateway endpoint for supported LLM providers.
2. Reduce repeated provider calls through semantic caching.
3. Fall back to another configured provider when a provider fails.
4. Enforce daily token quotas and rate limits per CostPiolet API key.
5. Track usage, estimated cost, latency, cache hits, and provider health in a dashboard.
6. Keep provider credentials and user data under the self-hosted deployment's control.

### MVP exclusions

- No real payment processing (Stripe/Razorpay).
- No microservices, Kubernetes, message queue, or separate worker in MVP.
- No Member/Viewer role management; Owner only.
- No Anthropic provider in MVP.
- No full observability platform or distributed tracing.
- No webhooks in MVP.
- No separate vector database or analytics database.

## 3. Intended Technology Stack

The Implementation Plan v1.4 records these as locked decisions, but several higher-priority documents still show approval as pending. See **Conflict Register** before relying on them as fully reconciled.

| Area | Documented choice |
|---|---|
| Frontend | React 19 + Vite + TypeScript + Tailwind CSS |
| Backend | Node.js + Express 5 + TypeScript |
| Validation | Zod |
| Shared validation/types | `packages/shared` |
| Database | PostgreSQL 16 |
| Vector search | pgvector |
| Database extensions | `pgvector`, `citext`, `pgcrypto` |
| ORM | Prisma |
| Cache / rate limits / quota counters | Redis 7 with ioredis |
| Embedding model | `gemini-embedding-001`, 768 dimensions |
| LLM providers | OpenAI, Gemini, Mistral; Ollama as opt-in/local fallback |
| HTTP client | Native Node.js `fetch` |
| Logging | Pino structured JSON logs |
| Testing | Vitest, Supertest, Playwright smoke tests |
| Quality | ESLint, Prettier, TypeScript strict mode |
| Local infrastructure | Docker Compose |
| Planned production deployment | Single AWS EC2 + Docker Compose + Nginx; scheduled `pg_dump` backup to S3 |

Do not add dependencies or replace technologies without explicit approval and a documented reason.

## 4. Architecture

- Use a **modular monolith** for MVP.
- One React frontend and one Express backend deployment.
- Backend modules own authentication, provider keys, CostPiolet keys, gateway routing, cache, quota, usage, and billing/usage calculations.
- PostgreSQL is the durable source of truth.
- Redis stores transient rate-limit buckets, quota counters, and cache metadata. Redis is not durable storage.
- Use module boundaries to preserve the option of extracting services later. Do not create microservices now.
- No message queue or separate worker in MVP.

## 5. Data Model and Privacy Rules

The documented MVP database has exactly six core tables:

1. `users`
2. `refresh_tokens`
3. `provider_keys`
4. `api_keys`
5. `usage_logs`
6. `cache_entries`

Important rules:

- IDs are UUID v4.
- Database tables and columns use `snake_case`.
- Provider API keys are encrypted at rest.
- CostPiolet API keys are hashed server-side; show the full key only once at creation/regeneration.
- Refresh tokens are opaque, hashed in the database, and delivered only through an HttpOnly cookie.
- Full prompt text belongs only in `cache_entries.prompt_text`.
- Never add `prompt_text` to `usage_logs`.
- Never expose provider keys, full CostPiolet keys after creation, refresh tokens, JWT secrets, encryption keys, or key-hashing pepper to the frontend or logs.
- Redis loss must not mean durable user, key, or usage data loss.
- Enforce ownership and authorization on the server for every relevant query.
- Dashboard resource access by another user should return 404 as specified in the API contract.
- Cache lookup must be scoped to the relevant `api_key_id`.

## 6. Authentication and API Boundaries

There are two separate authentication systems. Never mix them.

### Dashboard API

- Base path: `/api/v1/*`
- Auth: JWT access token (15 minutes).
- Refresh: opaque refresh token (7 days), HttpOnly cookie, rotation on refresh.
- Access token payload contains `user_id` only.
- Refresh tokens are never returned in JSON.

### Gateway API

- Base path: `/v1/*`
- Auth: CostPiolet API key using `Authorization: Bearer cp_...`.
- Validate by hashing the presented key with the configured pepper and comparing against the stored hash.
- A gateway key is scoped to its own `api_key_id` and owning `user_id`.
- A JWT must never authenticate a Gateway API request; a CostPiolet key must never authenticate a Dashboard API request.

### API conventions

- JSON responses.
- Versioning in URL path.
- No trailing slash.
- UUID v4 IDs in URLs.
- Timestamps are ISO 8601 UTC.
- Money is represented as numbers in USD.
- Tokens and latency are integers.
- Keep response shapes stable; return `null` for fields with no value where the API contract requires it.
- Follow API.md error codes, HTTP statuses, and response envelope. Never return HTTP 200 for an error.

## 7. Code Quality and Agent Rules

AGENTS.md is binding for coding-agent behaviour.

- Inspect the existing file, imports, related code, and tests before editing.
- Read the relevant project documentation before implementation.
- Reuse existing components, hooks, services, and helpers.
- Do not make unrelated changes or drive-by refactors.
- Do not add dependencies without approval.
- TypeScript strict mode is mandatory.
- Do not use `any`, `@ts-ignore`, or unchecked type assertions.
- Never commit secrets or log sensitive values.
- Use Pino in the backend; do not leave `console.log` in committed code.
- Keep functions focused; split functions longer than 50 lines where appropriate.
- Keep files focused; split files over 300 lines by responsibility where appropriate.
- Use early returns and avoid deep nesting.
- Follow naming conventions:
  - React components: `PascalCase.tsx`
  - Other files and folders: `kebab-case`
  - Variables/functions: `camelCase`
  - Constants: `UPPER_SNAKE_CASE`
  - Types/interfaces: `PascalCase`
  - DB tables/columns: `snake_case`
  - Environment variables: `UPPER_SNAKE_CASE`
- Comments should explain why, not restate what. Document non-obvious business rules and security boundaries.
- Every feature/change requires tests. Do not skip tests.
- Do not silently change product scope, architecture, data model, API contracts, or design rules.

## 8. Design Direction

Follow DESIGN.md.

- Developer-tool interface: quiet, precise, trustworthy, and information-dense but readable.
- Default app theme is light, with a dark sidebar. A dark-theme toggle is out of MVP scope.
- Prioritize spend, cache hit-rate, latency, provider health, and clear failure states.
- Use colour to communicate status, not decoration.
- Reuse the specified buttons, inputs, cards, badges, modals, toasts, tabs, skeletons, and empty states.
- Avoid decorative gradients, glassmorphism, animated backgrounds, stock imagery, 3D illustrations, and marketing-style dashboard visuals.
- Use skeleton loading states; stream Playground responses incrementally.
- Do not use optimistic UI for revoke/delete actions.
- Follow the documented responsive and accessibility requirements.

## 9. Local Development Conventions

Documented ports:

| Service | Address |
|---|---|
| Web | `http://localhost:5173` |
| API | `http://localhost:3000` |
| Health | `http://localhost:3000/health` |
| PostgreSQL | `localhost:5432` |
| Redis | `localhost:6379` |

- Copy `.env.example` to `.env`; never commit `.env`.
- `process.env` should be read only inside `apps/api/src/config/env.ts`.
- Use the least-privilege PostgreSQL application user `costpiolet`; do not connect the application as the `postgres` superuser.
- `/health` must check real dependencies and report degraded/unavailable services without crashing the process.
- Root scripts documented in README: `npm run dev`, `npm run lint`, `npm run typecheck`, `npm run test`.

## 10. Implementation Roadmap

According to IMPLEMENTATION_PLAN.md v1.4:

1. Phase 1: Project scaffold, DevOps foundation, secret hygiene.
2. Phase 2: Database schema, Prisma, and core config.
3. Phase 3: Authentication.
4. Phase 4: Provider keys and CostPiolet key management.
5. Phase 5A: Gateway core, routing, and streaming.
6. Phase 5B: Quota, rate limiting, and security guardrails.
7. Phase 6: Semantic cache (pgvector).
8. Phase 7: Dashboard API and usage analytics.
9. Phase 8A: Frontend shell, design tokens, and auth views.
10. Phase 8B: Core dashboard pages and management views.
11. Phase 9: Playground, Ollama fallback, and E2E smoke testing.
12. Phase 10: Production Docker, load testing, and EC2 deployment.
13. Phase 11: Should-have features, password reset, and final documentation.

The roadmap describes Phase 1 as scaffold and Phase 2 as database. FEATURE.md is an older/conflicting phase-specific brief that calls database work Phase 1. Confirm which phase numbering is active before executing that brief.

## 11. Conflict Register — Must Resolve

Do not silently guess or treat contradictory documents as synchronized.

### C1. Product name spelling — RESOLVED & APPROVED
- Canonical name: **CostPiolet** (owner approved).
- Database prefix: `cp_`.
- Updated in PRD, ARCHITECTURE, DATABASE, API, and FEATURE.

### C2. Approval status of architecture decisions — RESOLVED & APPROVED
- Owner has explicitly approved:
  - Product name: CostPiolet
  - Modular Monolith architecture
  - PostgreSQL 16 + pgvector, citext, pgcrypto
  - Prisma ORM
  - Gemini Embeddings (768 dimensions)
  - Exactly 6 core database tables in Phase 2
  - SHA-256 + pepper API key hashing, SHA-256 refresh tokens, AES-256-GCM provider key encryption
  - Prompt text stored only in `cache_entries`
- Updated in PRD, ARCHITECTURE, DATABASE, and API.

### C3. Phase numbering — RESOLVED & APPROVED
- Active roadmap: Phase 1 = Scaffold & DevOps; Phase 2 = Database & Prisma; Phase 3 = Auth.
- Synchronized across README, FEATURE.md, and IMPLEMENTATION_PLAN.md.

### C4. Source-of-truth hierarchy — ESTABLISHED
- PRD: Product requirements.
- DESIGN: UI/UX specifications.
- ARCHITECTURE: System architecture.
- DATABASE: Database contract.
- API: API contract.
- AGENTS: Development rules and safety requirements.
- IMPLEMENTATION_PLAN: Approved implementation roadmap.
- FEATURE: Current phase execution specification.
- MEMORY: Compact project context and known conflicts.

### C5. DESIGN filename

- Uploaded file is named `DESIGN(9).md`, while the project docs consistently refer to `DESIGN.md`.

**Action:** Confirm the actual repository filename. Do not create duplicate design documents just to match the upload's local filename.

### C6. FEATURE.md migration path

- FEATURE.md specifies `apps/api/prisma/migrations/20261104_init/migration.sql`.
- IMPLEMENTATION_PLAN.md Phase 2 says migrations live under `apps/api/prisma/migrations/*` and Phase 2 owns database work.
- A fixed migration directory name should be checked against the actual migration workflow before use.

**Action:** Follow the active Prisma migration workflow and avoid manually assuming a migration folder name if the repo already has migrations.

## 12. Required Agent Workflow

For every task:

1. Identify the active phase and exact requested scope.
2. Read this memory file and the relevant source documents.
3. Inspect the current repository structure and all files/tests related to the task.
4. Check for conflicts between the requested change and PRD, DESIGN, ARCHITECTURE, DATABASE, API, and AGENTS.
5. If a conflict affects correctness or security, stop and ask the owner rather than guessing.
6. Implement only the requested scope.
7. Add/update tests required by AGENTS.md and the relevant feature plan.
8. Run relevant tests, lint, and typecheck.
9. Report changed files, decisions, commands run, test results, and any unresolved issues.
10. Never claim a test, migration, deployment, or verification passed unless it was actually run and observed.

## 13. How to Use This File

- Treat this file as a **quick context index**, not a replacement for the detailed specifications.
- PRD defines product behaviour and MVP scope.
- DESIGN defines visual behaviour and UI standards.
- ARCHITECTURE defines system structure and technology boundaries.
- DATABASE defines schema, constraints, ownership, and sensitive-data handling.
- API defines endpoint contracts, auth boundaries, request/response formats, and errors.
- AGENTS defines mandatory coding-agent rules.
- IMPLEMENTATION_PLAN defines the phase-by-phase execution plan, subject to the conflict register above.
- FEATURE defines the currently supplied feature brief, subject to phase-numbering reconciliation.
- README defines current quick-start instructions and the documented project status.

When this file conflicts with a source document, do not silently choose. Follow the documented hierarchy and raise the conflict.

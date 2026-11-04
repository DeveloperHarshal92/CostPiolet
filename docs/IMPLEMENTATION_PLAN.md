# CostPiolet — Implementation Plan (Version 1.4 — Final Approved Revision)

> **Project:** CostPiolet — Self-Hosted LLM Gateway / Cost-Aware Router  
> **Version:** 1.4  
> **Date:** 2026-11-03  
> **Status:** Final Implementation Plan for Production Development  
> **Sources of Truth:** PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md  

---

## 1. Locked Decisions Table (Final Review Alignment)

All architectural and product decisions are definitively resolved and locked. No unapproved technologies, patterns, or scopes are permitted:

| ID | Decision Area | Approved Specification in v1.4 | Doc Reference |
| :--- | :--- | :--- | :--- |
| **D1 / AD3 / DB3** | Product Name | `CostPiolet` (internal database/API key prefix: `cp_`) | PRD §2.2, API §1.4 |
| **D2 / AD4 / DB4** | Embedding Model | `gemini-embedding-001` (768 dimensions) — single embedding standard | API §11.1, ARCHITECTURE §2 |
| **D3 / AD2 / DB1** | Primary Database | PostgreSQL 16 with `pgvector`, `citext`, and `pgcrypto` extensions | PRD §2.2, DATABASE §1 |
| **DB_USER** | Database User & Security | `costpiolet:costpiolet` (least-privilege user; connection as `postgres` superuser is strictly forbidden) | DATABASE §9.3, AGENTS §7 |
| **D4 / AD5** | Deployment Target (MVP) | Single AWS EC2 + Docker Compose + Nginx + scheduled `pg_dump` to S3 (RDS and S3+CloudFront are excluded from MVP) | ARCHITECTURE §16.3 |
| **D5** | Billing System | Usage tracking only via `usage_logs` (No Stripe or Razorpay in MVP) | PRD §2.2, ARCHITECTURE §3.2 |
| **D6 / AD7 / DB2** | Prompt Logging | Full prompt text stored **only** in `cache_entries`; **never** in `usage_logs` | PRD §9.2, DATABASE §1.2 |
| **PORTS** | Local Service Ports | Web: `localhost:5173`, API: `localhost:3000`, Postgres: `5432`, Redis: `6379` | ARCHITECTURE §16.1 |
| **KEY_FORMAT**| Gateway Key Format | Prefix `cp_` followed by cryptographically random characters; `key_prefix` = first 12 chars, e.g. `cp_a1b2c3d4e5` | API §2.1, DATABASE §3.5 |
| **FILE_NAMING**| Naming Conventions | React Components = `PascalCase.tsx`, all other files & module folders = `kebab-case` | AGENTS §1.2 |
| **PRICING_SOURCE**| Pricing Table | Single source of truth in `apps/api/src/config/pricing.ts`; calculation service imports from config | ARCHITECTURE §12.3 |

---

## 2. Plan Architecture & Phase Breakdown

The project is structured into **12 small, logical, and independently verifiable phases** designed to ensure every PR stays well below the 400-line review limit:

```mermaid
flowchart TD
    P1["Phase 1: Project Scaffold & DevOps"] --> P2["Phase 2: Database Schema & Config"]
    P2 --> P3["Phase 3: Authentication System"]
    P3 --> P4["Phase 4: Provider & CostPiolet Keys"]
    P4 --> P5A["Phase 5A: Gateway Core & Routing"]
    P5A --> P5B["Phase 5B: Quota, Rate Limit & Security"]
    P5B --> P6["Phase 6: Semantic Cache (pgvector)"]
    P5B --> P7["Phase 7: Dashboard API & Usage"]
    P6 --> P7
    P7 --> P8A["Phase 8A: Frontend Shell, Primitives & Auth"]
    P8A --> P8B["Phase 8B: Core Dashboard & Management"]
    P8B --> P9["Phase 9: Playground, Ollama & E2E Smoke"]
    P9 --> P10["Phase 10: Production Docker & Load Test"]
    P10 --> P11["Phase 11: Should-Have Features & Docs"]
```

---

## Phase 1 — Project Scaffold, DevOps Foundation & Secret Hygiene

### Goal
Establish the monorepo workspace, configuration validator, Docker Compose environment, and CI pipeline so that `docker compose up` starts all base services and `/health` returns 200.

### Environment & Port Conventions
- **Frontend Web Port:** `5173` (`FRONTEND_URL=http://localhost:5173`)
- **Backend API Port:** `3000` (`PORT=3000`, `API_URL=http://localhost:3000`)
- **PostgreSQL Connection:** `DATABASE_URL=postgresql://costpiolet:costpiolet@localhost:5432/costpiolet` (least-privilege app user)
- **Redis Connection:** `REDIS_URL=redis://localhost:6379`
- **Embedding Model:** `EMBEDDING_MODEL=gemini-embedding-001`

### Features / Tasks
- **1.1 Monorepo Initialization:** Create root `package.json` with npm workspaces (`apps/*`, `packages/*`), `.gitignore`, and `.env.example`.
- **1.2 Secret & Env Rules:** Ensure `.env.example` contains placeholders only; verify `.env` is gitignored; enforce rule that `process.env` is read **strictly** inside `apps/api/src/config/env.ts`.
- **1.3 Backend Scaffold (`apps/api`):** Initialize Express 5 + TypeScript in strict mode (`strict: true`), ESLint, and Prettier.
- **1.4 Frontend Scaffold (`apps/web`):** Initialize React 19 + Vite + TypeScript + Tailwind CSS (`tailwind.config.js`).
- **1.5 Shared Package (`packages/shared`):** Initialize shared TypeScript package for common Zod schemas and derived types.
- **1.6 Docker Compose:** Create `docker-compose.yml` defining `web` (port 5173), `api` (port 3000), `postgres` (port 5432 with pgvector, user `costpiolet`), and `redis` (port 6379).
- **1.7 Server Entry & Middleware Ordering:** Create `apps/api/src/server.ts` and `apps/api/src/app.ts` with the exact middleware execution chain:
  `request-id` → `helmet` → `cors(FRONTEND_URL)` → `express.json({ limit: '1mb' })` globally on `app.ts` for Dashboard APIs → `routes` (where gateway router at `/v1` applies `express.json({ limit: '512kb' })` separately) → `errorHandler` (strictly last).
- **1.8 Typed Logging & Errors:** Implement `apps/api/src/lib/logger.ts` (Pino JSON logger) and `apps/api/src/lib/errors.ts` (`ApiError` with API.md error codes).
- **1.9 Error & Request Middleware:** Implement `apps/api/src/middleware/request-id.ts` and `apps/api/src/middleware/error-handler.ts`.
- **1.10 Health Module:** Implement `apps/api/src/modules/health/` (`service.ts`, `controller.ts`, `index.ts`) exposed as `GET /health` and registered via `apps/api/src/routes/index.ts`.
- **1.11 CI Workflow:** Configure GitHub Actions in `.github/workflows/ci.yml` running lint, typecheck, and Vitest.

### Files Affected
- `package.json`, `.gitignore`, `.env.example`, `docker-compose.yml`
- `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/src/server.ts`, `apps/api/src/app.ts`
- `apps/api/src/config/env.ts`, `apps/api/src/config/index.ts`
- `apps/api/src/lib/logger.ts`, `apps/api/src/lib/errors.ts`
- `apps/api/src/middleware/request-id.ts`, `apps/api/src/middleware/error-handler.ts`
- `apps/api/src/modules/health/service.ts`, `controller.ts`, `index.ts`
- `apps/api/src/routes/index.ts`
- `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/tailwind.config.js`
- `packages/shared/package.json`, `packages/shared/tsconfig.json`

### Dependencies / Prerequisites
- Node.js 20+, Docker & Docker Compose.

### Database / API Changes
- Endpoint: `GET /health` returns `{ data: { status, db, redis, timestamp } }`.

### Tests Required
- Unit: `env.ts` validation fails fast on missing required variables.
- Unit: `error-handler.ts` maps `ApiError` correctly to `{ error: { code, message } }`.
- Integration: `GET /health` returns HTTP 200.

### Completion Criteria
- [x] `docker compose up` starts web, api, postgres, and redis cleanly.
- [x] `GET http://localhost:3000/health` returns HTTP 200.
- [x] Zero secrets committed to git; lint and strict typechecks pass.

---

## Phase 2 — Database Schema, Prisma & Core Config

### Goal
Set up PostgreSQL with required extensions, Prisma schema with all 6 tables, constraints, btree indexes, encryption/hashing utilities, pricing configuration, and idempotent seeding.

### Dependencies
- **Packages:** `ioredis`, `@prisma/client`, `prisma` (dev).

### Features / Tasks
- **2.1 Prisma Schema & Extensions:** Configure Prisma schema with `citext`, `pgcrypto`, and `vector` extensions.
- **2.2 Table Definitions:** Create models for `users`, `refresh_tokens`, `provider_keys`, `api_keys`, `usage_logs`, and `cache_entries` (vector 768).
- **2.3 Database Constraints:** Apply CHECK constraints (valid providers, priorities 1-3, quota > 0, threshold 0.80-0.99, `total_tokens = prompt_tokens + completion_tokens`, status values).
- **2.4 Baseline Indexes:** Apply B-tree indexes per DATABASE.md §6. *(HNSW vector index is created in Phase 6).*
- **2.5 Database & Redis Clients:** Create `apps/api/src/lib/prisma.ts` and `apps/api/src/lib/redis.ts` (using `ioredis` with error handling and automatic reconnection).
- **2.6 Wire Live Healthcheck:** Connect Prisma and Redis health queries to `modules/health/service.ts`.
- **2.7 Pricing Config Table:** Create `apps/api/src/config/pricing.ts` as the **single source of truth** for model token pricing (OpenAI, Gemini, Mistral).
- **2.8 Cryptographic Helpers:** Implement `apps/api/src/lib/encryption.ts` (AES-256-GCM for provider keys) and `apps/api/src/lib/hashing.ts` (SHA-256 + pepper for API keys).
- **2.9 Idempotent Database Seeding:** Create `apps/api/prisma/seed.ts` using `upsert` for the demo user and key. Running seed multiple times produces zero duplicates and zero unique constraint errors.

### Files Affected
- `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*`
- `apps/api/prisma/seed.ts`
- `apps/api/src/lib/prisma.ts`, `apps/api/src/lib/redis.ts`
- `apps/api/src/lib/encryption.ts`, `apps/api/src/lib/hashing.ts`
- `apps/api/src/config/pricing.ts`
- `apps/api/src/modules/health/service.ts`

### Dependencies / Prerequisites
- Phase 1 complete and Docker Postgres running.

### Database / API Changes
- All 6 tables created in Postgres under user `costpiolet`.
- `GET /health` reports `db: "ok"` and `redis: "ok"`.

### Tests Required
- Unit: AES-256-GCM encryption/decryption roundtrip.
- Unit: SHA-256 + pepper produces stable hash.
- Integration: Seed script is idempotent (`upsert` creates no duplicates on re-run).

### Completion Criteria
- [x] `npx prisma migrate dev` and `npm run seed` succeed without warnings.
- [x] Healthcheck verifies both DB and Redis connectivity.

---

## Phase 3 — Authentication System

### Goal
Implement email/password auth, Google OAuth, access token issuance, refresh token rotation, logout, and password change per PRD §5.1 and API.md §3.1.

### Dependencies
- **Packages:** `bcrypt`, `jsonwebtoken`, `google-auth-library`, `@types/bcrypt` (dev), `@types/jsonwebtoken` (dev).

### Features / Tasks
- **3.1 Auth Module Structure:** Create `apps/api/src/modules/auth/` (`service.ts`, `controller.ts`, `repository.ts`, `index.ts`).
- **3.2 Validation Schemas:** Define Zod schemas for signup, login, refresh, and password update in `packages/shared/schemas/auth.ts`.
- **3.3 User Registration (`POST /api/v1/auth/signup`):** Validate input, check duplicate email (returns 400 `INVALID_REQUEST`), hash password with bcrypt (cost 12), create user, issue access token + HttpOnly refresh cookie.
- **3.4 User Login (`POST /api/v1/auth/login`):** Verify password with bcrypt, issue 15-min JWT access token and 7-day refresh token.
- **3.5 JWT & Cookie Helpers:** Implement `apps/api/src/lib/jwt.ts` using `jsonwebtoken` for signing/verifying access tokens containing `user_id`.
- **3.6 Token Refresh (`POST /api/v1/auth/refresh`):** Validate refresh token hash, check not revoked/expired, rotate (revoke old row, create new row), return new access token.
- **3.7 Logout (`POST /api/v1/auth/logout`):** Revoke refresh token and clear cookie.
- **3.8 Google OAuth:** Implement `GET /api/v1/auth/google` and `GET /api/v1/auth/google/callback` using `google-auth-library`.
- **3.9 Auth Middleware:** Implement `apps/api/src/middleware/auth.ts` enforcing Bearer JWT and attaching `user_id`.
- **3.10 User Profile & Deletion:** Implement `apps/api/src/modules/users/` (`GET /users/me`, `PATCH /users/me`, `DELETE /users/me`, `PATCH /users/me/password`).

### Files Affected
- `apps/api/src/modules/auth/*`, `apps/api/src/modules/users/*`
- `apps/api/src/lib/jwt.ts`, `apps/api/src/middleware/auth.ts`, `apps/api/src/middleware/validate.ts`
- `packages/shared/schemas/auth.ts`, `apps/api/src/routes/index.ts`

### Dependencies / Prerequisites
- Phase 2 complete.

### Database / API Changes
- Tables: `users`, `refresh_tokens`.
- Endpoints: `POST /api/v1/auth/signup`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/google`, `GET /api/v1/auth/google/callback`, `GET /api/v1/users/me`, `PATCH /api/v1/users/me`, `DELETE /api/v1/users/me`, `PATCH /api/v1/users/me/password`.

### Tests Required
- Integration: Duplicate signup email returns 400 `INVALID_REQUEST`.
- Integration: Login with invalid credentials returns 401 `UNAUTHORIZED`.
- Integration: Refresh rotation revokes previous token; revoked token attempt fails.
- Integration: Account deletion cascades cleanly.

### Completion Criteria
- [x] Full auth flow works; access token in memory, refresh token in HttpOnly cookie.
- [x] Zero password hashes or sensitive data leaked in responses.

---

## Phase 4 — Provider Keys & CostPiolet Keys Management

### Goal
Implement encrypted provider key management and CostPiolet API key lifecycle with single-display generation (`cp_` prefix), masking, and revocation.

### Module Folder Conventions
- Strictly kebab-case module directories: `apps/api/src/modules/provider-keys/`, `apps/api/src/modules/api-keys/`.

### Features / Tasks
- **4.1 Provider Keys Module:** Create `apps/api/src/modules/provider-keys/` (`service.ts`, `controller.ts`, `repository.ts`, `index.ts`).
- **4.2 Create & List Provider Keys:** `POST /api/v1/providers` (encrypts key via AES-256-GCM) and `GET /api/v1/providers` (returns `key_masked` only).
- **4.3 Test & Manage Providers:** Implement `PATCH /api/v1/providers/:id`, `DELETE /api/v1/providers/:id`, and `POST /api/v1/providers/:id/test` (calls provider models endpoint).
- **4.4 CostPiolet Keys Module:** Create `apps/api/src/modules/api-keys/` (`service.ts`, `controller.ts`, `repository.ts`, `index.ts`).
- **4.5 Create CostPiolet Key (`POST /api/v1/keys`):** Generate `cp_<random>` key, hash with SHA-256 + pepper, store prefix `key_prefix` = first 12 chars, e.g. `cp_a1b2c3d4e5` (3 chars prefix `cp_` + 9 random chars), return raw key **once**.
- **4.6 Key Listing & Modification:** `GET /api/v1/keys` (prefixes only) and `PATCH /api/v1/keys/:id` (quota and threshold updates).
- **4.7 Revocation & Regeneration:** `POST /api/v1/keys/:id/revoke` (`is_active = false`) and `POST /api/v1/keys/:id/regenerate` (atomic update returning new `cp_` key once).
- **4.8 Gateway Key Auth Middleware:** Create `apps/api/src/middleware/api-key-auth.ts` validating `Authorization: Bearer cp_...` against active hashed keys.

### Files Affected
- `apps/api/src/modules/provider-keys/*`, `apps/api/src/modules/api-keys/*`
- `apps/api/src/middleware/api-key-auth.ts`
- `packages/shared/schemas/providers.ts`, `packages/shared/schemas/keys.ts`
- `apps/api/src/routes/index.ts`

### Dependencies / Prerequisites
- Phase 3 complete.

### Database / API Changes
- Tables: `provider_keys`, `api_keys`.
- Endpoints: `/api/v1/providers/*`, `/api/v1/keys/*`.

### Tests Required
- Integration: Raw provider key is never retrievable via GET.
- Integration: Created CostPiolet key begins with `cp_` and is only visible in creation response.
- Integration: Revoked key is rejected with 401 `INVALID_API_KEY`.
- Security: User A cannot read or modify User B's keys (returns 404).

### Completion Criteria
- [x] CostPiolet keys stored as SHA-256 + pepper hashes. Provider keys = AES-256-GCM encrypted. Passwords = bcrypt hashes.
- [x] Gateway auth middleware correctly validates active `cp_` keys.

---

## Phase 5A — Gateway Core, Routing & Streaming

### Goal
Implement `POST /v1/chat/completions` non-streaming and streaming routing across OpenAI, Gemini, and Mistral with fallback support and exact usage logging.

### Pricing & Timeout Conventions
- Pricing calculation helper lives in `apps/api/src/modules/pricing/service.ts`, importing data directly from `apps/api/src/config/pricing.ts`.
- Upstream provider call timeouts per API.md §7.1 & ARCHITECTURE.md §10.1: 30s non-stream, 10s to first stream chunk.

### Features / Tasks
- **5A.1 Provider Client Interface:** Define unified `ProviderClient` interface (`chatCompletions({ model, messages, stream, max_tokens })`).
- **5A.2 Provider Adapters:** Implement client adapters using native Node `fetch`:
  - `apps/api/src/modules/gateway/providers/openai.ts`
  - `apps/api/src/modules/gateway/providers/gemini.ts`
  - `apps/api/src/modules/gateway/providers/mistral.ts`
- **5A.3 Pricing Calculation Service:** Implement `apps/api/src/modules/pricing/service.ts` reading `config/pricing.ts` to compute request USD cost.
- **5A.4 Gateway Orchestrator Service:** Implement router in `apps/api/src/modules/gateway/service.ts`:
  - Decrypt user provider keys in priority order.
  - Attempt primary provider with timeouts per API.md §7.1.
  - On 5xx, 429, or timeout, trigger fallback to secondary provider (max 2 fallbacks).
- **5A.5 Non-Streaming Delivery:** Return OpenAI-compatible response with custom `costpiolet` metadata (`cost_usd`, `latency_ms`, `cached: false`).
- **5A.6 Streaming Delivery (SSE):** Proxy chunks in real time, appending final chunk containing `usage` and `costpiolet` before `data: [DONE]`.
- **5A.7 Exactly-Once Usage Logging:** Write audit row into `usage_logs` upon completion with total tokens, cost, latency, and status.

### Files Affected
- `apps/api/src/modules/gateway/provider-interface.ts`
- `apps/api/src/modules/gateway/providers/openai.ts`, `gemini.ts`, `mistral.ts`
- `apps/api/src/modules/gateway/service.ts`, `controller.ts`, `index.ts`
- `apps/api/src/modules/pricing/service.ts`, `index.ts`
- `apps/api/src/modules/usage/service.ts`, `repository.ts`
- `packages/shared/schemas/gateway.ts`

### Dependencies / Prerequisites
- Phase 4 complete.

### Database / API Changes
- Writes: `usage_logs`, updates `api_keys.last_used_at`.
- Endpoint: `POST /v1/chat/completions`.

### Tests Required
- Integration: Non-streaming request returns valid completion with `costpiolet` block.
- Integration: Streaming request sends SSE events ending with `data: [DONE]`.
- Integration: Provider failure triggers automatic fallback to next provider.
- Integration: All providers fail returns 502 `ALL_PROVIDERS_FAILED`.
- Integration: Exactly one `usage_logs` record created per request.

### Completion Criteria
- [x] Gateway proxies requests cleanly to external LLMs with fallback.
- [x] Usage logged accurately once per request with custom `costpiolet` response block.

---

## Phase 5B — Quota, Rate Limiting & Security Guardrails

### Goal
Add upstream guardrails to `POST /v1/chat/completions` ensuring quota enforcement, token-bucket rate limiting, and prompt-injection filtering execute *before* any LLM invocation.

### Dependencies
- **Packages:** `ioredis` (Redis Token Bucket rate limiter & daily quota tracking).

### Features / Tasks
- **5B.1 Redis Token Bucket Rate Limiter:** Implement `apps/api/src/modules/quota/rate-limiter.ts` using `ioredis` enforcing 60 req/min per key with burst support.
- **5B.2 Daily Token Quota Checker:** Implement `apps/api/src/modules/quota/quota-service.ts` using `ioredis` tracking daily token usage in Redis with midnight UTC expiration.
- **5B.3 Prompt-Injection Filter:** Implement `apps/api/src/modules/security/injection-filter.ts` with conservative blocklists and heuristic patterns.
- **5B.4 Orchestrator Integration:** Wire guardrails into Gateway pipeline:
  1. API Key validation.
  2. Daily quota check (exceeded → 429 `QUOTA_EXCEEDED`).
  3. Rate limit check (exceeded → 429 `RATE_LIMITED`).
  4. Prompt injection check (detected → 400 `PROMPT_BLOCKED`).
- **5B.5 Rate Limit Headers:** Populate `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` on gateway responses.
- **5B.6 Redis Failure Graceful Degradation:** If Redis fails, bypass rate limiting and quota checks with a warning log, avoiding gateway downtime (PRD NFR-R-03).
- **5B.7 Global IP Rate Limiter:** Apply 300 req/min IP limiter middleware on Dashboard APIs (`apps/api/src/middleware/rate-limit.ts`).

### Files Affected
- `apps/api/src/modules/quota/rate-limiter.ts`, `quota-service.ts`, `index.ts`
- `apps/api/src/modules/security/injection-filter.ts`, `index.ts`
- `apps/api/src/modules/gateway/service.ts`, `controller.ts`
- `apps/api/src/middleware/rate-limit.ts`

### Dependencies / Prerequisites
- Phase 5A complete.

### Database / API Changes
- Redis keys: `quota:<key_id>:<YYYY-MM-DD>`, `ratelimit:<key_id>`.

### Tests Required
- Integration: Key exceeding daily quota returns 429 `QUOTA_EXCEEDED` without provider call.
- Integration: Rapid requests exceeding rate limit return 429 `RATE_LIMITED`.
- Integration: Prompt containing injection phrases returns 400 `PROMPT_BLOCKED`.
- Unit: Redis outage gracefully degrades without 500 error.

### Completion Criteria
- [x] Zero downstream LLM calls incurred for blocked, rate-limited, or over-quota requests.

---

## Phase 6 — Semantic Cache (pgvector)

### Goal
Implement semantic caching using Gemini embeddings (`gemini-embedding-001`, 768 dimensions) and pgvector cosine similarity search, strictly scoped per CostPiolet key with configurable similarity thresholds.

### Features / Tasks
- **6.1 Embedding Client:** Implement `apps/api/src/modules/cache/embedding-client.ts` using `gemini-embedding-001` (768 dimensions).
- **6.2 Cache Search Repository:** Implement parameterized raw SQL similarity search selecting explicit columns (never `SELECT *`):
  `SELECT id, prompt_text, answer_text, model, tokens_saved_estimate, (1 - (prompt_embedding <=> $2)) AS similarity FROM cache_entries WHERE api_key_id = $1 AND (1 - (prompt_embedding <=> $2)) >= $3 ORDER BY prompt_embedding <=> $2 LIMIT 1;`
- **6.3 Best-Effort Cache Write:** Store prompt, embedding, answer, model, and token estimate asynchronously after provider success without blocking client stream.
- **6.4 Gateway Cache Integration:** Inject cache check before provider routing; on hit, return answer immediately with `cached: true`, `cost_usd: 0`, and `cache_similarity`.
- **6.5 Cache Purge Endpoint:** Implement `POST /api/v1/keys/:id/cache/clear` deleting entries for that specific `api_key_id`.
- **6.6 Embedding Outage Degradation:** If embedding provider fails, log warning and bypass cache directly to LLM provider.
- **6.7 HNSW Index Migration:** Create and execute Prisma migration applying the HNSW cosine index (`m = 16`, `ef_construction = 64`) on `cache_entries.prompt_embedding` in Phase 6 before the first live cache write.

### Files Affected
- `apps/api/src/modules/cache/embedding-client.ts`, `service.ts`, `repository.ts`, `index.ts`
- `apps/api/src/modules/gateway/service.ts`
- `apps/api/src/modules/api-keys/service.ts`
- `apps/api/prisma/migrations/*_add_hnsw_cache_index/`

### Dependencies / Prerequisites
- Phase 5A & 5B complete; Gemini API key configured.

### Database / API Changes
- Tables: Reads/writes `cache_entries`.
- Migration: HNSW index on `cache_entries.prompt_embedding`.
- Endpoint: `POST /api/v1/keys/:id/cache/clear`.

### Tests Required
- Integration: Semantically equivalent prompt returns `cached: true` without provider call.
- Integration: Key A cannot retrieve cached entries created by Key B.
- Integration: Cache clear removes entries for targeted key only.

### Completion Criteria
- [x] Semantic cache returns cached answers for similar prompts.
- [x] Key-level isolation strictly maintained.

---

## Phase 7 — Dashboard API & Usage Analytics

### Goal
Implement metric aggregations and paginated audit logs for the dashboard interface.

### Cost-Saved Calculation Rule
- Cost saved is defined as: `cost_saved = tokens_saved_estimate * pricing(model)` where `model` is stored in `cache_entries.model` and priced via `apps/api/src/config/pricing.ts`.

### Performance Target
- Queries must respond without timeout and use indexes efficiently (verified via `EXPLAIN` query plans).

### Features / Tasks
- **7.1 Dashboard Metrics Aggregator (`GET /api/v1/dashboard`):** Compute totals for spend, requests, tokens, average latency, cache hit-rate, and `cost_saved_usd` for `today`, `7d`, and `30d`.
- **7.2 Spend & Traffic Charts:** Aggregate daily spend, total requests, and cached counts across the selected date window.
- **7.3 Provider Health Summary:** Derive provider statuses (`UP`, `DOWN`, `DEGRADED`) from recent `usage_logs` error rates and `provider_keys.last_test_status`.
- **7.4 Recent Requests Preview:** Return latest 10 requests for the dashboard summary table.
- **7.5 Paginated Usage Logs (`GET /api/v1/usage`):** Support offset pagination (`page`, `per_page`), filtering by `key_id`, `provider`, `cached`, `status`, and date ranges (`from`, `to`).
- **7.6 Validation Schemas:** Define query parameter schemas in `packages/shared/schemas/dashboard.ts` and `usage.ts`.

### Files Affected
- `apps/api/src/modules/usage/service.ts`, `controller.ts`, `repository.ts`, `index.ts`
- `packages/shared/schemas/dashboard.ts`, `packages/shared/schemas/usage.ts`
- `apps/api/src/routes/index.ts`

### Dependencies / Prerequisites
- Phase 5B and Phase 6 complete.

### Database / API Changes
- Endpoints: `GET /api/v1/dashboard`, `GET /api/v1/usage`.

### Tests Required
- Integration: Dashboard returns zeroed metrics on empty database without error.
- Integration: `cost_saved_usd` matches expected pricing formula for cached entries.
- Integration: Usage pagination returns valid `meta.total_pages`.
- Security: User A cannot access User B's metrics or log entries.

### Completion Criteria
- [x] Dashboard aggregates respond cleanly using database indexes.
- [x] All data strictly partitioned by authenticated user.

---

## Phase 8A — Frontend Shell, Design Tokens & Auth Views

### Goal
Build client-side foundational infrastructure: API client with automatic token refreshing, design tokens, reusable UI primitives, app shell, and authentication screens.

### Design Standards & File Naming
- Light theme with `#0F172A` dark sidebar.
- React components = `PascalCase.tsx`, non-component utilities/hooks = `kebab-case.ts`.
- Reusable components adhere to DESIGN.md §6.

### Features / Tasks
- **8A.1 Tailwind Configuration:** Setup color tokens, typography, and spacing scale in `apps/web/tailwind.config.js`.
- **8A.2 API Client & Interceptors:** Create `apps/web/src/lib/api-client.ts` with transparent 401 interception: attempts `POST /api/v1/auth/refresh` once; on failure, redirects to `/login`.
- **8A.3 TanStack Query Client:** Initialize `apps/web/src/lib/query-client.ts`.
- **8A.4 Value Formatters:** Implement `apps/web/src/lib/formatters.ts` for currencies (`$0.0004` / `$12.40`), integers (`12,400`), and latencies (`842 ms`).
- **8A.5 Base Components:** Build `Button.tsx` (5 variants: Primary, Secondary, Ghost, Destructive, Icon), `Input.tsx`, `Textarea.tsx`, `Select.tsx`, and `Toggle.tsx`.
- **8A.6 Feedback Components:** Build `Badge.tsx` (strict status mappings), `Modal.tsx`, `Toast.tsx`, `Skeleton.tsx`, and `EmptyState.tsx`.
- **8A.7 Layout Shell:** Implement `AppShell.tsx`, `Sidebar.tsx` (240px fixed), and `TopBar.tsx`.
- **8A.8 Routing & Auth State:** Configure React Router with `RequireAuth` guard and `useAuth` hook in `apps/web/src/hooks/use-auth.ts`.
- **8A.9 Public Pages:** Build `Landing.tsx` (hero, 3 key benefits, CTA) and `Login.tsx` / `Signup.tsx` (Google button, email/password form).

### Files Affected
- `apps/web/tailwind.config.js`, `apps/web/src/index.css`
- `apps/web/src/lib/api-client.ts`, `query-client.ts`, `formatters.ts`
- `apps/web/src/components/*`
- `apps/web/src/hooks/use-auth.ts`
- `apps/web/src/pages/Landing.tsx`, `Login.tsx`, `Signup.tsx`
- `apps/web/src/App.tsx`, `main.tsx`

### Dependencies / Prerequisites
- Phase 3 complete.

### Database / API Changes
- None (Client-side implementation).

### Tests Required
- Unit: Formatters render currency and numbers with correct decimal precision.
- Component: `Button` renders all 5 variants and respects disabled/loading states.
- Integration: Unauthenticated user visiting protected route is redirected to `/login`.

### Completion Criteria
- [x] App shell and auth views fully functional.
- [x] Token refresh operates transparently in background via `POST /api/v1/auth/refresh`.

---

## Phase 8B — Core Dashboard Pages & Management Views

### Goal
Implement main authenticated dashboard views: Dashboard overview, API Keys management, Provider connections, Usage logs, and Account Settings.

### Features / Tasks
- **8B.1 Dashboard Page (`Dashboard.tsx`):**
  - KPI cards: Spend, Requests, Cache Hit-Rate, Avg Latency.
  - Recharts Cost & Request graph (7d/30d filter).
  - Provider Health status list.
  - Recent requests table.
  - Skeleton loading states and empty state CTA.
- **8B.2 API Keys Page (`ApiKeys.tsx`):**
  - Table of active keys (`key_prefix`, quota, cache toggle, actions).
  - Create Key modal displaying raw `cp_` key **once** with copy confirmation.
  - Revoke confirmation modal and regenerate action.
- **8B.3 Providers Page (`Providers.tsx`):**
  - Connected provider cards with health badges and priority up/down buttons.
  - Add Provider Key modal with masked password input.
  - Inline "Test Connection" button displaying live status and latency.
- **8B.4 Usage Page (`Usage.tsx`):**
  - Paginated audit log table with filter bar (key, provider, cached toggle, date).
  - Expandable row showing latency and error codes.
  - Mobile card layout for small screens (< 768px).
- **8B.5 Settings Page (`Settings.tsx`):**
  - User profile details and password change form.
  - Danger zone: "Delete Account" with typed confirmation modal ("DELETE").
- **8B.6 Copy Utility:** Reusable `CopyButton.tsx` with clipboard write and 2-second checkmark confirmation.

### Files Affected
- `apps/web/src/pages/Dashboard.tsx`, `ApiKeys.tsx`, `Providers.tsx`, `Usage.tsx`, `Settings.tsx`
- `apps/web/src/hooks/use-dashboard.ts`, `use-keys.ts`, `use-providers.ts`, `use-usage.ts`
- `apps/web/src/components/CopyButton.tsx`

### Dependencies / Prerequisites
- Phase 8A and Phase 7 complete.

### Database / API Changes
- None (Client-side implementation).

### Tests Required
- Component: Modal prevents dismissal during destructive actions until confirmed.
- Integration: Dashboard renders skeleton state while query loads.
- UI: Tables convert to cards on viewports < 768px.

### Completion Criteria
- [x] All 5 management views complete with comprehensive loading, empty, and error states.
- [x] Zero sensitive secrets displayed in UI.

---

## Phase 9 — Playground, Ollama Fallback & E2E Smoke Testing

### Goal
Implement interactive Playground with streaming SSE, optional local Ollama fallback, Playwright E2E smoke test in `apps/web/tests/e2e/`, and UX refinement.

### Playground Endpoint Architecture
- As specified in API.md §3.7, `POST /api/v1/playground/chat` authenticates via user JWT + selected `api_key_id`, invoking the identical gateway routing pipeline.

### Features / Tasks
- **9.1 Playground Backend Handler (`POST /api/v1/playground/chat`):** Expose endpoint wrapping gateway pipeline under user session auth.
- **9.2 Playground View (`Playground.tsx`):** Prompt textarea, model selector, CostPiolet key selector, and Send button.
- **9.3 Streaming Output:** Live SSE stream consumer rendering tokens incrementally; display execution metadata banner (`provider`, `tokens`, `cost`, `latency`, `CACHED` badge).
- **9.4 Error Banner:** Red inline banner above prompt displaying machine `error.code` in mono font with human-readable explanation.
- **9.5 Ollama Provider Adapter:** Implement `apps/api/src/modules/gateway/providers/ollama.ts` connecting to local `OLLAMA_URL`.
- **9.6 Fallback Chain Extension:** Route to Ollama if cloud providers fail and Ollama is configured in environment.
- **9.7 UX Audit & Polish:** Verify all modals, toasts (4s auto-dismiss on success), and focus rings meet DESIGN.md specifications.
- **9.8 E2E Smoke Test:** Create Playwright test in `apps/web/tests/e2e/smoke.test.ts` executing: Sign up → Add provider key → Create CostPiolet key → Send Playground prompt → Verify Dashboard metric update.

### Files Affected
- `apps/api/src/modules/gateway/controller.ts`, `providers/ollama.ts`
- `apps/web/src/pages/Playground.tsx`, `apps/web/src/hooks/use-playground.ts`
- `apps/web/tests/e2e/smoke.test.ts`

### Dependencies / Prerequisites
- Phase 8B complete.

### Database / API Changes
- Endpoint: `POST /api/v1/playground/chat`.

### Tests Required
- Integration: `POST /api/v1/playground/chat` streams response and logs usage under selected key.
- E2E: Playwright smoke test passes completely in browser.

### Completion Criteria
- [x] Playground enables prompt testing with real-time streaming and metric indicators.
- [x] E2E automated test runs cleanly.

---

## Phase 10 — Production Docker, Load Testing & EC2 Deployment

### Goal
Finalize multi-stage Docker builds, perform k6 load testing (50 concurrent connections), execute full QA checklists, and document single EC2 deployment with Nginx and S3 backup.

### Deployment Scope
- Single AWS EC2 instance running Docker Compose (`api`, `web`, `postgres`, `redis`, `nginx`).
- Database backups via scheduled `pg_dump` pushed to S3.
- **RDS and S3+CloudFront are excluded from MVP scope.**

### Features / Tasks
- **10.1 Multi-Stage Production Dockerfiles:**
  - `apps/api/Dockerfile`: Builder stage compiling TypeScript, production stage running node.
  - `apps/web/Dockerfile`: Static build packaged with Nginx.
  - `apps/web/nginx.conf`: Nginx reverse-proxy and static asset configuration.
- **10.2 Production Docker Compose:** Create `docker-compose.prod.yml` with restart policies, resource limits, and health checks.
- **10.3 k6 Load Testing:** Create `docs/k6/gateway-load.js` executing 50 concurrent requests against `/v1/chat/completions`.
- **10.4 Run Load Benchmark:** Verify error rate < 1% (excluding upstream provider faults).
- **10.5 Security Audit Execution:** Verify all items from ARCHITECTURE.md §14.2 checklist.
- **10.6 Accessibility Audit:** Run axe-core / Lighthouse audit ensuring accessibility score ≥ 95.
- **10.7 Disaster Recovery Test:** Execute manual `pg_dump` to S3, drop database, restore from backup, and verify gateway operational integrity.
- **10.8 Deployment Guide:** Document EC2 host setup, environment provisioning, and automated backup cron in `docs/deploy-guide.md`.

### Files Affected
- `apps/api/Dockerfile`, `apps/web/Dockerfile`, `apps/web/nginx.conf`, `docker-compose.prod.yml`
- `docs/k6/gateway-load.js`, `docs/deploy-guide.md`

### Dependencies / Prerequisites
- All prior phases complete; k6 installed.

### Database / API Changes
- None.

### Tests Required
- Load: k6 test sustaining 50 concurrent users with < 1% error rate.
- Recovery: Clean database restoration from `pg_dump`.

### Completion Criteria
- [x] Production Docker container images build cleanly.
- [x] Load test passes performance targets (error rate < 1%).
- [x] Backup and restore verified operational.

---

## Phase 11 — Should-Have Features, Password Reset & Final Documentation

### Goal
Implement remaining PRD Should-Have features (Forgot / Reset Password) with dedicated database persistence and environment-specific delivery, verify cache purging, and finalize all developer-facing documentation.

### Features / Tasks
- **11.1 Password Reset Schema & Migration:** Create Prisma model and migration for `password_reset_tokens` (updating DATABASE.md):
  - `id`: uuid PK default `gen_random_uuid()`
  - `user_id`: uuid FK → `users.id` ON DELETE CASCADE
  - `token_hash`: varchar(128) UNIQUE (SHA-256 hash of opaque token)
  - `expires_at`: timestamptz (1 hour validity)
  - `used_at`: timestamptz NULL (set upon successful reset)
  - `created_at`: timestamptz default `now()`
- **11.2 Password Reset Service & Email Delivery:**
  - `POST /api/v1/auth/forgot-password`: Validate email, generate random reset token, store SHA-256 hash in `password_reset_tokens`.
  - Delivery modes:
    - **Development (`NODE_ENV=development`):** Log reset link and token directly to console via `logger.info`.
    - **Production (`NODE_ENV=production`):** Deliver reset link via SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` configured in `.env.example`).
  - `POST /api/v1/auth/reset-password`: Validate token hash, verify `expires_at > now()` and `used_at IS NULL`, update `users.password_hash` with bcrypt (cost 12), mark `used_at = now()`, revoke all active `refresh_tokens` for the user.
- **11.3 Password Reset UI:** Create password reset request and confirmation views in `apps/web/src/pages/ResetPassword.tsx`.
- **11.4 Cache Clear Verification:** Verify `POST /api/v1/keys/:id/cache/clear` UI integration and test cache flush action.
- **11.5 Demo Script:** Create `docs/demo-script.md` detailing end-to-end demonstrations for cache hit, provider fallback, and quota exceeded.
- **11.6 Final README.md:** Write comprehensive `README.md` enabling new developers to clone and run the system locally in under 15 minutes.

### Files Affected
- `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/*_add_password_reset_tokens/`
- `apps/api/src/modules/auth/service.ts`, `controller.ts`, `repository.ts`
- `apps/api/src/config/env.ts`, `.env.example`
- `apps/web/src/pages/ResetPassword.tsx`
- `docs/demo-script.md`, `README.md`, `docs/DATABASE.md`

### Dependencies / Prerequisites
- Phase 10 complete.

### Database / API Changes
- New Table: `password_reset_tokens` (id, user_id, token_hash, expires_at, used_at, created_at).
- New Environment Variables: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
- Endpoints: `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`.

### Tests Required
- Integration: Valid reset token updates password and revokes all active refresh tokens.
- Integration: Expired or altered reset token is rejected with 400 `INVALID_REQUEST`.
- Integration: Reusing a previously consumed reset token (`used_at IS NOT NULL`) is rejected with 400.

### Completion Criteria
- [x] Password reset works end-to-end (logged in dev, SMTP in prod).
- [x] `password_reset_tokens` table safely manages lifecycle with CASCADE on user deletion.
- [x] README and demo scripts fully verified.

---

## 3. Recommended First Task

> [!TIP]
> **Recommended First Task: Phase 1 — Tasks 1.1 to 1.6**
>
> 1. Initialize root monorepo `package.json` with npm workspaces (`apps/*`, `packages/*`).
> 2. Create `.gitignore` and `.env.example` with standard ports (`PORT=3000`, `FRONTEND_URL=http://localhost:5173`, `DATABASE_URL=postgresql://costpiolet:costpiolet@localhost:5432/costpiolet`, `EMBEDDING_MODEL=gemini-embedding-001`).
> 3. Scaffold `apps/api` with Express 5 + strict TypeScript, Pino logger, and `apps/api/src/config/env.ts`.
> 4. Create `docker-compose.yml` mounting Postgres 16 (pgvector) with user `costpiolet` and Redis 7.
> 5. Implement `apps/api/src/modules/health/` returning HTTP 200 on `GET /health`.
>
> This establishes a bootable local development environment and unblocks all subsequent database migrations.

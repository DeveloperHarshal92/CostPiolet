# CostPiolet — ARCHITECTURE.md

> **Version:** 1.0 — Draft for Approval
> **Status:** Ready for Review
> **Source of Truth:** PRD.md v1.0 + DESIGN.md v1.0 override this file on product behaviour and visual design. This file overrides any prior chat architecture sketches on how to build it.
> **Audience:** Coding Agent, Reviewer, Future Maintainer
> **Product:** CostPiolet — Self-Hosted LLM Gateway / Cost-Aware Router
> **Principle:** Simplest reliable architecture that satisfies MVP. No premature microservices. No premature Kubernetes. Scale only when measured need exists.

---

## 1. Architecture Summary

### 1.1 One-Paragraph Architecture
CostPiolet is a **modular monolith**, not microservices, for MVP.

- **One Next.js / React frontend** (see Decision AD1) for Dashboard, Playground, Keys, Providers, Usage, Settings.
- **One Express backend** that owns Auth, Keys, Gateway, Cache, Quota, Usage, and Billing logic as separate modules inside one deployable.
- **One Postgres database** (with pgvector) for all durable data.
- **One Redis instance** for rate limiting, cache metadata, and quota counters.
- **Docker Compose** runs all of it locally with one command.

> If a future need forces a split (e.g. Eval Worker load in Project 2), split by module boundary defined in Section 4. Do not split in MVP.

### 1.2 Why NOT Microservices in MVP
- PRD MVP has ~5 bounded contexts but low traffic (single user / small team, 50 concurrent requests target).
- Microservices add network failure modes, distributed transactions, and deploy complexity with no MVP benefit.
- A modular monolith gives the same separation (modules + clear boundaries) with one deployable, one log stream, one database transaction.
- **Rule:** Do not create a separate service, repo, or deployable in MVP unless this document explicitly says so.

### 1.3 Diagram — High Level (Text)

```
Browser (React / Next.js)
        |
        | HTTPS + JWT (Access Token)
        v
Express API (Modular Monolith)
  |-- Auth Module
  |-- Keys Module
  |-- Gateway Module  --> Provider Clients (OpenAI / Gemini / Mistral / Ollama)
  |-- Cache Module    --> Embedding Provider + pgvector
  |-- Quota Module    --> Redis
  |-- Usage Module    --> Postgres
        |
        +--> Postgres + pgvector (durable data)
        +--> Redis (rate limit + quota + cache metadata)
        +--> Provider APIs (external)
```

> No other services in MVP. No message queue in MVP. No separate worker in MVP.

---

## 2. Decisions Requiring Approval

| ID | Decision | Options | Recommended | Status |
| :--- | :--- | :--- | :--- | :--- |
| **AD1** | Frontend framework | React 19 + Vite (per PRD Week 3) / Next.js 15 App Router | React 19 + Vite — CostPiolet is a dashboard, not a marketing / SEO site. | **APPROVED** |
| **AD2** | Primary database | MongoDB / Postgres + pgvector | Postgres 16 + pgvector (with citext, pgcrypto) | **APPROVED** |
| **AD3** | Product name spelling | CostPiolet / CostPilot | CostPiolet (canonical brand name) | **APPROVED** |
| **AD4** | Embedding provider | Gemini Embeddings / OpenAI Embeddings / Ollama local | Gemini Embeddings (768 dimensions, gemini-embedding-001) | **APPROVED** |
| **AD5** | Deployment for MVP demo | Local Docker Compose only / + AWS EC2 + S3 + CloudFront in Week 3 | Local Docker for MVP logic, AWS in Week 3 | **NEEDS APPROVAL** |
| **AD6** | Message queue | None / BullMQ + Redis | None in MVP. Modular Monolith. Gateway is synchronous + streaming. | **APPROVED** |
| **AD7** | Full prompt logging | Store only in CacheEntry / Also in UsageLog | Only in CacheEntry (prompt privacy). Never in UsageLog. | **APPROVED** |

> Coding agent must NOT decide AD1–AD7 on its own. Use recommended values only if owner marks them as “use recommended”.

---

## 3. Recommended Tech Stack with Reasoning

### 3.1 Stack Table

| Layer | Choice | Why This Choice | What It Replaces / Why Not The Alternative |
| :--- | :--- | :--- | :--- |
| **Frontend** | React 19 + Vite + TypeScript + Tailwind CSS | Fast dev, matches owner's existing skills (Luxurisen, CodeSpace), sufficient for a dashboard. No SSR needed. | Not Next.js — no SEO need, keeps Project 1 vs Project 2 distinct (see AD1). |
| **Backend** | Node.js + Express 5 + TypeScript | Owner knows Express deeply. Fastify is 95% similar but adds learning cost for zero MVP benefit. | Not Fastify — avoid new framework in MVP. Not NestJS — too much ceremony for MVP. |
| **Validation** | Zod | Single source for request + env validation. Type-safe errors. | Not Joi / Yup — Zod + TS is cleaner. |
| **Auth** | JWT (Access 15 min) + Refresh Token (7 days, hashed, rotatable) + Google OAuth + bcrypt | Matches PRD and owner's known stack. Simple, standard, auditable. | Not sessions — stateless gateway needs JWT. Not Auth0 / Clerk — self-hosted, no vendor lock-in. |
| **Database** | Postgres 16 + pgvector | One DB for users, keys, usage, billing, and vector search. ACID for billing. | Not MongoDB — billing + vector search are cleaner in Postgres. Not separate vector DB — overkill for MVP. |
| **ORM / Query** | Prisma | Type-safe, migrations, easy pgvector raw query escape hatch. | Not raw SQL everywhere — migrations matter. Not Drizzle — Prisma is more familiar for this team. |
| **Cache / Rate Limit** | Redis 7 (ioredis) | Token Bucket + quota counters + cache metadata. Fast, standard. | Not in-memory — gateway must be stateless / multi-instance safe. |
| **Embeddings** | Gemini Embeddings (MVP) | Low cost, good quality. One provider in MVP. | Not OpenAI Embeddings — higher cost. Not local-only — quality / setup friction. See AD4. |
| **LLM Providers** | OpenAI + Gemini + Mistral + Ollama (opt-in) | Covers PRD. Ollama is local fallback only. | Not Anthropic in MVP — add Post-MVP via provider interface. |
| **HTTP Client** | Native `fetch` (Node 20+) | No extra dependency. Supports streaming. | Not axios — fetch is enough and avoids extra config. |
| **Testing** | Vitest + Supertest + Playwright (E2E, smoke only) | Fast unit + integration. Playwright only for critical flows (login → create key → playground). | Not Jest — Vitest is faster with Vite/TS. Not full E2E suite in MVP. |
| **Lint / Format** | ESLint + Prettier + TypeScript strict | Consistency. Strict TS catches billing / quota bugs early. | — |
| **Container** | Docker + Docker Compose | One command local setup. Matches owner's Docker skill. | Not Kubernetes in MVP — single EC2 / Compose is enough for demo. |
| **Deploy (Week 3)** | AWS EC2 (backend + frontend) + S3 + CloudFront (frontend static) | Matches owner's AWS skill. Cheap for demo. | Not Vercel / ECS in MVP — EC2 + Compose is simpler to reason about. |
| **Logs** | Pino (JSON structured logs) | Fast, structured, request_id correlation. | Not Winston — Pino is faster and JSON-first. |

### 3.2 Explicitly NOT Used in MVP

| Rejected | Why |
| :--- | :--- |
| Microservices / separate repos | See Section 1.2. Modular monolith instead. |
| Kubernetes / Helm / Argo CD | No MVP need. Single EC2 + Compose is enough. Future only. |
| Message queue (BullMQ / RabbitMQ / SQS) | Gateway is sync + streaming. No async jobs in MVP. |
| GraphQL / tRPC / gRPC | REST + JSON is enough. One API style for MVP. |
| WebSockets / Socket.io | Streaming uses SSE / chunked fetch, not WebSockets. |
| ORM-less raw SQL everywhere | Prisma for migrations + types. Raw SQL only for pgvector query. |
| Separate vector DB (Pinecone / Qdrant) | pgvector in Postgres is enough for MVP scale. |
| Payment provider (Stripe / Razorpay) | Out-of-scope per PRD. Usage tracking only. |
| OTel / Grafana / Prometheus | Basic health + structured logs in MVP. Full observability is Post-MVP. |

> If coding agent wants to add any rejected item, it must flag it and get approval. Do not add silently.

---

## 4. Frontend / Backend Architecture

### 4.1 Frontend Architecture

**Structure (Logical, not file paths — see Section 5 for folders):**
- **App Shell:** Sidebar (240px, dark) + Top bar (56px) + Content (max 1200px). Per DESIGN.md Section 5.2.
- **Pages:** Landing, Login/Signup, Dashboard, Playground, API Keys, Providers, Usage, Settings.
- **State:**
  - **Server state:** TanStack Query (React Query) for all API data (dashboard, keys, usage, providers). No manual `useEffect` fetching.
  - **Client state:** Zustand or React Context for auth user, sidebar, toast, modal. Do not use Redux in MVP.
  - **Form state:** React Hook Form + Zod. No uncontrolled forms.
- **API Client:** Single `apiClient` module. Attaches Access Token, handles 401 → refresh → retry once → redirect to Login if refresh fails. All pages use this client, never raw `fetch` in components.
- **Routing:** React Router. Protected routes via `RequireAuth` wrapper. Public routes: Landing, Login, Signup.
- **Charts:** Recharts (one library only). Bars / lines only. No pie charts in MVP.
- **No global state for gateway streaming:** Playground streaming is local component state.

**Frontend Rules:**
- No business logic in components. Components render + call hooks. Hooks call `apiClient`.
- No secrets in frontend code. No provider API keys in frontend. Frontend only ever sees masked prefixes.
- Every page implements loading (skeleton) + empty + error states per DESIGN.md Section 8.

### 4.2 Backend Architecture — Modular Monolith

**One Express app, modules with strict boundaries:**

| Module | Owns | Must NOT Own |
| :--- | :--- | :--- |
| `auth` | Signup, login, Google OAuth, JWT issue/verify, refresh, logout, password hashing | Gateway routing, billing |
| `users` | Profile, settings, delete account | Keys, usage |
| `providerKeys` | CRUD for provider keys, encryption, priority, test connection | CostPiolet key logic |
| `apiKeys` | CRUD for CostPiolet keys, hashing, quota config, cache config, revoke/regenerate | Provider key logic |
| `gateway` | `POST /v1/chat/completions`, validation, orchestration: quota → cache → provider → fallback → log | Direct DB writes for usage (calls `usage` module) |
| `cache` | Embedding, pgvector search, cache read/write/clear, similarity threshold | Provider calls, billing |
| `quota` | Token Bucket rate limit, daily quota check/increment via Redis | Cache, provider calls |
| `usage` | UsageLog writes, cost calculation from Pricing config, aggregates for dashboard | Gateway orchestration |
| `pricing` | Pricing table (model → price per 1M tokens), cost calculation helper | DB writes |
| `security` | Prompt-injection filter, input sanitisation, rate-limit middleware wiring | Business logic |
| `health` | `GET /health`, DB + Redis checks | — |

**Module Rules:**
- Modules communicate via exported functions, not via HTTP to each other.
- Modules never import each other's internal files. Only import from module's public `index` / `service`.
- Gateway orchestrates. It calls `quota.check()`, `cache.lookup()`, `provider.call()`, `usage.log()`. It does not contain cache or billing SQL.
- All DB access goes through Prisma. No direct `pg` client except pgvector raw query in `cache` module.

### 4.3 Separation: MVP vs Future Scalability

| Concern | MVP (Now) | Future (Only If Needed) |
| :--- | :--- | :--- |
| Services | 1 backend deployable | Split `gateway` into its own service if gateway CPU becomes bottleneck |
| Queue | None. Sync + streaming. | Add BullMQ if eval / async jobs appear (Project 2) |
| Workers | None | Add worker if cache embedding becomes slow |
| Infra | Docker Compose + single EC2 | ECS / EKS only if traffic / HA requires it |
| Observability | Pino JSON logs + `/health` | OTel + Grafana + alerts |
| Multi-tenancy | Single workspace, Owner only | Orgs / Member / Viewer roles |

> Do not build the Future column in MVP. Keep module boundaries clean so a future split is a move, not a rewrite.

---

## 5. Folder Structure

> This is the recommended structure. Coding agent must follow it. Do not invent a second structure without approval. No code in this document — names only.

```
costpiolet/
├── README.md
├── PRD.md
├── DESIGN.md
├── ARCHITECTURE.md
├── docker-compose.yml
├── .env.example
├── .gitignore
│
├── apps/
│   ├── web/                          # React 19 + Vite + TS + Tailwind
│   │   ├── src/
│   │   │   ├── pages/                # Landing, Login, Dashboard, Playground, ApiKeys, Providers, Usage, Settings
│   │   │   ├── components/           # Reusable UI: Button, Input, Card, Badge, Modal, Toast, Skeleton, EmptyState
│   │   │   ├── hooks/                # useAuth, useDashboard, useKeys, useProviders, useUsage, usePlayground
│   │   │   ├── lib/                  # apiClient, queryClient, formatters (cost, tokens, latency)
│   │   │   ├── App.tsx
│   │   │   └── main.tsx
│   │   └── package.json
│   │
│   └── api/                          # Express 5 + TS — Modular Monolith
│       ├── src/
│       │   ├── app.ts                # Express app wiring, middleware order
│       │   ├── server.ts             # Listen only, no logic
│       │   ├── config/               # env, pricing, providers, constants
│       │   ├── middleware/           # auth, rateLimit, errorHandler, requestId, validate
│       │   ├── modules/
│       │   │   ├── auth/
│       │   │   ├── users/
│       │   │   ├── providerKeys/
│       │   │   ├── apiKeys/
│       │   │   ├── gateway/
│       │   │   ├── cache/
│       │   │   ├── quota/
│       │   │   ├── usage/
│       │   │   ├── pricing/
│       │   │   ├── security/
│       │   │   └── health/
│       │   ├── lib/                  # prisma client, redis client, logger (Pino), encryption, errors
│       │   └── routes/               # Route registration only, thin handlers -> module services
│       ├── prisma/
│       │   ├── schema.prisma
│       │   └── migrations/
│       ├── tests/
│       │   ├── unit/
│       │   ├── integration/
│       │   └── e2e/                 # Playwright smoke only
│       └── package.json
│
├── packages/
│   └── shared/                       # Shared types + Zod schemas used by web + api
│       ├── schemas/
│       └── types/
│
└── docs/
    ├── demo-script.md                # How to demo: cache hit, fallback, quota
    └── k6/
        └── gateway-load.js           # Load test script (config only, no app logic)
```

### 5.1 Folder Rules
- `apps/web` never imports from `apps/api`. `apps/api` never imports from `apps/web`. Shared code lives in `packages/shared` only.
- `routes/` is thin: validate → call module service → return response. No business logic in routes.
- `modules/<name>/` contains: `service.ts` (logic), `controller.ts` (HTTP mapping), `repository.ts` (DB access), `index.ts` (public exports). No cross-module deep imports.
- `config/` is the only place that reads `process.env` directly. Everything else imports from `config`.

---

## 6. Data Flow

### 6.1 Auth Flow — Login / Refresh

```
User -> POST /auth/login (email + password) or /auth/google/callback
  -> Auth Module verifies credentials
  -> Issues Access Token (JWT, 15 min) + Refresh Token (random, hashed, 7 days)
  -> Frontend stores Access in memory, Refresh in HttpOnly cookie
  -> On 401, frontend calls POST /auth/refresh
  -> Auth verifies Refresh hash + not revoked -> issues new Access
  -> On logout, POST /auth/logout revokes Refresh
```

**Rules:**
- Access Token is JWT, contains `user_id` only. No roles in MVP beyond Owner. No secrets in JWT.
- Refresh Token is opaque random string, stored hashed in DB. Never JWT.
- Refresh rotation: Old refresh is revoked when a new one is issued.

### 6.2 Gateway Flow — Chat Completion (Core Flow)

```
Client -> POST /v1/chat/completions
  Header: Authorization: Bearer <CostPiolet_Key>
  Body: { model, messages, stream, max_tokens? }

1. Auth Middleware: Hash CostPiolet key, lookup ApiKey, check is_active
   - Fail -> 401 INVALID_API_KEY

2. Quota Module: Redis check
   - Daily token quota exceeded -> 429 QUOTA_EXCEEDED (no LLM call)
   - Rate limit exceeded -> 429 RATE_LIMITED (no LLM call)

3. Security Module: Prompt-injection filter
   - Flagged -> 400 PROMPT_BLOCKED (no LLM call)

4. Cache Module: If cache_enabled
   - Compute embedding for last user message
   - pgvector search within same api_key_id, similarity >= threshold
   - Hit -> Return cached answer + { cached: true, cache_similarity }
   - Miss -> Continue

5. Gateway Module: Provider routing
   - Try providers in priority order (max 2 fallbacks)
   - Stream or non-stream per request.stream
   - On provider 5xx / timeout / 429 -> try next provider

6. Usage Module: Log exactly once
   - provider, model, tokens, cost_usd (from Pricing), latency_ms, cached, status
   - If cached, cost_usd = 0, tokens = cached tokens estimate
   - Increment Redis quota counter only for non-cached calls

7. Response: JSON (non-stream) or SSE chunks (stream)
   - Non-stream includes usage, cost_usd, latency_ms, provider, model, cached
   - Stream includes final usage chunk at end, then cache write
```

> **Exactly-once logging rule:** Usage is logged once per client request, even if fallback occurred. Fallback attempts are logged as internal events, not as separate usage rows.

### 6.3 Cache Write Flow
```
After successful non-cached response:
  -> Cache Module stores: prompt_text, prompt_embedding, answer_text, model, api_key_id
  -> Cache write is best-effort. If it fails, log warning, do NOT fail the client response.
  -> Cache write must NOT block streaming response.
```

### 6.4 Dashboard Flow
```
Frontend (TanStack Query) -> GET /api/dashboard?range=7d
  -> Usage Module aggregates from Postgres: spend, requests, avg latency, cache hit-rate, cost saved
  -> Provider health: from recent UsageLogs + last_test_status in ProviderKeys
  -> Response: JSON aggregates + recent requests (paginated)
```

---

## 7. Database Interaction

### 7.1 Database Choice
- **Postgres 16 + pgvector** is the only durable database in MVP. See AD2.
- **Prisma** is the only ORM. All writes go through Prisma except pgvector similarity search, which uses one raw query in `cache` module.

### 7.2 Schema — Logical (No SQL in this doc)

**User:** id, email (unique), name, avatar_url, auth_provider, password_hash (nullable), created_at, updated_at

**RefreshToken:** id, user_id (FK), token_hash (unique), expires_at, revoked_at (nullable), created_at

**ProviderKey:** id, user_id (FK), provider, key_encrypted, priority, is_active, last_tested_at, last_test_status, created_at

**ApiKey (CostPioletKey):** id, user_id (FK), name, key_hash (unique), key_prefix, daily_token_quota, cache_enabled, cache_threshold, is_active, created_at, last_used_at

**UsageLog:** id, api_key_id (FK), user_id (FK), provider, model, prompt_tokens, completion_tokens, total_tokens, cost_usd (decimal), latency_ms, cached, cache_similarity (nullable), status, error_code (nullable), created_at

**CacheEntry:** id, api_key_id (FK), prompt_text, prompt_embedding (vector), answer_text, model, tokens_saved_estimate, created_at

**Pricing:** Config file, not a table. Model → input_price_per_1M, output_price_per_1M. See Section 11.

### 7.3 Indexes (Required)
- `User.email` — unique.
- `RefreshToken.token_hash` — unique + lookup.
- `ApiKey.key_hash` — unique + lookup on every gateway request.
- `UsageLog.api_key_id + created_at` — dashboard aggregates + recent list.
- `UsageLog.user_id + created_at` — dashboard aggregates.
- `CacheEntry.api_key_id` + vector index (HNSW) on `prompt_embedding` — similarity search must use index, not full scan.

### 7.4 Transactions
- **Gateway logging:** Single Prisma transaction for UsageLog + quota increment is NOT required (quota is in Redis). Log write is best-effort after response, but must be attempted exactly once.
- **Key revoke / regenerate:** Single transaction. Revoke old + create new in one transaction, or neither.
- **No distributed transactions.** No two-phase commit. No saga in MVP.

### 7.5 Migrations
- All schema changes via Prisma migrations. No manual `ALTER TABLE` in production.
- Migration must be backward-compatible for deploy: add column nullable first, backfill, then add constraint in a later deploy if needed.

---

## 8. Authentication / Authorization

### 8.1 Authentication (Who Are You?)
- **User auth:** Google OAuth + Email/Password. See PRD Section 5.1.
- **Gateway auth:** CostPiolet API key via `Authorization: Bearer <key>`. Key is hashed (SHA-256 + pepper) before lookup. Never store raw key.
- **Access Token:** JWT, 15 min, signed with `JWT_SECRET`. Contains `user_id` only. Verified on every protected route.
- **Refresh Token:** Opaque, 7 days, stored hashed. Rotated on use. Revoked on logout / password change.

### 8.2 Authorization (What Can You Do?)
- **MVP:** Only Owner role exists. Every user owns their own data.
- **Rule:** Every query must filter by `user_id = <authenticated user>`. No endpoint may return another user's keys, logs, or cache.
- **Cache isolation:** Cache lookup must filter by `api_key_id`. This is a security boundary, not an optimisation. See Section 13.
- **Gateway:** A CostPiolet key can only access data scoped to its `user_id` and `api_key_id`. It cannot list other keys or view dashboard.

### 8.3 Password and Secret Handling
- Passwords: bcrypt, cost factor 12.
- Provider keys: AES-256-GCM encrypted at rest with `ENCRYPTION_KEY` from env. Never logged, never returned in API.
- Refresh tokens: SHA-256 hashed in DB.
- CostPiolet keys: SHA-256 + pepper hashed in DB. Only prefix shown after creation.
- No secrets in frontend, logs, or git.

---

## 9. API Architecture

### 9.1 API Style
- **REST + JSON** for all dashboard / management APIs. Base: `/api/*`.
- **Gateway API:** `POST /v1/chat/completions` — OpenAI-compatible shape for easy integration. See PRD 5.4.
- **Versioning:** Dashboard APIs are `/api/v1/*` from Day 1. Gateway is `/v1/*`. Do not version by header.
- **Response envelope (Dashboard APIs):** `{ data, meta? }` for success. `{ error: { code, message } }` for failure. No bare arrays at top level.

### 9.2 Endpoint Inventory (MVP)

**Auth:**
- `POST /api/v1/auth/signup` — email + password
- `POST /api/v1/auth/login` — email + password
- `GET /api/v1/auth/google` — start Google OAuth
- `GET /api/v1/auth/google/callback` — Google callback
- `POST /api/v1/auth/refresh` — new access token
- `POST /api/v1/auth/logout` — revoke refresh

**Users:**
- `GET /api/v1/users/me`
- `PATCH /api/v1/users/me`
- `DELETE /api/v1/users/me` — requires confirmation, deletes user + keys + logs (see Section 13)

**Provider Keys:**
- `GET /api/v1/providers`
- `POST /api/v1/providers`
- `PATCH /api/v1/providers/:id` — priority, is_active
- `POST /api/v1/providers/:id/test`
- `DELETE /api/v1/providers/:id`

**CostPiolet Keys:**
- `GET /api/v1/keys`
- `POST /api/v1/keys` — returns full key once
- `PATCH /api/v1/keys/:id` — quota, cache config
- `POST /api/v1/keys/:id/regenerate` — returns new full key once
- `POST /api/v1/keys/:id/revoke`
- `POST /api/v1/keys/:id/cache/clear`

**Gateway:**
- `POST /v1/chat/completions` — see Section 6.2
- `GET /v1/health` — also exposed as `/health`

**Usage / Dashboard:**
- `GET /api/v1/dashboard?range=7d|30d` — KPIs + chart + provider health
- `GET /api/v1/usage?key_id=&provider=&cached=&page=` — paginated logs
- `POST /api/v1/playground/chat` — Playground proxy, same logic as gateway but via user session, not CostPiolet key

**Health:**
- `GET /health` — 200 with `{ db: ok|down, redis: ok|down }`

### 9.3 Error Contract (All APIs)
- Success: `2xx` + `{ data }`.
- Client error: `4xx` + `{ error: { code, message } }` where `code` is from PRD Section 11.3.
- Server error: `5xx` + `{ error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." } }`. Never leak stack trace.
- Validation error: `400` + `{ error: { code: "INVALID_REQUEST", message, details: [...] } }` where `details` lists field + issue.

### 9.4 Middleware Order (Express)
1. `requestId` — assign `x-request-id`, include in logs and error responses.
2. `helmet` — security headers.
3. `cors` — allow frontend origin only (from env).
4. `json` — body parser, 1MB limit for dashboard APIs, 512KB for gateway.
5. `rateLimit` (global, light) — 300 req/min per IP for dashboard APIs, separate from per-key gateway limit.
6. `auth` — for protected routes only. Gateway uses `apiKeyAuth`, not user JWT.
7. `validate` — Zod validation for params / body / query.
8. `handler` — module controller.
9. `errorHandler` — last. Logs + maps to error contract.

> Order matters. Do not reorder without approval.

---

## 10. External Services

| Service | Purpose | How It Is Called | Failure Behaviour |
| :--- | :--- | :--- | :--- |
| **Google OAuth** | Login | OAuth redirect + callback, Passport or provider SDK | Login fails with clear error, no partial user creation |
| **OpenAI** | LLM provider | `fetch` POST chat completions, streaming via SSE | Try next provider, log fallback |
| **Gemini** | LLM provider | `fetch` POST chat completions, streaming via SSE | Try next provider, log fallback |
| **Mistral** | LLM provider | `fetch` POST chat completions, streaming via SSE | Try next provider, log fallback |
| **Ollama (Local)** | Local fallback | `fetch` to local Ollama URL (env-configured, opt-in) | Skip if not configured, return 502 |
| **Embedding Provider** | Semantic cache embeddings | `fetch` POST embeddings | Skip cache for that request, call LLM directly, log warning |
| **Postgres + pgvector** | Durable DB | Prisma + one raw vector query | Gateway degrades? No — DB down = 503, log critical. Dashboard shows error state. |
| **Redis** | Rate limit + quota + cache metadata | ioredis | Degrade gracefully: no cache, no rate limit, log warning. Do NOT crash gateway. See PRD NFR-R-03. |

### 10.1 Provider Client Interface
- All providers implement the same internal interface: `chatCompletions({ model, messages, stream, max_tokens }) -> AsyncIterable<string> | { text, usage }`.
- Gateway never calls provider SDKs directly. It calls the interface. Adding a new provider (e.g. Anthropic Post-MVP) means adding one client file, not changing gateway logic.
- Timeouts: Provider call timeout 30s for non-stream, 10s to first chunk for stream. On timeout, try next provider.

---

## 11. AI Architecture

### 11.1 What AI Is Used For (MVP Only)
1. **Chat completion:** Forward user prompt to chosen LLM provider. No prompt rewriting in MVP.
2. **Embeddings:** Convert prompt to vector for semantic cache search.
3. **No other AI:** No LLM-as-judge, no prompt optimisation, no summarisation in MVP. Those belong to Project 2 (PromptLens).

### 11.2 AI Flow — Minimal
```
User prompt -> Embedding Provider -> Vector
Vector -> pgvector search (same api_key_id, similarity >= threshold)
Hit -> Return cached answer (no LLM call)
Miss -> LLM Provider -> Answer -> Store embedding + answer in CacheEntry
```

### 11.3 AI Guardrails
- **Prompt-injection filter:** Blocklist + pattern check before embedding / LLM call. Conservative. See PRD FR-SEC-01.
- **No prompt logging beyond CacheEntry:** See AD7. UsageLog stores token counts only, not prompt text.
- **No training on user data:** Provider calls use standard APIs. No user data is used for fine-tuning.
- **Cost guard:** Quota check before embedding + LLM call. Embedding cost is counted in cost calculation if provider charges for embeddings. If embedding is free (local), cost is 0.
- **Model allowlist:** Per-key `allowed_models` (optional). If set, gateway rejects disallowed models with 400.

---

## 12. Environment Configuration

### 12.1 Env Files
- `.env.example` is committed. `.env` is never committed. `.env` is gitignored.
- `config/` is the only place that reads `process.env`. All other code imports from `config`.
- On boot, validate all required env vars with Zod. If any required var is missing, fail fast with a clear list. Do not boot with defaults for secrets.

### 12.2 Env Variables (MVP)

| Variable | Required? | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | Yes | `development` / `production` |
| `PORT` | Yes | API port, default 3000 |
| `DATABASE_URL` | Yes | Postgres connection string |
| `REDIS_URL` | Yes | Redis connection string |
| `JWT_ACESS_SECRET` | Yes | Access token signing |
| `JWT_ACCESS_EXPIRES` | No | Default `15m` |
| `REFRESH_TOKEN_EXPIRES` | No | Default `7d` |
| `ENCRYPTION_KEY` | Yes | AES-256-GCM for provider keys, 32 bytes |
| `KEY_HASH_PEPPER` | Yes | Pepper for CostPiolet key hashing |
| `GOOGLE_CLIENT_ID` | Yes | Google OAuth |
| `GOOGLE_CLIENT_SECRET` | Yes | Google OAuth |
| `GOOGLE_CALLBACK_URL` | Yes | Google OAuth callback |
| `FRONTEND_URL` | Yes | CORS origin + OAuth redirect |
| `EMBEDDING_PROVIDER` | Yes | `gemini` in MVP |
| `EMBEDDING_API_KEY` | Yes | Embedding provider key |
| `EMBEDDING_MODEL` | No | Default per provider |
| `CACHE_THRESHOLD_DEFAULT` | No | Default `0.92` |
| `OLLAMA_URL` | No | Only if Ollama fallback enabled |
| `LOG_LEVEL` | No | Default `info` |

> No provider API keys (OpenAI / Gemini / Mistral) in env. Those are per-user, stored encrypted in DB. Env only holds the app's own secrets.

### 12.3 Pricing Config
- Pricing is a config file: `apps/api/src/config/pricing.ts` — model → input / output price per 1M tokens.
- Pricing is versioned in git. Changing pricing does NOT recalculate history.
- Pricing must be loaded at boot and validated. If a model has no pricing, gateway must still work but log warning and cost = 0 for that model.

---

## 13. Error Handling

### 13.1 Error Taxonomy
| Layer | Error Type | HTTP | Example |
| :--- | :--- | :--- | :--- |
| Validation | `INVALID_REQUEST` | 400 | Missing `model`, invalid JSON |
| Auth | `INVALID_API_KEY`, `UNAUTHORIZED` | 401 | Wrong CostPiolet key, expired session |
| Authz | `FORBIDDEN` | 403 | Accessing another user's data |
| Quota | `QUOTA_EXCEEDED`, `RATE_LIMITED` | 429 | Daily quota / per-minute limit |
| Security | `PROMPT_BLOCKED` | 400 | Injection filter triggered |
| Provider | `ALL_PROVIDERS_FAILED` | 502 | All providers down |
| Timeout | `GATEWAY_TIMEOUT` | 504 | Provider too slow |
| Internal | `INTERNAL_ERROR` | 500 | Unhandled exception |

### 13.2 Error Handling Rules
- **Never leak internals:** 500 responses contain only `INTERNAL_ERROR` + generic message. Stack traces go to logs only.
- **Never leak secrets:** Error messages never include API keys, tokens, or full prompts.
- **Always log with request_id:** Every error log includes `request_id`, `user_id` (if known), `api_key_id` (if known), `provider`, `model`.
- **Gateway errors are not retried by gateway:** Client may retry 429 / 502 / 504. Gateway itself retries only provider fallback (max 2), not the whole request.
- **Frontend errors:** Show human message + `error.code` in mono font for gateway errors (Playground). Show toast for dashboard errors. Never show raw JSON to user.

### 13.3 Retry Policy
| Call | Retry? | Rule |
| :--- | :--- | :--- |
| Provider LLM call | Yes, as fallback | Try next provider, max 2 fallbacks. No retry to same provider. |
| Embedding call | No | Skip cache, call LLM directly. |
| DB write (UsageLog) | Yes, once | If first write fails, retry once after 500ms. If still fails, log critical, do NOT fail client response. |
| Redis quota increment | No | If Redis down, log warning, allow request (degrade). Do NOT block. |

---

## 14. Security Boundaries

### 14.1 Trust Boundaries
1. **Browser ↔ API:** HTTPS only in production. JWT in memory + HttpOnly cookie for refresh. No secrets in localStorage.
2. **API ↔ DB:** Prisma with least-privilege DB user. API never runs as DB superuser. No raw SQL except pgvector query.
3. **API ↔ Redis:** Redis is not exposed to internet. Auth via password / TLS if hosted.
4. **API ↔ Providers:** Provider keys encrypted at rest, decrypted only in-memory per request, never logged.
5. **API ↔ Embedding:** Same as providers. Embedding input is prompt text only, no API keys.

### 14.2 Security Checklist (Must Pass)
- [ ] All dashboard routes require JWT. All gateway routes require CostPiolet key.
- [ ] Every DB query filters by `user_id` / `api_key_id`. No cross-user leakage. Test with two users.
- [ ] Cache lookup filters by `api_key_id`. Test: Key A must never get Key B's cache.
- [ ] Provider keys encrypted at rest, never returned in API, never logged.
- [ ] CostPiolet keys hashed, only prefix shown. Full key shown once at creation.
- [ ] Passwords bcrypt, cost 12. Refresh tokens hashed.
- [ ] Input validated with Zod on every endpoint. Body size limits enforced.
- [ ] CORS allows only `FRONTEND_URL`. No `*` in production.
- [ ] Security headers via `helmet`. `X-Content-Type-Options`, `X-Frame-Options`, `Content-Security-Policy` (basic).
- [ ] No secrets in git. `.env` gitignored. `.env.example` has placeholders only.
- [ ] Dependency audit: `npm audit` clean or triaged before deploy.

### 14.3 Abuse Prevention
- Global IP rate limit: 300 req/min for dashboard APIs.
- Per-key rate limit: 60 req/min for gateway (configurable).
- Prompt-injection filter: Conservative blocklist, see PRD.
- Max prompt length: 8,000 characters in MVP. Longer prompts return 400.
- Max `max_tokens`: 4,096 in MVP. Higher values return 400.

---

## 15. Testing Approach

### 15.1 Test Pyramid (MVP)

| Level | What | Tools | Coverage Target |
| :--- | :--- | :--- | :--- |
| **Unit** | Pricing calculation, quota logic, cache similarity threshold, prompt filter, key hashing | Vitest | Pricing, quota, cache threshold, filter — 100% |
| **Integration** | Auth flow, key CRUD, gateway happy path, cache hit/miss, fallback, quota exceeded | Vitest + Supertest + Test DB (Postgres) + Test Redis | All API endpoints, all error codes in PRD 11.3 |
| **E2E (Smoke)** | Login → Add provider → Create key → Playground send → See usage | Playwright | 1 happy-path flow only. No full E2E suite in MVP. |
| **Load** | Gateway under load | k6 | 50 concurrent requests, error < 1% (excluding provider failures) |
| **Security** | Cross-user leakage, cache isolation, revoked key | Manual + integration tests | 2-user tests mandatory. Key A must not see Key B data. |

### 15.2 Tests That Must Exist (Non-Negotiable)
- [ ] Cache hit returns `cached: true` and does NOT call provider (mock provider).
- [ ] Cache miss calls provider and stores cache entry.
- [ ] Cache isolation: Key A's cache never returned to Key B.
- [ ] Fallback: Primary provider mocked to fail, gateway returns response from secondary.
- [ ] All providers fail → 502 `ALL_PROVIDERS_FAILED`.
- [ ] Quota exceeded → 429 `QUOTA_EXCEEDED`, provider NOT called (mock assertion).
- [ ] Rate limited → 429 `RATE_LIMITED`.
- [ ] Revoked key → 401 `INVALID_API_KEY`.
- [ ] Prompt blocked → 400 `PROMPT_BLOCKED`, provider NOT called.
- [ ] Cross-user: User A cannot GET User B's keys / usage (403 / 404, not 200).
- [ ] Refresh rotation: Old refresh token rejected after rotation.
- [ ] Usage logged exactly once per request, even with fallback.

### 15.3 Test Data
- Use separate test DB + test Redis. Never run tests against dev DB.
- Seed script creates: 1 test user, 1 provider key (mock), 1 CostPiolet key, pricing config.
- Provider calls are mocked in unit / integration tests. Real provider calls only in manual demo + k6 smoke (with low quota).

---

## 16. Deployment Approach

### 16.1 Local Development
- **One command:** `docker compose up` starts: web (Vite dev), api (Express), postgres + pgvector, redis.
- **Seed:** `npm run seed` in `apps/api` creates test user + pricing. Idempotent.
- **Env:** Copy `.env.example` to `.env`, fill required vars. App fails fast if missing.
- **Ports:** Web 5173, API 3000, Postgres 5432, Redis 6379. Documented in README.

### 16.2 CI (GitHub Actions)
- **On every PR:** Lint + TypeCheck + Unit + Integration tests. No deploy.
- **On merge to main:** Lint + TypeCheck + Tests + Docker build (no push). Tag image.
- **Required checks:** Tests must pass before merge. No skipped tests.
- **Secrets:** GitHub Secrets for CI test env only. No prod secrets in CI.

### 16.3 Production Deploy (Week 3, See AD5)
- **Target:** Single AWS EC2 instance + Docker Compose. Frontend served as static build via S3 + CloudFront OR via EC2 Nginx (choose one, document it — do not do both).
- **Steps:** 1) Build Docker images, 2) Push to registry (GHCR / ECR), 3) Pull on EC2, 4) Run migrations, 5) `docker compose up -d`, 6) Verify `/health`, 7) Smoke test: login → playground.
- **Migrations:** Run before new code starts. Backward-compatible migrations only.
- **Rollback:** Keep previous image tag. Rollback = pull previous tag + `docker compose up -d`. No data rollback in MVP.
- **Backups:** Postgres daily backup (RDS snapshot or `pg_dump` to S3 if self-hosted). Test restore once before demo.

### 16.4 What Is NOT in MVP Deploy
- No Kubernetes, no Helm, no Argo CD.
- No blue/green, no canary.
- No multi-region, no HA.
- No auto-scaling. Single instance is enough for demo.
- No OTel / Grafana / Prometheus. Pino logs + `/health` only.

---

## 17. Observability (MVP)

- **Logs:** Pino JSON. Every request logs: `request_id`, `method`, `path`, `status`, `latency_ms`, `user_id` (if known), `api_key_id` (if gateway), `provider`, `model`. No prompt text, no keys, no tokens in logs.
- **Health:** `GET /health` returns `{ status, db, redis, timestamp }`. Used by Docker healthcheck + manual check.
- **Metrics (MVP, minimal):** Dashboard aggregates ARE the metrics. No separate metrics system in MVP.
- **Alerts (MVP):** None automated. Manual check of `/health` + dashboard before demo.

---

## 18. Future Scalability — When To Split

> Do not build this in MVP. This section is a guardrail, not a task list.

| Signal | Action |
| :--- | :--- |
| Gateway CPU > 80% sustained | Move Gateway Module to its own deployable, keep other modules in monolith. Gateway stays stateless. |
| Embedding latency > 500ms p95 | Move Cache Module to worker + queue. Cache write becomes async. |
| DB connections exhausted | Add PgBouncer + read replica for dashboard aggregates. Gateway writes stay on primary. |
| Need team roles | Add `Organisation` + `Membership` tables, migrate Owner-only data. |
| Need eval / async jobs | Add BullMQ + worker. That is Project 2 (PromptLens) territory, not CostPiolet MVP. |

> Rule: Split only on a measured signal above, not on a guess.

---

## 19. Open Questions for Owner

| ID | Question | Recommended | Status |
| :--- | :--- | :--- | :--- |
| **AQ1** | Confirm frontend: React 19 + Vite, not Next.js? (AD1) | React + Vite | **NEEDS APPROVAL** |
| **AQ2** | Confirm DB: Postgres + pgvector, not MongoDB? (AD2) | Postgres | **NEEDS APPROVAL** |
| **AQ3** | Confirm name spelling: CostPiolet or CostPilot? (AD3) | CostPilot | **NEEDS APPROVAL** |
| **AQ4** | Confirm embedding provider: Gemini? (AD4) | Gemini | **NEEDS APPROVAL** |
| **AQ5** | Confirm no message queue in MVP? (AD6) | No queue | **NEEDS APPROVAL** |
| **AQ6** | Confirm single EC2 + Compose for Week 3 deploy, not K8s? (AD5) | Yes — EC2 + Compose | **NEEDS APPROVAL** |

> Coding agent must not start coding until AQ1–AQ6 are answered or marked as “use recommended”.

---

*End of ARCHITECTURE.md — CostPiolet v1.0*

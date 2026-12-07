# CostPiolet — Phase 3: Authentication System Architecture & Implementation Blueprint

> **Status:** Audit & Blueprint Complete (Awaiting Owner Approval Before Implementation)  
> **Scope:** Phase 3 — Authentication System (`auth` module, `users` module, auth middleware, frontend auth integration)  
> **Sources of Truth Audited:** `PRD.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `AGENTS.md`, `IMPLEMENTATION_PLAN.md` (v1.4)  
> **Audit Mode:** Strictly Read-Only Repository Inspection (zero code, schema, dependency, or config changes made)

---

## 1. Existing Architecture Audit

A line-by-line inspection of the repository confirms that Phase 1 (Scaffold & DevOps), Phase 2 (Database & Prisma), Quality Gates Remediation, and Docker Security Hardening are complete. **No Phase 3 authentication code exists yet.**

### 1.1 Monorepo & Runtime Stack (Verified)

| Layer | Verified Implementation in Repo | Key Files |
|---|---|---|
| **Workspace** | npm workspaces (`apps/*`, `packages/*`), Node.js >= 20, ESM (`"type": "module"`) | [`package.json`](../package.json) |
| **Backend API** | Express `^5.0.1`, TypeScript `^5.6.3` (`strict: true`, `NodeNext`), Pino logger, Helmet `^8.0.0`, CORS `^2.8.5`, Zod `^3.23.8` | [`apps/api/package.json`](../apps/api/package.json), [`apps/api/src/app.ts`](../apps/api/src/app.ts) |
| **Database / ORM** | PostgreSQL 16 (`pgvector`, `citext`, `pgcrypto`), Prisma `^5.22.0`, 6 tables migrated in `20261104000000_init` | [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma), [`apps/api/prisma/migrations/20261104000000_init/migration.sql`](../apps/api/prisma/migrations/20261104000000_init/migration.sql) |
| **Redis** | `ioredis` `^5.4.1` configured with `lazyConnect: true`, `enableOfflineQueue: false`, `maxRetriesPerRequest: 1` | [`apps/api/src/lib/redis.ts`](../apps/api/src/lib/redis.ts) |
| **Frontend Web** | React `19.0.0-rc`, Vite `^5.4.11`, Tailwind CSS `^3.4.15`, `react-router-dom` `^6.28.0`, `@tanstack/react-query` `^5.60.5`, `react-hook-form` `^7.53.2`, `zustand` `^5.0.1`, `zod` `^3.23.8` | [`apps/web/package.json`](../apps/web/package.json), [`apps/web/src/App.tsx`](../apps/web/src/App.tsx) |
| **Shared Package** | `@costpiolet/shared` exporting `ApiErrorCodeSchema`, `ApiErrorResponseSchema`, `HealthResponseSchema`, and inferred TS types | [`packages/shared/src/index.ts`](../packages/shared/src/index.ts) |
| **Tests** | Vitest `^2.1.4` + Supertest `^7.0.0` (`env.test.ts`, `health.test.ts`, `database.test.ts` — 30 tests) | [`apps/api/vitest.config.ts`](../apps/api/vitest.config.ts) |

### 1.2 Verified Middleware & Routing Pipeline

In [`apps/api/src/app.ts`](../apps/api/src/app.ts), Express executes:
1. `requestIdMiddleware` — reads or generates `X-Request-Id` UUID and sets response header.
2. `helmet()` — sets standard security headers.
3. `cors({ origin: env.FRONTEND_URL, credentials: true })` — restricts cross-origin requests to `FRONTEND_URL` and enables credentialed cookies.
4. `express.json({ limit: '1mb' })` — global JSON body limit for Dashboard APIs.
5. `registerRoutes()` — currently mounts `/health` and `/v1/health` only.
6. 404 Catch-All — forwards `new ApiError('NOT_FOUND', 404, 'Endpoint not found')`.
7. `errorHandler` — maps `ApiError` to `{ error: { code, message, details } }` and logs unhandled exceptions as 500 `INTERNAL_ERROR`.

### 1.3 Verified Frontend Routing & State Management

- **Current Implementation:** [`apps/web/src/App.tsx`](../apps/web/src/App.tsx) renders a single static Phase 1 placeholder card; [`apps/web/src/main.tsx`](../apps/web/src/main.tsx) mounts `<App />` directly without providers or routers.
- **Redux Toolkit Audit Note:** **Neither `@reduxjs/toolkit` nor `react-redux` is installed or planned.** [`apps/web/package.json`](../apps/web/package.json) includes `zustand` (`^5.0.1`), `@tanstack/react-query` (`^5.60.5`), `react-router-dom` (`^6.28.0`), and `react-hook-form` (`^7.53.2`). [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) §4.1 and [`docs/AGENTS.md`](./AGENTS.md) §4.2 explicitly lock client state to **Zustand (or React Context)** and forbid Redux in MVP.

---

## 2. Existing Infrastructure That Can Be Reused

Phase 3 can directly leverage the following verified components without reinventing utilities:

1. **Database Models (`users` & `refresh_tokens`):**
   - `User` already supports `id` (UUID PK), `email` (`CITEXT`, unique, case-insensitive), `name`, `avatar_url`, `auth_provider` (DB CHECK: `'google' | 'email'`), `password_hash` (DB CHECK: required when `auth_provider = 'email'`, nullable for `'google'`), `created_at`, `updated_at`.
   - `RefreshToken` already supports `id` (UUID PK), `user_id` (FK -> `users.id` ON DELETE CASCADE), `token_hash` (unique `varchar(128)`), `expires_at`, `revoked_at` (nullable), `created_at`, and composite index `(user_id, revoked_at)`.
2. **Token Hashing Helper:** [`apps/api/src/lib/hashing.ts`](../apps/api/src/lib/hashing.ts) already implements `hashRefreshToken(rawToken)` (SHA-256 hex digest).
3. **Symmetric Encryption Helper:** [`apps/api/src/lib/encryption.ts`](../apps/api/src/lib/encryption.ts) provides `encrypt()` / `decrypt()` using AES-256-GCM and `ENCRYPTION_KEY`, which can also encrypt/authenticate short-lived OAuth state cookies if needed without adding Redis dependency to OAuth.
4. **Environment & File-Backed Secrets Loader:** [`apps/api/src/config/env.ts`](../apps/api/src/config/env.ts) already loads `.env` files and Docker Compose `/run/secrets/*` / `secrets/*.txt` files, and validates `JWT_SECRET` (min 32 chars), `JWT_ACCESS_EXPIRES` (default `'15m'`), `REFRESH_TOKEN_EXPIRES` (default `'7d'`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `FRONTEND_URL`, and `API_URL`.
5. **CORS with Credentials:** `cors({ origin: env.FRONTEND_URL, credentials: true })` is already enabled in [`apps/api/src/app.ts`](../apps/api/src/app.ts), permitting browser `HttpOnly` refresh cookies.
6. **Typed Error Envelope & Logger Redaction:**
   - `ApiError` in [`apps/api/src/lib/errors.ts`](../apps/api/src/lib/errors.ts) and [`errorHandler`](../apps/api/src/middleware/error-handler.ts) enforce `{ error: { code, message, details? } }`.
   - [`logger`](../apps/api/src/lib/logger.ts) already redacts `req.headers.authorization`, `req.headers.cookie`, `*.password`, `*.password_hash`, and `*.token_hash`.
7. **Prisma Client & Redis Client:** Singletons exported from [`apps/api/src/lib/prisma.ts`](../apps/api/src/lib/prisma.ts) and [`apps/api/src/lib/redis.ts`](../apps/api/src/lib/redis.ts).

---

## 3. Identified Gaps and Risks

### 3.1 Missing Implementation Components
- **Auth packages not installed:** `bcrypt`, `jsonwebtoken`, `google-auth-library` (and `@types/*`) are not yet in `apps/api/package.json`.
- **Missing middleware:** `auth.ts` (JWT Bearer verification), `validate.ts` (Zod validation mapping to `INVALID_REQUEST` + `details`), `rate-limit.ts` (IP/route rate limiting), and cookie parsing (Express 5 provides `res.cookie()`, not `req.cookies`).
- **Missing modules & helpers:** `apps/api/src/lib/jwt.ts`, `apps/api/src/lib/password.ts`, `apps/api/src/modules/auth/*`, `apps/api/src/modules/users/*`, `packages/shared/src/schemas/auth.ts`, `packages/shared/src/types/auth.ts`.
- **Missing frontend auth plumbing:** No `apiClient` (`401` -> `/auth/refresh` -> single retry), no Zustand auth store, no React Router `RequireAuth` wrapper, and no auth views (`Login`, `Signup`, `OAuthCallback`).

### 3.2 Critical Architectural & Schema Discrepancies Found During Audit

| # | Severity | Verified Discrepancy | Impact & Mitigation |
|---|---|---|---|
| **G1** | **High** | **`DELETE /api/v1/users/me` FK Constraint Trap (`ON DELETE RESTRICT`)** | In `migration.sql`, `usage_logs.api_key_id` and `cache_entries.api_key_id` use `ON DELETE RESTRICT` against `api_keys(id)`, while `api_keys.user_id` uses `ON DELETE CASCADE` against `users(id)`. Deleting a row from `users` when that user has any `api_keys` referenced by `cache_entries` or `usage_logs` will fail with a PostgreSQL FK violation (confirmed by `database.test.ts` test #9). **Mitigation:** `users` repository must delete inside `prisma.$transaction`: (1) `cache_entries` where `api_key.user_id = userId`, (2) `usage_logs` where `user_id = userId`, (3) `user` where `id = userId` (which cascades `api_keys`, `provider_keys`, `refresh_tokens`). |
| **G2** | **Medium** | **`default_cache_threshold` in `API.md` vs `schema.prisma`** | `API.md` §3.2 documents `PATCH /users/me` accepting `{ name, default_cache_threshold }`, and `PRD.md` §7.2 mentions Settings -> "Cache threshold default". However, `users` in `schema.prisma` and `DATABASE.md` §3.2 has **no** `default_cache_threshold` column (only `api_keys.cache_threshold`). **Mitigation:** Decide before coding whether to add nullable/defaulted `default_cache_threshold` to `users` via migration or keep `PATCH /users/me` scoped to `name` in Phase 3 (see Section 6 & 15). |
| **G3** | **Medium** | **Invalid Demo Password Hash in `apps/api/prisma/seed.ts`** | Line 26 of `seed.ts` sets `DEMO_PASSWORD_HASH = '$2b$12$e8w.b0n0XQ0k8.5jQ1R2ge6f1nL9N1fT1lH1J1k1K1l1m1n1o1p1q'`, which is a placeholder string, not a real bcrypt hash of `demo1234`. **Mitigation:** Update `seed.ts` in Phase 3 to generate/use a real bcrypt cost-12 hash of `demo1234` (in dev/test only) so the seeded demo account can log in. |
| **G4** | **Medium** | **Redis `lazyConnect` + `enableOfflineQueue: false`** | `apps/api/src/lib/redis.ts` sets `lazyConnect: true` and `enableOfflineQueue: false`. Calling `redis.incr()` or `redis.eval()` when `redis.status === 'wait'` (before first `connect()` or `ping()`) throws `Stream isn't writeable and enableOfflineQueue options is false`. **Mitigation:** Rate-limiter middleware must check connection readiness / call `connect()` gracefully and fail open on Redis error per `PRD NFR-R-03`. |
| **G5** | **Medium** | **Logger Redaction Coverage** | `logger.ts` redacts `*.password`, `*.password_hash`, `*.token_hash`, `req.headers.cookie`, `req.headers.authorization`, but does **not** explicitly redact `*.access_token`, `*.refresh_token`, `*.client_secret`, or `*.id_token`. **Mitigation:** Extend Pino `redact.paths` and ensure auth services never pass raw tokens to logger calls. |
| **G6** | **Low** | **Optional Google OAuth Env Vars** | `env.ts` currently marks `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as `.optional()`. If unset at runtime, `GET /auth/google` must return a clear `503` / `500` configuration error rather than redirecting to Google with `client_id=undefined`, while allowing email/password auth and unit tests to run cleanly. |

---

## 4. Authentication Architecture and Request Flows

### 4.1 High-Level Design Principles
- **Dual Auth Surface Isolation (`API.md` §2.1):** Dashboard API (`/api/v1/*`) uses short-lived JWT Access Tokens (`15m`) + `HttpOnly` Refresh Cookies (`7d`). Gateway API (`/v1/*`) uses `cp_...` API Keys (Phase 4/5). Neither token type is accepted on the other surface.
- **Stateless Access + Stateful Refresh:** Access tokens carry `user_id` only (`sub` or `user_id` claim) and are verified statelessly via HMAC-SHA256 (`HS256`) using `JWT_SECRET`. Refresh tokens are opaque random secrets stored SHA-256 hashed in PostgreSQL `refresh_tokens`.
- **Single Source of Auth State on Client:** Access tokens live **strictly in JS memory** (Zustand store). Refresh tokens live **strictly in an `HttpOnly` cookie** scoped to `/api/v1/auth` — never in `localStorage`, `sessionStorage`, or JSON response bodies.

### 4.2 Flow 1 — Email/Password Registration & Login

```mermaid
sequenceDiagram
    autonumber
    actor Browser as Browser (React SPA)
    participant API as Express API (/api/v1/auth)
    participant RL as Auth Rate Limiter
    participant DB as PostgreSQL (users / refresh_tokens)

    Browser->>API: POST /api/v1/auth/signup or /login {email, password, [name]}
    API->>RL: Check IP + email rate limit
    alt Limit exceeded
        RL-->>Browser: 429 RATE_LIMITED + Retry-After
    end
    API->>API: Zod schema validation (email, password >= 8 chars)
    alt Validation fails
        API-->>Browser: 400 INVALID_REQUEST { details }
    end

    alt Signup
        API->>DB: SELECT user WHERE email = $email (citext)
        alt Email exists
            API-->>Browser: 400 INVALID_REQUEST ("Unable to create account with provided details" or duplicate message - see §11)
        end
        API->>API: bcrypt.hash(password, cost=12)
        API->>DB: INSERT users (auth_provider='email', password_hash)
    else Login
        API->>DB: SELECT user WHERE email = $email
        alt User not found OR auth_provider='google' (no password_hash)
            API-->>Browser: 401 UNAUTHORIZED ("Invalid email or password.")
        end
        API->>API: bcrypt.compare(password, user.password_hash)
        alt Mismatch
            API-->>Browser: 401 UNAUTHORIZED ("Invalid email or password.")
        end
    end

    API->>API: Sign JWT access_token (15m, payload: { user_id })
    API->>API: Generate 32-byte random refreshToken -> SHA-256 hash
    API->>DB: INSERT refresh_tokens (user_id, token_hash, expires_at = now + 7d)
    API-->>Browser: 201/200 { data: { user, access_token }, meta: null } + Set-Cookie: cp_refresh=<raw>; HttpOnly; SameSite=Lax; Path=/api/v1/auth
```

### 4.3 Flow 2 — Refresh Token Rotation & Reuse Detection

```mermaid
sequenceDiagram
    autonumber
    actor Browser as Browser (apiClient)
    participant API as POST /api/v1/auth/refresh
    participant DB as PostgreSQL (refresh_tokens)

    Browser->>API: POST /api/v1/auth/refresh (Cookie: cp_refresh=<raw>)
    API->>API: Check Origin/CORS & extract cp_refresh cookie
    alt Cookie missing
        API-->>Browser: 401 UNAUTHORIZED
    end

    API->>API: hashRefreshToken(rawToken) -> token_hash (SHA-256)
    API->>DB: SELECT refresh_tokens JOIN users WHERE token_hash = $hash

    alt Row not found OR expires_at <= now()
        API-->>Browser: 401 UNAUTHORIZED + Clear-Cookie: cp_refresh
    else Row found AND revoked_at IS NOT NULL (REUSE DETECTED!)
        Note over API,DB: Potential token theft! Revoke ALL active sessions for user_id
        API->>DB: UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $uid AND revoked_at IS NULL
        API-->>Browser: 401 UNAUTHORIZED + Clear-Cookie: cp_refresh
    else Row active (revoked_at IS NULL AND expires_at > now())
        API->>DB: BEGIN TRANSACTION
        API->>DB: UPDATE refresh_tokens SET revoked_at = now() WHERE id = $id AND revoked_at IS NULL
        Note over API,DB: Concurrent race guard: if updated count == 0 -> abort & revoke family -> 401
        API->>DB: INSERT refresh_tokens (user_id, new_token_hash, expires_at = now + 7d)
        API->>DB: COMMIT
        API->>API: Sign new JWT access_token (15m)
        API-->>Browser: 200 { data: { access_token }, meta: null } + Set-Cookie: cp_refresh=<new_raw>
    end
```

### 4.4 Flow 3 — Google OAuth 2.0 Authorization Code + PKCE Flow

```mermaid
sequenceDiagram
    autonumber
    actor Browser as Browser
    participant API as Express API (/api/v1/auth/google*)
    participant Google as Google OAuth 2.0 / OIDC
    participant DB as PostgreSQL

    Browser->>API: GET /api/v1/auth/google
    API->>API: Generate random state (32B) + PKCE code_verifier (32B)
    API->>API: Encrypt { state, code_verifier, issuedAt } via AES-256-GCM (lib/encryption.ts)
    API-->>Browser: 302 Redirect to Google Auth URL (state, code_challenge, S256) + Set-Cookie: cp_oauth_state=<encrypted>; HttpOnly; SameSite=Lax; Path=/api/v1/auth/google; Max-Age=600

    Browser->>Google: User authenticates & consents
    Google-->>Browser: 302 Redirect to /api/v1/auth/google/callback?code=...&state=... (with cp_oauth_state cookie)

    API->>API: Decrypt & validate cp_oauth_state cookie; timingSafeEqual(cookie.state, query.state); check age <= 10m
    alt State invalid / missing / expired or query.error present
        API-->>Browser: 302 Redirect to FRONTEND_URL/login?error=oauth_failed + Clear-Cookie: cp_oauth_state
    end

    API->>Google: Exchange code + code_verifier via google-auth-library (10s timeout)
    API->>Google: Verify Google ID token signature, iss, aud == GOOGLE_CLIENT_ID, email_verified === true
    alt Google verification fails or email not verified
        API-->>Browser: 302 Redirect to FRONTEND_URL/login?error=oauth_failed
    end

    API->>DB: Upsert/find user by citext email
    Note over API,DB: Policy on existing auth_provider='email' user: see §8.2 (do not silently overwrite password; verify email_verified=true)
    API->>DB: INSERT refresh_tokens (user_id, sha256(rawRefresh), now + 7d)
    API-->>Browser: 302 Redirect to FRONTEND_URL/auth/callback + Set-Cookie: cp_refresh=<raw>; HttpOnly; SameSite=Lax + Clear-Cookie: cp_oauth_state
    Browser->>API: React /auth/callback calls POST /api/v1/auth/refresh (with HttpOnly cookie) -> receives access_token in memory -> navigates to /dashboard
```

---

## 5. Token Lifecycle, Rotation & Storage Tradeoffs

### 5.1 Storage & Lifecycle Tradeoffs (PostgreSQL vs Redis vs Stateless JWT)

Redis must **not** be assumed as the store for every authentication step. Each token/artifact has distinct durability and latency requirements:

| Artifact | Recommended Store | Why This Store (Tradeoff Analysis) | Behavior if Redis is Down |
|---|---|---|---|
| **Access Token (JWT, 15m)** | **Stateless** (in-memory on client; verified via `JWT_SECRET` on API) | Zero DB/Redis I/O per dashboard API call. **Tradeoff:** Cannot revoke an individual 15m JWT instantly without a Redis blocklist; acceptable in MVP because lifetime is 15m and sensitive ops (`GET/PATCH/DELETE /users/me`, `PATCH /users/me/password`) query/validate user existence in DB. | Works 100% normally. |
| **Refresh Token (7d)** | **PostgreSQL (`refresh_tokens`)** | Durable ACID storage already exists in `schema.prisma`. Refresh happens infrequently (once per 15m or on page reload). **Tradeoff vs Redis:** Slightly higher query latency (~1-3ms) vs Redis (~0.3ms), in exchange for zero session loss on Redis restart and atomic SQL conditional rotation (`UPDATE ... WHERE revoked_at IS NULL`). | Works 100% normally. |
| **OAuth State + PKCE (`10m`)** | **Encrypted `HttpOnly` Cookie (`cp_oauth_state`)** | Encrypted with existing AES-256-GCM helper (`lib/encryption.ts`). **Tradeoff vs Redis:** Zero server-side storage or cleanup needed, works across multiple API instances and survives Redis outages; relies on `SameSite=Lax` + cookie binding to browser session (actually stronger CSRF protection than an unbound Redis state key). | Works 100% normally. |
| **Auth Rate Limiting** | **Redis (`ioredis`) with fail-open fallback** | Needs fast cross-instance atomic counters (`INCR` + `EXPIRE`) per IP/email to stop credential stuffing. **Tradeoff vs in-memory:** Shared across horizontally scaled API replicas (`NFR-SC-01`). If Redis is unavailable, degrade gracefully (log warning, optional short-lived in-memory fallback or pass-through per `NFR-R-03`) rather than locking all users out. | Degrades gracefully (log warning). |

### 5.2 Refresh Token Rotation & Concurrency Handling
- **Format:** `crypto.randomBytes(32).toString('base64url')` (256 bits of CSPRNG entropy).
- **Storage:** `hashRefreshToken(raw)` (`SHA-256` hex, 64 chars) stored in `refresh_tokens.token_hash` (matches `database.test.ts` and `hashing.ts`).
- **Atomic Rotation:** Inside `prisma.$transaction`:
  1. Attempt atomic conditional update: `UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL AND expires_at > NOW()`.
  2. Check affected row count (`updateMany` with `where: { id, revoked_at: null, expires_at: { gt: now } }`).
  3. If `count === 1`: insert new `refresh_tokens` row and issue new access token + `cp_refresh` cookie.
  4. If `count === 0`: either token expired or a concurrent/replayed request already rotated it (`revoked_at !== null`). If the token was previously revoked (reuse detected), revoke **all** active refresh tokens for `user_id` (`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $uid AND revoked_at IS NULL`) and return `401 UNAUTHORIZED` while clearing the cookie.
- **Note on Multi-Tab Frontend Refresh:** Two concurrent React queries returning `401` simultaneously can fire two `POST /auth/refresh` requests unless coordinated. On the frontend, `apiClient` **must deduplicate** concurrent refresh calls via a single shared `refreshPromise` in flight!

---

## 6. Database Changes Assessment

### 6.1 Required Schema Changes for Phase 3 Core Scope: **None (0 migrations strictly required for MVP Auth)**

Auditing [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma) confirms the existing `users` and `refresh_tokens` tables already support all Phase 3 endpoints:
- `users`: `id`, `email` (`CITEXT` unique), `name`, `avatar_url`, `auth_provider` (`'google' | 'email'`), `password_hash`, `created_at`, `updated_at`.
- `refresh_tokens`: `id`, `user_id` (`ON DELETE CASCADE`), `token_hash` (`UNIQUE`), `expires_at`, `revoked_at`, `created_at`, index `(user_id, revoked_at)`.
- `password_reset_tokens`: Explicitly scoped to **Phase 11** per `IMPLEMENTATION_PLAN.md` v1.4 (Phase 2 = 6 tables, Phase 11 = 7th table). Do not add in Phase 3.

### 6.2 Two Schema Tradeoffs Requiring Owner Confirmation Before Implementation

1. **`default_cache_threshold` on `users` (`API.md` §3.2 vs `DATABASE.md` §3.2):**
   - `API.md` §3.2 shows `PATCH /users/me` accepting `{ "name": "...", "default_cache_threshold": 0.90 }`, whereas `users` in `DATABASE.md` & `schema.prisma` does not have this column (`api_keys.cache_threshold` has default `0.92`).
   - **Recommendation:** Either keep `PATCH /api/v1/users/me` scoped to `name` in Phase 3 (zero schema migration, `DATABASE.md` wins on data per `AGENTS.md` §0 hierarchy), **or** if owner wants per-user default cache threshold persisted in DB, add a tiny migration adding `default_cache_threshold REAL NOT NULL DEFAULT 0.92` (`CHECK >= 0.80 AND <= 0.99`) to `users`.
2. **Per-Session Token Family vs User-Wide Revocation on Reuse:**
   - Current `refresh_tokens` has no `family_id` column. Upon reuse of a revoked refresh token, revoking all active tokens for `user_id` is **simpler and safer** (invalidates attacker and victim sessions, forcing clean re-login) with zero schema changes. If multi-device preservation during single-device theft is desired later, `family_id UUID` can be added in a backward-compatible migration.

---

## 7. Proposed API Endpoints and Contracts

All Dashboard endpoints live under `/api/v1`, use JSON `{ data, meta }` success envelopes and `{ error: { code, message, details? } }` error envelopes (`API.md` §5), ignore unknown input fields (Zod strip), and return `null` (not `undefined`/omitted) for nullable user fields (`avatar_url`).

### 7.1 Auth Endpoints (`/api/v1/auth`)

| Method | Path | Auth | Request Body / Params | Success Response | Error Codes |
|---|---|---|---|---|---|
| `POST` | `/api/v1/auth/signup` | Public | `{ name, email, password }` (`password` min 8, max 72 bytes for bcrypt) | `201`: `{ data: { user, access_token }, meta: null }` + `Set-Cookie: cp_refresh` | `400 INVALID_REQUEST`, `429 RATE_LIMITED` |
| `POST` | `/api/v1/auth/login` | Public | `{ email, password }` | `200`: `{ data: { user, access_token }, meta: null }` + `Set-Cookie: cp_refresh` | `400 INVALID_REQUEST`, `401 UNAUTHORIZED`, `429 RATE_LIMITED` |
| `POST` | `/api/v1/auth/refresh` | `cp_refresh` Cookie | None (reads `HttpOnly` cookie) | `200`: `{ data: { access_token }, meta: null }` + rotated `Set-Cookie: cp_refresh` | `401 UNAUTHORIZED`, `429 RATE_LIMITED` |
| `POST` | `/api/v1/auth/logout` | Optional Bearer JWT / Refresh Cookie* | None | `200`: `{ data: { message: "Logged out successfully." }, meta: null }` + clears `cp_refresh` cookie | `401 UNAUTHORIZED` (if enforcing JWT per `API.md` §3.1 — see note below) |
| `GET` | `/api/v1/auth/google` | Public | None | `302` redirect to Google OAuth + sets `cp_oauth_state` cookie | `500`/`503` if Google OAuth env not configured |
| `GET` | `/api/v1/auth/google/callback` | Public + `cp_oauth_state` Cookie | Query: `code`, `state`, optional `error` | `302` redirect to `${FRONTEND_URL}/auth/callback` + sets `cp_refresh` cookie | `302` redirect to `${FRONTEND_URL}/login?error=oauth_failed` |

> **Logout Auth Note:** `API.md` §3.1 marks `POST /auth/logout` as `JWT` auth. However, if a user's 15m access token expired right before clicking Logout (or on `/auth/callback`), revoking by the `cp_refresh` cookie (if valid JWT OR valid refresh cookie present, revoking the matching `refresh_tokens` row and clearing `cp_refresh`) ensures logout never gets stuck. If enforcing JWT strictly per `API.md` §3.1, frontend must refresh first or accept 401 and still clear local state. Recommend verifying JWT if present **and** always revoking the presented `cp_refresh` token + clearing cookie so logout is reliable.

### 7.2 User Profile Endpoints (`/api/v1/users`)

| Method | Path | Auth | Request Body | Success Response | Error Codes |
|---|---|---|---|---|---|
| `GET` | `/api/v1/users/me` | Bearer JWT | — | `200`: `{ data: UserProfile, meta: null }` | `401 UNAUTHORIZED`, `404 NOT_FOUND` |
| `PATCH` | `/api/v1/users/me` | Bearer JWT | `{ name }` (min 1, max 100 chars) | `200`: `{ data: UserProfile, meta: null }` | `400 INVALID_REQUEST`, `401 UNAUTHORIZED` |
| `PATCH` | `/api/v1/users/me/password` | Bearer JWT | `{ current_password, new_password }` | `200`: `{ data: { message: "Password updated successfully." }, meta: null }` + revokes **all** `refresh_tokens` for user + clears cookie | `400 INVALID_REQUEST`, `401 UNAUTHORIZED` |
| `DELETE` | `/api/v1/users/me` | Bearer JWT | `{ confirmation: "DELETE" }` (optional password check for email users? See §15) | `200`: `{ data: { message: "Account deleted successfully." }, meta: null }` + clears cookie | `400 INVALID_REQUEST`, `401 UNAUTHORIZED` |

**Standard Sanitized `UserProfile` Shape (Never includes `password_hash`):**
```json
{
  "id": "uuid",
  "email": "harsh@example.com",
  "name": "Harsh",
  "avatar_url": null,
  "auth_provider": "email",
  "created_at": "2026-11-03T10:30:00.000Z",
  "updated_at": "2026-11-03T10:30:00.000Z"
}
```
*(Note: Signup/Login response in `API.md` §3.1 omits `updated_at` or includes `UserProfile`—consistent serialization via a single `toPublicUser(user)` mapper guarantees `password_hash` is never returned.)*

---

## 8. Google OAuth Flow & Account Linking Policy

### 8.1 OAuth Implementation Details
- Uses official `google-auth-library` (`OAuth2Client`) initialized with `env.GOOGLE_CLIENT_ID`, `env.GOOGLE_CLIENT_SECRET`, and `env.GOOGLE_CALLBACK_URL`.
- **Timeout:** 10s network timeout on token exchange (`API.md` §7.1).
- **PKCE + State:** Generates 32-byte `state` and 32-byte `code_verifier`, derives `S256` `code_challenge`, encrypts `{ state, code_verifier, exp }` into `cp_oauth_state` (`HttpOnly`, `SameSite=Lax`, `Max-Age=600`) using `encrypt()` from `apps/api/src/lib/encryption.ts`.
- **Callback Validation:**
  1. Verifies `cp_oauth_state` cookie decrypts cleanly and is unexpired (`exp > Date.now()`).
  2. Performs constant-time comparison (`crypto.timingSafeEqual`) between decrypted `state` and `req.query.state`.
  3. Exchanges authorization `code` + `code_verifier` with Google, verifies ID token via `client.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID })`.
  4. Rejects if `!payload || !payload.email || payload.email_verified !== true`.
- **Token Delivery to Frontend (Never put tokens in URL query params!):**
  - Callback sets the `HttpOnly` `cp_refresh` cookie on the API response and redirects (`302`) to `${env.FRONTEND_URL}/auth/callback` with **zero tokens in URL query or hash**.
  - Frontend `/auth/callback` immediately calls `POST /api/v1/auth/refresh` (sending the `HttpOnly` cookie), obtains the short-lived `access_token` in memory, fetches `/api/v1/users/me`, and redirects to `/dashboard`.

### 8.2 Account Linking Policy (Email Collision Handling)
If a user previously registered with `auth_provider = 'email'` and later clicks "Continue with Google" using the same `email`:
- Because Google guarantees `email_verified === true` for verified Google accounts, **safe linking** allows logging them into the existing user record (updating `avatar_url` if null, keeping `auth_provider = 'email'` and preserving `password_hash` so DB constraint `users_password_hash_check` remains satisfied!).
- Conversely, if an account was created with `auth_provider = 'google'` (`password_hash === null`) and someone tries email/password login or password change, reject cleanly (`401 UNAUTHORIZED` on login: `"Invalid email or password."` to avoid enumeration; `400 INVALID_REQUEST` on `/users/me/password`: `"Google-authenticated accounts cannot change password here."`).

---

## 9. Backend Folder Structure and Responsibilities

Following [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) §5 and [`docs/AGENTS.md`](./AGENTS.md) §1.2 (`kebab-case.ts` filenames and module folders, strict module boundaries):

```text
apps/api/src/
├── config/
│   └── env.ts                         # Existing; validates JWT/Google env & loads /run/secrets/*
├── lib/
│   ├── cookies.ts                     # Parse Cookie header safely + set/clear refresh & oauth cookies
│   ├── jwt.ts                         # Sign & verify access JWT (HS256, issuer/audience/user_id)
│   └── password.ts                    # bcrypt hash (cost 12) & verify helpers
├── middleware/
│   ├── auth.ts                        # requireAuth: extracts Bearer JWT, verifies, attaches req.user = { id }
│   ├── rate-limit.ts                  # Auth route IP/identifier limiter using ioredis (graceful fail-open)
│   └── validate.ts                    # validateRequest({ body?, query?, params? }) -> 400 INVALID_REQUEST
├── modules/
│   ├── auth/
│   │   ├── index.ts                   # Exports authRouter + public types/services
│   │   ├── controller.ts              # HTTP handlers, cookie setting, OAuth redirects
│   │   ├── service.ts                 # Signup, login, refresh rotation, reuse detection, logout, Google OAuth
│   │   └── repository.ts              # RefreshToken & User auth DB queries (Prisma only)
│   └── users/
│       ├── index.ts                   # Exports usersRouter + public types/services
│       ├── controller.ts              # GET/PATCH/DELETE /me handlers
│       ├── service.ts                 # Profile updates, password change (+ revoke all refresh), account deletion
│       └── repository.ts              # User profile & transactional delete queries (Prisma only)
└── routes/
    └── index.ts                       # Mounts /api/v1/auth -> authRouter and /api/v1/users -> usersRouter
```

```text
packages/shared/src/
├── schemas/
│   ├── common.ts                      # Existing error & health schemas
│   └── auth.ts                        # SignupSchema, LoginSchema, UpdateProfileSchema, ChangePasswordSchema, DeleteAccountSchema, PublicUserSchema
├── types/
│   ├── common.ts                      # Existing
│   └── auth.ts                        # z.infer<> derived request/response & UserProfile types
└── index.ts                           # Re-exports schemas/auth and types/auth
```

---

## 10. Frontend Integration Architecture (`apps/web`)

Consistent with [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) §4.1 and [`apps/web/package.json`](../apps/web/package.json) (**Zustand + TanStack Query + React Router v6 + React Hook Form + Zod**, no Redux):

### 10.1 Module Structure
```text
apps/web/src/
├── lib/
│   ├── api-client.ts                  # Typed fetch wrapper with credentials:'include', Bearer header, 401 refresh lock & single retry
│   └── query-client.ts                # Shared TanStack QueryClient
├── stores/
│   └── auth-store.ts                  # Zustand in-memory store: { accessToken, user, isBootstrapping, setAuth, clearAuth }
├── hooks/
│   └── use-auth.ts                    # Bootstrap session via POST /auth/refresh + GET /users/me; login/signup/logout mutations
├── components/
│   └── RequireAuth.tsx                # Route guard: waits for bootstrap, redirects unauthenticated users to /login
├── pages/
│   ├── Login.tsx                      # Email/password form (RHF + Zod) + "Continue with Google" button + OAuth error banner
│   ├── Signup.tsx                     # Registration form + "Continue with Google"
│   ├── AuthCallback.tsx               # Handles /auth/callback redirect after Google OAuth -> silent refresh -> /dashboard
│   └── DashboardPlaceholder.tsx       # Protected placeholder view until Phase 8A/8B builds full UI
└── App.tsx                            # BrowserRouter + QueryClientProvider + public/protected route definitions
```

### 10.2 `apiClient` 401 Refresh & Concurrency Behavior
1. Every Dashboard API call attaches `Authorization: Bearer ${useAuthStore.getState().accessToken}` and sets `credentials: 'include'`.
2. On `401 UNAUTHORIZED` (excluding `/api/v1/auth/login`, `/signup`, `/refresh`):
   - If a refresh call is already in flight, await the shared `refreshPromise` instead of firing parallel refresh requests (prevents false refresh-token reuse triggers!).
   - Otherwise, initiate `POST /api/v1/auth/refresh` (`credentials: 'include'`).
   - If refresh succeeds: update `accessToken` in Zustand memory store and retry the original request **once**.
   - If refresh fails: clear Zustand auth state, clear QueryClient cache, and redirect to `/login`.
3. **App Mount Bootstrap:** On initial browser load (page refresh), `accessToken` in memory is `null`. `useAuth` attempts one silent `POST /api/v1/auth/refresh` (only if not already on public `/login` or if entering protected route / checking session). If valid cookie exists -> hydrates `accessToken` + `GET /api/v1/users/me`. If 401 -> marks `isBootstrapping = false` and user stays logged out cleanly without infinite loops.

### 10.3 Vite Dev Proxy Consideration
- In local development, Web runs on `http://localhost:5173` and API on `http://localhost:3000`.
- While `cors({ origin: env.FRONTEND_URL, credentials: true })` allows cross-port requests on `localhost` (same site `localhost`, so `SameSite=Lax` cookies work), adding a Vite dev proxy (`/api -> http://api:3000` in Docker / `http://localhost:3000` on host) or using `VITE_API_URL` ensures consistent behavior across host browsers and Docker networking (`http://localhost:3000` is reachable from the browser directly).

---

## 11. Security Controls and Threat Considerations

| Threat / Requirement | Control Implemented in Design |
|---|---|
| **Password Cracking** | `bcrypt` with cost factor `12` (`API.md` / `DATABASE.md` §9.1); max password input capped at 72 chars in Zod to prevent bcrypt 72-byte truncation surprises / DoS with multi-MB passwords. |
| **XSS Token Theft** | Refresh token stored exclusively in `HttpOnly`, `SameSite=Lax` cookie (`Path=/api/v1/auth`), `Secure: env.NODE_ENV === 'production'`. Access token stored in JS memory only (never `localStorage`), short 15m TTL. |
| **Refresh Token Theft / Replay** | Opaque 256-bit random token stored as `SHA-256` hash (`refresh_tokens.token_hash`). Rotated atomically on every use; presenting any revoked token triggers **reuse detection**, immediately revoking all active refresh tokens for that `user_id` and returning `401`. |
| **CSRF on `/auth/refresh` & `/auth/logout`** | `SameSite=Lax` blocks cross-site POST form/AJAX cookie transmission from third-party sites. Additionally, `cors({ origin: env.FRONTEND_URL, credentials: true })` + explicit `Origin` / `Referer` check on cookie-authenticated endpoints (`POST /auth/refresh`) blocks cross-origin abuse; no wildcard `*` CORS origin. |
| **OAuth CSRF & Code Interception** | Random 32-byte `state` + PKCE (`S256`) bound to the user's browser via an AES-256-GCM encrypted `HttpOnly` cookie (`cp_oauth_state`, 10m TTL) and verified via `crypto.timingSafeEqual`. No tokens ever placed in redirect URLs. |
| **Brute-Force & Credential Stuffing** | Dedicated Redis rate limits on auth endpoints (e.g., `/login`: 10 req/min per IP + email key; `/signup`: 5 req/min per IP; `/refresh`: 30 req/min per IP), failing open gracefully if Redis is down (`NFR-R-03`). |
| **Account Enumeration** | `POST /login` always returns identical `401 UNAUTHORIZED` (`"Invalid email or password."`) for unknown email, wrong password, or Google-only accounts (and runs a dummy `bcrypt.compare` on missing/Google users to equalize timing). Note: `POST /signup` returns `400 INVALID_REQUEST` on duplicate email per `IMPLEMENTATION_PLAN.md` Task 3.3; using a generic message (`"Unable to complete registration with that email."`) or standard duplicate validation message should align with UX expectations (see §15). |
| **JWT Forgery / Algorithm Confusion** | `jsonwebtoken.sign` / `verify` explicitly pins `algorithms: ['HS256']`, sets `issuer: 'costpiolet'`, and rejects `alg: none` or asymmetric key confusion. Payload contains `{ user_id }` only (`API.md` §2.2). |
| **Password Change Session Hijack** | `PATCH /users/me/password` verifies `current_password`, hashes new password with bcrypt(12), updates `password_hash`, and revokes **all** active `refresh_tokens` for `user_id` inside one transaction. |
| **Secret & Log Hygiene** | Secrets loaded solely via [`env.ts`](../apps/api/src/config/env.ts) (supports Docker `/run/secrets/`). Pino redaction masks `authorization`, `cookie`, `password`, `password_hash`, `token_hash`, `access_token`, `refresh_token`, `client_secret`. |

---

## 12. Testing Strategy

Testing follows [`docs/AGENTS.md`](./AGENTS.md) §9 (Vitest + Supertest, zero skipped tests, no `setTimeout` hacks, separate test data cleanup):

### 12.1 Unit Tests (`apps/api/tests/unit/` or `tests/`)
1. `password.test.ts`: bcrypt cost-12 hash verification, mismatch rejection, >72 byte boundary handling.
2. `jwt.test.ts`: access token signing contains `user_id` only; rejects tampered signature, wrong secret, `alg: none`, and expired tokens (using `vi.useFakeTimers()`).
3. `cookies.test.ts`: cookie parsing edge cases (`=`, URL-encoded values, missing header) and cookie attribute flags (`httpOnly`, `sameSite: 'lax'`, `secure` in prod).
4. `auth-schemas.test.ts`: shared Zod schema tests for signup, login, profile update, password change, and unknown-field stripping.

### 12.2 Integration Tests (`apps/api/tests/auth.integration.test.ts` & `users.integration.test.ts`)
Using Supertest against Express `createApp()` + PostgreSQL test DB (with `google-auth-library` mocked via `vi.spyOn` / module mock):
1. **Signup:** Valid signup returns `201`, `{ data: { user, access_token } }`, sets `HttpOnly` `cp_refresh` cookie, omits `password_hash`, stores bcrypt hash + hashed refresh token in DB. Duplicate email (case-insensitive via `citext`) returns `400 INVALID_REQUEST`.
2. **Login:** Valid email/password returns `200` + `access_token` + `cp_refresh` cookie. Wrong password, unknown email, or Google-only user returns `401 UNAUTHORIZED` with identical error shape.
3. **Refresh Rotation & Reuse Detection:**
   - Valid `cp_refresh` cookie returns `200` + new `access_token` + new `cp_refresh` cookie; old row has `revoked_at` set.
   - Replaying the already-rotated (revoked) refresh token returns `401 UNAUTHORIZED` **and** revokes the newly issued active token for that user.
   - Expired or missing refresh cookie returns `401 UNAUTHORIZED`.
4. **Logout:** Revokes current refresh token row in DB and clears `cp_refresh` cookie; subsequent `/refresh` fails with `401`.
5. **Google OAuth:**
   - `GET /auth/google` returns `302` to Google with `code_challenge`, `state`, and encrypted `cp_oauth_state` cookie.
   - `GET /auth/google/callback` rejects missing/mismatched `state` (`302` to `/login?error=oauth_failed`).
   - Valid callback (mocked `OAuth2Client`) creates/logs in user, sets `cp_refresh` cookie, redirects to `${FRONTEND_URL}/auth/callback` with no tokens in URL.
6. **Auth Middleware & Users API:**
   - `GET /users/me` without/with invalid/expired Bearer token returns `401 UNAUTHORIZED`; valid token returns sanitized user.
   - `PATCH /users/me` updates `name`; ignores unknown fields.
   - `PATCH /users/me/password` verifies `current_password`, updates hash, and revokes all active `refresh_tokens` (old refresh cookie fails afterwards).
   - `DELETE /users/me` requires confirmation, deletes user **even when the user owns `api_keys` with `usage_logs` and `cache_entries`** (verifying `ON DELETE RESTRICT` transactional cleanup!), and leaves zero orphan rows.
7. **Auth Rate Limiting:** Exceeding login threshold triggers `429 RATE_LIMITED` with `Retry-After`; Redis failure degrades gracefully without `500`.

### 12.3 Frontend Tests (`apps/web`)
- Unit/Component tests for `apiClient` 401 refresh lock (concurrent 401s trigger only **one** `POST /auth/refresh`), `RequireAuth` redirect when unauthenticated, and Login/Signup Zod validation errors.

---

## 13. Dependency Changes

All required backend dependencies are explicitly pre-approved in [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) §3.1, [`docs/AGENTS.md`](./AGENTS.md) §4.2, and [`docs/IMPLEMENTATION_PLAN.md`](./IMPLEMENTATION_PLAN.md) Phase 3:

| Workspace | Package | Purpose | Approval Status |
|---|---|---|---|
| `apps/api` (prod) | `bcrypt` | Password hashing (cost 12) | Approved in `IMPLEMENTATION_PLAN.md` Phase 3 |
| `apps/api` (prod) | `jsonwebtoken` | JWT access token sign & verify | Approved in `IMPLEMENTATION_PLAN.md` Phase 3 |
| `apps/api` (prod) | `google-auth-library` | Google OAuth 2.0 + ID token verification | Approved in `IMPLEMENTATION_PLAN.md` Phase 3 |
| `apps/api` (dev) | `@types/bcrypt` | TypeScript types for `bcrypt` | Approved in `IMPLEMENTATION_PLAN.md` Phase 3 |
| `apps/api` (dev) | `@types/jsonwebtoken` | TypeScript types for `jsonwebtoken` | Approved in `IMPLEMENTATION_PLAN.md` Phase 3 |
| `apps/api` | `cookie-parser` + `@types/cookie-parser` *(Optional)* | Parse `req.cookies` | **Not needed** if using a 20-line RFC-6265 helper in `apps/api/src/lib/cookies.ts` (saves 1 dependency per `AGENTS.md` §4.1). |
| `apps/web` | *(None)* | `react-router-dom`, `zustand`, `@tanstack/react-query`, `react-hook-form`, `zod` are already installed | No additions needed |

---

## 14. Ordered Implementation Plan & Acceptance Criteria

Implementation should be split into small, reviewable PR-sized steps (< 400 lines per step per `AGENTS.md`):

1. **Step 1 — Shared Auth Schemas, Dependencies & Crypto Helpers**
   - Install `bcrypt`, `jsonwebtoken`, `google-auth-library`, `@types/bcrypt`, `@types/jsonwebtoken` in `@costpiolet/api` and refresh `package-lock.json`.
   - Create `packages/shared/src/schemas/auth.ts` and `packages/shared/src/types/auth.ts`; export via `packages/shared/src/index.ts`.
   - Implement `apps/api/src/lib/password.ts`, `apps/api/src/lib/jwt.ts`, and `apps/api/src/lib/cookies.ts`.
   - Extend redaction paths in `apps/api/src/lib/logger.ts` and fix real demo bcrypt hash in `apps/api/prisma/seed.ts`.
   - *Acceptance:* Unit tests for password, JWT, cookies, and Zod schemas pass; `tsc --noEmit` & ESLint pass.
2. **Step 2 — Core Auth Middleware (`validate`, `auth`, `rate-limit`)**
   - Implement `apps/api/src/middleware/validate.ts` (maps Zod errors to `400 INVALID_REQUEST` + `details`).
   - Implement `apps/api/src/middleware/auth.ts` (`requireAuth` validating `Authorization: Bearer <jwt>`).
   - Implement `apps/api/src/middleware/rate-limit.ts` (Redis-backed auth route rate limiter with graceful fail-open).
   - *Acceptance:* Middleware unit/integration tests verify 400 details format, 401 unauthorized, and 429 rate-limit headers.
3. **Step 3 — Backend `auth` Module (Email/Password, Refresh Rotation, Logout)**
   - Implement `apps/api/src/modules/auth/` (`repository.ts`, `service.ts`, `controller.ts`, `index.ts`) for `/signup`, `/login`, `/refresh`, `/logout`.
   - Register `/api/v1/auth` in `apps/api/src/routes/index.ts`.
   - *Acceptance:* Full integration tests for signup, duplicate email, login, atomic rotation, reuse revocation, and logout pass.
4. **Step 4 — Google OAuth Integration**
   - Add PKCE + encrypted `cp_oauth_state` cookie flow to `auth` module (`GET /api/v1/auth/google`, `GET /api/v1/auth/google/callback`).
   - *Acceptance:* Integration tests (mocked Google client) verify state mismatch rejection, unverified email rejection, user upsert/linking, and clean cookie redirect.
5. **Step 5 — Backend `users` Module (`GET/PATCH/DELETE /api/v1/users/me`, Password Change)**
   - Implement `apps/api/src/modules/users/` (`repository.ts`, `service.ts`, `controller.ts`, `index.ts`) including transactional `DELETE /me` handling `cache_entries` & `usage_logs` `ON DELETE RESTRICT` constraints.
   - Register `/api/v1/users` in `apps/api/src/routes/index.ts`.
   - *Acceptance:* Integration tests pass for profile read/update, password change revoking all refresh tokens, and cascading account deletion with existing API keys/logs/cache.
6. **Step 6 — Frontend Auth Plumbing & Auth Pages (`apps/web`)**
   - Implement `apps/web/src/stores/auth-store.ts`, `apps/web/src/lib/api-client.ts` (single-flight 401 refresh lock), `apps/web/src/hooks/use-auth.ts`, `apps/web/src/components/RequireAuth.tsx`.
   - Implement `Login.tsx`, `Signup.tsx`, `AuthCallback.tsx`, and wire routes in `apps/web/src/App.tsx`.
   - *Acceptance:* Frontend builds cleanly, typechecks with 0 errors, unit tests for refresh deduplication & route guard pass, and Docker Compose manual login/refresh/logout smoke test succeeds.

---

## 15. Risks, Assumptions, and Unresolved Decisions

Before starting implementation, please confirm these 4 specific decisions discovered during the audit:

1. **`default_cache_threshold` on `PATCH /api/v1/users/me` (`G2`):**
   - `API.md` §3.2 lists `default_cache_threshold`, while `schema.prisma` (`users` table) has no such column.
   - *Options:* (A) Defer `default_cache_threshold` on `users` and support `name` only in `PATCH /users/me` (no DB migration), or (B) Add a small Prisma migration adding `default_cache_threshold` to `users` now.
2. **Duplicate Signup Error Message vs Enumeration (`G7`):**
   - `IMPLEMENTATION_PLAN.md` Task 3.3 specifies returning `400 INVALID_REQUEST` on duplicate signup email. Should the message explicitly say `"An account with this email already exists."` (better UX for self-hosted/developer dashboard) or stay generic (`"Unable to create account with provided details."`) to reduce email enumeration?
3. **Account Deletion Confirmation (`DELETE /api/v1/users/me`):**
   - `DESIGN.md` / `IMPLEMENTATION_PLAN.md` Phase 8B mentions typed confirmation (`"DELETE"`). Should `DELETE /api/v1/users/me` require `{ "confirmation": "DELETE" }` in the JSON body (plus optional `password` for `'email'` users), or accept an empty body?
4. **Cookie Parser (`cookie-parser` vs Zero-Dep Helper):**
   - Approve using a tiny zero-dependency `parseCookies()` helper in `apps/api/src/lib/cookies.ts` (avoiding adding `cookie-parser` to `package.json`), or approve installing `cookie-parser`?

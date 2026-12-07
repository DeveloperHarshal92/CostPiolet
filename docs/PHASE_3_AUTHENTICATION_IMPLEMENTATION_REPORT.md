# CostPiolet — Phase 3: Authentication System Implementation Report

> **Date:** December 6, 2026  
> **Scope:** Phase 3 — Authentication System (`auth` module, `users` module, auth middleware, shared Zod schemas, frontend auth integration)  
> **Architecture Reference:** [`docs/PHASE_3_AUTHENTICATION_ARCHITECTURE.md`](./PHASE_3_AUTHENTICATION_ARCHITECTURE.md)  
> **Status:** Complete & Verified Across Host Quality Gates, Unit/Integration Suites, and Docker Compose Smoke Test

---

## 1. Implemented Features

1. **Shared Auth Contracts (`@costpiolet/shared`):**
   - Zod schemas (`SignupRequestSchema`, `LoginRequestSchema`, `UpdateProfileRequestSchema`, `ChangePasswordRequestSchema`, `DeleteAccountRequestSchema`, `PublicUserSchema`, response envelopes) and inferred TypeScript types.
   - UTF-8 byte-length validation (`<= 72` bytes via `TextEncoder`) on passwords to match bcrypt limits without truncation.
   - `UpdateProfileRequestSchema` restricted strictly to `name` per Approved Owner Decision 1.
2. **Backend Cryptographic, Token & Cookie Helpers (`apps/api/src/lib/`):**
   - `password.ts`: `bcrypt` cost factor `12` hashing, UTF-8 byte boundary verification, and dummy bcrypt timing equalization for missing/OAuth accounts.
   - `jwt.ts`: `HS256` JWT signing and verification with `issuer: 'costpiolet'` and `{ user_id }` payload only.
   - `cookies.ts`: Zero-dependency RFC-6265 `parseCookies()` parser and `HttpOnly`, `SameSite=Lax`, environment-aware `Secure` cookie helpers for `cp_refresh`, `cp_oauth_state`, and `cp_google_reauth`.
   - `logger.ts`: Expanded Pino redaction paths to cover `access_token`, `refresh_token`, `id_token`, `client_secret`, `current_password`, `new_password`, and `res.headers["set-cookie"]`.
3. **Middleware (`apps/api/src/middleware/`):**
   - `validate.ts`: Request body/query/params Zod validator returning `400 INVALID_REQUEST` with `{ field, issue }` details while stripping unknown fields.
   - `auth.ts`: `requireAuth` Bearer JWT verifier attaching `req.user = { id }` and explicitly rejecting `cp_*` gateway API keys.
   - `rate-limit.ts`: Redis-backed atomic Lua rate limiter (`loginRateLimiter`, `signupRateLimiter`, `refreshRateLimiter`) emitting `X-RateLimit-*` and `Retry-After` headers with graceful fail-open degradation when Redis is unavailable (`NFR-R-03`).
4. **Auth Module (`apps/api/src/modules/auth/`):**
   - `POST /api/v1/auth/signup`: Email/password registration, generic `400 INVALID_REQUEST` (`"Unable to create account with provided details."`) on duplicate email (case-insensitive via `citext`), access token + `HttpOnly` refresh cookie.
   - `POST /api/v1/auth/login`: Uniform `401 UNAUTHORIZED` (`"Invalid email or password."`) for bad password, missing user, or Google-only user.
   - `POST /api/v1/auth/refresh`: Atomic Prisma transaction refresh rotation (`updateMany WHERE revoked_at IS NULL` + `create`), concurrent race rejection, and **reuse detection** (revokes all active `refresh_tokens` for `user_id` if a revoked token is replayed), plus Origin header validation.
   - `POST /api/v1/auth/logout`: Revokes presented refresh token and clears `cp_refresh` & `cp_google_reauth` cookies.
   - `GET /api/v1/auth/google` & `GET /api/v1/auth/google/callback`: Google OAuth 2.0 + `S256` PKCE via `google-auth-library`, AES-256-GCM encrypted `cp_oauth_state` cookie, verified email enforcement, safe linking to existing `'email'` accounts without overwriting passwords or `auth_provider`, and zero tokens in redirect URLs.
5. **Users Module (`apps/api/src/modules/users/`):**
   - `GET /api/v1/users/me`: Returns sanitized user profile (never `password_hash`).
   - `PATCH /api/v1/users/me`: Updates `name` only.
   - `PATCH /api/v1/users/me/password`: Verifies `current_password`, updates bcrypt hash, and revokes all active `refresh_tokens` inside a single transaction.
   - `DELETE /api/v1/users/me`: Enforces `confirmation: "DELETE"` + password verification for email accounts (or recent 10-minute `cp_google_reauth` cookie for Google accounts), and deletes dependent `cache_entries` and `usage_logs` before `users` in an ACID transaction to satisfy `ON DELETE RESTRICT` foreign keys.
6. **Frontend Auth Integration (`apps/web/src/`):**
   - Zustand in-memory auth store (`stores/auth-store.ts`) — zero `localStorage`/`sessionStorage` token storage.
   - `lib/api-client.ts`: Transparent `401` refresh interceptor with single-flight `refreshPromise` + cross-tab coordination via `navigator.locks` and `BroadcastChannel('costpiolet_auth')`.
   - `hooks/use-auth.ts`, `components/RequireAuth.tsx` (`AuthGuard` + `RequireAuth`), `pages/Login.tsx`, `pages/Signup.tsx`, `pages/AuthCallback.tsx`, `pages/DashboardPlaceholder.tsx`, and React Router + TanStack Query setup in `App.tsx`.

---

## 2. Files Created and Modified

### Created Files
- **Shared Package (`packages/shared`):**
  - `packages/shared/src/schemas/auth.ts`
  - `packages/shared/src/types/auth.ts`
- **Backend (`apps/api`):**
  - `apps/api/src/lib/cookies.ts`
  - `apps/api/src/lib/jwt.ts`
  - `apps/api/src/lib/password.ts`
  - `apps/api/src/middleware/auth.ts`
  - `apps/api/src/middleware/rate-limit.ts`
  - `apps/api/src/middleware/validate.ts`
  - `apps/api/src/modules/auth/index.ts`
  - `apps/api/src/modules/auth/controller.ts`
  - `apps/api/src/modules/auth/service.ts`
  - `apps/api/src/modules/auth/repository.ts`
  - `apps/api/src/modules/users/index.ts`
  - `apps/api/src/modules/users/controller.ts`
  - `apps/api/src/modules/users/service.ts`
  - `apps/api/src/modules/users/repository.ts`
- **Backend Tests (`apps/api/tests`):**
  - `apps/api/tests/cookies.test.ts`
  - `apps/api/tests/password.test.ts`
  - `apps/api/tests/jwt.test.ts`
  - `apps/api/tests/auth-schemas.test.ts`
  - `apps/api/tests/middleware.test.ts`
  - `apps/api/tests/auth.integration.test.ts`
  - `apps/api/tests/users.integration.test.ts`
- **Frontend (`apps/web`):**
  - `apps/web/src/vite-env.d.ts`
  - `apps/web/src/stores/auth-store.ts`
  - `apps/web/src/lib/query-client.ts`
  - `apps/web/src/lib/api-client.ts`
  - `apps/web/src/hooks/use-auth.ts`
  - `apps/web/src/components/RequireAuth.tsx`
  - `apps/web/src/pages/Login.tsx`
  - `apps/web/src/pages/Signup.tsx`
  - `apps/web/src/pages/AuthCallback.tsx`
  - `apps/web/src/pages/DashboardPlaceholder.tsx`
  - `apps/web/tests/auth.test.tsx`
- **Documentation:**
  - `docs/PHASE_3_AUTHENTICATION_ARCHITECTURE.md`
  - `docs/PHASE_3_AUTHENTICATION_IMPLEMENTATION_REPORT.md`

### Modified Files
- `packages/shared/package.json` — Added `"type": "module"` so Node ESM imports from `@costpiolet/shared` resolve re-exported schemas cleanly under `tsx`.
- `packages/shared/src/index.ts` — Re-exported `./schemas/auth.js` and `./types/auth.js`.
- `apps/api/package.json` & `package-lock.json` — Added Phase 3 auth dependencies.
- `apps/api/src/lib/logger.ts` — Expanded redaction list.
- `apps/api/src/routes/index.ts` — Mounted `/api/v1/auth` and `/api/v1/users`.
- `apps/api/prisma/seed.ts` — Replaced non-functional placeholder hash with real bcrypt cost-12 hash of `demo1234` for dev seeding.
- `apps/web/src/App.tsx` — Added `QueryClientProvider`, `BrowserRouter`, initial session bootstrap, and protected/public routes.

---

## 3. Dependency Changes

Added to `apps/api/package.json` (all pre-approved in `IMPLEMENTATION_PLAN.md` Phase 3):
- **Production:**
  - `bcrypt`: `5.1.1` (selected `5.1.1` for prebuilt native binaries compatible with both Windows and Alpine Linux `node:20-alpine`)
  - `jsonwebtoken`: `^9.0.3`
  - `google-auth-library`: `^11.3.4`
- **Development:**
  - `@types/bcrypt`: `^6.0.0`
  - `@types/jsonwebtoken`: `^9.0.10`
- **Cookie Parsing:** Zero-dependency utility in `apps/api/src/lib/cookies.ts` (no `cookie-parser` added).
- **Frontend (`apps/web`):** Zero new dependencies added (uses existing `zustand`, `@tanstack/react-query`, `react-router-dom`, `react-hook-form`, `zod`).

---

## 4. API Contracts Implemented

| Method | Path | Auth | Request Body | Success Response |
|---|---|---|---|---|
| `POST` | `/api/v1/auth/signup` | Public | `{ name, email, password }` | `201`: `{ data: { user, access_token }, meta: null }` + `Set-Cookie: cp_refresh` |
| `POST` | `/api/v1/auth/login` | Public | `{ email, password }` | `200`: `{ data: { user, access_token }, meta: null }` + `Set-Cookie: cp_refresh` |
| `POST` | `/api/v1/auth/refresh` | `cp_refresh` cookie | — | `200`: `{ data: { access_token }, meta: null }` + rotated `cp_refresh` |
| `POST` | `/api/v1/auth/logout` | Cookie / Public | — | `200`: `{ data: { message: "Logged out successfully." }, meta: null }` |
| `GET` | `/api/v1/auth/google` | Public | Optional `?next=/path` | `302` redirect to Google + `cp_oauth_state` cookie |
| `GET` | `/api/v1/auth/google/callback` | `cp_oauth_state` cookie | `?code=...&state=...` | `302` to `${FRONTEND_URL}/auth/callback` + `cp_refresh` & `cp_google_reauth` |
| `GET` | `/api/v1/users/me` | Bearer JWT | — | `200`: `{ data: PublicUser, meta: null }` |
| `PATCH` | `/api/v1/users/me` | Bearer JWT | `{ name }` | `200`: `{ data: PublicUser, meta: null }` |
| `PATCH` | `/api/v1/users/me/password` | Bearer JWT | `{ current_password, new_password }` | `200`: `{ data: { message }, meta: null }` (revokes all sessions) |
| `DELETE` | `/api/v1/users/me` | Bearer JWT | `{ confirmation: "DELETE", password? }` | `200`: `{ data: { message }, meta: null }` |

---

## 5. Security Controls Implemented

- **Bcrypt Cost 12 + 72-Byte UTF-8 Enforcement:** Prevents silent bcrypt truncation on multi-byte UTF-8 inputs (`TextEncoder` on shared Zod schema + `Buffer.byteLength` in Node).
- **Stateless Short-Lived JWT + In-Memory Storage:** Access tokens contain `user_id` only, signed/verified with pinned `HS256` and `issuer: 'costpiolet'`; never persisted in Web Storage.
- **HttpOnly Refresh Cookies + Atomic Rotation + Reuse Detection:** 256-bit CSPRNG opaque refresh tokens stored as SHA-256 hashes in PostgreSQL; atomic conditional `updateMany` inside `prisma.$transaction`; replaying a revoked token invalidates all active sessions for that user.
- **CSRF & Origin Protection:** `SameSite=Lax`, `Path=/api/v1/auth`, strict `FRONTEND_URL` CORS origin, and `Origin` header check on cookie-authenticated endpoints.
- **Google OAuth + PKCE + Encrypted State + Safe Linking:** 32-byte `state` + `S256` PKCE sealed in AES-256-GCM `HttpOnly` cookie, `timingSafeEqual` check, `email_verified === true` enforcement, no password/provider overwrite on existing `'email'` accounts, and zero tokens in redirect URLs.
- **Cross-Tab Refresh Coordination:** Web Locks (`navigator.locks`) + `BroadcastChannel` + single-flight `refreshPromise` prevent multi-tab refresh races and synchronize logout.
- **Graceful Redis Rate-Limit Degradation:** Redis errors or offline states log warnings and fail open without breaking authentication availability.

---

## 6. Database Changes

- **Schema & Migrations:** **None.** Zero Prisma schema changes or migrations were added; all Phase 3 requirements operate cleanly on existing `users` and `refresh_tokens` tables.
- **Existing Data Preserved:** Verified all 7 relations (`_prisma_migrations`, `users`, `refresh_tokens`, `provider_keys`, `api_keys`, `usage_logs`, `cache_entries`) intact with zero volume resets.

---

## 7. Verification Results & Exact Commands

All checks below were executed after the final source edit:

| Check | Exact Command | Outcome | Observed Result |
|---|---|---|---|
| **TypeScript (`@costpiolet/shared`)** | `node node_modules/typescript/bin/tsc --project packages/shared/tsconfig.json --noEmit` | **PASS** | Exit code 0, 0 errors |
| **TypeScript (`@costpiolet/api`)** | `node node_modules/typescript/bin/tsc --project apps/api/tsconfig.json --noEmit` | **PASS** | Exit code 0, 0 errors |
| **TypeScript (`@costpiolet/web`)** | `node node_modules/typescript/bin/tsc --project apps/web/tsconfig.json --noEmit` | **PASS** | Exit code 0, 0 errors |
| **ESLint (All Workspaces & Tests)** | `node node_modules/eslint/bin/eslint.js .` | **PASS** | Exit code 0, 0 errors, 0 warnings |
| **API Production Build** | `node node_modules/typescript/bin/tsc --project apps/api/tsconfig.json` | **PASS** | Exit code 0 |
| **Web Production Build** | `node node_modules/vite/bin/vite.js build apps/web` | **PASS** | Exit code 0 (`110 modules transformed`, `dist/` emitted in 4.88s) |
| **API Vitest Suite (Unit + Integration)** | `node node_modules/vitest/vitest.mjs run --dir apps/api` | **PASS** | **10 test files passed, 63 tests passed, 0 failed, 0 skipped** |
| **Web Vitest Suite** | `node node_modules/vitest/vitest.mjs run --dir apps/web` | **PASS** | **1 test file passed, 5 tests passed, 0 failed, 0 skipped** |
| **Docker Compose Image Build** | `docker compose -f docker-compose.yml -f docker-compose.secrets.yml build api web` | **PASS** | Exit code 0 (`costpiolet-api` & `costpiolet-web` built cleanly) |
| **Docker Compose Stack & Live Smoke Test** | `docker compose -f docker-compose.yml -f docker-compose.secrets.yml ps` + live HTTP smoke script (`127.0.0.1:3000`, `127.0.0.1:5173`) | **PASS** | All 4 containers running (`postgres`, `redis`, `api` healthy; `web` up); `/health` HTTP 200 (`db: ok`, `redis: ok`), `/login` HTTP 200, signup (201), `/users/me` (200), refresh rotation with Redis rate-limit header (`X-RateLimit-Limit: 30`), reuse attempt (401), post-reuse session revocation (401), login (200), and `DELETE /users/me` cleanup (200) |
| **Database Tables Intact** | `docker exec costpiolet_postgres psql -U costpiolet -d costpiolet -c "\dt"` | **PASS** | All 7 tables intact |

---

## 8. Deviations from Approved Architecture & Known Limitations

1. **Deviation — `packages/shared/package.json` `"type": "module"`:** During the Docker Compose smoke test, `tsx watch` under Node 20 failed to resolve named re-exports (`LoginRequestSchema`) from `@costpiolet/shared` because `packages/shared/package.json` lacked `"type": "module"`. Adding `"type": "module"` aligned it with the rest of the monorepo and resolved container startup cleanly.
2. **Deviation — `bcrypt@5.1.1` Pinned:** `bcrypt@6.0.0` failed native `node-gyp-build` in this Windows environment; `bcrypt@5.1.1` provides prebuilt binaries for both Windows and Alpine Linux (`node:20-alpine`) without needing build tools in `Dockerfile.dev`.
3. **Known Limitation — Google OAuth End-to-End Against Live Google Servers:** Integration tests mock `OAuth2Client.prototype.getToken` and `verifyIdToken` because real Google OAuth client credentials are not configured in `.env`.
4. **Known Limitation — Frontend UI Placeholders:** `DashboardPlaceholder.tsx` and the auth pages use minimal Tailwind utility styling; full design-system UI components, app shell, and Settings views are scheduled for Phases 8A and 8B.

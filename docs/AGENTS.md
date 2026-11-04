# AGENTS.md — CostPiolet

> **Project:** CostPiolet — Self-Hosted LLM Gateway / Cost-Aware Router
> **Version:** 1.0
> **Status:** Active — These rules override any default coding-agent behaviour.
> **Source of Truth — Read These First:**
> 1. `PRD.md` — What to build, user journeys, MVP scope, out-of-scope.
> 2. `DESIGN.md` — How it must look, components, states, motion, accessibility.
> 3. `ARCHITECTURE.md` — How it must be built, stack, modules, folder structure.
> 4. `DATABASE.md` — Data model, constraints, indexes, sensitive-data rules.
> 5. `API.md` — Endpoints, auth, request/response shapes, error codes, rate limits.
>
> **If any document conflicts with another, the order above wins.** PRD wins on product. DATABASE wins on data. API wins on communication. If you are unsure, STOP and ask. Do not guess.
>
> **This file is binding.** If you cannot follow a rule here, say so and do not silently break it.

---

## 0. The 10 Non-Negotiable Rules

1. **Inspect before you change.** Read the existing file, its imports, and its tests before editing it. Never rewrite a file you have not read.
2. **Follow the docs.** PRD + DESIGN + ARCHITECTURE + DATABASE + API are the spec. If code conflicts with docs, docs win. Do not “improve” the spec without approval.
3. **Reuse, don't reinvent.** If a component, hook, service, or helper already exists, use it. If you need a new one, check `packages/shared` and `components/` first.
4. **No unrelated changes.** Only change what the task asks for. No drive-by refactors, no formatting of untouched files, no “while I’m here” fixes.
5. **Never expose secrets.** No provider keys, no full CostPiolet keys, no refresh tokens, no passwords, no JWT secrets in responses, logs, git, or frontend code.
6. **No new dependencies without approval.** See Section 4. Default is NO.
7. **Type safety is mandatory.** No `any`, no `// @ts-ignore`, no unchecked `as` casts. See Section 5.
8. **Errors follow the contract.** Every error uses the API.md error codes + HTTP status + envelope. Never leak stack traces. See Section 6.
9. **Authorization is server-side.** Every query filters by `user_id` / `api_key_id`. Frontend hiding a button is UX, not security. See Section 7.
10. **Tests for every change.** No feature ships without the tests in Section 9. No skipped tests.

> Violating any of these 10 rules is a failed task, even if the feature works.

---

## 1. Code Quality and Naming

### 1.1 General Quality

- Write simple, readable code. Prefer boring code over clever code.
- One function does one thing. If a function is longer than 50 lines, split it.
- One file does one thing. If a file is longer than 300 lines, split it by responsibility.
- No dead code. No commented-out code. No `console.log` in committed code. Use the logger (Pino) in backend, no logger in frontend.
- No magic numbers. Quota defaults, thresholds, timeouts, limits live in `config/` (backend) or `lib/constants` (frontend), never inline.
- No duplicated logic. If the same logic appears twice, extract it to a shared helper in `packages/shared` or `lib/`.
- Early returns over nested `if` blocks. Max 2 levels of nesting. If you need a third level, extract a function.

### 1.2 Naming — Strict

| What | Convention | Good | Bad |
| :--- | :--- | :--- | :--- |
| Files (backend) | `kebab-case.ts` | `provider-keys.service.ts` | `ProviderKeysService.ts`, `providerKeys.ts` |
| Files (frontend) | `PascalCase.tsx` for components, `kebab-case.ts` for hooks / lib | `KpiCard.tsx`, `use-dashboard.ts` | `kpicard.tsx`, `UseDashboard.ts` |
| Folders | `kebab-case`, plural for collections | `modules/`, `components/`, `pages/` | `Module/`, `Component/` |
| Variables / Functions | `camelCase`, verb-first for functions | `getUsageByKey`, `isQuotaExceeded` | `usage`, `data2`, `doThing` |
| Constants | `UPPER_SNAKE_CASE` | `DEFAULT_CACHE_THRESHOLD` | `defaultThreshold` |
| Types / Interfaces | `PascalCase`, no `I` prefix | `UsageLog`, `ChatRequest` | `IUsageLog`, `usage_log` |
| DB tables / columns | `snake_case`, plural tables | `usage_logs`, `api_key_id` | `UsageLog`, `apiKeyId` |
| API routes | `kebab-case`, plural nouns | `/api/v1/api-keys`, `/api/v1/providers` | `/api/v1/apiKeys`, `/api/v1/provider` |
| Env vars | `UPPER_SNAKE_CASE` | `DATABASE_URL` | `databaseUrl` |
| Booleans | `is` / `has` / `can` prefix | `isActive`, `hasQuota`, `canFallback` | `active`, `quota` |

### 1.3 Naming — Forbidden

- No `data`, `info`, `temp`, `foo`, `bar`, `thing`, `stuff` as variable names.
- No single-letter variables except `i` in a loop, `e` in a catch block.
- No `getData`, `fetchData`, `handleClick` without saying what. Use `getDashboardKpis`, `handleRevokeKeyClick`.
- No abbreviations except well-known ones: `id`, `url`, `api`, `db`. Use `provider`, not `prov`. Use `request`, not `req` except in Express handler params where `req` / `res` are standard.

### 1.4 Comments

- Comment WHY, not WHAT. If the code is clear, no comment is needed.
- Every non-obvious business rule gets a comment with a doc reference. Example: `// PRD FR-QUOTA-02: Quota check happens before LLM call.`
- Every security boundary gets a comment. Example: `// SECURITY: Cache lookup must filter by api_key_id. See DATABASE.md 4.1.`
- TODOs must have an owner and a reason: `// TODO(Harsh): Add Anthropic provider — Post-MVP, see ARCHITECTURE 10.1`. Bare `// TODO` is forbidden.
- No commented-out code. Delete it. Git remembers it.

---

## 2. Project / Folder Structure

### 2.1 Structure — Do Not Change Without Approval

Follow ARCHITECTURE.md Section 5 exactly:

```
costpiolet/
├── README.md, PRD.md, DESIGN.md, ARCHITECTURE.md, DATABASE.md, API.md, AGENTS.md
├── docker-compose.yml, .env.example, .gitignore
├── apps/
│   ├── web/   # React 19 + Vite + TS + Tailwind
│   │   └── src/
│   │       ├── pages/      # One file per page: Dashboard, Playground, ApiKeys, Providers, Usage, Settings
│   │       ├── components/ # Reusable UI only (Button, Input, Card, Badge, Modal, Toast, Skeleton, EmptyState)
│   │       ├── hooks/      # useAuth, useDashboard, useKeys, useProviders, useUsage, usePlayground
│   │       ├── lib/        # apiClient, queryClient, formatters
│   │       └── App.tsx, main.tsx
│   └── api/   # Express 5 + TS — Modular Monolith
│       └── src/
│           ├── app.ts, server.ts
│           ├── config/      # env, pricing, providers, constants — ONLY place that reads process.env
│           ├── middleware/  # auth, rateLimit, errorHandler, requestId, validate
│           ├── modules/     # auth, users, providerKeys, apiKeys, gateway, cache, quota, usage, pricing, security, health
│           │   └── <module>/ # service.ts, controller.ts, repository.ts, index.ts
│           ├── lib/         # prisma client, redis client, logger, encryption, errors
│           └── routes/      # Route registration only, thin handlers -> module services
├── packages/
│   └── shared/  # Shared Zod schemas + TS types used by web + api
└── docs/
    ├── demo-script.md
    └── k6/
```

### 2.2 Structure Rules

- `apps/web` never imports from `apps/api`. `apps/api` never imports from `apps/web`. Shared code lives in `packages/shared` only.
- `routes/` is thin: validate → call module service → return response. No business logic in routes.
- `modules/<name>/` contains: `service.ts` (logic), `controller.ts` (HTTP mapping), `repository.ts` (DB access), `index.ts` (public exports). No cross-module deep imports. Modules import only from another module's `index.ts`, never from `service.ts` directly.
- `config/` is the only place that reads `process.env`. If you read `process.env` anywhere else, the task fails.
- `components/` holds reusable UI only. Page-specific UI lives in `pages/<Page>/components/` if it is used once, or in `components/` if used twice or more.
- Do not create a new top-level folder without approval. Do not create a new `packages/*` without approval.

### 2.3 Before Creating a New File

Ask in order:
1. Does a file for this already exist? Search first.
2. Can this live in an existing file without making it > 300 lines?
3. Does it belong in `packages/shared` (used by both web + api)?
4. If none of the above, create it in the correct folder per Section 2.1.

---

## 3. Component Reuse

### 3.1 Frontend — Reuse First

- **Buttons:** Use the 5 variants from DESIGN.md Section 6.1 (Primary, Secondary, Ghost, Destructive, Icon). Never create a custom button style. Never use raw `<button>` with inline styles.
- **Inputs:** Use shared `Input`, `Textarea`, `Select`, `Toggle` from `components/`. Never use raw `<input>` in a page.
- **Cards:** Use `Card`, `KpiCard`, `ChartCard`, `ListCard`. Never nest a card inside a card.
- **Badges:** Use `Badge` with strict status mapping from DESIGN.md Section 3.4. Never a coloured dot alone. Badge text must be explicit: `UP`, `DOWN`, `CACHED`, `FAILED`, `REVOKED`.
- **Modals / Toasts / Skeletons / EmptyState:** Use shared components. Every page must implement loading (skeleton) + empty + error states via these components. No blank screens.
- **API calls:** Use `apiClient` from `lib/` + TanStack Query hooks from `hooks/`. Never raw `fetch` in a component. Never `useEffect` fetching.
- **Formatters:** Use `lib/formatters` for cost (`$0.0004` / `$12.40`), tokens (`12,400`), latency (`842 ms`). Never format inline in a component.

### 3.2 Backend — Reuse First

- **Gateway orchestration:** `gateway` module orchestrates. It calls `quota.check()`, `cache.lookup()`, `provider.call()`, `usage.log()`. It does not contain cache SQL, billing SQL, or provider SDK calls.
- **Provider clients:** All providers implement the same interface. Gateway never calls provider SDKs directly. Adding a provider means adding one client file, not changing gateway logic.
- **Pricing:** Cost calculation lives in `pricing` module only. No other module calculates cost.
- **Encryption / Hashing:** Use `lib/encryption` and `lib/hashing` only. Never implement crypto inline.
- **Errors:** Use `lib/errors` — typed error classes that map to API.md error codes. Never throw raw `Error` with a string message for an API error.

### 3.3 When to Create a New Component / Helper

Create a new one ONLY if:
- The same pattern appears twice, AND
- It cannot live in an existing component without breaking that component's single responsibility.

If you create a new component, add it to `components/` (frontend) or `lib/` (backend) and document it in the PR description. Do not create a one-off component inside a page file if it will be reused.

---

## 4. Dependency Management

### 4.1 Rules

- **Default is NO new dependency.** If the task can be done with existing deps, do it with existing deps.
- **Never add a dependency silently.** Every new dependency needs explicit approval in the task or PR description, with: name, version, why existing deps cannot do it, what it replaces.
- **Check before adding:** Search `package.json` first. If a similar lib already exists, use it. Do not add `axios` when `fetch` exists. Do not add `date-fns` for one date format. Do not add `lodash` for one `map`.
- **No dev-dependency in production code.** No `nodemon`, no `ts-node`, no test libs imported in `src/`.
- **Pin versions.** No `latest`, no `*`, no `^` for critical deps (Prisma, Express, React, Zod). Use exact versions in `package.json`.
- **Audit before merge.** `npm audit` must be clean or triaged. A high-severity vulnerability blocks merge.

### 4.2 Approved Dependencies (MVP)

| Layer | Approved |
| :--- | :--- |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Recharts, Zustand (or Context) |
| Backend | Node.js 20+, Express 5, TypeScript, Zod, Prisma, ioredis, Pino, bcrypt, jsonwebtoken (or jose) |
| Testing | Vitest, Supertest, Playwright (smoke only), k6 |

> If a dependency is not in this table, it needs approval. This includes UI libraries (no shadcn / MUI / Chakra unless approved), date libraries, and utility libraries.

### 4.3 Forbidden Dependencies (MVP)

- No `axios` — use native `fetch`.
- No `moment` — use native `Date` / `Intl`.
- No `lodash` — use native JS.
- No `socket.io` / WebSockets — streaming uses SSE / chunked fetch.
- No `Auth0` / `Clerk` / `Firebase Auth` — self-hosted JWT + Google OAuth.
- No `Mongoose` — Prisma + Postgres only.
- No `GraphQL` / `tRPC` / `gRPC` — REST + JSON only.
- No `BullMQ` / `RabbitMQ` / `SQS` — no queue in MVP.
- No `Pinecone` / `Qdrant` — pgvector only.
- No `Stripe` / `Razorpay` — no payments in MVP.

---

## 5. Type Safety

### 5.1 TypeScript Rules — Strict

- **TypeScript strict mode is ON.** `strict: true` in `tsconfig.json`. Do not turn it off.
- **No `any`.** No `// @ts-ignore`, no `// @ts-expect-error` without a linked issue + reason. No `as unknown as X` to bypass the checker.
- **No implicit `any`.** Every function param and return type is typed. Every API handler is typed. Every Prisma query result is typed via Prisma types, not hand-written.
- **Zod is the source of truth for runtime types.** Define Zod schemas in `packages/shared/schemas/`, derive TS types via `z.infer<typeof Schema>`. Never hand-write a type that duplicates a Zod schema.
- **Frontend + Backend share types.** Types used by both live in `packages/shared/types/`. Do not duplicate them in `apps/web` and `apps/api`.

### 5.2 What to Type

| What | How |
| :--- | :--- |
| API request / response | Zod schema + `z.infer` type. No hand-written request types. |
| DB models | Prisma generated types. Never hand-write DB types. |
| Component props | Explicit `interface` / `type` in the component file. No `props: any`. |
| Hook return | Explicit return type. |
| Config | Zod-validated config object from `config/`. Never raw `process.env` in business code. |
| Errors | Typed error classes from `lib/errors` with `code` from API.md. |

### 5.3 Type Safety — Forbidden

- `any`, `unknown` cast to `any`, `as any`.
- `// @ts-ignore` / `// @ts-nocheck`.
- Non-null assertion `!` unless you have just checked for null on the previous line and the checker cannot narrow it. Prefer early return.
- `JSON.parse` without Zod validation of the result.
- `process.env.X` without Zod validation in `config/`.

---

## 6. Error Handling

### 6.1 Error Contract — API.md Is Binding

- Every API error uses: `{ error: { code, message, details? } }` + correct HTTP status from API.md Section 5.2.
- Frontend switches on `error.code`, never on `error.message` text.
- `message` is human-readable. `code` is machine-readable and stable. Do not change `code` strings without approval — frontend depends on them.

### 6.2 Backend Error Rules

- Throw typed errors from `lib/errors`. Example: `throw new ApiError('QUOTA_EXCEEDED', 429, 'Daily token quota exceeded for this key.')`. Never throw raw `Error` for an API error.
- `errorHandler` middleware is the ONLY place that maps errors to HTTP responses. Handlers do not send error responses directly.
- Never leak internals: 500 responses contain only `INTERNAL_ERROR` + generic message. Stack traces go to Pino logs only.
- Never leak secrets in errors: No API keys, tokens, prompts, or full request bodies in error messages.
- Every error log includes `request_id`, `user_id` (if known), `api_key_id` (if gateway), `provider`, `model`. No prompt text, no keys.
- Gateway errors are not retried by gateway. Gateway retries only provider fallback (max 2), not the whole request.

### 6.3 Frontend Error Rules

- Every page implements error state per DESIGN.md Section 8.3. No blank screen, no raw JSON to user.
- Gateway errors in Playground show as a red banner above the prompt box with `error.code` in mono font + human message. Not a toast.
- Dashboard errors show as toast + retry button. Never show stack trace.
- `401` on Dashboard API → try refresh once → if refresh fails, redirect to Login. Do not loop refresh.
- `429` on Gateway → show `Retry-After` to user. Do not auto-retry in a loop.

### 6.4 Validation Errors

- All inputs validated with Zod before business logic. Validation failure → 400 `INVALID_REQUEST` + `details: [{ field, issue }]`.
- `details` lists field + issue, not raw Zod errors.
- Body size limits: Dashboard 1MB, Gateway 512KB. Larger → 413 treated as `INVALID_REQUEST` with “Request too large.”

---

## 7. Security and Secrets

### 7.1 Secrets — Absolute Rules

- **Never commit secrets.** `.env` is gitignored. `.env.example` has placeholders only. No secrets in git history, logs, or frontend code.
- **Never log secrets.** No provider keys, CostPiolet keys, refresh tokens, passwords, JWT secrets, or full prompts in logs.
- **Never return secrets.** Provider keys: only `key_masked` in `GET` responses. CostPiolet keys: full key once at creation / regeneration only. Refresh tokens: HttpOnly cookie only, never JSON.
- **Never store raw secrets.** Provider keys: AES-256-GCM encrypted. CostPiolet keys: SHA-256 + pepper hashed. Refresh tokens: SHA-256 hashed. Passwords: bcrypt cost 12.
- **Never use secrets in frontend.** Frontend code must not contain any secret, API key, or signing key. If you need a value in frontend, it must come from the backend API, not from env.

### 7.2 Authorization — Server-Side Only

- Every query filters by `user_id = <authenticated user>` or `api_key_id` belonging to that user. No exceptions. See DATABASE.md Section 4.1.
- Cache lookup filters by `api_key_id`. Key A must never get Key B's cache. This is a security boundary, not an optimisation.
- `GET /:id` for another user's resource returns 404, not 403, to avoid leaking existence.
- Frontend hiding a button is UX, not security. Backend must enforce it even if frontend is bypassed.
- Gateway key can only read / write data scoped to its `api_key_id` + `user_id`. It cannot list keys or view dashboard.

### 7.3 Input and Abuse

- Validate every input with Zod. No endpoint without validation.
- Body size limits enforced (see Section 6.4).
- Prompt length max 8000 chars. `max_tokens` max 4096. Longer → 400.
- Prompt-injection filter runs before embedding / LLM call. Conservative. False positives are worse than misses in MVP. Log flagged prompts (without full text) for review.
- CORS allows only `FRONTEND_URL`. No `*` in production.
- Security headers via `helmet`. No `X-Powered-By` header.

### 7.4 Security Review Checklist (Every PR)

- [ ] No secrets in code, logs, or responses.
- [ ] Every new endpoint has auth + authorization.
- [ ] Every new query filters by `user_id` / `api_key_id`.
- [ ] Every new input is validated with Zod.
- [ ] No `eval`, no `Function()`, no dynamic SQL string concatenation. Use Prisma + parameterised queries only.

---

## 8. Database / API Access

### 8.1 Database Access Rules

- All DB access via Prisma. No direct `pg` client except the one pgvector raw query in `cache` module.
- All DB access lives in `repository.ts` files inside modules. Services call repositories, never Prisma directly.
- No raw SQL string concatenation. Use Prisma + parameterised queries. The one pgvector query uses parameters, not interpolation.
- Migrations via Prisma Migrate only. No manual `ALTER TABLE` in production. Migrations must be backward-compatible (add nullable first → backfill → add constraint later).
- Indexes: Only those in DATABASE.md Section 6. Do not add an index without a real query that needs it. Do not drop an index without approval.
- Transactions: Key regenerate is a transaction. Gateway logging is best-effort + one retry, not a distributed transaction. No two-phase commit, no saga in MVP.
- No prompt text in `usage_logs`. Prompt text lives only in `cache_entries`. See DATABASE.md DB2.

### 8.2 API Access Rules

- Frontend uses `apiClient` + TanStack Query hooks only. No raw `fetch` in components. No `useEffect` fetching.
- Backend `routes/` are thin: validate → call module service → return response. No business logic in routes.
- Gateway API stays OpenAI-compatible + `costpilot` extension field. Do not change Gateway response shape without approval — users' apps depend on it.
- Dashboard APIs use `{ data, meta }` envelope. Gateway API does NOT use the envelope. Do not mix them.
- Every Gateway response includes `X-RateLimit-*` + `X-Request-Id` headers.
- Every Dashboard / Gateway request logs `request_id`, `method`, `path`, `status`, `latency_ms`.

### 8.3 External API Rules

- All providers implement the same internal interface. Gateway never calls provider SDKs directly.
- Provider calls use native `fetch` with timeout (30s non-stream, 10s to first chunk stream). No call without a timeout.
- Every external call is wrapped in try/catch + timeout. External failure must never crash the gateway process.
- Provider keys decrypted only in-memory per request, never logged, never cached in Redis.
- Embedding failure → skip cache, call LLM directly, log warning. Do not fail the request.
- Redis down → degrade (no cache, no rate limit), log warning, do NOT crash gateway. See PRD NFR-R-03.
- Postgres down → 503 with generic message, log critical.

---

## 9. Testing

### 9.1 Testing Rules — Mandatory

- **No feature without tests.** Every PR that adds a feature must add or update tests for that feature.
- **No skipped tests.** `test.skip`, `it.skip`, `describe.skip` are forbidden in merged code. If a test is flaky, fix it or delete it, do not skip it.
- **Tests run in CI.** Lint + TypeCheck + Unit + Integration must pass before merge. No merge with failing tests.
- **Test DB is separate.** Never run tests against dev DB or prod DB. Tests use a separate test Postgres + test Redis.
- **Provider calls are mocked** in unit / integration tests. Real provider calls only in manual demo + k6 smoke with low quota.

### 9.2 What Must Be Tested

| Level | What | Tools |
| :--- | :--- | :--- |
| **Unit** | Pricing calculation, quota logic, cache threshold, prompt filter, key hashing | Vitest |
| **Integration** | Auth flow, key CRUD, gateway happy path, cache hit/miss, fallback, quota exceeded, all API error codes | Vitest + Supertest + Test DB + Test Redis |
| **E2E (Smoke)** | Login → Add provider → Create key → Playground send → See usage (1 happy path only) | Playwright |
| **Load** | Gateway under load: 50 concurrent requests, error < 1% (excluding provider failures) | k6 |
| **Security** | Cross-user leakage, cache isolation, revoked key | Integration tests, 2-user tests mandatory |

### 9.3 Non-Negotiable Tests (Must Exist)

- [ ] Cache hit returns `cached: true` and does NOT call provider (mock provider).
- [ ] Cache miss calls provider and stores cache entry.
- [ ] Cache isolation: Key A's cache never returned to Key B.
- [ ] Fallback: Primary provider mocked to fail → response from secondary.
- [ ] All providers fail → 502 `ALL_PROVIDERS_FAILED`.
- [ ] Quota exceeded → 429 `QUOTA_EXCEEDED`, provider NOT called.
- [ ] Rate limited → 429 `RATE_LIMITED`.
- [ ] Revoked key → 401 `INVALID_API_KEY`.
- [ ] Prompt blocked → 400 `PROMPT_BLOCKED`, provider NOT called.
- [ ] Cross-user: User A cannot GET User B's keys / usage (404, not 200).
- [ ] Refresh rotation: Old refresh token rejected after rotation.
- [ ] Usage logged exactly once per request, even with fallback.

### 9.4 Test Naming and Structure

- Test files: `*.test.ts` next to the file they test, or in `tests/` for integration / e2e. Do not put tests in `src/` for backend integration tests — use `tests/` per ARCHITECTURE folder structure.
- Test names describe behaviour: `should return 429 when quota exceeded and not call provider` — not `test1`, `testQuota`.
- One assertion per test where possible. If a test needs 5 assertions, split it.
- No `setTimeout` hacks in tests. Use mocks / fake timers.

---

## 10. Documentation

### 10.1 What to Document

- **README.md:** Problem, setup (`docker compose up`), env, demo script, how to run tests. Must let a new developer run the app in under 15 minutes.
- **Doc updates:** If a PR changes behaviour, update the relevant doc (PRD / DESIGN / ARCHITECTURE / DATABASE / API) in the same PR. Do not leave docs stale.
- **Code comments:** WHY, not WHAT. Every business rule + security boundary gets a comment with a doc reference (see Section 1.4).
- **API changes:** Update API.md in the same PR. Do not change an endpoint without updating API.md.

### 10.2 What NOT to Document

- Do not document obvious code. If the code is clear, no comment is needed.
- Do not create a new doc file without approval. Docs live in the 6 files listed at the top + README.md + `docs/demo-script.md`. No `NOTES.md`, `TODO.md`, `CHANGES.md` sprawl.
- Do not paste secrets, real API keys, or real user data into docs.

### 10.3 Documentation Rules

- Docs are Markdown only. No code in docs except: schema definitions (DATABASE.md), request/response JSON examples (API.md), folder structure (ARCHITECTURE.md). No application code in docs.
- If a doc is wrong, fix the doc in the same PR as the code fix. Do not fix code to match a stale doc without flagging it.

---

## 11. Git / Change Discipline

### 11.1 Branching

- `main` is always deployable. No direct commits to `main`. All changes via PR.
- Branch naming: `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`, `chore/<short-name>`. Example: `feat/gateway-fallback`, `fix/quota-429`.
- One branch = one task. Do not mix two features in one branch.

### 11.2 Commits

- Small, focused commits. One commit = one logical change.
- Commit message format: `type(scope): description` — e.g. `feat(gateway): add provider fallback`, `fix(quota): return 429 without calling provider`, `docs(api): document playground endpoint`.
- Types: `feat`, `fix`, `docs`, `chore`, `test`, `refactor`. No other types.
- Never commit: `.env`, secrets, `node_modules`, `dist/`, test artefacts, large binaries. Check `.gitignore` before committing.

### 11.3 Pull Requests

- PR title: Same format as commit. PR description must include: What changed, Why, Docs updated (if any), Tests added, How to test manually.
- PR must be reviewable in < 15 minutes. If a PR is > 400 lines, split it.
- PR must pass: Lint + TypeCheck + Unit + Integration tests. No merge with failing checks.
- PR must not contain unrelated changes. If you see an unrelated bug, file it as a separate issue / PR, do not fix it in this PR.
- PR must not contain: commented-out code, `console.log`, `any`, `// @ts-ignore`, skipped tests, new dependencies without approval.

### 11.4 Review Rules for the Agent

- Before opening a PR, self-review: `git diff` the whole change. Read every line. Check against Sections 1–10.
- Before marking a task done, run: Lint + TypeCheck + Tests for the changed area. Do not claim “done” without running them.
- If you changed a doc, verify the code matches the doc. If you changed code, verify the doc matches the code.

---

## 12. Workflow — How the Agent Must Work

### 12.1 Before Starting Any Task

1. Read the task description.
2. Read the relevant docs (PRD + DESIGN + ARCHITECTURE + DATABASE + API for the area).
3. Search the codebase for existing patterns, components, services, helpers. Read them.
4. Plan: What files will change? What tests will you add? What docs will you update?
5. If the task conflicts with docs, or the docs are silent, STOP and ask. Do not guess.

### 12.2 While Working

- Follow Sections 1–11.
- Reuse existing patterns. Do not invent a new pattern when one exists.
- Keep changes minimal. Do not refactor untouched files.
- Write tests as you go, not after.
- If you discover a bug unrelated to the task, note it in the PR description. Do not fix it in this PR.

### 12.3 Before Finishing

- [ ] Read the full `git diff`.
- [ ] Ran lint + typecheck + tests for changed area. All pass.
- [ ] No secrets, no `any`, no `console.log`, no skipped tests, no commented-out code.
- [ ] Docs updated if behaviour changed.
- [ ] PR description lists what changed, why, tests, and how to test manually.
- [ ] Checked against the 10 Non-Negotiable Rules in Section 0.

### 12.4 When Stuck

- If docs conflict → ask, do not guess.
- If a dependency is needed → ask, do not add silently.
- If a security decision is needed → ask, do not guess.
- If you are about to rewrite a file > 300 lines → stop and ask whether a smaller change is possible.
- If you are about to change a doc → flag it in the PR. Docs are the spec, not a suggestion.

---

## 13. Out-of-Scope — Do Not Build

Do not build these in MVP, even if they seem easy. See PRD Section 12.3:

- Real payments, Razorpay / Stripe, invoices
- Multi-tenant organisations, Member / Viewer roles, team invites
- SSO / SAML, 2FA, SOC2 / HIPAA
- Prompt library, prompt versioning, prompt editor
- LLM fine-tuning, evaluation / eval platform (Project 2 — PromptLens)
- Advanced analytics: per-user breakdown, export to CSV, alerts / webhooks
- Multi-region, Kubernetes production deploy
- Mobile app
- Full prompt history / prompt logging beyond CacheEntry
- Dark theme / theme toggle, drag-and-drop priority, pie charts, onboarding tour, notifications centre

> If a task asks for an out-of-scope feature, flag it and ask. Do not build it.

---

## 14. Open Questions for Owner

| ID | Question | Recommended | Status |
| :--- | :--- | :--- | :--- |
| **AG1** | Confirm name spelling: CostPiolet or CostPilot? Must match PRD D1, DESIGN DD1, ARCHITECTURE AD3, DATABASE DB3, API API2. | CostPilot | **NEEDS APPROVAL** |
| **AG2** | Confirm agent must ask before adding any new dependency, even a small one? | Yes — always ask | **NEEDS APPROVAL** |
| **AG3** | Confirm agent must ask before any rewrite of a file > 300 lines? | Yes | **NEEDS APPROVAL** |

> Coding agent must not start coding until AG1–AG3 are answered or marked as “use recommended”.

---

*End of AGENTS.md — CostPiolet v1.0*

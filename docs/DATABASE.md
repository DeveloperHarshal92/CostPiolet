# CostPiolet — DATABASE.md

> **Version:** 1.0 — Draft for Approval
> **Status:** Ready for Review
> **Source of Truth:** PRD.md v1.0 + ARCHITECTURE.md v1.0 override this file on product behaviour and tech choices. This file overrides any prior chat schema sketches on data model.
> **Audience:** Coding Agent, Reviewer, Future Maintainer
> **Product:** CostPiolet — Self-Hosted LLM Gateway / Cost-Aware Router
> **Principle:** Only required data. No duplication. No premature optimization. Schema must support the 4 PRD user journeys and the security model.

---

## 1. Database Technology

| Decision | Choice | Why |
| :--- | :--- | :--- |
| **Primary DB** | Postgres 16 | ACID for billing, relations for keys / usage, mature, owner knows it. |
| **Vector Search** | pgvector (in same Postgres) | Semantic cache needs vector search. Separate vector DB is overkill for MVP. One DB = one backup, one transaction model. |
| **ORM** | Prisma | Type-safe, migrations, easy raw-query escape hatch for pgvector. |
| **Cache / Counters** | Redis 7 | Rate limit + daily quota counters + cache metadata. Redis is NOT durable data. If Redis is lost, DB is still source of truth. |
| **What is NOT used** | MongoDB, separate vector DB, separate analytics DB | Billing accuracy + vector search are cleaner in one Postgres. Analytics = aggregates over `usage_logs`, not a second store. |

### 1.1 What Lives Where

| Data | Lives In | Durable? | If Lost? |
| :--- | :--- | :--- | :--- |
| Users, keys, usage, cache entries | Postgres | Yes | Data loss. Must backup. |
| Daily quota counters, rate-limit buckets | Redis | No | Rebuilt from `usage_logs` + time window. Gateway degrades, does not crash. |
| Pricing table | Config file in git (`pricing.ts`) | Versioned | Gateway still works, cost = 0 + warning if model has no pricing. |
| Full prompt text | Only in `cache_entries.prompt_text` | Yes | See Section 9. Never in `usage_logs`. |

### 1.2 Decisions Requiring Approval

| ID | Decision | Options | Recommended | Status |
| :--- | :--- | :--- | :--- | :--- |
| **DB1** | Primary DB | Postgres + pgvector / MongoDB | Postgres 16 + pgvector (with citext, pgcrypto) | **APPROVED** |
| **DB2** | Full prompt logging | Only in CacheEntry / Also in UsageLog | Only in CacheEntry — matches PRD D6 and ARCHITECTURE AD7 | **APPROVED** |
| **DB3** | Product name spelling | CostPiolet / CostPilot | CostPiolet (canonical brand name) | **APPROVED** |
| **DB4** | Embedding provider | Gemini / OpenAI / Ollama | Gemini Embeddings (768 dimensions, gemini-embedding-001) | **APPROVED** |

> Coding agent must NOT decide DB1–DB4 on its own. Use recommended values only if owner marks them as “use recommended”.

---

## 2. ER Diagram

### 2.1 Text Diagram

```
User (1) ──< RefreshToken (many)
  |
  ├─< ProviderKey (many)
  |
  ├─< ApiKey / CostPioletKey (many)
  |       |
  |       ├─< UsageLog (many)
  |       |
  |       └─< CacheEntry (many)
  |
  └─< UsageLog (many, via user_id for dashboard aggregates)
```

### 2.2 Relationships in One Line Each

- **User → RefreshToken:** One user has many refresh tokens (one per device / login). Deleting user deletes tokens.
- **User → ProviderKey:** One user has many provider keys (OpenAI, Gemini, Mistral). Deleting user deletes provider keys.
- **User → ApiKey:** One user has many CostPiolet keys (one per app / env). Deleting user deletes keys.
- **ApiKey → UsageLog:** One CostPiolet key has many usage logs (one per gateway request). Deleting key does NOT delete logs — logs are audit history.
- **ApiKey → CacheEntry:** One CostPiolet key has many cache entries. Deleting key does NOT auto-delete cache in MVP — cache is cleared explicitly or via `POST /keys/:id/cache/clear`. See Section 8.4.
- **User → UsageLog:** One user has many usage logs via `user_id` (denormalised for dashboard aggregates, see Section 3.7).

### 2.3 Mermaid ER Diagram

```mermaid
erDiagram
    User ||--o{ RefreshToken : has
    User ||--o{ ProviderKey : owns
    User ||--o{ ApiKey : owns
    User ||--o{ UsageLog : generates
    ApiKey ||--o{ UsageLog : logs
    ApiKey ||--o{ CacheEntry : caches

    User {
        uuid id PK
        string email UK
        string name
        string avatar_url
        string auth_provider
        string password_hash
    }
    RefreshToken {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
    }
    ProviderKey {
        uuid id PK
        uuid user_id FK
        string provider
        string key_encrypted
        int priority
        boolean is_active
    }
    ApiKey {
        uuid id PK
        uuid user_id FK
        string name
        string key_hash UK
        string key_prefix
        int daily_token_quota
        boolean cache_enabled
        float cache_threshold
        boolean is_active
    }
    UsageLog {
        uuid id PK
        uuid api_key_id FK
        uuid user_id FK
        string provider
        string model
        int prompt_tokens
        int completion_tokens
        int total_tokens
        decimal cost_usd
        int latency_ms
        boolean cached
        float cache_similarity
        string status
        string error_code
    }
    CacheEntry {
        uuid id PK
        uuid api_key_id FK
        string prompt_text
        vector prompt_embedding
        string answer_text
        string model
        int tokens_saved_estimate
    }
```

> Mermaid is documentation only. It is not application code. Prisma schema must match the tables in Section 3 exactly.

---

## 3. Tables and Columns

### 3.1 Conventions

- **IDs:** `uuid` v4, generated by DB (`gen_random_uuid()`). Never auto-increment ints — IDs appear in URLs and logs.
- **Timestamps:** `timestamptz` (UTC). `created_at` defaults to `now()`. `updated_at` updated by Prisma / trigger.
- **Naming:** Tables `snake_case` plural. Columns `snake_case`. Enums as `TEXT` + CHECK in MVP (see Section 5.2).
- **Soft delete:** No soft delete in MVP. Delete is hard delete except where Section 8.4 says history is kept. Revoke is `is_active = false`, not delete.
- **No `null` where a value is always known.** `null` is allowed only where listed as Nullable below.

---

### 3.2 Table: `users`

Stores account owners. MVP has Owner role only. No Member / Viewer tables in MVP.

| Column | Type | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | uuid | No | `gen_random_uuid()` | Primary key |
| `email` | citext | No | — | Login email. Case-insensitive. Unique. |
| `name` | varchar(100) | No | — | Display name |
| `avatar_url` | text | Yes | NULL | Google avatar URL. Nullable for email signup. |
| `auth_provider` | varchar(20) | No | — | `google` or `email`. See CHECK in Section 5. |
| `password_hash` | varchar(255) | Yes | NULL | bcrypt hash. NULL for Google-only users. Never returned in API. |
| `created_at` | timestamptz | No | `now()` | — |
| `updated_at` | timestamptz | No | `now()` | — |

**Primary Key:** `id`
**Unique:** `email`
**Indexes:** See Section 6.1.

**Notes:**
- `email` uses `citext` so `Harsh@Gmail.com` and `harsh@gmail.com` are the same user. Requires `citext` extension.
- No `role` column in MVP. All users are Owner. Adding roles later is a migration (see Section 10.3).

---

### 3.3 Table: `refresh_tokens`

One row per active login session / device. Used for JWT refresh + logout.

| Column | Type | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | uuid | No | `gen_random_uuid()` | Primary key |
| `user_id` | uuid | No | — | FK → `users.id` |
| `token_hash` | varchar(128) | No | — | SHA-256 hash of opaque refresh token. Unique. Never store raw token. |
| `expires_at` | timestamptz | No | — | 7 days from creation |
| `revoked_at` | timestamptz | Yes | NULL | Set on logout / rotation / password change. NULL = active. |
| `created_at` | timestamptz | No | `now()` | — |

**Primary Key:** `id`
**Foreign Key:** `user_id` → `users.id` ON DELETE CASCADE
**Unique:** `token_hash`
**Indexes:** See Section 6.2.

**Rules:**
- Refresh token rotation: On `POST /auth/refresh`, old row gets `revoked_at = now()`, new row is created. Old token must be rejected after rotation.
- Expired tokens are not deleted automatically in MVP. Cleanup is a Post-MVP job. Table stays small in MVP.

---

### 3.4 Table: `provider_keys`

User's own LLM provider API keys (OpenAI / Gemini / Mistral). Encrypted at rest.

| Column | Type | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | uuid | No | `gen_random_uuid()` | Primary key |
| `user_id` | uuid | No | — | FK → `users.id` |
| `provider` | varchar(20) | No | — | `openai`, `gemini`, or `mistral`. See CHECK in Section 5. |
| `key_encrypted` | text | No | — | AES-256-GCM encrypted provider key. Never returned in API. Never logged. |
| `priority` | smallint | No | 1 | 1 = try first. 1, 2, 3. Unique per user + provider? See Section 5.3. |
| `is_active` | boolean | No | `true` | False = disabled, not deleted. |
| `last_tested_at` | timestamptz | Yes | NULL | Last time Test button was used. |
| `last_test_status` | varchar(20) | Yes | NULL | `ok`, `failed`, or NULL if never tested. |
| `created_at` | timestamptz | No | `now()` | — |
| `updated_at` | timestamptz | No | `now()` | — |

**Primary Key:** `id`
**Foreign Key:** `user_id` → `users.id` ON DELETE CASCADE
**Unique:** `(user_id, provider)` — one key per provider per user in MVP. See Section 5.3.
**Indexes:** See Section 6.3.

**Notes:**
- No separate table for Ollama. Ollama is opt-in local fallback, configured via env (`OLLAMA_URL`), not per-user DB. See ARCHITECTURE Section 10.
- Deleting a provider key does NOT delete `usage_logs`. History is kept.

---

### 3.5 Table: `api_keys` — CostPiolet Keys

Keys the user puts in their own app. Gateway authenticates via these keys.

| Column | Type | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | uuid | No | `gen_random_uuid()` | Primary key. Internal ID, not the key itself. |
| `user_id` | uuid | No | — | FK → `users.id` |
| `name` | varchar(100) | No | — | User-given name, e.g. “My App — Prod”. |
| `key_hash` | varchar(128) | No | — | SHA-256 + pepper hash of full CostPiolet key. Unique. Never store raw key. |
| `key_prefix` | varchar(12) | No | — | First chars for display, e.g. `cp_...abcd`. Only prefix is shown after creation. |
| `daily_token_quota` | integer | No | 10000 | Max tokens per day. Resets midnight UTC. Enforced via Redis + `usage_logs`. |
| `cache_enabled` | boolean | No | `true` | Whether semantic cache is used for this key. |
| `cache_threshold` | real | No | 0.92 | Similarity threshold. Range 0.80–0.99. See CHECK in Section 5. |
| `is_active` | boolean | No | `true` | False = revoked. Revoked keys return 401 immediately. |
| `created_at` | timestamptz | No | `now()` | — |
| `last_used_at` | timestamptz | Yes | NULL | Updated on each successful gateway call. Nullable until first use. |
| `updated_at` | timestamptz | No | `now()` | — |

**Primary Key:** `id`
**Foreign Key:** `user_id` → `users.id` ON DELETE CASCADE
**Unique:** `key_hash`
**Indexes:** See Section 6.4.

**Rules:**
- Full key is shown only once at creation / regeneration. After that only `key_prefix` is shown.
- Revoke is `is_active = false`, not delete. Revoking does NOT delete `usage_logs` or `cache_entries`.
- Regenerate is a transaction: old `key_hash` replaced, old key stops working immediately, new full key returned once. See Section 8.2.

---

### 3.6 Table: `usage_logs`

One row per gateway request. This is the audit + billing + dashboard source of truth.

| Column | Type | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | uuid | No | `gen_random_uuid()` | Primary key |
| `api_key_id` | uuid | No | — | FK → `api_keys.id` |
| `user_id` | uuid | No | — | FK → `users.id`. Denormalised for dashboard aggregates (see 3.7). |
| `provider` | varchar(20) | No | — | Provider that actually answered: `openai`, `gemini`, `mistral`, `ollama`, or `cache` if cached. |
| `model` | varchar(100) | No | — | Model that answered, e.g. `gemini-2.0-flash`. |
| `prompt_tokens` | integer | No | 0 | Tokens in prompt. For cached, 0 or estimated — see Note. |
| `completion_tokens` | integer | No | 0 | Tokens in answer. |
| `total_tokens` | integer | No | 0 | `prompt_tokens + completion_tokens`. CHECK enforces this. |
| `cost_usd` | numeric(12, 6) | No | 0 | Cost in USD. For cached, 0. Calculated from pricing config at request time. |
| `latency_ms` | integer | No | 0 | End-to-end latency in ms. |
| `cached` | boolean | No | `false` | True if answer came from cache, no LLM call. |
| `cache_similarity` | real | Yes | NULL | Similarity score if cached. NULL if not cached. |
| `status` | varchar(20) | No | — | `success` or `failed`. See CHECK in Section 5. |
| `error_code` | varchar(50) | Yes | NULL | PRD error code if failed, e.g. `ALL_PROVIDERS_FAILED`. NULL if success. |
| `created_at` | timestamptz | No | `now()` | — |

**Primary Key:** `id`
**Foreign Keys:**
- `api_key_id` → `api_keys.id` ON DELETE RESTRICT (see Section 8.4 — keys are not hard-deleted while logs exist)
- `user_id` → `users.id` ON DELETE CASCADE

**Indexes:** See Section 6.5.

**Notes:**
- **No prompt text in this table.** This is intentional (DB2). Prompt text lives only in `cache_entries`. See Section 9.
- **Exactly-once rule:** One row per client request, even if fallback occurred. Fallback attempts are not separate rows.
- **Cached rows:** `provider = 'cache'`, `cost_usd = 0`, `cached = true`. `prompt_tokens` / `completion_tokens` are the cached answer's stored token counts, not a new LLM call.
- **Cost:** `cost_usd` is computed at request time from pricing config and stored. It is never recalculated on pricing change.

---

### 3.7 Table: `cache_entries`

Semantic cache. One row per cached prompt + answer, scoped to one CostPiolet key.

| Column | Type | Nullable | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | uuid | No | `gen_random_uuid()` | Primary key |
| `api_key_id` | uuid | No | — | FK → `api_keys.id`. Cache is per-key. Never shared across keys. |
| `prompt_text` | text | No | — | Full user prompt text. Only place prompt text is stored. |
| `prompt_embedding` | vector(768) | No | — | Embedding vector. Dimension depends on embedding provider. See Note below. |
| `answer_text` | text | No | — | Cached LLM answer. |
| `model` | varchar(100) | No | — | Model that produced the answer. |
| `tokens_saved_estimate` | integer | No | 0 | Tokens that would have been spent if this had hit LLM. Used for “cost saved”. |
| `created_at` | timestamptz | No | `now()` | — |

**Primary Key:** `id`
**Foreign Key:** `api_key_id` → `api_keys.id` ON DELETE RESTRICT (see Section 8.4)
**Indexes:** See Section 6.6.

**Notes:**
- **Vector dimension:** `vector(768)` is for Gemini Embeddings (768-dim). If embedding provider changes, dimension changes and table needs migration. This is why DB4 must be approved before coding. Do not use `vector` without a dimension — pgvector requires it.
- **Cache scope is a security boundary.** Every cache lookup must filter by `api_key_id`. Key A must never get Key B's cache. This is tested in ARCHITECTURE Section 15.
- **Cache write is best-effort.** If write fails, log warning, do NOT fail client response.

### 3.8 What Is Deliberately NOT a Table

| Not a Table | Why | Where It Lives Instead |
| :--- | :--- | :--- |
| `organisations` / `workspaces` | MVP is single-workspace, Owner only (PRD A5). | Post-MVP. Do not add now. |
| `roles` / `memberships` | MVP has Owner only. | Post-MVP. |
| `pricing` | Pricing is config, not user data. Changes are deploys, not user edits. | Config file `pricing.ts` in git. |
| `provider_health` | Health is derived from recent `usage_logs` + `provider_keys.last_test_status`. Storing it separately duplicates data. | Computed on read for dashboard. |
| `billing_invoices` / `payments` | No real payments in MVP (PRD D5). | Out-of-scope. |
| `prompt_history` | Would duplicate `cache_entries.prompt_text` + violate DB2. | `cache_entries` only. |
| `audit_logs` (separate) | `usage_logs` + `refresh_tokens` already cover audit needs for MVP. | Post-MVP if compliance requires it. |
| `notifications` / `alerts` | No alerts in MVP. | Post-MVP. |

> If coding agent wants to add any of these tables, it must flag it and get approval. Do not add silently.

---

## 4. Ownership and Authorization — How the Schema Enforces It

### 4.1 Ownership Rules (Application-Enforced)

Postgres Row-Level Security is **NOT enabled in MVP** (see Section 5.4). Authorization is enforced in application code via a single rule:

> **Every query must filter by `user_id = <authenticated user>` or `api_key_id` belonging to that user. No exceptions.**

| Table | Ownership Filter | Gateway Filter |
| :--- | :--- | :--- |
| `users` | `id = auth.user_id` | Not accessible via gateway |
| `refresh_tokens` | `user_id = auth.user_id` | Not accessible via gateway |
| `provider_keys` | `user_id = auth.user_id` | Not accessible via gateway |
| `api_keys` | `user_id = auth.user_id` | Gateway: `key_hash = hash(presented key)` + `is_active = true` |
| `usage_logs` | `user_id = auth.user_id` (dashboard) / `api_key_id = auth.api_key_id` (gateway) | Gateway can only write its own `api_key_id` |
| `cache_entries` | `api_key_id` must belong to `auth.user_id` (dashboard clear) / `api_key_id = auth.api_key_id` (gateway) | Gateway: `api_key_id = auth.api_key_id` only |

### 4.2 Cross-User Leakage Tests (Must Pass)

- [ ] User A `GET /api/v1/keys` returns only User A's keys. User B's keys never appear.
- [ ] User A `GET /api/v1/usage` returns only User A's logs.
- [ ] User A cannot `GET /api/v1/keys/<User B's key id>` — must return 404 (not 403, to avoid leaking existence).
- [ ] Gateway with Key A never returns cache from Key B, even if prompt is identical.
- [ ] Gateway with revoked Key A returns 401, does not leak whether key ever existed.

### 4.3 Why 404, Not 403, for Other Users' Resources

Returning 403 confirms the resource exists. Returning 404 for resources the user does not own prevents enumeration. All dashboard `GET /:id` endpoints must return 404 if `user_id` does not match, even if the ID exists.

---

## 5. Constraints and Validation

### 5.1 Primary / Foreign Keys — Summary

| Table | PK | FKs |
| :--- | :--- | :--- |
| `users` | `id` | — |
| `refresh_tokens` | `id` | `user_id` → `users.id` CASCADE |
| `provider_keys` | `id` | `user_id` → `users.id` CASCADE |
| `api_keys` | `id` | `user_id` → `users.id` CASCADE |
| `usage_logs` | `id` | `api_key_id` → `api_keys.id` RESTRICT, `user_id` → `users.id` CASCADE |
| `cache_entries` | `id` | `api_key_id` → `api_keys.id` RESTRICT |

### 5.2 CHECK Constraints (Enforced in DB)

| Table | Constraint | Rule |
| :--- | :--- | :--- |
| `users` | `auth_provider` | Must be `google` or `email` |
| `users` | `password_hash` | If `auth_provider = 'email'`, `password_hash` must NOT be NULL. If `google`, it may be NULL. Enforce in app + CHECK. |
| `provider_keys` | `provider` | Must be `openai`, `gemini`, or `mistral` |
| `provider_keys` | `priority` | Must be between 1 and 3 |
| `api_keys` | `daily_token_quota` | Must be > 0 |
| `api_keys` | `cache_threshold` | Must be between 0.80 and 0.99 |
| `usage_logs` | `total_tokens` | Must equal `prompt_tokens + completion_tokens` |
| `usage_logs` | `prompt_tokens`, `completion_tokens`, `total_tokens` | Must be >= 0 |
| `usage_logs` | `cost_usd` | Must be >= 0 |
| `usage_logs` | `latency_ms` | Must be >= 0 |
| `usage_logs` | `status` | Must be `success` or `failed` |
| `usage_logs` | `error_code` | If `status = 'success'`, `error_code` must be NULL. If `failed`, `error_code` must NOT be NULL. |
| `usage_logs` | `cache_similarity` | If `cached = false`, must be NULL. If `cached = true`, must be between 0 and 1. |
| `cache_entries` | `tokens_saved_estimate` | Must be >= 0 |

### 5.3 UNIQUE Constraints

| Table | Unique | Why |
| :--- | :--- | :--- |
| `users` | `email` | One account per email |
| `refresh_tokens` | `token_hash` | One row per token |
| `provider_keys` | `(user_id, provider)` | One key per provider per user in MVP. If user needs two Gemini keys, that is Post-MVP. |
| `api_keys` | `key_hash` | One row per CostPiolet key |

> `provider_keys (user_id, provider)` is a product decision, not just a DB decision. If owner wants two keys per provider in MVP, this constraint must change before coding. Flag it.

### 5.4 Row-Level Security (RLS) — Where Applicable

**MVP Decision: RLS is NOT enabled.**

| Option | Decision |
| :--- | :--- |
| RLS ON for all tables | No — adds complexity, Prisma + RLS needs per-request role switching, easy to misconfigure in MVP |
| RLS ON for `cache_entries` only | No — same reason |
| App-level filtering only | Yes — MVP. Single rule in Section 4.1, enforced in repository layer, tested by cross-user tests |

**Future:** If CostPiolet adds multi-tenant orgs (Post-MVP), enable RLS then with `org_id` on every table and a `SET LOCAL` policy. Do not retrofit RLS in MVP.

**What still protects data in MVP:**
- Application-level `user_id` / `api_key_id` filter on every query.
- Least-privilege DB user for API (see Section 9.3).
- Cross-user tests in Section 4.2.

### 5.5 Validation — DB vs App

| Validation | Where | Example |
| :--- | :--- | :--- |
| Type, shape, required fields | App (Zod) | `model` must be string, `messages` must be non-empty array |
| Business rules | App | Quota check, cache threshold range, prompt length <= 8000 chars |
| Integrity, uniqueness, FK | DB (CHECK / UNIQUE / FK) | `email` unique, `total_tokens = prompt + completion`, FKs |
| Never rely on DB alone for | — | User input validation. Zod must run before DB. DB constraints are the last line, not the first. |

---

## 6. Indexes — Based on Real Queries

Indexes are chosen from actual PRD queries, not guessed. Each index below maps to a query in Section 6.7.

### 6.1 `users`

| Index | Columns | Query It Serves |
| :--- | :--- | :--- |
| PK | `id` | `WHERE id = ?` — profile, auth |
| UNIQUE | `email` | `WHERE email = ?` — login / signup |

### 6.2 `refresh_tokens`

| Index | Columns | Query It Serves |
| :--- | :--- | :--- |
| PK | `id` | — |
| UNIQUE | `token_hash` | `WHERE token_hash = ?` — refresh / logout |
| Index | `(user_id, revoked_at)` | `WHERE user_id = ? AND revoked_at IS NULL` — list active sessions, revoke all on password change |

### 6.3 `provider_keys`

| Index | Columns | Query It Serves |
| :--- | :--- | :--- |
| PK | `id` | `WHERE id = ?` — test / delete / update |
| UNIQUE | `(user_id, provider)` | `WHERE user_id = ? AND provider = ?` — gateway provider lookup |
| Index | `(user_id, priority)` | `WHERE user_id = ? ORDER BY priority` — gateway fallback order |

### 6.4 `api_keys`

| Index | Columns | Query It Serves |
| :--- | :--- | :--- |
| PK | `id` | `WHERE id = ?` — key CRUD |
| UNIQUE | `key_hash` | `WHERE key_hash = ?` — every gateway request. Hottest lookup. Must be indexed. |
| Index | `(user_id, is_active)` | `WHERE user_id = ? AND is_active = true` — Keys page, dashboard |
| Index | `(user_id, created_at DESC)` | Keys page ordering |

### 6.5 `usage_logs` — Most Indexed Table

| Index | Columns | Query It Serves |
| :--- | :--- | :--- |
| PK | `id` | — |
| Index | `(user_id, created_at DESC)` | Dashboard: `WHERE user_id = ? AND created_at >= ? ORDER BY created_at DESC` — KPIs + chart + recent list |
| Index | `(api_key_id, created_at DESC)` | Usage page filtered by key: `WHERE api_key_id = ? ORDER BY created_at DESC` |
| Index | `(user_id, provider, created_at DESC)` | Usage filtered by provider + dashboard provider health |
| Index | `(user_id, cached, created_at DESC)` | Cache hit-rate: `WHERE user_id = ? AND cached = true AND created_at >= ?` |
| Partial index | `(user_id, created_at DESC) WHERE status = 'success'` | Spend aggregates: `WHERE user_id = ? AND status = 'success'` — excludes failed rows from spend |

**Notes:**
- No index on `cost_usd` alone. Spend is always filtered by `user_id` + `created_at` first.
- No index on `error_code` alone. Failed-row queries are rare and filtered by `user_id` + `created_at` first.
- Partitioning: Not in MVP. `usage_logs` will be small for demo (hundreds / thousands of rows). Partition by month only if table exceeds 10M rows — Post-MVP.

### 6.6 `cache_entries`

| Index | Columns | Query It Serves |
| :--- | :--- | :--- |
| PK | `id` | — |
| HNSW index | `prompt_embedding` with `vector_cosine_ops` | Semantic search: `ORDER BY prompt_embedding <=> $1 LIMIT 1` — must use index, not full scan. See Section 6.7. |
| Index | `(api_key_id, created_at DESC)` | Cache clear + cache list: `WHERE api_key_id = ?` |

**HNSW Parameters (MVP):**
- `m = 16`, `ef_construction = 64`. Defaults are fine for MVP scale. Do not tune without measurement.
- HNSW index is built after seed data, not on empty table. See Section 10.2.

### 6.7 Real Queries That Drive the Indexes

**Q1 — Gateway auth (hottest):**
`SELECT * FROM api_keys WHERE key_hash = $1 AND is_active = true;`
→ Needs UNIQUE index on `key_hash`.

**Q2 — Cache lookup:**
`SELECT * FROM cache_entries WHERE api_key_id = $1 ORDER BY prompt_embedding <=> $2 LIMIT 1;`
→ Needs HNSW on `prompt_embedding` + filter on `api_key_id`.

**Q3 — Dashboard KPIs (7d / 30d):**
`SELECT COUNT(*), SUM(total_tokens), SUM(cost_usd), AVG(latency_ms) FROM usage_logs WHERE user_id = $1 AND created_at >= $2 AND status = 'success';`
→ Needs `(user_id, created_at DESC)` + partial index for `status = 'success'`.

**Q4 — Cache hit-rate:**
`SELECT COUNT(*) FILTER (WHERE cached = true) * 1.0 / COUNT(*) FROM usage_logs WHERE user_id = $1 AND created_at >= $2;`
→ Needs `(user_id, cached, created_at DESC)`.

**Q5 — Recent requests:**
`SELECT * FROM usage_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10;`
→ Needs `(user_id, created_at DESC)`.

---

## 7. Extensions Required

| Extension | Why | Required? |
| :--- | :--- | :--- |
| `pgcrypto` | `gen_random_uuid()` for IDs | Yes |
| `citext` | Case-insensitive `users.email` | Yes |
| `vector` (pgvector) | `cache_entries.prompt_embedding` + HNSW index | Yes |

> All three must be enabled in Docker Postgres image and in production DB before migrations run. Migration must fail fast if `vector` is missing.

---

## 8. Lifecycle and Deletion Rules

### 8.1 What Happens on Delete

| Delete Action | Effect |
| :--- | :--- |
| **Delete User** | CASCADE: `refresh_tokens`, `provider_keys`, `api_keys` deleted. CASCADE: `usage_logs` deleted via `user_id`. `cache_entries` deleted via `api_keys` cascade (through `api_key_id` RESTRICT → see 8.4). No orphan rows. |
| **Delete Provider Key** | Row deleted. `usage_logs` kept. Dashboard still shows history with provider name. |
| **Revoke ApiKey** | `is_active = false`. No delete. `usage_logs` + `cache_entries` kept. Key stops working immediately. |
| **Delete ApiKey (hard)** | **Not allowed in MVP.** API has no hard-delete endpoint for ApiKeys. Revoke only. This protects audit history. |
| **Clear Cache** | `DELETE FROM cache_entries WHERE api_key_id = ?`. Only that key's cache is cleared. No other key affected. |

### 8.2 Regenerate ApiKey

Regenerate is a transaction:
1. Generate new raw key, hash it.
2. In one transaction: update `api_keys` row with new `key_hash` + new `key_prefix` + `updated_at`.
3. Return new full key once to user.
4. Old key stops working immediately after commit.

> Never create a second `api_keys` row for regenerate. Update the same row. Otherwise `usage_logs` history splits across two key IDs.

### 8.3 Refresh Token Cleanup

- No auto-delete in MVP. Expired tokens stay until user logs out or password changes.
- On password change: `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = ? AND revoked_at IS NULL` — all sessions revoked.
- Post-MVP: Add a daily job to delete `expires_at < now() - 30 days` rows.

### 8.4 Why `RESTRICT` on `usage_logs.api_key_id` and `cache_entries.api_key_id`

- `ON DELETE RESTRICT` prevents accidental hard-delete of an `api_keys` row that still has logs / cache.
- If a delete is attempted, DB rejects it. Application must revoke, not delete.
- User deletion is the exception: it cascades via `user_id` on `usage_logs`, so `api_keys` can then be deleted. Order matters — migrations / seed must handle this.

---

## 9. Sensitive-Data Handling

### 9.1 What Is Sensitive

| Data | Sensitivity | Handling |
| :--- | :--- | :--- |
| `provider_keys.key_encrypted` | **Critical** — gives access to user's LLM billing | AES-256-GCM encrypted at rest. Decrypted only in-memory per request. Never returned in API. Never logged. |
| `api_keys.key_hash` | **Critical** — hash of gateway key | SHA-256 + pepper. Raw key never stored. Only prefix shown. |
| `refresh_tokens.token_hash` | **High** — gives session | SHA-256 hashed. Raw token never stored. |
| `users.password_hash` | **High** | bcrypt, cost 12. Never returned in API. |
| `cache_entries.prompt_text` / `answer_text` | **High** — user prompt content | Stored only in `cache_entries`. Never in `usage_logs`, never in logs. See DB2. |
| `users.email`, `users.name` | **Medium** | Normal PII. Not logged unnecessarily. |
| `usage_logs` (tokens, cost, latency) | **Medium** | No prompt text. Safe to aggregate for dashboard. |

### 9.2 Encryption Details

- **Provider keys:** AES-256-GCM, key from `ENCRYPTION_KEY` env (32 bytes). Each value gets a fresh random IV, stored alongside ciphertext. Format is opaque to DB — DB sees only `text`.
- **Key rotation:** Not in MVP. If `ENCRYPTION_KEY` changes, existing provider keys become unreadable. This is a known MVP limitation. Document it. Post-MVP: Add `encryption_version` column + re-encryption job.
- **Hashing:** `key_hash` = `SHA-256(pepper + raw_key)`. Pepper from `KEY_HASH_PEPPER` env. Never use unsalted hash.
- **No plaintext secrets in DB.** If a column name contains `key` or `token` and the value is readable, the design is wrong.

### 9.3 DB Access Control

| DB User | Permissions | Used By |
| :--- | :--- | :--- |
| `costpiolet_app` | SELECT, INSERT, UPDATE, DELETE on app tables. No DDL. No superuser. | API (Prisma) |
| `costpiolet_migrate` | DDL + DML. Used only for migrations. | Migration job (Prisma Migrate) |
| `costpiolet_readonly` (Post-MVP) | SELECT only. | Manual debugging, future analytics |

> API must never connect as superuser or as `postgres` user. Connection string in `DATABASE_URL` uses `costpiolet_app`.

### 9.4 Logging Rules

- Never log: provider keys, CostPiolet keys, refresh tokens, passwords, full prompt text, embeddings.
- Log only: `request_id`, `user_id`, `api_key_id`, `provider`, `model`, `latency_ms`, `status`, `error_code`.
- `prompt_text` appears only in `cache_entries` table, never in application logs.

---

## 10. Migration and Seed Strategy

### 10.1 Migration Rules (Prisma Migrate)

- All schema changes via Prisma migrations. No manual `ALTER TABLE` in production.
- Migration must be backward-compatible: Add column nullable first → backfill → add constraint in a later deploy if needed. Never drop a column + add a column in one deploy.
- Migration file names are descriptive: `2026-11-04_add_cache_entries`, not `migration_001`.
- Before running migration in production: Backup (see Section 11), run migration on staging / local copy, verify `/health`.
- **HNSW index:** Create after seed data, not on empty table. Prisma migration creates the table; HNSW index is created in a separate migration after first seed, or via `CREATE INDEX CONCURRENTLY` outside the transaction if table is large. For MVP (small table), normal `CREATE INDEX` is fine.

### 10.2 Seed Strategy

Seed is idempotent — running it twice must not duplicate rows. Use `upsert` on unique keys.

**Seed creates:**

| Seed Data | Values |
| :--- | :--- |
| Test user | `demo@costpiolet.local`, name `Demo User`, auth_provider `email`, password_hash = bcrypt of `demo1234` (dev only, never in prod) |
| Provider key | One `gemini` key, encrypted, priority 1, is_active true — value from env `SEED_GEMINI_KEY` if present, else placeholder that fails Test gracefully |
| ApiKey | One key named `Demo App`, quota 10000, cache_enabled true, threshold 0.92 — raw key printed once to console in dev only |
| Pricing | Not seeded in DB. Pricing is config file. No DB seed needed. |
| Cache entries | None in seed. Cache is built from real requests. |
| Usage logs | None in seed. Logs are built from real requests. |

**Seed commands:**
- Dev: `npm run seed` in `apps/api` — creates demo user + key, prints demo CostPiolet key once.
- Prod: No seed. Prod starts empty. Demo user is dev-only.

### 10.3 Future Migration — Example (Post-MVP)

If Member / Viewer roles are added later:
1. Add `organisations` table.
2. Add `organisation_id` (nullable) to `users`, `api_keys`, `usage_logs`, `cache_entries`.
3. Backfill `organisation_id` from `user_id` (one org per user).
4. Add NOT NULL constraint in a later deploy.
5. Enable RLS with `organisation_id` policy.

> Do not build this now. This is an example of how the schema stays migratable.

---

## 11. Backup / Recovery Considerations

### 11.1 What Must Be Backed Up

| Data | Backup? | Why |
| :--- | :--- | :--- |
| Postgres (all tables) | **Yes — daily** | Users, keys, usage, cache. Loss = product loss. |
| Redis | **No** | Counters rebuild from `usage_logs`. No backup needed. |
| Pricing config | **Yes — in git** | Versioned. No separate backup. |
| `.env` / secrets | **No — never in backup as plaintext** | Secrets live in env / secret manager, not in DB backup. DB backup contains encrypted provider keys, which are useless without `ENCRYPTION_KEY`. Keep `ENCRYPTION_KEY` in secret manager, not in backup. |

### 11.2 Backup Strategy (MVP)

- **Local dev:** No automated backup. `pg_dump` manually before risky migrations.
- **Production (Week 3, single EC2):** Daily `pg_dump` to S3, retention 7 days. Or RDS automated backups if RDS is used — choose one, document it.
- **Before every migration in prod:** Manual `pg_dump` + verify dump is non-empty.
- **Encryption key:** `ENCRYPTION_KEY` must be backed up separately in secret manager (AWS Secrets Manager / env store). If this key is lost, all provider keys in DB become unreadable — backup is useless without it.

### 11.3 Recovery

| Scenario | Recovery |
| :--- | :--- |
| Postgres crash, disk intact | Restart Postgres, verify `/health`, check `usage_logs` count matches last known. |
| Postgres data loss, backup exists | Restore latest `pg_dump` to new Postgres, run Prisma migrations to latest, verify `/health`, verify one gateway request succeeds. |
| `ENCRYPTION_KEY` lost | **Cannot recover provider keys.** Users must re-add provider keys. This is why the key is in secret manager, not just in `.env` on EC2. |
| Redis loss | No recovery needed. Counters rebuild. Gateway continues, quota may be slightly under-counted for that day — acceptable for MVP. Log warning. |
| Accidental user delete | Restore from backup. No soft-delete in MVP, so backup is the only recovery. Confirm delete with typed confirmation in UI (DESIGN.md Settings). |

### 11.4 Recovery Test (Must Do Once Before Demo)

- [ ] Take a `pg_dump` backup.
- [ ] Restore it to a fresh Postgres.
- [ ] Run app against restored DB.
- [ ] Verify login works, gateway request succeeds, dashboard shows history.
- [ ] If any step fails, fix backup process before demo.

---

## 12. Open Questions for Owner

| ID | Question | Recommended | Status |
| :--- | :--- | :--- | :--- |
| **DQ1** | Confirm DB: Postgres + pgvector, not MongoDB? (DB1) | Postgres | **NEEDS APPROVAL** |
| **DQ2** | Confirm full prompt text only in `cache_entries`, not in `usage_logs`? (DB2) | Yes | **NEEDS APPROVAL** |
| **DQ3** | Confirm name spelling: CostPiolet or CostPilot? (DB3) | CostPilot | **NEEDS APPROVAL** |
| **DQ4** | Confirm embedding provider: Gemini (768-dim vector)? Dimension changes if provider changes. (DB4) | Gemini | **NEEDS APPROVAL** |
| **DQ5** | Confirm one provider key per provider per user in MVP? `(user_id, provider)` UNIQUE. | Yes | **NEEDS APPROVAL** |
| **DQ6** | Confirm no hard-delete for ApiKeys in MVP? Revoke only. | Yes | **NEEDS APPROVAL** |

> Coding agent must not start coding until DQ1–DQ6 are answered or marked as “use recommended”.

---

*End of DATABASE.md — CostPiolet v1.0*

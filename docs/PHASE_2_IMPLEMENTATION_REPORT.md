# CostPiolet — Phase 2: Database Foundation & Prisma Implementation Report

**Status:** Completed & Verified  
**Date:** 2026-11-04  
**Author:** CostPiolet Engineering Architecture  
**Architecture:** Modular Monolith  
**Database:** PostgreSQL 16.15 with `citext`, `pgcrypto`, `vector` (0.8.7)  
**ORM:** Prisma 5.22.0  

---

## 1. Executive Summary

Phase 2 of CostPiolet has been implemented, validated, and reconciled with all project documentation. The complete database layer is live, featuring:
- Exactly 6 core application tables matching the approved architectural specification.
- Native PostgreSQL extensions (`citext`, `pgcrypto`, and `vector` 0.8.7).
- Strict data-integrity constraints: all 13 documented SQL `CHECK` constraints, unique constraints, and foreign key rules (`ON DELETE RESTRICT` on usage and cache logs, `ON DELETE CASCADE` on user credentials).
- Production-grade security utilities: AES-256-GCM encryption for provider API keys with authentication tag verification, SHA-256 with secret pepper (`KEY_HASH_PEPPER`) for CostPiolet API keys (`cp_...`), and SHA-256 hashing for refresh tokens.
- Privacy compliance: Zero prompt or request body text stored in `usage_logs`. Prompt text is stored strictly within `cache_entries.prompt_text` alongside 768-dimensional vector embeddings (`gemini-embedding-001`).
- Fully idempotent database seed script (`prisma/seed.ts`) creating a dev user (`demo@costpiolet.local`), encrypted Gemini provider key, and CostPiolet API key (`cp_devdemo12...`).
- Comprehensive automated test suite: **30 tests passing across 3 test files, 0 failed, 0 skipped**. Full TypeScript typecheck passing across all workspaces.

---

## 2. PostgreSQL Extensions & Database Engine

The database foundation runs PostgreSQL 16 on Docker container `costpiolet_postgres` (`pgvector/pgvector:pg16`):
```text
PostgreSQL 16.15 (Debian 16.15-1.pgdg12+2) on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14+deb12u1) 12.2.0, 64-bit
```

Active Extensions verified in `pg_extension`:
| Extension | Version | Schema | Description / Purpose |
|---|---|---|---|
| `citext` | 1.6 | public | Case-insensitive character string type for `users.email` (prevents duplicate registrations like `User@CostPiolet.local` vs `user@costpiolet.local`) |
| `pgcrypto` | 1.3 | public | Cryptographic functions including `gen_random_uuid()` for database-generated UUIDv4 primary keys |
| `vector` | 0.8.7 | public | Vector data type supporting cosine similarity (`<=>`) and vector indexing |
| `plpgsql` | 1.0 | pg_catalog | Standard PostgreSQL procedural language |

---

## 3. Core Database Tables (Exactly 6)

The database schema strictly adheres to the approved modular monolith architecture. Exactly six application tables are created:

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "owns"
    users ||--o{ provider_keys : "owns"
    users ||--o{ api_keys : "owns"
    users ||--o{ usage_logs : "owns"
    api_keys ||--o{ usage_logs : "tracks"
    api_keys ||--o{ cache_entries : "owns"

    users {
        uuid id PK
        citext email UK
        varchar name
        text avatar_url
        varchar auth_provider
        varchar password_hash
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    provider_keys {
        uuid id PK
        uuid user_id FK
        varchar provider
        text key_encrypted
        smallint priority
        boolean is_active
        timestamptz last_used_at
        timestamptz created_at
        timestamptz updated_at
    }

    api_keys {
        uuid id PK
        uuid user_id FK
        varchar name
        varchar key_hash UK
        varchar key_prefix
        integer daily_token_quota
        boolean cache_enabled
        double_precision cache_threshold
        boolean is_active
        timestamptz last_used_at
        timestamptz created_at
        timestamptz updated_at
    }

    usage_logs {
        uuid id PK
        uuid api_key_id FK
        uuid user_id FK
        varchar provider
        varchar model
        integer prompt_tokens
        integer completion_tokens
        integer total_tokens
        decimal cost_usd
        integer latency_ms
        boolean cached
        real cache_similarity
        varchar status
        varchar error_code
        timestamptz created_at
    }

    cache_entries {
        uuid id PK
        uuid api_key_id FK
        text prompt_text
        vector prompt_embedding
        text answer_text
        varchar model
        integer tokens_saved_estimate
        timestamptz created_at
    }
```

### Table Details & Foreign Key Constraints:
1. **`users`**:
   - `id`: UUID (PK, `gen_random_uuid()`)
   - `email`: `citext` (UNIQUE)
   - `auth_provider`: 'google' or 'email'
2. **`refresh_tokens`**:
   - `user_id`: UUID (FK -> `users.id` ON DELETE CASCADE)
   - `token_hash`: VARCHAR(128) (UNIQUE, SHA-256)
3. **`provider_keys`**:
   - `user_id`: UUID (FK -> `users.id` ON DELETE CASCADE)
   - `provider`: Supported providers ('openai', 'gemini', 'mistral', etc.)
   - Unique constraint: `[user_id, provider]` (One key per provider per user)
4. **`api_keys`**:
   - `user_id`: UUID (FK -> `users.id` ON DELETE CASCADE)
   - `key_hash`: VARCHAR(128) (UNIQUE, SHA-256 + pepper)
   - `key_prefix`: VARCHAR(16) (First 12 characters: `cp_...`)
5. **`usage_logs`**:
   - `api_key_id`: UUID (FK -> `api_keys.id` ON DELETE RESTRICT)
   - `user_id`: UUID (FK -> `users.id` ON DELETE RESTRICT)
   - **Privacy Rule:** Contains NO prompt text or request body. Only token counts, cost, latency, cache hit/miss metadata, and status.
6. **`cache_entries`**:
   - `api_key_id`: UUID (FK -> `api_keys.id` ON DELETE RESTRICT)
   - `prompt_embedding`: `vector(768)` (Gemini 768-dim embeddings)
   - Indexing: HNSW index deferred to post-seed per `DATABASE.md §10.1`.

---

## 4. PostgreSQL Constraints Verification

All 13 documented constraints are enforced at the database level and verified via unit/integration tests:

| Constraint Name | Table | Rule Enforced | Test Status |
|---|---|---|---|
| `users_auth_provider_check` | `users` | `auth_provider IN ('google', 'email')` | Verified |
| `users_password_hash_check` | `users` | `(auth_provider = 'email' AND password_hash IS NOT NULL) OR (auth_provider = 'google')` | Verified |
| `provider_keys_priority_check` | `provider_keys` | `priority >= 1 AND priority <= 3` | Verified |
| `provider_keys_provider_check` | `provider_keys` | Supported provider enum string | Verified |
| `provider_keys_user_id_provider_key` | `provider_keys` | `UNIQUE(user_id, provider)` | Verified |
| `api_keys_daily_token_quota_check` | `api_keys` | `daily_token_quota > 0` | Verified |
| `api_keys_cache_threshold_check` | `api_keys` | `cache_threshold >= 0.80 AND cache_threshold <= 0.99` | Verified |
| `usage_logs_total_tokens_check` | `usage_logs` | `total_tokens = prompt_tokens + completion_tokens` | Verified |
| `usage_logs_token_counts_check` | `usage_logs` | `prompt_tokens >= 0 AND completion_tokens >= 0 AND total_tokens >= 0` | Verified |
| `usage_logs_cost_usd_check` | `usage_logs` | `cost_usd >= 0` | Verified |
| `usage_logs_latency_ms_check` | `usage_logs` | `latency_ms >= 0` | Verified |
| `usage_logs_status_check` | `usage_logs` | `status IN ('success', 'failed')` | Verified |
| `usage_logs_error_code_check` | `usage_logs` | `(status = 'success' AND error_code IS NULL) OR (status = 'failed' AND error_code IS NOT NULL)` | Verified |
| `usage_logs_cache_similarity_check` | `usage_logs` | `(cached = false AND cache_similarity IS NULL) OR (cached = true AND cache_similarity IS NOT NULL AND cache_similarity >= 0 AND cache_similarity <= 1)` | Verified |
| `cache_entries_tokens_saved_estimate_check` | `cache_entries` | `tokens_saved_estimate >= 0` | Verified |

---

## 5. Cryptography & Security Layer

- **Provider Key Encryption (`apps/api/src/lib/encryption.ts`):**
  - Algorithm: AES-256-GCM.
  - Key: 32 bytes derived from `ENCRYPTION_KEY` (supports both 64-char hex strings and 32-char ASCII strings).
  - Initialization Vector: 12-byte random cryptographic IV per encryption operation.
  - Serialization: `iv:authTag:ciphertext` in hex format.
  - Authentication Tag: 16-byte GCM authentication tag verified on every decryption. Throws on ciphertext tampering.
- **CostPiolet API Key Hashing (`apps/api/src/lib/hashing.ts`):**
  - Raw Key format: `cp_...`
  - Hashing: `crypto.createHash('sha256').update(rawKey + pepper).digest('hex')`
  - Prefix extraction: First 12 characters stored in `api_keys.key_prefix` for client lookup. Raw key is never stored.
- **Refresh Token Hashing (`apps/api/src/lib/hashing.ts`):**
  - Hashing: `crypto.createHash('sha256').update(refreshToken).digest('hex')`
- **Model Pricing & Cost Calculation (`apps/api/src/config/pricing.ts`):**
  - Precision calculations for Gemini (2.0-flash, 1.5-flash, 1.5-pro), OpenAI (gpt-4o-mini, gpt-4o), and Mistral models.

---

## 6. Seed Script Execution & Idempotency

The database seed script (`apps/api/prisma/seed.ts`) safely seeds the development environment and prevents accidental execution in production (`NODE_ENV === 'production'` aborts with error code 1).

### Seed Results:
- Demo User: `demo@costpiolet.local`
- Demo Provider Key: `gemini` (priority 1, encrypted with AES-256-GCM)
- Demo CostPiolet API Key: `Demo App` (`cp_devdemo12...`, daily token quota 10,000, cache threshold 0.92)
- Idempotency: Verified by sequential multiple runs. Uses upsert logic to ensure no duplicate records are created.

---

## 7. Automated Testing Results

All 30 automated tests passed across all test suites:

```text
 ✓ tests/env.test.ts (2 tests)
 ✓ tests/database.test.ts (24 tests)
   - Cryptographic and Hashing Utilities (AES-256-GCM, tampering detection, SHA-256+pepper)
   - Pricing Configuration & Cost Calculations (Gemini, OpenAI, fallback models)
   - Database Connection & PostgreSQL Extensions (citext, pgcrypto, vector)
   - User Model & citext Case-Insensitive Email (duplicate detection, password rules)
   - Provider Keys Constraints & Security (one key per provider per user, priority 1-3)
   - API Keys & Constraints (unique hash, cache threshold 0.80-0.99, daily quota > 0)
   - Usage Logs & Privacy Preservation (token equality, status rules, cache similarity, zero prompt text)
   - Cache Entries & 768-dim Vector Support (vector data type, prompt embedding)
   - Foreign Keys & Deletion Behavior (ON DELETE RESTRICT on usage_logs)
   - Database Seed Verification & Idempotency
 ✓ tests/health.test.ts (4 tests)
   - GET /health returns 200 with ok status and db/redis indicators
   - GET /v1/health returns 200
   - GET /health degraded status handling (HTTP 200 with status: degraded per API.md:507)
   - Standard ApiError envelope formatting

Test Files: 3 passed (3)
Tests:      30 passed (30)
Typecheck:  Clean (0 errors across @costpiolet/api, @costpiolet/web, @costpiolet/shared)
```

---

## 8. Documentation Synchronization & Conflict Register

1. **`docs/` tracking in Git:** Removed line 43 from `.gitignore`. All architecture, database, API, and implementation documents are fully tracked.
2. **Implementation Plan v1.4:** Reconciled into `docs/IMPLEMENTATION_PLAN.md`.
3. **Decisions Reconciled:**
   - D1: Product name `CostPiolet` (key prefix `cp_`, API extension field `costpiolet`).
   - D2: Gemini Embeddings (`gemini-embedding-001`, 768 dimensions).
   - D3: PostgreSQL 16 with `citext`, `pgcrypto`, `vector`.
   - Core tables: Exactly 6 (Password reset table deferred to Phase 11).
   - HNSW index: Deferred to post-seed per `DATABASE.md §10.1`.
4. **Port Configuration:**
   - Docker port mapping updated in `docker-compose.yml` to support both `5432:5432` and `5433:5432` to allow seamless local development and host test execution without port collisions.

---

## 9. Phase 3 Readiness Checklist

| Item | Status | Notes |
|---|---|---|
| Prisma Schema & Client | Ready | `apps/api/prisma/schema.prisma` generated & validated |
| Database Migrations | Applied | `20261104000000_init` applied to PostgreSQL 16 |
| Seed Script | Verified | Idempotent dev user, provider key, and API key seeded |
| Crypto & Hashing Libs | Ready | `encryption.ts`, `hashing.ts`, `pricing.ts` tested |
| Express App & Middleware | Ready | Global JSON limit (1mb), request ID, error handler, logger redaction |
| Health Check | Ready | Real `SELECT 1` query & `redis.ping()` returning standardized envelope |
| Test Coverage | Passing | 30 tests passing, 0 failing |
| Next Phase | Ready | Phase 3: Authentication & User Management (JWT, Google OAuth, Refresh Tokens) |


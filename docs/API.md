# CostPiolet — API.md

> **Version:** 1.0 — Draft for Approval
> **Status:** Ready for Review
> **Source of Truth:** PRD.md v1.0 + ARCHITECTURE.md v1.0 + DATABASE.md v1.0 override this file on product behaviour, tech choices, and data model. This file overrides any prior chat API sketches on how the app communicates.
> **Audience:** Coding Agent, Reviewer, Future Maintainer
> **Product:** CostPiolet — Self-Hosted LLM Gateway / Cost-Aware Router
> **Principle:** Only required APIs. Never expose secrets client-side. Authorization is enforced server-side, never trusted from the client. Integrations are fault-tolerant — an external failure must never crash the gateway.

---

## 1. API Overview

### 1.1 Two API Surfaces

| Surface | Base Path | Who Calls It | Auth | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Dashboard API** | `/api/v1/*` | Frontend (React) via user session | JWT Access Token (15 min) + Refresh Token | Manage account, keys, providers, view dashboard / usage |
| **Gateway API** | `/v1/*` | User's own app / Playground proxy | CostPiolet API Key (`Bearer cp_...`) | Send LLM requests through CostPiolet |

> These are two separate auth systems. A JWT never works on the Gateway API. A CostPiolet key never works on the Dashboard API. Do not mix them.

### 1.2 Base URLs

| Environment | Dashboard API | Gateway API |
| :--- | :--- | :--- |
| Local dev | `http://localhost:3000/api/v1` | `http://localhost:3000/v1` |
| Production (Week 3) | `https://api.costpiolet.com/api/v1` — actual domain is a decision, see API1 | `https://api.costpiolet.com/v1` |

### 1.3 Global Conventions

| Convention | Rule |
| :--- | :--- |
| **Format** | JSON only. No XML, no form-encoded responses. |
| **Versioning** | In path: `/api/v1/*` and `/v1/*`. Never version by header. |
| **Trailing slash** | No trailing slash. `/api/v1/keys` not `/api/v1/keys/`. |
| **IDs** | UUID v4 in URLs. Never auto-increment ints. |
| **Timestamps** | ISO 8601 UTC, e.g. `2026-11-03T10:30:00.000Z`. |
| **Money** | USD, number with up to 6 decimals for per-request cost, 2 decimals for totals. Never a string. |
| **Tokens** | Integers. Never floats. |
| **Latency** | Integer milliseconds. Never floats. |
| **Null vs Missing** | If a field has no value, return `null`. Do not omit fields. Frontend relies on stable shape. |
| **Unknown fields** | Ignored on input. Never stored. Never echoed back. |
| **HTTP status** | Status must match the error code (see Section 5). Do not return 200 with an error body. |

### 1.4 Decisions Requiring Approval

| ID | Decision | Options | Recommended | Status |
| :--- | :--- | :--- | :--- | :--- |
| **API1** | Production domain | `api.costpiolet.com` / `api.costpilot.com` / other | Depends on name decision (PRD D1). Do not hardcode domain in code — use `FRONTEND_URL` / `API_URL` env. | **NEEDS APPROVAL** |
| **API2** | Product name spelling | CostPiolet / CostPilot | CostPiolet (canonical brand name) | **APPROVED** |
| **API3** | Webhooks in MVP | None / Usage-alert webhook | None in MVP. Webhooks are Post-MVP. See Section 8. | **NEEDS APPROVAL** |
| **API4** | Embedding provider | Gemini / OpenAI / Ollama | Gemini Embeddings (768 dimensions, gemini-embedding-001) | **APPROVED** |

> Coding agent must NOT decide API1–API4 on its own. Use recommended values only if owner marks them as “use recommended”.

---

## 2. Authentication / Authorization

### 2.1 Two Auth Systems — Never Mix

| | Dashboard API | Gateway API |
| :--- | :--- | :--- |
| **Header** | `Authorization: Bearer <JWT Access Token>` | `Authorization: Bearer <CostPiolet Key>` |
| **Token type** | JWT, 15 min, contains `user_id` only | Opaque CostPiolet key, e.g. `cp_...abcd`, hashed server-side |
| **How it is obtained** | Login / Google OAuth → Access + Refresh | Created in Dashboard → shown once → stored by user |
| **Refresh** | `POST /api/v1/auth/refresh` with HttpOnly cookie | No refresh. If leaked, revoke + regenerate. |
| **Failure** | 401 `UNAUTHORIZED` → frontend refreshes → if refresh fails, redirect to Login | 401 `INVALID_API_KEY` → client must not retry with same key |

### 2.2 Dashboard Auth — JWT + Refresh

- **Access Token:** JWT, 15 min expiry, signed with `JWT_SECRET`. Payload: `user_id` only. No roles in MVP (Owner only). No secrets in JWT.
- **Refresh Token:** Opaque random string, 7 days, stored hashed in `refresh_tokens` table. Sent as `HttpOnly`, `SameSite=Lax` (`Secure` in production) cookie scoped to `/api/v1/auth`. Never in JSON body. Never in `localStorage`.
- **Same-Site Deployment & CSRF:** Cookie-authenticated endpoints (`POST /auth/refresh`, `POST /auth/logout`) enforce `SameSite=Lax` cookies, explicit `Origin` header validation against `FRONTEND_URL` (rejecting empty/null/untrusted origins with `403 FORBIDDEN`; missing `Origin` is allowed only for non-browser clients/tests while cross-site browser POSTs are blocked by `SameSite=Lax`), and strict `FRONTEND_URL` CORS. Production frontend and API deployments must be **same-site** (e.g., via Nginx reverse proxy or subdomains of the same registrable domain). Deploying frontend and API cross-site on separate registrable domains requires `SameSite=None; Secure` combined with an explicit CSRF token header (out of MVP scope).
- **Cross-Tab Refresh Coordination:** Frontend coordinates multi-tab refresh calls via `BroadcastChannel` and Web Locks (`navigator.locks`), which requires a Secure Context (`https://` or `http://localhost`).
- **Rotation:** On every `POST /auth/refresh`, old refresh row gets `revoked_at = now()`, new refresh is issued using a PostgreSQL row lock (`SELECT ... FOR UPDATE`). Old token must be rejected after rotation; genuine subsequent replay revokes all active sessions for that user.
- **Logout:** `POST /auth/logout` revokes the refresh token presented in the `cp_refresh` cookie (optional JWT) and clears `cp_refresh` and `cp_google_reauth` cookies, ensuring users whose short-lived access token has already expired can still log out cleanly. Frontend clears access token from memory and notifies open tabs via `BroadcastChannel`.
- **Password change:** Revokes all refresh tokens for that user (all sessions logged out).

### 2.3 Gateway Auth — CostPiolet Key

- **Header:** `Authorization: Bearer <CostPiolet Key>`
- **Server check:** Hash presented key with `SHA-256(pepper + key)` using `KEY_HASH_PEPPER` env, lookup `api_keys.key_hash`. If not found or `is_active = false` → 401 `INVALID_API_KEY`.
- **What the key grants:** Gateway can only read / write data scoped to that key's `api_key_id` and its `user_id`. It cannot list keys, view dashboard, or access other keys' data.
- **Key is never returned after creation.** Only `key_prefix` (e.g. `cp_...abcd`) is shown in Dashboard. Full key is shown once in creation / regeneration modal.

### 2.4 Authorization — Server-Side Enforcement

> **Rule:** Authorization is enforced server-side on every endpoint. Frontend hiding a button is UX, not security.

| Endpoint Group | Authorization Rule |
| :--- | :--- |
| Dashboard APIs | `user_id` from JWT must match the resource's `user_id`. If not, return 404 (not 403) to avoid leaking existence. See DATABASE.md Section 4.3. |
| Gateway API | `api_key_id` from key hash must match the key used for quota / cache / logging. Cache lookup must filter by `api_key_id`. |
| Admin / Owner | MVP has Owner only. No separate admin endpoints. |
| Member / Viewer | Do not build. Post-MVP. |

### 2.5 What Is Never Exposed Client-Side

| Secret | Never In |
| :--- | :--- |
| Provider API keys (OpenAI / Gemini / Mistral) | API responses, frontend code, logs, error messages |
| Full CostPiolet key (after creation) | Any `GET` response. Only `POST /keys` and `POST /keys/:id/regenerate` return it once. |
| Refresh token (raw) | JSON body. Only HttpOnly cookie. |
| `JWT_SECRET`, `ENCRYPTION_KEY`, `KEY_HASH_PEPPER` | Frontend, git, logs |
| Full prompt text | `usage_logs` responses, logs. Only in `cache_entries` table, never in API responses except the cached answer itself. |

---

## 3. Endpoints — Dashboard API

Base: `/api/v1`

### 3.1 Auth

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| POST | `/auth/signup` | Create account with email + password | Public |
| POST | `/auth/login` | Login with email + password, issue Access + Refresh | Public |
| GET | `/auth/google` | Start Google OAuth flow | Public |
| GET | `/auth/google/callback` | Google OAuth callback, issue Access + Refresh | Public |
| POST | `/auth/refresh` | Issue new Access Token using Refresh cookie | Refresh cookie |
| POST | `/auth/logout` | Revoke current Refresh token and clear auth cookies | Refresh cookie (JWT optional) |
| POST | `/auth/forgot-password` | Send password-reset email (Should-Have) | Public |
| POST | `/auth/reset-password` | Reset password with token (Should-Have) | Public |

**Signup Request:**
```json
{
  "name": "Harsh",
  "email": "harsh@example.com",
  "password": "at-least-8-chars"
}
```

**Signup / Login Success Response:**
```json
{
  "data": {
    "user": {
      "id": "uuid",
      "email": "harsh@example.com",
      "name": "Harsh",
      "avatar_url": null,
      "auth_provider": "email",
      "created_at": "2026-11-03T10:30:00.000Z"
    },
    "access_token": "eyJhbGciOi..."
  },
  "meta": null
}
```

> Refresh token is set as HttpOnly cookie, not in JSON. `password_hash` is never returned.

**Refresh Success Response:**
```json
{
  "data": {
    "access_token": "eyJhbGciOi..."
  },
  "meta": null
}
```

**Logout Success Response:**
```json
{
  "data": {
    "message": "Logged out successfully."
  },
  "meta": null
}
```

### 3.2 Users

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| GET | `/users/me` | Get current user profile | JWT |
| PATCH | `/users/me` | Update name, cache threshold default | JWT |
| DELETE | `/users/me` | Delete account + all user data (requires confirmation in UI) | JWT |
| PATCH | `/users/me/password` | Change password, revokes all refresh tokens | JWT |

**Get Me Response:**
```json
{
  "data": {
    "id": "uuid",
    "email": "harsh@example.com",
    "name": "Harsh",
    "avatar_url": null,
    "auth_provider": "email",
    "created_at": "2026-11-03T10:30:00.000Z",
    "updated_at": "2026-11-03T10:30:00.000Z"
  },
  "meta": null
}
```

**Update Me Request:**
```json
{
  "name": "Harsh Updated",
  "default_cache_threshold": 0.90
}
```

> `default_cache_threshold` is a user preference for new keys. It does not change existing keys. Range 0.80–0.99.

### 3.3 Provider Keys

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| GET | `/providers` | List provider keys (masked, no secret) | JWT |
| POST | `/providers` | Add a provider key | JWT |
| PATCH | `/providers/:id` | Update priority / is_active | JWT |
| POST | `/providers/:id/test` | Test provider connection | JWT |
| DELETE | `/providers/:id` | Delete provider key | JWT |

**Add Provider Request:**
```json
{
  "provider": "gemini",
  "api_key": "AIza...",
  "priority": 1
}
```

**List Providers Response:**
```json
{
  "data": [
    {
      "id": "uuid",
      "provider": "gemini",
      "key_masked": "AIza...abcd",
      "priority": 1,
      "is_active": true,
      "last_tested_at": "2026-11-03T10:30:00.000Z",
      "last_test_status": "ok",
      "created_at": "2026-11-03T10:30:00.000Z"
    }
  ],
  "meta": {
    "total": 1
  }
}
```

> `api_key` (raw) is never returned. Only `key_masked` (first 4 + last 4 chars) is returned. `key_encrypted` is never exposed.

**Test Provider Response — Success:**
```json
{
  "data": {
    "id": "uuid",
    "provider": "gemini",
    "status": "ok",
    "latency_ms": 842,
    "tested_at": "2026-11-03T10:30:00.000Z"
  },
  "meta": null
}
```

**Test Provider Response — Failure:**
```json
{
  "data": {
    "id": "uuid",
    "provider": "gemini",
    "status": "failed",
    "latency_ms": 3200,
    "error": "Provider returned 401. Check your API key.",
    "tested_at": "2026-11-03T10:30:00.000Z"
  },
  "meta": null
}
```

> Test does not use a real LLM completion that costs money if avoidable. Use the provider's cheapest validation call (e.g. list models or a 1-token completion). Document which call is used per provider.

### 3.4 CostPiolet Keys (API Keys)

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| GET | `/keys` | List CostPiolet keys (prefix only) | JWT |
| POST | `/keys` | Create a CostPiolet key — returns full key ONCE | JWT |
| PATCH | `/keys/:id` | Update quota / cache config | JWT |
| POST | `/keys/:id/regenerate` | Regenerate key — returns new full key ONCE, old stops working | JWT |
| POST | `/keys/:id/revoke` | Revoke key — stops working immediately | JWT |
| POST | `/keys/:id/cache/clear` | Clear cache for this key only | JWT |

**Create Key Request:**
```json
{
  "name": "My App — Prod",
  "daily_token_quota": 10000,
  "cache_enabled": true,
  "cache_threshold": 0.92
}
```

**Create / Regenerate Key Success Response — Full Key Shown ONCE:**
```json
{
  "data": {
    "id": "uuid",
    "name": "My App — Prod",
    "key": "cp_live_abc123...",
    "key_prefix": "cp_...abcd",
    "daily_token_quota": 10000,
    "cache_enabled": true,
    "cache_threshold": 0.92,
    "is_active": true,
    "created_at": "2026-11-03T10:30:00.000Z"
  },
  "meta": {
    "warning": "Copy this key now. You will not see it again."
  }
}
```

**List Keys Response — No Full Key:**
```json
{
  "data": [
    {
      "id": "uuid",
      "name": "My App — Prod",
      "key_prefix": "cp_...abcd",
      "daily_token_quota": 10000,
      "cache_enabled": true,
      "cache_threshold": 0.92,
      "is_active": true,
      "last_used_at": "2026-11-03T10:30:00.000Z",
      "created_at": "2026-11-03T10:30:00.000Z"
    }
  ],
  "meta": {
    "total": 1
  }
}
```

**Revoke Key Response:**
```json
{
  "data": {
    "id": "uuid",
    "name": "My App — Prod",
    "is_active": false
  },
  "meta": null
}
```

> There is no hard-delete endpoint for CostPiolet keys in MVP. Revoke only. This protects audit history. See DATABASE.md Section 8.1.

### 3.5 Dashboard

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| GET | `/dashboard` | KPIs + chart + provider health + recent requests | JWT |

**Query Params:** `range` — `today`, `7d`, `30d`. Default `7d`.

**Dashboard Response:**
```json
{
  "data": {
    "kpis": {
      "total_spend_usd": 12.40,
      "total_requests": 342,
      "total_tokens": 123000,
      "avg_latency_ms": 842,
      "cache_hit_rate": 0.42,
      "cost_saved_usd": 8.20
    },
    "chart": [
      {
        "date": "2026-11-01",
        "spend_usd": 2.10,
        "requests": 48,
        "cached_requests": 20
      }
    ],
    "provider_health": [
      {
        "provider": "gemini",
        "status": "UP",
        "last_test_status": "ok",
        "avg_latency_ms": 780
      }
    ],
    "recent_requests": [
      {
        "id": "uuid",
        "provider": "gemini",
        "model": "gemini-2.0-flash",
        "total_tokens": 142,
        "cost_usd": 0.0004,
        "latency_ms": 842,
        "cached": true,
        "status": "success",
        "created_at": "2026-11-03T10:30:00.000Z"
      }
    ]
  },
  "meta": {
    "range": "7d"
  }
}
```

> `cost_saved_usd` is estimated as the cost of cached requests if they had hit the LLM. It is an estimate, not a billed amount. Label it as “Estimated saved” in UI.

### 3.6 Usage / Logs

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| GET | `/usage` | Paginated request logs, filterable | JWT |

**Query Params:** See Section 6.

**Usage Response:**
```json
{
  "data": [
    {
      "id": "uuid",
      "api_key_id": "uuid",
      "api_key_name": "My App — Prod",
      "provider": "gemini",
      "model": "gemini-2.0-flash",
      "prompt_tokens": 80,
      "completion_tokens": 62,
      "total_tokens": 142,
      "cost_usd": 0.0004,
      "latency_ms": 842,
      "cached": false,
      "cache_similarity": null,
      "status": "success",
      "error_code": null,
      "created_at": "2026-11-03T10:30:00.000Z"
    }
  ],
  "meta": {
    "page": 1,
    "per_page": 20,
    "total": 342,
    "total_pages": 18
  }
}
```

> No prompt text in usage responses. See Section 10.1.

### 3.7 Playground

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| POST | `/playground/chat` | Send a test prompt via a chosen CostPiolet key, using user session | JWT |

**Playground Request:**
```json
{
  "api_key_id": "uuid",
  "model": "gemini-2.0-flash",
  "messages": [
    {
      "role": "user",
      "content": "Explain JWT in simple words."
    }
  ],
  "stream": false
}
```

**Playground Response — Non-Streaming:**
Same shape as Gateway API non-streaming response (see Section 4.2), plus `api_key_id`.

**Playground Response — Streaming:**
Same SSE format as Gateway API streaming (see Section 4.3).

> Playground uses the same gateway logic as `POST /v1/chat/completions`, but authenticates via JWT + `api_key_id` instead of Bearer CostPiolet key. It must enforce the same quota / cache / fallback rules. Do not build a second gateway path.

### 3.8 Health

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| GET | `/health` | Health check for Docker / deploy verification | Public (no auth) |

**Health Response:**
```json
{
  "data": {
    "status": "ok",
    "db": "ok",
    "redis": "ok",
    "timestamp": "2026-11-03T10:30:00.000Z"
  },
  "meta": null
}
```

> Health must not leak secrets, versions, or internal details. `status` is `ok` or `degraded`. If DB is down, `status` is `degraded` and `db` is `down`, but HTTP status is still 200 if the process is alive, 503 if the process cannot serve.

---

## 4. Endpoints — Gateway API

Base: `/v1`

### 4.1 Chat Completions

| Method | Endpoint | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| POST | `/v1/chat/completions` | Send an LLM request through CostPiolet | CostPiolet Key (`Bearer`) |

**Request:**
```json
{
  "model": "gemini-2.0-flash",
  "messages": [
    {
      "role": "system",
      "content": "You are a helpful assistant."
    },
    {
      "role": "user",
      "content": "Explain JWT in simple words."
    }
  ],
  "stream": false,
  "max_tokens": 500
}
```

| Field | Required? | Type | Rules |
| :--- | :--- | :--- | :--- |
| `model` | Yes | string | Must be in allowlist if key has `allowed_models`. Otherwise any configured provider model. |
| `messages` | Yes | array | Non-empty. At least one message with `role: user`. Each message: `role` (`system` / `user` / `assistant`) + `content` (string, 1–8000 chars). |
| `stream` | No | boolean | Default `false`. If `true`, response is SSE stream. |
| `max_tokens` | No | integer | Default provider default. Max 4096 in MVP. |

**What is NOT accepted in MVP:**
- `temperature`, `top_p`, `tools`, `function_call`, `response_format` — ignored, not stored. Do not build them in MVP. If sent, ignore silently, do not error.
- `n > 1` — not supported. Return 400 `INVALID_REQUEST` if sent.

### 4.2 Gateway Response — Non-Streaming

**Success (200):**
```json
{
  "id": "chatcmpl-uuid",
  "object": "chat.completion",
  "created": 1730630000,
  "model": "gemini-2.0-flash",
  "provider": "gemini",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "JWT is..."
      },
      "finish_reason": "stop"
    }
  ],
  "usage": {
    "prompt_tokens": 80,
    "completion_tokens": 62,
    "total_tokens": 142
  },
  "costpiolet": {
    "cost_usd": 0.0004,
    "latency_ms": 842,
    "cached": false,
    "cache_similarity": null
  }
}
```

**Cached Success (200):**
Same shape, but `costpiolet.cached = true`, `costpiolet.cost_usd = 0`, `costpiolet.cache_similarity = 0.95`, `provider = "cache"`.

> `costpiolet` is a CostPiolet extension field. It is not part of OpenAI's spec. It is required for the dashboard to show cost / cache without a second call. Do not put it inside `usage` — keep it separate.

### 4.3 Gateway Response — Streaming

**Headers:**
- `Content-Type: text/event-stream`
- `Cache-Control: no-cache`
- `Connection: keep-alive`
- `X-Request-Id: <uuid>`

**SSE Chunks:**
```text
data: {"id":"chatcmpl-uuid","object":"chat.completion.chunk","created":1730630000,"model":"gemini-2.0-flash","provider":"gemini","choices":[{"index":0,"delta":{"content":"JWT"},"finish_reason":null}]}

data: {"id":"chatcmpl-uuid","object":"chat.completion.chunk","created":1730630000,"model":"gemini-2.0-flash","provider":"gemini","choices":[{"index":0,"delta":{"content":" is..."},"finish_reason":null}]}

data: {"id":"chatcmpl-uuid","object":"chat.completion.chunk","created":1730630000,"model":"gemini-2.0-flash","provider":"gemini","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":80,"completion_tokens":62,"total_tokens":142},"costpilot":{"cost_usd":0.0004,"latency_ms":842,"cached":false}}

data: [DONE]
```

**Streaming Rules:**
- Chunks are proxied as they arrive from the provider. Do not buffer the full response.
- Final chunk includes `usage` + `costpilot` + `finish_reason: stop`.
- Cache write happens after stream completes. Cache write failure must not fail the stream.
- If provider fails mid-stream after fallback is no longer possible, send an SSE error chunk (see Section 5.4) and close.

### 4.4 Gateway Flow — Order of Checks

```
1. Auth — CostPiolet key valid + active? If no → 401 INVALID_API_KEY
2. Quota — Daily quota exceeded? If yes → 429 QUOTA_EXCEEDED (no LLM call)
3. Rate Limit — Per-minute limit exceeded? If yes → 429 RATE_LIMITED (no LLM call)
4. Security — Prompt-injection filter flagged? If yes → 400 PROMPT_BLOCKED (no LLM call)
5. Cache — If cache_enabled, embedding + pgvector search. Hit → return cached (no LLM call)
6. Provider — Try providers in priority order, max 2 fallbacks. All fail → 502 ALL_PROVIDERS_FAILED
7. Log — Usage logged exactly once, even if fallback occurred
```

> Order matters. Quota / rate limit / security checks happen BEFORE any LLM or embedding call. Never bill for a blocked request.

---

## 5. Validation and Error Conventions

### 5.1 Response Envelope

**Success — Dashboard APIs:**
```json
{
  "data": { },
  "meta": { }
}
```

**Success — Gateway API:**
OpenAI-compatible shape (see Section 4.2) + `costpilot` extension field. No `data` / `meta` wrapper for Gateway API — it must stay OpenAI-compatible.

**Error — All APIs (Dashboard + Gateway, non-streaming):**
```json
{
  "error": {
    "code": "QUOTA_EXCEEDED",
    "message": "Daily token quota exceeded for this key."
  }
}
```

> Error responses have no `data` field. `message` is human-readable. `code` is machine-readable and stable. Frontend must switch on `code`, not on `message` text.

### 5.2 Error Codes — Complete Table

| Code | HTTP | When | Retry? |
| :--- | :--- | :--- | :--- |
| `INVALID_REQUEST` | 400 | Missing / invalid `model` / `messages`, invalid JSON, `max_tokens` > 4096, prompt > 8000 chars | No — fix request |
| `PROMPT_BLOCKED` | 400 | Prompt-injection filter triggered | No — change prompt |
| `UNAUTHORIZED` | 401 | Dashboard JWT missing / expired / invalid | Yes — refresh, then retry once |
| `INVALID_API_KEY` | 401 | CostPiolet key missing / revoked / wrong | No — check key |
| `FORBIDDEN` | 403 | Authenticated but not allowed (reserved for Post-MVP roles) | No |
| `NOT_FOUND` | 404 | Resource not found OR resource belongs to another user | No — check ID |
| `QUOTA_EXCEEDED` | 429 | Daily token quota reached | Yes — after midnight UTC or quota increase |
| `RATE_LIMITED` | 429 | Too many requests per minute | Yes — after `Retry-After` seconds |
| `ALL_PROVIDERS_FAILED` | 502 | All providers + Ollama failed | Yes — after short delay |
| `GATEWAY_TIMEOUT` | 504 | Provider took too long (30s non-stream, 10s to first chunk stream) | Yes — after short delay |
| `INTERNAL_ERROR` | 500 | Unhandled exception | Yes — after short delay, report if persistent |

**Validation Error Detail (Dashboard APIs, 400):**
```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "Validation failed.",
    "details": [
      {
        "field": "messages",
        "issue": "Must be a non-empty array."
      },
      {
        "field": "max_tokens",
        "issue": "Must be <= 4096."
      }
    ]
  }
}
```

> `details` is only for Dashboard APIs and Gateway non-streaming 400s. It must list field + issue, not raw Zod errors.

### 5.3 Error Handling Rules

- **Never leak internals:** 500 responses contain only `INTERNAL_ERROR` + generic message. Stack traces go to logs only.
- **Never leak secrets:** Error messages never include API keys, tokens, or full prompts.
- **Always include `X-Request-Id` header** in responses. Frontend logs it. User can share it when reporting a bug.
- **Gateway errors are not retried by gateway.** Client may retry 429 / 502 / 504. Gateway itself retries only provider fallback (max 2), not the whole request.

### 5.4 Streaming Errors

If an error occurs mid-stream, send one SSE error chunk and close:

```text
data: {"error":{"code":"ALL_PROVIDERS_FAILED","message":"All providers failed. Please try again."}}

data: [DONE]
```

> Do not send an HTTP error status mid-stream — headers are already sent. SSE error chunk is the only way.

### 5.5 Validation — Zod

- All Dashboard + Gateway inputs are validated with Zod before any business logic.
- Validation failure returns 400 `INVALID_REQUEST` with `details`.
- Body size limits: Dashboard APIs 1MB, Gateway 512KB. Larger bodies return 413 (treated as `INVALID_REQUEST` with message “Request too large.”).
- Unknown fields are ignored, not stored, not echoed.

---

## 6. Pagination / Filtering

### 6.1 Pagination — Cursor vs Offset

| Endpoint | Pagination | Why |
| :--- | :--- | :--- |
| `GET /api/v1/usage` | Offset: `page` + `per_page` | Dashboard table needs page numbers. Offset is fine for MVP scale. |
| `GET /api/v1/keys`, `GET /api/v1/providers`, `GET /api/v1/dashboard` | No pagination | Lists are small (< 50 items). Return all with `meta.total`. |
| Gateway API | No pagination | Single request / response. |

### 6.2 Usage Pagination

**Query Params:**

| Param | Type | Default | Rules |
| :--- | :--- | :--- | :--- |
| `page` | integer | 1 | Must be >= 1 |
| `per_page` | integer | 20 | Must be 10, 20, or 50. Other values → 400. |
| `key_id` | uuid | — | Filter by CostPiolet key ID. Must belong to user, else 404. |
| `provider` | string | — | `openai`, `gemini`, `mistral`, `ollama`, `cache` |
| `cached` | boolean | — | `true` or `false`. String `"true"` / `"false"` in query. |
| `status` | string | — | `success` or `failed` |
| `from` | date (YYYY-MM-DD) | — | Inclusive start date. |
| `to` | date (YYYY-MM-DD) | — | Inclusive end date. Must be >= `from`. |

**Response Meta:**
```json
{
  "meta": {
    "page": 1,
    "per_page": 20,
    "total": 342,
    "total_pages": 18
  }
}
```

> `total_pages = ceil(total / per_page)`. If `page > total_pages`, return empty `data` array + correct `meta`, not 404.

### 6.3 Filtering Rules

- Filters are ANDed. `?provider=gemini&cached=true` means cached Gemini requests only.
- Invalid filter values return 400 `INVALID_REQUEST`, not empty results. Example: `?provider=anthropic` → 400, because Anthropic is not in MVP.
- Filters never bypass authorization. `key_id` must belong to the user, else 404.

---

## 7. External APIs and Integrations

### 7.1 Integration Table

| Integration | Direction | Purpose | Auth | Timeout |
| :--- | :--- | :--- | :--- | :--- |
| Google OAuth | Inbound | Login | OAuth 2.0, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 10s |
| OpenAI | Outbound | LLM provider | User's provider key (encrypted in DB, decrypted per request) | 30s non-stream, 10s to first chunk stream |
| Gemini | Outbound | LLM provider | User's provider key | Same as above |
| Mistral | Outbound | LLM provider | User's provider key | Same as above |
| Ollama (Local) | Outbound | Local fallback, opt-in | None (local URL from `OLLAMA_URL` env) | Same as above |
| Embedding Provider (Gemini) | Outbound | Semantic cache embeddings | `EMBEDDING_API_KEY` env | 10s |

### 7.2 Provider Client Rules

- All providers implement the same internal interface: `chatCompletions({ model, messages, stream, max_tokens })`. Gateway never calls provider SDKs directly.
- Provider calls use native `fetch` (Node 20+). No axios.
- Provider response mapping: Each provider's response is mapped to the OpenAI-compatible shape in Section 4.2. Provider-specific fields are discarded, not passed through.
- Provider keys are decrypted only in-memory per request, never logged, never cached in Redis.

### 7.3 Failure Handling — External Services

| Failure | Behaviour | User Sees |
| :--- | :--- | :--- |
| Provider 5xx / timeout / 429 | Try next provider in priority order, max 2 fallbacks. Log fallback. | Response from fallback provider. No error if fallback succeeds. |
| All providers fail | Return 502 `ALL_PROVIDERS_FAILED`. Log critical. | “All providers failed. Please try again.” |
| Embedding provider fails | Skip cache for that request, call LLM directly, log warning. | Normal LLM response. No error. Cache is skipped silently for that request. |
| Redis down | Degrade: no cache, no rate limit, log warning. Do NOT crash gateway. | Normal response. Dashboard may show stale quota until Redis recovers. |
| Postgres down | Return 503 `INTERNAL_ERROR` with generic message. Log critical. | “Something went wrong. Please try again.” Dashboard shows error state. |
| Google OAuth fails | Login fails, no partial user created. | “Google login failed. Please try again.” |

> **Fault-tolerance rule:** An external failure must never crash the gateway process. Every external call is wrapped in try/catch + timeout. Every failure is logged with `request_id`.

### 7.4 Provider Test Endpoint — What It Calls

- `POST /api/v1/providers/:id/test` must use the cheapest validation call per provider, not a full chat completion.
- Recommended: OpenAI `GET /models`, Gemini `GET /models`, Mistral `GET /models`. If a provider has no list-models endpoint, use a 1-token completion.
- Test must not create a `usage_logs` row. It is not a gateway request.

---

## 8. Webhooks and Verification

### 8.1 MVP Decision: No Webhooks

**Webhooks are NOT in MVP.** See API3. Do not build webhook endpoints, webhook signing, or webhook retries in MVP.

### 8.2 Post-MVP Webhook Design (Documented, Not Built)

If webhooks are added later (e.g. quota-exceeded alert), they must follow this design:

| Rule | Detail |
| :--- | :--- |
| Endpoint | `POST <user-configured URL>` with JSON body |
| Events | `quota.exceeded`, `provider.down`, `cache.hit_rate_low` |
| Signing | HMAC-SHA256 over raw body with per-webhook secret, header `X-CostPiolet-Signature` |
| Verification | Receiver recomputes HMAC and compares in constant time. Never compare with `===` on raw strings. |
| Retries | Exponential backoff: 1s, 5s, 25s, max 3 retries. Then mark as failed. |
| Timeout | 5s per webhook call. |
| No webhook in MVP | If coding agent is asked to add webhooks, flag it and get approval. |

> This section is a guardrail, not a task. Do not implement it in MVP.

---

## 9. Rate Limiting

### 9.1 Three Layers

| Layer | Scope | Limit | Storage | On Exceed |
| :--- | :--- | :--- | :--- | :--- |
| **Global IP** | Dashboard APIs only | 300 req/min per IP | Redis | 429 `RATE_LIMITED` |
| **Per-Key Gateway** | Gateway API only | 60 req/min per CostPiolet key (configurable) | Redis Token Bucket | 429 `RATE_LIMITED` |
| **Daily Quota** | Gateway API only | `daily_token_quota` per key (default 10000 tokens/day, resets midnight UTC) | Redis counter + `usage_logs` as source of truth | 429 `QUOTA_EXCEEDED` |

### 9.2 Rate Limit Headers

Every Gateway API response must include:

| Header | Meaning |
| :--- | :--- | 
| `X-RateLimit-Limit` | Requests allowed per minute (e.g. `60`) |
| `X-RateLimit-Remaining` | Requests remaining in current minute |
| `X-RateLimit-Reset` | Unix timestamp when limit resets |
| `Retry-After` | Seconds to wait (only on 429) |

> Dashboard APIs include the same headers for global IP limit. Frontend does not need to read them in MVP, but they must be present.

### 9.3 Rate Limit Rules

- Rate limit check happens BEFORE any LLM or embedding call. No LLM call for rate-limited keys.
- Token Bucket: Bucket refills at `limit / 60` per second. Burst = full limit.
- If Redis is down, rate limiting is skipped (degrade), not enforced. Log warning. Do NOT block gateway.
- Rate limit is per CostPiolet key, not per user. Two keys for the same user have separate buckets.

---

## 10. Data Privacy and Failure Handling

### 10.1 Data Privacy

| Data | Stored? | Returned in API? | Logged? |
| :--- | :--- | :--- | :--- |
| Full prompt text | Only in `cache_entries.prompt_text` | No, except as the cached answer's context (the answer itself is returned, not the stored prompt) | No |
| Full answer text | Only in `cache_entries.answer_text` | Yes, as the response content | No |
| Provider API keys | Encrypted in `provider_keys` | No, only `key_masked` | No |
| CostPiolet key (raw) | Never stored | Once at creation / regeneration only | No |
| Passwords | bcrypt hash only | No | No |
| Refresh tokens | SHA-256 hash only | No, HttpOnly cookie only | No |
| Embeddings | In `cache_entries.prompt_embedding` | No | No |
| Usage (tokens, cost, latency) | In `usage_logs` | Yes, in Dashboard / Usage APIs | Yes, as metrics only (no prompt) |

**Privacy Rules:**
- **No prompt text in `usage_logs`.** See DATABASE.md DB2. Usage responses contain token counts only.
- **Cache is per-key.** Gateway cache lookup filters by `api_key_id`. Key A never gets Key B's cache.
- **No training on user data.** Provider calls use standard APIs. No user data is used for fine-tuning.
- **User deletion:** `DELETE /users/me` deletes user + keys + logs + cache (CASCADE). See DATABASE.md Section 8.1. No orphan rows.
- **Data retention:** No auto-deletion in MVP. Logs are kept until user deletes account or clears cache. Post-MVP: Add retention policy (e.g. 90 days for logs).

### 10.2 Failure Handling — Summary

| Failure | HTTP | Retry by Client? | Logged? |
| :--- | :--- | :--- | :--- |
| Validation | 400 | No — fix request | Yes, with `request_id` |
| Auth | 401 | Yes — refresh (Dashboard) / check key (Gateway) | Yes |
| Quota / Rate Limit | 429 | Yes — after `Retry-After` / midnight UTC | Yes |
| Provider failure | 502 | Yes — after short delay | Yes, critical |
| Timeout | 504 | Yes — after short delay | Yes |
| Internal | 500 | Yes — after short delay, report if persistent | Yes, critical, with stack trace in logs only |

### 10.3 Idempotency

- **Gateway API:** No idempotency key in MVP. If client retries a request, it is treated as a new request and may be billed twice. Client must use `Retry-After` and avoid blind retries on 500s. Document this in README.
- **Dashboard APIs:** `POST /keys`, `POST /providers` are not idempotent in MVP. Double-click must be prevented in frontend by disabling button while loading. Post-MVP: Add `Idempotency-Key` header support.

---

## 11. Required Environment Variables

### 11.1 Env Table

| Variable | Required? | Purpose | Used By |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Yes | `development` / `production` | API |
| `PORT` | Yes | API port, default 3000 | API |
| `DATABASE_URL` | Yes | Postgres connection string | API (Prisma) |
| `REDIS_URL` | Yes | Redis connection string | API (ioredis) |
| `JWT_SECRET` | Yes | Access token signing | API (Auth) |
| `JWT_ACCESS_EXPIRES` | No | Default `15m` | API (Auth) |
| `REFRESH_TOKEN_EXPIRES` | No | Default `7d` | API (Auth) |
| `ENCRYPTION_KEY` | Yes | AES-256-GCM for provider keys, 32 bytes | API (ProviderKeys) |
| `KEY_HASH_PEPPER` | Yes | Pepper for CostPiolet key hashing | API (Gateway Auth) |
| `GOOGLE_CLIENT_ID` | Yes | Google OAuth | API (Auth) |
| `GOOGLE_CLIENT_SECRET` | Yes | Google OAuth | API (Auth) |
| `GOOGLE_CALLBACK_URL` | Yes | Google OAuth callback | API (Auth) |
| `FRONTEND_URL` | Yes | CORS origin + OAuth redirect | API (CORS) |
| `API_URL` | Yes | Public API URL, for docs / redirects | API |
| `EMBEDDING_PROVIDER` | Yes | `gemini` in MVP | API (Cache) |
| `EMBEDDING_API_KEY` | Yes | Embedding provider key | API (Cache) |
| `EMBEDDING_MODEL` | No | Default per provider | API (Cache) |
| `CACHE_THRESHOLD_DEFAULT` | No | Default `0.92` | API (Cache) |
| `OLLAMA_URL` | No | Only if Ollama fallback enabled | API (Gateway) |
| `LOG_LEVEL` | No | Default `info` | API (Logger) |

### 11.2 Env Rules

- `.env.example` is committed with placeholders only. `.env` is gitignored and never committed.
- `config/` is the only place that reads `process.env`. All other code imports from `config`.
- On boot, validate all required env vars with Zod. If any required var is missing, fail fast with a clear list. Do not boot with defaults for secrets.
- No provider API keys (OpenAI / Gemini / Mistral) in env. Those are per-user, stored encrypted in DB.

---

## 12. API QA Checklist

Before marking API as done, check:

- [ ] Every endpoint in Section 3–4 exists and returns the documented shape.
- [ ] Every error code in Section 5.2 is reachable and returns the correct HTTP status.
- [ ] Gateway auth: Revoked key → 401, no LLM call.
- [ ] Quota: Over-quota key → 429, no LLM call, no embedding call.
- [ ] Cache: Second similar prompt → `cached: true`, no LLM call (mock provider).
- [ ] Cache isolation: Key A never gets Key B's cache.
- [ ] Fallback: Primary provider mocked to fail → response from secondary.
- [ ] All providers fail → 502 `ALL_PROVIDERS_FAILED`.
- [ ] Streaming: Chunks arrive incrementally, final chunk has `usage` + `costpilot`, ends with `[DONE]`.
- [ ] Pagination: `GET /usage?page=1&per_page=20` returns correct `meta.total_pages`, empty array if page > total_pages.
- [ ] Secrets: No provider key, no full CostPiolet key, no refresh token in any `GET` response.
- [ ] Headers: Every Gateway response has `X-RateLimit-*` + `X-Request-Id`.
- [ ] Validation: Invalid `model` / `messages` → 400 with `details`.
- [ ] Cross-user: User A cannot `GET` User B's keys / usage (404, not 403).

---

## 13. Open Questions for Owner

| ID | Question | Recommended | Status |
| :--- | :--- | :--- | :--- |
| **AQ1** | Confirm name spelling: CostPiolet or CostPilot? (API2) | CostPilot | **NEEDS APPROVAL** |
| **AQ2** | Confirm no webhooks in MVP? (API3) | No webhooks | **NEEDS APPROVAL** |
| **AQ3** | Confirm embedding provider: Gemini? (API4) | Gemini | **NEEDS APPROVAL** |
| **AQ4** | Confirm production domain is from env, not hardcoded? (API1) | Yes — from env | **NEEDS APPROVAL** |
| **AQ5** | Confirm Gateway API stays OpenAI-compatible + `costpilot` extension field? | Yes | **NEEDS APPROVAL** |

> Coding agent must not start coding until AQ1–AQ5 are answered or marked as “use recommended”.

---

*End of API.md — CostPiolet v1.0*

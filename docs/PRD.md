# CostPiolet — Product Requirements Document (PRD)

> **Version:** 1.0 — Draft for Approval
> **Status:** Ready for Review
> **Project:** Project 1 — CostPiolet
> **Owner:** Harshal
> **Audience:** Coding Agent, Reviewer, Future Maintainer
> **Source of Truth:** This document overrides any prior chat summaries. If code conflicts with this PRD, this PRD wins.

---

## 1. Overview

### 1.1 One-Line Summary
CostPiolet is a self-hosted LLM gateway that routes requests across multiple LLM providers, caches semantically similar prompts, enforces per-key quotas, and tracks spend — so LLM apps become cheaper, more reliable, and easier to control.

### 1.2 Problem Statement
LLM apps today have three recurring problems:

1. **Cost waste:** The same or very similar prompts are sent to paid LLM APIs again and again. Every repeat call costs money.
2. **Downtime:** If one provider (OpenAI / Gemini / Mistral) is down, slow, or rate-limited, the app stops working.
3. **No control:** Teams have no single place to see who spent how much, which key is over-using quota, or which provider is healthy.

Existing solutions are either closed-source SaaS, too complex to self-host, or only solve one of the above problems.

### 1.3 Value Proposition
- **Save money:** Return a cached answer for semantically similar prompts instead of calling a paid LLM.
- **Stay up:** Automatically fall back to another provider if the primary provider fails.
- **Stay in control:** One dashboard for spend, cache hit-rate, latency, provider health, and per-key quotas.
- **Self-hosted:** User's API keys and prompts stay on their own infrastructure.

### 1.4 Target Users

| User | Who they are | What they need |
| :--- | :--- | :--- |
| **Solo Developer** | Building an AI app / chatbot / side project | Cheap, simple gateway. One API key for all providers. |
| **Startup Team (Primary)** | 2–10 person team shipping an AI feature | Spend control, quotas, fallback, shared dashboard. |
| **Student / Portfolio Builder** | Learning backend / AI infra | Easy local setup with Docker Compose, clear demo. |

**Non-target users (for MVP):** Large enterprises needing SSO/SAML, HIPAA/SOC2 compliance, multi-region HA.

### 1.5 Goals and Non-Goals

**Goals:**
- A working gateway that a developer can integrate in under 15 minutes.
- Measurable cost saving demonstrable in the dashboard.
- Reliable fallback demonstrable by killing one provider.

**Non-Goals (MVP):**
- Not a prompt playground / prompt editor.
- Not an LLM fine-tuning platform.
- Not a full observability platform (no distributed tracing in MVP).

---

## 2. Assumptions and Decisions Requiring Approval

### 2.1 Assumptions
- **A1:** User already has at least one LLM provider API key (OpenAI, Gemini, or Mistral).
- **A2:** User is comfortable running Docker Compose locally for MVP.
- **A3:** Semantic cache uses embeddings from a single embedding provider in MVP. Choice of provider is a decision (see D2).
- **A4:** Cost calculation uses public per-token pricing configured in code, not live pricing API.
- **A5:** MVP is single-workspace. No multi-tenant organisations in MVP.

> All assumptions above are labelled and must be confirmed before coding.

### 2.2 Decisions Requiring Your Approval

| ID | Decision | Options | Recommended | Status |
| :--- | :--- | :--- | :--- | :--- |
| **D1** | Product name spelling | CostPiolet / CostPilot | CostPiolet (canonical brand name) | **APPROVED** |
| **D2** | Embedding provider for semantic cache | OpenAI Embeddings / Gemini Embeddings / Local (Ollama) | Gemini Embeddings (768 dimensions, gemini-embedding-001) | **APPROVED** |
| **D3** | Primary database | MongoDB / Postgres | Postgres 16 with pgvector, citext, pgcrypto | **APPROVED** |
| **D4** | Deployment target for MVP demo | Local Docker only / AWS EC2 + S3 + CloudFront | Local Docker for MVP, AWS in Week 3 | **NEEDS APPROVAL** |
| **D5** | Billing | Real payment (Razorpay/Stripe) / Usage tracking only | Usage tracking only in MVP. No real payments. | **NEEDS APPROVAL** |

> Coding agent must NOT decide D1–D5 on its own. Pause and ask if any is unapproved.

---

## 3. Core User Journeys

### Journey 1: First-Time Setup (Solo Developer)
1. User signs up with Google or email.
2. User lands on Dashboard (empty state).
3. User adds one provider API key (e.g. Gemini).
4. User creates one CostPiolet API key.
5. User sends first request through CostPiolet.
6. User sees spend, latency, and cache status on Dashboard.

**Success:** First request succeeds in under 15 minutes from signup.

### Journey 2: Save Cost via Cache (Startup Team)
1. User sends prompt: “Explain JWT in simple words.”
2. Gateway calls LLM, stores prompt embedding + answer.
3. Teammate sends: “Explain JWT simply.”
4. Gateway finds similarity > threshold, returns cached answer. No LLM call.
5. Dashboard shows cache hit-rate increasing and cost saved.

**Success:** Second similar prompt returns cached answer and shows cost saved.

### Journey 3: Survive Provider Outage
1. User configures priority: Mistral → Gemini → OpenAI.
2. Primary provider returns 500 / timeout.
3. Gateway automatically retries next provider with same prompt.
4. User still gets a response. Dashboard shows fallback event.

**Success:** User gets response despite primary provider failure.

### Journey 4: Enforce Quota
1. Admin sets quota for a key: 10,000 tokens/day.
2. App exceeds quota.
3. Gateway returns 429 with clear error: `QUOTA_EXCEEDED`.
4. Admin sees usage on Dashboard and raises quota or revokes key.

**Success:** Over-quota request is blocked with clear error, not silently billed.

---

## 4. User Stories

### Authentication
- **US-01:** As a user, I can sign up / log in with Google so I don't need to remember a password.
- **US-02:** As a user, I can log in with email + password as an alternative to Google.
- **US-03:** As a user, I stay logged in via refresh token so I don't have to log in every 15 minutes.
- **US-04:** As a user, I can log out and my refresh token is invalidated.

### API Keys
- **US-05:** As a user, I can add my own provider API keys (OpenAI / Gemini / Mistral) so CostPiolet can call LLMs on my behalf.
- **US-06:** As a user, I can create a CostPiolet API key to use in my own app.
- **US-07:** As a user, I can revoke / regenerate a CostPiolet API key if it leaks.
- **US-08:** As a user, I can set a daily token quota per CostPiolet key.

### Gateway
- **US-09:** As a developer, I can send a chat completion request through CostPiolet with the same shape as a normal LLM request.
- **US-10:** As a developer, I can receive streaming responses so my UI feels real-time.
- **US-11:** As a developer, I get a clear error if my key is invalid, quota exceeded, or all providers fail.

### Caching
- **US-12:** As a user, I can enable / disable semantic cache per key.
- **US-13:** As a user, I can see cache hit-rate and cost saved on the Dashboard.

### Dashboard
- **US-14:** As a user, I can see total spend, total requests, avg latency, and cache hit-rate for today / 7 days / 30 days.
- **US-15:** As a user, I can see provider health (UP / DOWN / Slow).
- **US-16:** As a user, I can see recent requests with model, tokens, cost, cache status, and latency.

### Admin
- **US-17:** As an admin, I can view all keys and their usage.
- **US-18:** As an admin, I can revoke any key.

> Out-of-scope stories are listed in Section 11. Do not implement them in MVP.

---

## 5. Features and Functional Requirements

### 5.1 Authentication (Must-Have)
- **FR-AUTH-01:** Google OAuth login.
- **FR-AUTH-02:** Email + password login. Passwords hashed with bcrypt.
- **FR-AUTH-03:** Access token: JWT, 15 min expiry. Refresh token: 7 days, stored hashed, rotatable.
- **FR-AUTH-04:** `POST /auth/refresh` issues new access token if refresh token is valid and not revoked.
- **FR-AUTH-05:** `POST /auth/logout` revokes refresh token.
- **FR-AUTH-06:** All protected routes require valid access token.

### 5.2 Provider Keys (Must-Have)
- **FR-PROV-01:** User can add provider keys for OpenAI, Gemini, Mistral. Keys stored encrypted at rest.
- **FR-PROV-02:** User can set provider priority order (e.g. Mistral → Gemini → OpenAI).
- **FR-PROV-03:** User can test a provider key (single test call, shows success / failure).
- **FR-PROV-04:** User can delete a provider key. Deleting must not delete usage history.

### 5.3 CostPiolet Keys (Must-Have)
- **FR-KEY-01:** User can create multiple CostPiolet keys, each with a name.
- **FR-KEY-02:** Each key has: daily token quota, semantic cache on/off, allowed models (optional).
- **FR-KEY-03:** Keys are shown only once at creation. After that only masked prefix is shown.
- **FR-KEY-04:** User can revoke a key. Revoked keys return 401 immediately.
- **FR-KEY-05:** User can regenerate a key.

### 5.4 Gateway — Chat Completion (Must-Have)
- **FR-GW-01:** Endpoint: `POST /v1/chat/completions` accepts `model`, `messages`, `stream` (true/false), `max_tokens` (optional).
- **FR-GW-02:** Auth via `Authorization: Bearer <CostPiolet_Key>`.
- **FR-GW-03:** Flow: Validate key → Check quota → Check cache → Route to provider → Return response → Log usage.
- **FR-GW-04:** If cache hit and similarity >= threshold (default 0.92), return cached answer with `cached: true` and `cache_similarity` in response metadata. Do not call LLM.
- **FR-GW-05:** If provider fails (5xx / timeout / 429), try next provider in priority order. Max 2 fallbacks per request.
- **FR-GW-06:** If all providers fail, return 502 with `error.code = ALL_PROVIDERS_FAILED` and a human-readable message.
- **FR-GW-07:** Streaming: If `stream: true`, proxy provider stream to client without buffering full response. Cache write happens after stream completes.
- **FR-GW-08:** Non-streaming: Return full response with `usage` (prompt_tokens, completion_tokens, total_tokens), `cost_usd`, `latency_ms`, `provider`, `model`, `cached`.

### 5.5 Semantic Cache (Must-Have)
- **FR-CACHE-01:** On cache miss, store prompt embedding + prompt text + answer + model + tokens.
- **FR-CACHE-02:** On new request, compute embedding and search pgvector for nearest neighbour within same key's cache scope.
- **FR-CACHE-03:** Cache is per CostPiolet key. One key's cache must never be returned to another key.
- **FR-CACHE-04:** Cache threshold configurable per key, default 0.92. Range 0.80–0.99.
- **FR-CACHE-05:** User can clear cache for a key.

### 5.6 Quota and Rate Limiting (Must-Have)
- **FR-QUOTA-01:** Daily token quota enforced per CostPiolet key using Redis. Resets at midnight UTC.
- **FR-QUOTA-02:** Rate limit: 60 requests/minute per key by default (configurable). Uses Redis Token Bucket.
- **FR-QUOTA-03:** On quota exceeded, return 429 with `error.code = QUOTA_EXCEEDED`. On rate limit, return 429 with `error.code = RATE_LIMITED`.
- **FR-QUOTA-04:** Quota check happens before LLM call. No LLM call should happen for over-quota keys.

### 5.7 Usage, Billing, and Analytics (Must-Have)
- **FR-USE-01:** Every gateway request logs: key_id, provider, model, prompt_tokens, completion_tokens, cost_usd, latency_ms, cached (bool), status.
- **FR-USE-02:** Cost is calculated from a configurable pricing table (per 1M tokens per model). Pricing table is in code/config, not hardcoded per request.
- **FR-USE-03:** Dashboard aggregates: total requests, total tokens, total cost, avg latency, cache hit-rate, cost saved (estimated as cost of cached requests if they had hit LLM).
- **FR-USE-04:** Recent requests list is paginated, newest first, filterable by key and provider.

### 5.8 Prompt-Injection Filter (Must-Have, Basic)
- **FR-SEC-01:** Basic blocklist + pattern check for common injection phrases (e.g. “ignore previous instructions”, “reveal system prompt”).
- **FR-SEC-02:** If flagged, return 400 with `error.code = PROMPT_BLOCKED`. Do not call LLM.
- **FR-SEC-03:** Filter must be conservative. False positives are worse than misses in MVP. Log flagged prompts for review.

### 5.9 Local Fallback — Ollama (Should-Have)
- **FR-OLL-01:** If all cloud providers fail and Ollama is configured, route to local Ollama model as last resort.
- **FR-OLL-02:** Ollama is opt-in. If not configured, skip it and return 502.

### 5.10 Playground (Should-Have)
- **FR-PLAY-01:** User can type a prompt, choose a model, send via CostPiolet, and see response + cost + latency + cached flag.
- **FR-PLAY-02:** Playground uses the user's own selected CostPiolet key.

---

## 6. Non-Functional Requirements

### 6.1 Performance
- **NFR-P-01:** p95 latency for cached responses: < 300 ms (excluding embedding time).
- **NFR-P-02:** p95 latency for non-cached, non-streaming responses: < provider latency + 250 ms overhead.
- **NFR-P-03:** Dashboard initial load: < 2 seconds on broadband.
- **NFR-P-04:** Gateway must handle 50 concurrent requests without error in load test (k6).

### 6.2 Reliability
- **NFR-R-01:** Fallback must succeed if at least one configured provider is healthy.
- **NFR-R-02:** No duplicate billing for a single request. Usage is logged exactly once per request, even if fallback occurs.
- **NFR-R-03:** If Redis is down, gateway must still work (degrade: no cache, no rate limit) but log a warning. It must NOT crash.

### 6.3 Security
- **NFR-S-01:** Provider API keys and refresh tokens stored encrypted at rest. Never returned in API responses. Never logged.
- **NFR-S-02:** CostPiolet keys stored as hashes. Only prefix shown after creation.
- **NFR-S-03:** All endpoints use HTTPS in production. No secrets in frontend code or git.
- **NFR-S-04:** Rate limiting and quota enforcement on all gateway endpoints.
- **NFR-S-05:** Input validation on all endpoints (Zod). Invalid input returns 400, not 500.

### 6.4 Scalability
- **NFR-SC-01:** Stateless gateway. Any number of gateway instances can run behind a load balancer.
- **NFR-SC-02:** Cache and quota state lives in Redis / Postgres, not in-memory per instance.

### 6.5 Observability
- **NFR-O-01:** Structured JSON logs for every gateway request: request_id, key_id, provider, model, latency, status.
- **NFR-O-02:** Health endpoint: `GET /health` returns 200 with DB + Redis status.

### 6.6 Usability and Accessibility
- **NFR-U-01:** Dashboard works on desktop and mobile. Mobile view must not break tables — use cards on small screens.
- **NFR-U-02:** All errors show a human-readable message, not a stack trace.
- **NFR-U-03:** Empty states must guide the user to the next action (see Section 9).

---

## 7. Pages / Screens

### 7.1 Public
| Page | Purpose | Key Elements |
| :--- | :--- | :--- |
| **Landing** | Explain product in 10 seconds | Headline, 3 benefits, CTA: Get Started, Live Demo link |
| **Login / Signup** | Auth | Google button, Email + Password form, Forgot password link (see Out-of-Scope) |

### 7.2 Authenticated — Dashboard App
| Page | Purpose | Key Elements |
| :--- | :--- | :--- |
| **Dashboard (Home)** | Overview | KPI cards: Spend, Requests, Cache Hit-Rate, Avg Latency. Cost chart (7/30 days). Provider health. Recent requests table. |
| **Playground** | Try gateway | Prompt box, model selector, key selector, Send button, Response + Cost + Latency + Cached badge. |
| **API Keys** | Manage CostPiolet keys | Create key form (name, quota, cache on/off), Keys table (name, prefix, quota, status, Revoke / Regenerate). One-time key display modal. |
| **Providers** | Manage provider keys | Add provider key form, Priority order drag / up-down, Test button, Delete. Health status per provider. |
| **Usage / Logs** | Audit | Paginated request logs, filters by key / provider / cached, cost per row. |
| **Settings** | Account | Profile (name, email), Cache threshold default, Change password, Danger zone: Delete account. |

### 7.3 Navigation
- Sidebar: Dashboard, Playground, API Keys, Providers, Usage, Settings.
- Top bar: Workspace name, User avatar, Logout.
- Mobile: Bottom nav or collapsible sidebar.

---

## 8. Roles and Permissions

| Role | Who | Can Do | Cannot Do |
| :--- | :--- | :--- | :--- |
| **Owner** | Account creator | Everything: manage keys, providers, settings, delete account | — |
| **Member** | Teammate (Post-MVP) | Use gateway, view dashboard, use Playground | Cannot manage provider keys or billing / delete account |
| **Viewer** | Read-only (Post-MVP) | View dashboard and logs | Cannot create keys or send Playground requests |

> **MVP Scope:** Only **Owner** exists. Member / Viewer are Post-MVP. Do not build role management in MVP. If code needs a role field, default to Owner and do not expose role UI.

| Action | Owner (MVP) |
| :--- | :--- |
| Create / revoke CostPiolet key | Yes |
| Add / delete provider key | Yes |
| View usage / dashboard | Yes |
| Use Playground | Yes |
| Change settings | Yes |

---

## 9. Data Requirements

### 9.1 Entities

**User**
- id, email, name, avatar_url, auth_provider (google / email), password_hash (nullable for Google), created_at, updated_at

**RefreshToken**
- id, user_id, token_hash, expires_at, revoked_at, created_at

**ProviderKey**
- id, user_id, provider (openai / gemini / mistral), key_encrypted, priority (int), is_active, last_tested_at, last_test_status, created_at

**CostPioletKey (ApiKey)**
- id, user_id, name, key_hash, key_prefix (e.g. `cp_...abcd`), daily_token_quota, cache_enabled (bool), cache_threshold (float, default 0.92), is_active, created_at, last_used_at

**UsageLog**
- id, api_key_id, user_id, provider, model, prompt_tokens, completion_tokens, total_tokens, cost_usd, latency_ms, cached (bool), cache_similarity (nullable), status (success / failed), error_code (nullable), created_at

**CacheEntry**
- id, api_key_id, prompt_text, prompt_embedding (vector), answer_text, model, tokens_saved_estimate, created_at

**Pricing**
- Config, not a user table: model → input_price_per_1M, output_price_per_1M, currency. Editable via config file / env.

### 9.2 Data Rules
- **DR-01:** Cache entries are scoped to `api_key_id`. Never return another key's cache.
- **DR-02:** Deleting a provider key does not delete UsageLogs.
- **DR-03:** Revoking a CostPiolet key does not delete its UsageLogs or CacheEntries. It only blocks future requests.
- **DR-04:** Cost is computed at request time from Pricing config and stored in UsageLog. Recalculating history on pricing change is out-of-scope.
- **DR-05:** Personal data: Do not store full prompt text in logs beyond CacheEntry. UsageLog stores only token counts, not prompt text. *(Decision: If full prompt logging is needed for debugging, it requires explicit user approval — see D6 below.)*

### 9.3 Data Decisions Requiring Approval
| ID | Decision | Recommended | Status |
| :--- | :--- | :--- | :--- |
| **D6** | Store full prompt text in logs? | No — store only in CacheEntry, not in UsageLog | **NEEDS APPROVAL** |

---

## 10. Integrations

| Integration | Purpose | MVP? | Notes |
| :--- | :--- | :--- | :--- |
| **Google OAuth** | Login | Yes | Use Passport Google OAuth or provider SDK. |
| **OpenAI API** | LLM provider | Yes | Chat completions, streaming. |
| **Gemini API** | LLM provider | Yes | Chat completions, streaming. |
| **Mistral API** | LLM provider | Yes | Chat completions, streaming. |
| **Ollama (Local)** | Local fallback | Should-Have | Opt-in. Local model only. |
| **Embedding Provider** | For semantic cache | Yes | See D2. One provider in MVP. |
| **Postgres + pgvector** | Main DB + vector search | Yes | See D3. |
| **Redis** | Rate limit, cache metadata, queue | Yes | Upstash / local Redis. |
| **Docker Compose** | Local dev / demo | Yes | One command: `docker compose up`. |
| **AWS (EC2 + S3 + CloudFront)** | Production deploy | Week 3 | See D4. Not required for MVP logic. |
| **Razorpay / Stripe** | Real payments | No | Out-of-scope for MVP. See D5. |
| **GitHub** | CI only | Yes | CI runs tests. No GitHub App in CostPiolet. |

### 10.1 External API Failure Handling
- Provider 5xx / timeout / 429 → try next provider. Log fallback event.
- Embedding provider failure → skip cache for that request, call LLM directly, log warning.
- Redis failure → degrade gracefully (see NFR-R-03), do not crash gateway.

---

## 11. Loading, Empty, and Error States

### 11.1 Loading States
- **Dashboard:** Skeleton cards for KPIs, skeleton chart. No blank white screen. No spinner covering whole page.
- **Playground:** Send button shows “Thinking…” + streaming text appears incrementally. Do not block input while streaming.
- **Keys / Providers / Usage:** Table skeleton rows while loading.
- **Gateway (API):** No loading UI. Streaming must start within 2 seconds or return 504 with `GATEWAY_TIMEOUT`.

### 11.2 Empty States
| Screen | Empty State Message | Primary Action |
| :--- | :--- | :--- |
| **Dashboard (no requests yet)** | “No requests yet. Send your first request through CostPiolet.” | Button: “View API Keys” |
| **API Keys (none)** | “No API keys yet. Create one to start using CostPiolet.” | Button: “Create API Key” |
| **Providers (none)** | “No provider connected. Add your OpenAI / Gemini / Mistral key.” | Button: “Add Provider Key” |
| **Usage (no logs)** | “No usage yet. Your requests will appear here.” | Button: “Open Playground” |
| **Playground (no response yet)** | “Try a prompt — e.g. Explain JWT in simple words.” | — |

> Every empty state must have one clear next-action button. No dead ends.

### 11.3 Error States

**Frontend Errors:**
- **401 Unauthorized:** “Session expired. Please log in again.” → Redirect to Login.
- **403 Forbidden:** “You don't have permission to do this.”
- **404 Not Found:** “Page not found.” + Button: “Go to Dashboard.”
- **429 Rate Limited:** “Too many requests. Try again in a minute.”
- **500 Server Error:** “Something went wrong. Please try again.” + Button: “Retry”. Never show stack trace.

**Gateway API Errors (JSON):**
```json
{
  "error": {
    "code": "QUOTA_EXCEEDED",
    "message": "Daily token quota exceeded for this key."
  }
}
```

| Code | HTTP | When |
| :--- | :--- | :--- |
| `INVALID_API_KEY` | 401 | CostPiolet key missing / revoked / wrong |
| `QUOTA_EXCEEDED` | 429 | Daily token quota reached |
| `RATE_LIMITED` | 429 | Too many requests per minute |
| `PROMPT_BLOCKED` | 400 | Prompt-injection filter triggered |
| `INVALID_REQUEST` | 400 | Missing `model` / `messages`, invalid JSON |
| `ALL_PROVIDERS_FAILED` | 502 | All providers + Ollama failed |
| `GATEWAY_TIMEOUT` | 504 | Provider took too long |

---

## 12. MVP Scope

### 12.1 MVP — Must Build
- [ ] Google + Email auth with JWT Access (15 min) + Refresh (7 days)
- [ ] Provider keys: OpenAI, Gemini, Mistral + priority order + test
- [ ] CostPiolet keys: Create / Revoke / Regenerate, per-key quota, cache on/off
- [ ] Gateway: `POST /v1/chat/completions` — non-streaming + streaming, fallback (max 2), quota + rate limit
- [ ] Semantic cache: embedding + pgvector, threshold 0.92 default, per-key scoped
- [ ] Usage logging + cost calculation from pricing config
- [ ] Dashboard: KPIs, cost chart, provider health, recent requests
- [ ] Playground: Prompt + model + key → response + cost + latency + cached badge
- [ ] API Keys page, Providers page, Usage page, Settings page
- [ ] Prompt-injection basic filter
- [ ] Docker Compose local setup
- [ ] Health endpoint + structured logs
- [ ] Tests: Auth, quota, cache hit/miss, fallback (unit + integration)

### 12.2 Should-Have (If Time Permits, Still in Scope)
- [ ] Ollama local fallback
- [ ] Cache clear per key
- [ ] Forgot password (email link)

### 12.3 Out-of-Scope — Do NOT Build in MVP
- Real payments, Razorpay / Stripe, invoices
- Multi-tenant organisations, Member / Viewer roles, team invites
- SSO / SAML, 2FA, SOC2 / HIPAA
- Prompt library, prompt versioning, prompt editor
- LLM fine-tuning, evaluation / eval platform (that's Project 2 — PromptLens)
- Advanced analytics: per-user breakdown, export to CSV, alerts / webhooks
- Multi-region, Kubernetes production deploy (Docker Compose + single EC2 is enough for MVP demo)
- Mobile app
- Full prompt history / prompt logging beyond CacheEntry (see D6)

> Coding agent: If a feature is in Out-of-Scope, do not build it even if it seems easy. Flag it instead.

---

## 13. Success Criteria

### 13.1 Demo Success (Must Pass)
- [ ] New user can sign up → add provider key → create CostPiolet key → send first request in < 15 minutes.
- [ ] Two similar prompts: second returns `cached: true` and dashboard shows cost saved.
- [ ] Kill primary provider (or mock failure): request still succeeds via fallback.
- [ ] Over-quota key returns 429 `QUOTA_EXCEEDED` and does not call LLM.
- [ ] Dashboard shows correct spend, cache hit-rate, and latency for the demo run.

### 13.2 Technical Success
- [ ] All MVP tests pass. No skipped tests.
- [ ] `docker compose up` starts full app locally with no manual steps beyond `.env`.
- [ ] k6 load test: 50 concurrent requests, error rate < 1% (excluding provider failures).
- [ ] No provider API keys or secrets in logs or git history.

### 13.3 Product Success
- [ ] At least one real user (not the builder) can use the demo without help.
- [ ] README explains problem, setup, and demo in under 5 minutes of reading.

---

## 14. Open Questions for Owner

1. **Q1:** Confirm product name spelling: CostPiolet or CostPilot? (See D1)
2. **Q2:** Confirm embedding provider (D2) and primary DB (D3).
3. **Q3:** Confirm AWS deploy is Week 3, not MVP Day 1. (See D4)
4. **Q4:** Confirm no real payments in MVP. Usage tracking only. (See D5)
5. **Q5:** Confirm full prompt text is NOT stored in UsageLog. (See D6)
6. **Q6:** What is the default daily quota for a new key? Recommended: 10,000 tokens/day.

> Coding agent must not start coding until Q1–Q6 are answered or explicitly marked as “use recommended”.

---

## 15. Appendix — Glossary

| Term | Meaning |
| :--- | :--- |
| **Gateway** | Single entry point that forwards LLM requests to providers. |
| **Semantic Cache** | Cache that matches by meaning, not exact text. “Explain JWT simply” matches “Explain JWT in simple words”. |
| **Fallback** | If one provider fails, try the next one automatically. |
| **Token** | Unit of LLM usage. Cost is charged per token. |
| **Quota** | Max tokens a key can use per day. |
| **pgvector** | Postgres extension for storing and searching vector embeddings. |
| **Token Bucket** | Rate-limit algorithm. Each key has a bucket that refills over time. |
| **SSE / Streaming** | Server sends response in small chunks as they arrive, instead of all at once. |

---

*End of PRD — CostPiolet v1.0*

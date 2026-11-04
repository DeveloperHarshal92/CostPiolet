# FEATURE — Phase 2: Database + Prisma

> **Status:** Completed & Verified — All 7 tasks implemented, 30 tests passing. Ready for Phase 3.
> **Source:** PRD.md + DATABASE.md + ARCHITECTURE.md + AGENTS.md + IMPLEMENTATION_PLAN.md
> **Rule:** Is file ke bahar koi feature / table / endpoint nahi banega.

---

## 1. Feature kya hai? (Ek line me)

Postgres me 6 tables banana — Prisma se. Raw SQL user kabhi nahi likhega.

> **Mongo wale ke liye:** Prisma = Mongoose. `schema.prisma` = Mongoose schema. `prisma.user.findUnique()` = `User.findOne()`.

---

## 2. Goal

- Saare 6 tables migration se bane, constraints + indexes ke saath.
- Seed idempotent ho — dobara chalane pe duplicate na bane.
- `/health` asli DB check kare, crash na kare.

---

## 3. Kya Banana Hai / Tasks

| # | Task | Detail |
| :--- | :--- | :--- |
| 2.1 | Extensions | `pgcrypto`, `citext`, `vector` enable. `vector` missing ho to migration fail. |
| 2.2 | Prisma Schema | 6 models — `User`, `RefreshToken`, `ProviderKey`, `ApiKey`, `UsageLog`, `CacheEntry`. Types + defaults DATABASE.md Sec 3 ke hisab se. |
| 2.3 | Constraints | PK, FK (ON DELETE rules), UNIQUE, CHECKs — DATABASE.md Sec 5 ke hisab se. |
| 2.4 | Indexes | Saare ordinary indexes DATABASE.md Sec 6 se. **HNSW index** `cache_entries.prompt_embedding` pe (`m=16`, `ef_construction=64`, `vector_cosine_ops`) post-seed stage ke liye deferred hai (DATABASE.md Sec 10.1 timing authority). |
| 2.5 | Migration | `prisma migrate dev` clean chale fresh DB pe. Backward-compatible only. |
| 2.6 | Seed (dev only) | Idempotent (upsert). Demo user + demo CostPiolet key. Demo key ek baar console me. Prod empty start hoga. |
| 2.7 | Prisma Client | `src/lib/prisma.ts` me single instance. Baaki sab isi se import karenge. |

---

## 4. Tables — 6 Hi, Isse Zyada Nahi

| Table | Mongo me kya hota | Kaam |
| :--- | :--- | :--- |
| `users` | users collection | User ka profile |
| `refresh_tokens` | sessions | Ek row = ek login / device |
| `provider_keys` | provider keys | User ke OpenAI/Gemini/Mistral keys (encrypted) |
| `api_keys` | api keys | CostPiolet keys jo app me daalte hai (hashed) |
| `usage_logs` | logs | Ek row = ek request. Billing + Dashboard ka source. **Isme `prompt_text` KABHI NAHI.** |
| `cache_entries` | cache | Ek row = ek cached prompt + answer. **Prompt text SIRF yahan.** |

---

## 5. Files / Modules

| File | Kaam |
| :--- | :--- |
| `apps/api/prisma/schema.prisma` | 6 models |
| `apps/api/prisma/migrations/*` | Tables + CHECKs + Indexes |
| `apps/api/prisma/seed.ts` | Dev seed |
| `apps/api/src/lib/prisma.ts` | Single Prisma instance |
| `apps/api/src/modules/health/service.ts` | `/health` me DB check |
| `apps/api/tests/database.test.ts` | Schema + constraint tests |
| `apps/api/package.json` | Sirf `@prisma/client` + `prisma` add |

**Nahi chhedna:** `apps/web/*`, Auth / Gateway / Cache ka code. Ye Phase 2 nahi hai.

---

## 6. Dependencies / Pehle Kya Chahiye

- Phase 1 complete (monorepo scaffold, Docker, config, `/health`).
- Embedding provider confirm — `vector(768)` Gemini approved.

---

## 7. Database / API Changes

- **Database:** 6 tables banti hai. Koi data nahi, sirf dev seed.
- **API:** Koi naya endpoint nahi. Sirf `/health` ab asli DB check karta hai.

---

## 8. Rules / Constraints

- Raw SQL nahi likhna — sirf cache search wala query exception hai (Phase 6 me).
- Raw secret kabhi store nahi: Provider key = encrypted, CostPiolet key = hashed, Refresh token = hashed.
- `usage_logs` me `prompt_text` nahi — kabhi bhi.
- `api_keys` ka hard-delete nahi — sirf revoke (Phase 4 me).
- Koi naya dependency nahi — sirf Prisma.

---

## 9. Tests Required

- [ ] Migration fresh DB pe clean chale.
- [ ] Seed dobara chalane pe duplicate na bane.
- [ ] UNIQUE reject kare: `users.email`, `api_keys.key_hash`, `provider_keys (user_id, provider)`.
- [ ] CHECK reject kare: `cache_threshold` 0.80–0.99 ke bahar, `total_tokens != prompt + completion`.
- [ ] User delete → `refresh_tokens`, `provider_keys`, `api_keys`, `usage_logs` CASCADE delete.
- [ ] `usage_logs` me `prompt_text` field hi na ho.

---

## 10. Completion Criteria

- [ ] `npx prisma migrate dev` fresh DB pe success.
- [ ] Seed idempotent.
- [ ] Saare tests pass.
- [ ] `/health` me `db: ok` aaye.

---

## 11. Commands (Teri Machine Pe)

```bash
cd costpiolet/apps/api
npm install
npx prisma migrate dev --name init
npm run db:seed
npm test
curl http://localhost:3000/health
```

---

*End of FEATURE.md — Phase 2*

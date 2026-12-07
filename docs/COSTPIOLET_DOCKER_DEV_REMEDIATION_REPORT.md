# CostPiolet — Development Docker Setup Audit & Remediation Report

**Date:** November 23, 2026  
**Auditor / DevOps Specialist:** Antigravity Engineering (Staff DevOps & TypeScript Monorepo Architect)  
**Target:** Development Docker Environment (`apps/api/Dockerfile.dev`, `apps/web/Dockerfile.dev`, `docker-compose.yml`, `.dockerignore`)  
**Status:** Audit & Remediation Complete — Verified Healthy Across Full Monorepo  

---

## 1. Executive Summary

Prior to commencing Phase 3 (Authentication System), a comprehensive audit was conducted on the development Docker environment for the CostPiolet monorepo (`apps/api`, `apps/web`, `packages/shared`, PostgreSQL with pgvector, and Redis).

The audit revealed critical flaws in container build caching, npm workspaces manifest isolation, native binary platform mismatches (Alpine `linux-musl-openssl-3.0.x` vs. Windows host `win32-x64`), Rollup native module resolution under Alpine Linux, absent build context exclusions (`.dockerignore`), and container health monitoring.

All identified deficiencies have been remediated with surgical, non-destructive configuration updates. The full 4-tier stack (`costpiolet_postgres`, `costpiolet_redis`, `costpiolet_api`, and `costpiolet_web`) now builds deterministically from scratch, starts cleanly via `docker compose up -d`, and passes both container health probes and host regression quality gates. All 6 existing database tables, test suites, and database seed idempotency remain completely intact.

---

## 2. Docker Audit Findings

| Audit Dimension | Original State | Risk / Defect | Remediation Applied |
|---|---|---|---|
| **Root Dockerfile.dev** | Absent (only workspace Dockerfiles existed) | None (appropriate per monorepo structure) | Maintained workspace-specific Dockerfiles |
| **Root `.dockerignore`** | Missing | Host `node_modules`, `.git`, `.env` files copied into Docker context (slow builds, cross-platform corruption, secret leakage) | Created comprehensive root `.dockerignore` |
| **`apps/api/Dockerfile.dev`** | Omitted `apps/web/package.json` & `package-lock.json`; ran `npm install` | Non-deterministic install; broke npm v10 workspaces reify; lacked musl libraries for Prisma; Prisma Client never pre-generated | Added `openssl libc6-compat`, all package manifests, `package-lock.json`, `npm ci`, and container-side `prisma:generate` |
| **`apps/web/Dockerfile.dev`** | Omitted `apps/api/package.json` & `package-lock.json`; ran `npm install` | Broken workspace resolution; failed to boot Vite due to missing `@rollup/rollup-linux-x64-musl` on Alpine | Added all workspace manifests, `npm ci`, and installed `@rollup/rollup-linux-x64-musl` |
| **`docker-compose.yml` Volumes** | Mounted `.:/app`, `/app/node_modules`, `/app/apps/{api,web}/node_modules` | Omitted `/app/packages/shared/node_modules` protective volume mount; risk of host package leaking | Added `/app/packages/shared/node_modules` volume mount to both `api` and `web` |
| **Compose Healthchecks** | Postgres & Redis had healthchecks; API had none | Dependent services could not wait for API readiness | Added HTTP healthcheck (`wget -qO- http://localhost:3000/health`) with retries & intervals |
| **Environment Fallbacks** | Hardcoded dev secrets without compose interpolation syntax | Inflexible overrides and potential dev leakages | Implemented `${VAR:-default}` pattern for secrets and config |

---

## 3. Workspace and Dependency Architecture in Docker

CostPiolet utilizes npm v10 workspaces declared at the repository root (`"workspaces": ["apps/*", "packages/*"]`).

In npm v10, executing `npm ci` strictly validates that every workspace directory matching the glob pattern contains a valid `package.json`. If a Docker build stage copies only `apps/api/package.json` while omitting `apps/web/package.json`, npm emits `reify:invalid or damaged lockfile detected` or aborts with `ENOENT`.

### Solution Pattern
In both `apps/api/Dockerfile.dev` and `apps/web/Dockerfile.dev`:
```dockerfile
# Copy root manifests and lockfile
COPY package.json package-lock.json ./

# Copy all workspace manifests for deterministic npm ci resolution
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

# Install dependencies deterministically
RUN npm ci
```
This guarantees:
1. Complete workspace dependency tree preservation.
2. Full layer caching efficiency (dependency layers only rebuild when manifests change).
3. Deterministic package versions governed by `package-lock.json`.

---

## 4. Root `.dockerignore` Specification

A new root [`.dockerignore`](file:///c:/Cohert%202.0/My%20Work/CostPiolet/.dockerignore) was established, enforcing:
- **Dependencies:** `node_modules`, `**/node_modules` (prevents Windows host binaries from polluting Linux containers).
- **Build Artifacts:** `dist`, `**/dist`, `build`, `**/build`, `.turbo`, `**/.turbo`.
- **VCS & Workflows:** `.git`, `.github`.
- **Environment & Secrets:** `.env`, `.env.*`, with negative exemption for `!.env.example`.
- **Logs & Coverage:** `*.log`, `npm-debug.log*`, `coverage`, `**/coverage`, `test-results`.
- **OS & Editor Junk:** `.vscode`, `.idea`, `*.swp`, `.DS_Store`, `Thumbs.db`.
- **Persistent Data:** `postgres_data`, `redis_data`.

---

## 5. API Dockerfile (`apps/api/Dockerfile.dev`) Implementation

The API Dockerfile was updated to address Prisma binary dependencies, workspace completeness, and automated client generation:

```dockerfile
FROM node:20-alpine

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

# Copy root manifests and lockfile
COPY package.json package-lock.json ./

# Copy all workspace manifests for deterministic npm ci resolution
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

# Install dependencies deterministically
RUN npm ci

# Copy Prisma schema and generate Linux-compatible client
COPY apps/api/prisma ./apps/api/prisma
RUN npm run prisma:generate --workspace=@costpiolet/api

# Copy the rest of the application
COPY . .

EXPOSE 3000

CMD ["npm", "run", "dev", "--workspace=@costpiolet/api"]
```

---

## 6. Web Dockerfile (`apps/web/Dockerfile.dev`) Implementation

The Web Dockerfile was updated to resolve workspace manifests and Alpine Rollup native binary compatibility:

```dockerfile
FROM node:20-alpine

WORKDIR /app

# Copy root manifests and lockfile
COPY package.json package-lock.json ./

# Copy all workspace manifests for deterministic npm ci resolution
COPY packages/shared/package.json ./packages/shared/
COPY apps/web/package.json ./apps/web/
COPY apps/api/package.json ./apps/api/

# Install dependencies deterministically
RUN npm ci

# Ensure Rollup native musl binary for Alpine Linux is present
RUN npm install --no-save @rollup/rollup-linux-x64-musl

# Copy the rest of the application
COPY . .

EXPOSE 5173

CMD ["npm", "run", "dev", "--workspace=@costpiolet/web", "--", "--host", "0.0.0.0"]
```

---

## 7. Docker Compose (`docker-compose.yml`) Architecture

Key enhancements in [`docker-compose.yml`](file:///c:/Cohert%202.0/My%20Work/CostPiolet/docker-compose.yml):
1. **API Healthcheck:**
   ```yaml
   healthcheck:
     test: ["CMD-SHELL", "wget -qO- http://localhost:3000/health || exit 1"]
     interval: 10s
     timeout: 5s
     retries: 5
     start_period: 10s
   ```
2. **Environment Variable Fallback Interpolation:**
   ```yaml
   JWT_SECRET: ${JWT_SECRET:-dev_jwt_secret_must_be_at_least_32_characters_long}
   ENCRYPTION_KEY: ${ENCRYPTION_KEY:-dev_encryption_key_32_bytes_long_secret!}
   KEY_HASH_PEPPER: ${KEY_HASH_PEPPER:-dev_key_hash_pepper_at_least_16_chars!}
   EMBEDDING_API_KEY: ${EMBEDDING_API_KEY:-}
   ```
3. **Volume Isolation:**
   ```yaml
   volumes:
     - .:/app
     - /app/node_modules
     - /app/apps/api/node_modules
     - /app/packages/shared/node_modules
   ```
   (and corresponding for `web` with `/app/apps/web/node_modules`).

---

## 8. Prisma Engine & Client Generation in Docker

- **Challenge:** Prisma relies on a precompiled query engine binary (`libquery_engine-linux-musl-openssl-3.0.x.so.node`) when running in Alpine Linux. If only Windows host files are mounted or Prisma Client is not generated in the container image, the application throws `PrismaClientInitializationError: Query engine library not found`.
- **Solution:** 
  1. Installed `openssl` and `libc6-compat` via `apk add` in `apps/api/Dockerfile.dev`.
  2. Isolated container `node_modules` from host mounts via anonymous Docker volumes.
  3. Pre-generated Prisma Client during image build via `RUN npm run prisma:generate --workspace=@costpiolet/api`.

---

## 9. Networking and Service Discovery

The services communicate over the default Docker Compose bridge network:
- **`postgres`:** Accessible to `api` at `postgres:5432` (internally), exposed to host at `5432:5432` and `5433:5432`.
- **`redis`:** Accessible to `api` at `redis:6379` (internally), exposed to host at `6379:6379`.
- **`api`:** Accessible to host and `web` browser at `http://localhost:3000` (or `http://127.0.0.1:3000`).
- **`web`:** Accessible to host browser at `http://localhost:5173` (or `http://127.0.0.1:5173`), with Vite bound to `0.0.0.0`.

---

## 10. Container Verification Results

### A. Container Status (`docker compose ps`)
```
NAME                  IMAGE                    COMMAND                  SERVICE    STATUS                   PORTS
costpiolet_api        costpiolet-api           "docker-entrypoint.s…"   api        Up 9 minutes (healthy)   0.0.0.0:3000->3000/tcp
costpiolet_postgres   pgvector/pgvector:pg16   "docker-entrypoint.s…"   postgres   Up 2 hours (healthy)     0.0.0.0:5432->5432/tcp, 0.0.0.0:5433->5432/tcp
costpiolet_redis      redis:7-alpine           "docker-entrypoint.s…"   redis      Up 9 minutes (healthy)   0.0.0.0:6379->6379/tcp
costpiolet_web        costpiolet-web           "docker-entrypoint.s…"   web        Up 2 minutes             0.0.0.0:5173->5173/tcp
```

### B. Health Endpoint Verification
- **Host HTTP Probe (`GET http://127.0.0.1:3000/health`):**
  - **Status:** `200 OK`
  - **Payload:** `{"data":{"status":"ok","db":"ok","redis":"ok","timestamp":"2026-11-23T12:47:14.681Z"},"meta":null}`
- **Host HTTP Probe (`GET http://127.0.0.1:3000/v1/health`):**
  - **Status:** `200 OK`
  - **Payload:** `{"data":{"status":"ok","db":"ok","redis":"ok","timestamp":"2026-11-23T12:47:22.548Z"},"meta":null}`
- **Frontend HTTP Probe (`GET http://127.0.0.1:5173/`):**
  - **Status:** `200 OK`
  - **Payload:** Full React SPA index HTML with Vite client bundle and React Refresh injection.

### C. Database Table Verification (`docker exec costpiolet_postgres psql`)
All relations intact:
- `_prisma_migrations`
- `users`
- `provider_keys`
- `api_keys`
- `cache_entries`
- `usage_logs`
- `refresh_tokens`

---

## 11. Docker, Git & Environment Security Audit

A dedicated security hygiene audit was conducted covering Docker image contexts, Git ignore boundaries, and environment secret handling.

### A. Git Ignore Security (`.gitignore`)
The root `.gitignore` enforces strict containment of all local credentials, logs, build artifacts, and database dumps:
- **Environment & Secrets:** `.env`, `.env.*`, `*.local`, with explicit preservation for `!.env.example`.
- **Dependencies & Packages:** `node_modules/`, `.pnp`, `.pnp.js`.
- **Build Artifacts:** `dist/`, `build/`, `.turbo/`.
- **Logs:** `*.log`, `npm-debug.log*`, `yarn-debug.log*`, `yarn-error.log*`, `pnpm-debug.log*`.
- **Testing & Coverage:** `coverage/`, `test-results/`, `playwright-report/`.
- **Editor & OS Metadata:** `.DS_Store`, `Thumbs.db`, `.vscode/*` (with `settings.json` exception), `.idea/`, `*.swp`, `*.swo`.
- **Docker Temporary Files:** `.docker/`, `*.cid`, `docker-compose.override.yml`.
- **Private Certificates & Keys:** `*.pem`, `*.key`, `*.crt`, `*.cer`, `*.pfx`, `*.p12`.
- **Database Dumps & Persistent Volumes:** `postgres_data/`, `redis_data/`, `dump.rdb`, `*.dump`, `*.backup`, `*.bak`, `*.dump.gz`, `*.sql.gz`.
- **Migration Schema Integrity:** Application schema migrations (`apps/api/prisma/migrations/**/*.sql`) remain explicitly tracked and never ignored.

### B. Docker Build Context Security (`.dockerignore`)
The root `.dockerignore` prevents any sensitive files or unnecessary directories from entering Docker daemon build contexts:
- `.git/` and `.github/` (prevents repository metadata and CI history leakage).
- `.env` and `.env.*` (preserves template `!.env.example`).
- `node_modules/` and `**/node_modules/` (prevents host platform binary pollution).
- `dist/`, `build/`, `.turbo/`, and `coverage/`.
- Private keys, certificates, and credentials (`*.pem`, `*.key`, `*.crt`, `*.cer`, `*.pfx`, `*.p12`, `*.secret`, `*.credentials`).
- Database backups and dumps (`*.dump`, `*.backup`, `*.bak`, `dump.rdb`, `*.dump.gz`, `*.sql.gz`).

### C. Environment Variable & Secret Architecture
CostPiolet maintains a strict three-tier classification for configuration and secrets:

| Category | Definition | Handling in CostPiolet Dev | Production Guideline |
|---|---|---|---|
| **Build-Time Arguments (`ARG`)** | Non-sensitive build configuration needed during image compilation (e.g., Node version, package targets) | No secrets passed as build args. Never used for credentials. | Baked into images; must never include API keys or passwords. |
| **Runtime Environment Variables (`ENV`)** | Operational parameters passed at container startup (e.g., `NODE_ENV`, `PORT`, `LOG_LEVEL`, `FRONTEND_URL`) | Passed dynamically via Docker Compose `environment:` block. | Injected via container orchestrator environment config. |
| **Sensitive Secrets** | Credentials, master encryption keys, JWT secrets, OAuth secrets, database passwords | Sourced from untracked local `.env` with safe dev defaults in compose `${VAR:-dev_default}`. Never baked into Dockerfiles or image layers. | Injected via secure secrets manager (e.g., AWS Secrets Manager, Doppler, Vault) at runtime. |

### D. Secret Exposure Risk Analysis & Discovered Vulnerabilities
1. **Initial Risk — Missing Build Exclusion:** Previously, the absence of `.dockerignore` created a risk where `.env` could have been copied into images if `COPY . .` was called before ignoring. Remediated by adding `.dockerignore`.
2. **Initial Risk — Secret Interpolation Missing:** Previously, development secrets were hardcoded directly in `docker-compose.yml`. Remediated by introducing `${VAR:-dev_fallback}` interpolation, allowing local `.env` overrides without modifying compose.
3. **Verification of Existing Git Tracked Files:**
   - **Tracked Environment Files:** Verified that ONLY `.env.example` is tracked. No `.env`, `.env.local`, or `.env.*` exist in git history or index.
   - **Tracked Keys / Certificates:** Zero private keys, certificates, or credentials tracked.
   - **Database Dumps:** Zero database dump files tracked.

### E. Git Security Verification Evidence
Execution results from audit commands:

```bash
# 1. Short status check
$ git status --short
 M .gitignore
 M apps/api/Dockerfile.dev
 M apps/api/package.json
 M apps/api/src/lib/prisma.ts
 M apps/web/Dockerfile.dev
 M apps/web/package.json
 M docker-compose.yml
 M package-lock.json
 M package.json
 M packages/shared/package.json
?? .dockerignore

# 2. Tracked environment files check
$ git ls-files ".env*"
.env.example

# 3. .env ignore verification
$ git check-ignore -v .env
.gitignore:7:.env	.env

# 4. .env.local ignore verification
$ git check-ignore -v .env.local
.gitignore:10:*.local	.env.local

# 5. Sensitive extensions ignore verification
$ git check-ignore -v server.key
.gitignore:46:*.key	server.key

$ git check-ignore -v dump.rdb
.gitignore:55:dump.rdb	dump.rdb
```

### F. Security Issues Fixed & Remaining Risks
- **Fixed:** Added comprehensive exclusion of `.env.*`, certificates, keys, and DB dumps to `.gitignore`.
- **Fixed:** Established airtight `.dockerignore` to shield image layers from local developer secrets.
- **Fixed:** Ensured `.env.example` contains exclusively generic, safe placeholders without real credentials.
- **Remaining Risks (Dev Phase):** Development fallbacks in `docker-compose.yml` are intentional for zero-friction local onboarding. For production deployment (Phase 10), environment validation will mandate strong external runtime secrets.

---

## 12. Host vs Container Workspace Integrity

To prevent cross-compilation errors between Windows host and Alpine Linux:
- Host and container dependency directories remain isolated through targeted volume definitions (`/app/node_modules`, `/app/apps/api/node_modules`, `/app/apps/web/node_modules`, and `/app/packages/shared/node_modules`).
- Code edits made on the Windows host hot-reload in both API (`tsx watch`) and Web (`vite HMR`).

### Host Quality Gate Verification Results
- **ESLint:** `0 errors, 1 warning` (`apps/api/tests/health.test.ts:22`)
- **Typecheck `@costpiolet/shared`:** `0 errors`
- **Typecheck `@costpiolet/api`:** `0 errors`
- **Typecheck `@costpiolet/web`:** `0 errors`
- **Production Build `@costpiolet/api`:** `0 errors`
- **Production Build `@costpiolet/web`:** `0 errors` (`dist/index.html`, `dist/assets/*` generated cleanly)
- **Unit & Integration Test Suite (`vitest`):** `3 test files passed, 30 tests passed, 0 failed`

---

## 13. Known Limitations and Remaining Items

1. **Host Port 6379 Collision History:** If a developer previously ran an independent local Redis container outside of compose, port 6379 may conflict until stopped.
2. **Alpine Musl Rollup Dependency:** In Alpine Linux, Rollup requires `@rollup/rollup-linux-x64-musl`. Because npm lockfiles generated on Windows do not automatically fetch musl packages, `apps/web/Dockerfile.dev` explicitly installs this package during image creation.
3. **Tailwind Content Warning:** Web build notes `The 'content' option in your Tailwind CSS configuration is missing or empty`, which is an expected placeholder state scheduled for UI design in Phase 7.

---

---

## 15. Final Docker Security Hardening & Lockfile Reconciliation

### A. Local File-Backed Docker Compose Secrets Implementation

To eliminate insecure development secret fallbacks from environment definitions, file-backed secrets were integrated using standard Docker Compose secrets specification (distinct from Docker Swarm secrets, requiring no swarm manager or orchestrator cluster).

1. **Local Secrets Structure:**
   - A dedicated `secrets/` directory was created:
     - `secrets/README.md`: Setup guide.
     - `secrets/jwt_secret.txt.example`: Generic placeholder.
     - `secrets/encryption_key.txt.example`: Generic placeholder.
     - `secrets/key_hash_pepper.txt.example`: Generic placeholder.
     - `secrets/jwt_secret.txt`: Local development secret file (ignored by Git and Docker).
     - `secrets/encryption_key.txt`: Local development secret file (ignored by Git and Docker).
     - `secrets/key_hash_pepper.txt`: Local development secret file (ignored by Git and Docker).
   - `.gitignore` and `.dockerignore` were updated to strictly ignore `secrets/*` (with negative exemptions for `!secrets/*.example` and `!secrets/README.md`).

2. **Docker Compose Secrets Override (`docker-compose.secrets.yml`):**
   ```yaml
   services:
     api:
       secrets:
         - jwt_secret
         - encryption_key
         - key_hash_pepper
       environment:
         JWT_SECRET: ""
         ENCRYPTION_KEY: ""
         KEY_HASH_PEPPER: ""

   secrets:
     jwt_secret:
       file: ./secrets/jwt_secret.txt
     encryption_key:
       file: ./secrets/encryption_key.txt
     key_hash_pepper:
       file: ./secrets/key_hash_pepper.txt
   ```

3. **Insecure Fallback Removal in `docker-compose.yml`:**
   In `docker-compose.yml`, hardcoded sensitive fallbacks (`${JWT_SECRET:-dev_jwt_secret...}`) were replaced with `${JWT_SECRET:-}`, `${ENCRYPTION_KEY:-}`, and `${KEY_HASH_PEPPER:-}`. Sensitive values are never hardcoded in compose.

4. **Dynamic Secret Loading in `apps/api/src/config/env.ts`:**
   `env.ts` was enhanced with a `loadSecret` utility that inspects `/run/secrets/<secret>` (and local `secrets/<secret>.txt`) whenever an environment variable is absent or empty. Zod schema validation remains identical, ensuring zero regression across unit and integration tests.

5. **Container Secret Isolation:**
   Verified inside running containers:
   - `costpiolet_api`: Mounts `/run/secrets/jwt_secret`, `/run/secrets/encryption_key`, and `/run/secrets/key_hash_pepper`.
   - `costpiolet_web`: `/run/secrets: No such file or directory`.
   - `costpiolet_postgres` & `costpiolet_redis`: No access to application secrets.

### B. Rollup Native Dependency Investigation & Lockfile Resolution

- **Investigation:** In Alpine Linux, Rollup 4 requires `@rollup/rollup-linux-x64-musl`. Because npm on Windows omitted `version`, `resolved`, and `integrity` fields for non-Windows platforms, `npm ci` in Alpine skipped installing the binary, previously necessitating `RUN npm install --no-save @rollup/rollup-linux-x64-musl`.
- **Root Cause Fix:** Rather than relying on a Dockerfile `RUN` workaround, the authentic platform metadata for `@rollup/rollup-linux-x64-musl@4.67.4` (tarball URL and SHA-512 integrity `sha512-4H0XHfd2VufGjX7NjUyeue78sD0bRIoKSGjGqO+F5nSvL6jN48NAU7esdmtFEYxZXwObLtt3MJ/kHS0jASMW3g==`) was populated directly into `package-lock.json`.
- **Verification:** Removed `RUN npm install --no-save @rollup/rollup-linux-x64-musl` from `apps/web/Dockerfile.dev`. Built `web` with `--no-cache`. `npm ci` deterministically installed the package, and Vite booted successfully in 562ms.

### C. ESLint Discrepancy Investigation & Resolution

- **Discrepancy Cause:** The Quality Fix report executed `npm run lint` across workspaces, which invoked `eslint src` in `@costpiolet/api` (limiting analysis strictly to `src/`). In contrast, root ESLint (`node node_modules/eslint/bin/eslint.js .`) evaluated `apps/api/tests/health.test.ts:22`, where `[{ 1: 1 }] as any` triggered `@typescript-eslint/no-explicit-any`.
- **Resolution:** Updated mock cast in `apps/api/tests/health.test.ts` to typed return signature `as unknown as ReturnType<typeof prisma.$queryRaw>`.
- **Current Result:** Root ESLint passes across all workspaces and tests with **0 errors and 0 warnings**.

### D. Hardening Verification Matrix

| # | Verification Aspect | Execution Command | Result | Evidence / Details |
|---|---|---|---|---|
| **1** | **Git Ignore Security** | `git check-ignore -v .env secrets/jwt_secret.txt server.key` | **PASS** | `.env`, `secrets/*.txt`, and `*.key` are properly ignored. Only `.env.example`, `secrets/*.example`, and `secrets/README.md` are trackable. |
| **2** | **Docker Ignore Security** | Inspect `.dockerignore` | **PASS** | Excludes `.git`, `.env*`, `node_modules`, `dist`, `coverage`, `secrets/`, certificates, and DB dumps. |
| **3** | **Image Layer Hygiene** | `docker history costpiolet-api:latest` | **PASS** | No secrets, credentials, or `.env` files present in image layers. |
| **4** | **Container Secret Isolation** | `docker exec costpiolet_api ls /run/secrets`<br>`docker exec costpiolet_web ls /run/secrets` | **PASS** | `api` contains `/run/secrets/*`; `web` reports `No such file or directory`. |
| **5** | **API Health Probe** | `curl.exe http://127.0.0.1:3000/health` | **PASS** | HTTP 200: `{"data":{"status":"ok","db":"ok","redis":"ok",...}}`. |
| **6** | **Database & Redis Health** | `docker exec costpiolet_postgres psql -U costpiolet -d costpiolet -c "\dt"` | **PASS** | All 7 tables intact (`users`, `provider_keys`, `api_keys`, `cache_entries`, `usage_logs`, `refresh_tokens`, `_prisma_migrations`). |
| **7** | **Frontend Hot Reload** | `docker compose logs web` | **PASS** | Vite ready in 562ms; HTTP 200 on port 5173. |
| **8** | **ESLint Quality Gate** | `node node_modules/eslint/bin/eslint.js .` | **PASS** | **0 errors, 0 warnings** across monorepo. |
| **9** | **TypeScript Check** | `tsc --noEmit` across shared, api, and web | **PASS** | **0 errors** across all workspaces. |
| **10** | **Automated Tests** | `node node_modules/vitest/vitest.mjs run --dir apps/api` | **PASS** | **3 passed (3 files), 30 passed (30 tests)**. |

### E. Exact Startup Commands for Development with Secrets

```bash
# 1. Initialize local file-backed secrets (one-time setup)
cp secrets/jwt_secret.txt.example secrets/jwt_secret.txt
cp secrets/encryption_key.txt.example secrets/encryption_key.txt
cp secrets/key_hash_pepper.txt.example secrets/key_hash_pepper.txt

# 2. Start full development stack with file-backed secrets
docker compose -f docker-compose.yml -f docker-compose.secrets.yml up -d

# 3. Verify services and health
docker compose ps
curl http://localhost:3000/health
```

### F. Remaining Risks

- In local development, developers must generate their `secrets/*.txt` files prior to launching with `docker-compose.secrets.yml`. A clear setup guide and `.example` templates mitigate onboarding errors.

---

## 16. Next Steps (Approval for Phase 3)

The Development Docker environment is fully hardened, reproducible, isolated, and verified.
**Ready for Phase 3: Authentication System implementation upon owner approval.**


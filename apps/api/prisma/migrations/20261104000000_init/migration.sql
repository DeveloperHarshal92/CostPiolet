-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateTable: users
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" CITEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "avatar_url" TEXT,
    "auth_provider" VARCHAR(20) NOT NULL,
    "password_hash" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_auth_provider_check" CHECK ("auth_provider" IN ('google', 'email')),
    CONSTRAINT "users_password_hash_check" CHECK (
        ("auth_provider" = 'email' AND "password_hash" IS NOT NULL) OR
        ("auth_provider" = 'google')
    )
);

-- CreateTable: refresh_tokens
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable: provider_keys
CREATE TABLE "provider_keys" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "key_encrypted" TEXT NOT NULL,
    "priority" SMALLINT NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_tested_at" TIMESTAMPTZ(6),
    "last_test_status" VARCHAR(20),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_keys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "provider_keys_provider_check" CHECK ("provider" IN ('openai', 'gemini', 'mistral')),
    CONSTRAINT "provider_keys_priority_check" CHECK ("priority" >= 1 AND "priority" <= 3)
);

-- CreateTable: api_keys
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "key_hash" VARCHAR(128) NOT NULL,
    "key_prefix" VARCHAR(12) NOT NULL,
    "daily_token_quota" INTEGER NOT NULL DEFAULT 10000,
    "cache_enabled" BOOLEAN NOT NULL DEFAULT true,
    "cache_threshold" REAL NOT NULL DEFAULT 0.92,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "api_keys_daily_token_quota_check" CHECK ("daily_token_quota" > 0),
    CONSTRAINT "api_keys_cache_threshold_check" CHECK ("cache_threshold" >= 0.80 AND "cache_threshold" <= 0.99)
);

-- CreateTable: usage_logs
CREATE TABLE "usage_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "api_key_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "model" VARCHAR(100) NOT NULL,
    "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "cached" BOOLEAN NOT NULL DEFAULT false,
    "cache_similarity" REAL,
    "status" VARCHAR(20) NOT NULL,
    "error_code" VARCHAR(50),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "usage_logs_total_tokens_check" CHECK ("total_tokens" = "prompt_tokens" + "completion_tokens"),
    CONSTRAINT "usage_logs_token_counts_check" CHECK ("prompt_tokens" >= 0 AND "completion_tokens" >= 0 AND "total_tokens" >= 0),
    CONSTRAINT "usage_logs_cost_usd_check" CHECK ("cost_usd" >= 0),
    CONSTRAINT "usage_logs_latency_ms_check" CHECK ("latency_ms" >= 0),
    CONSTRAINT "usage_logs_status_check" CHECK ("status" IN ('success', 'failed')),
    CONSTRAINT "usage_logs_error_code_check" CHECK (
        ("status" = 'success' AND "error_code" IS NULL) OR
        ("status" = 'failed' AND "error_code" IS NOT NULL)
    ),
    CONSTRAINT "usage_logs_cache_similarity_check" CHECK (
        ("cached" = false AND "cache_similarity" IS NULL) OR
        ("cached" = true AND "cache_similarity" IS NOT NULL AND "cache_similarity" >= 0 AND "cache_similarity" <= 1)
    )
);

-- CreateTable: cache_entries
CREATE TABLE "cache_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "api_key_id" UUID NOT NULL,
    "prompt_text" TEXT NOT NULL,
    "prompt_embedding" vector(768) NOT NULL,
    "answer_text" TEXT NOT NULL,
    "model" VARCHAR(100) NOT NULL,
    "tokens_saved_estimate" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cache_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cache_entries_tokens_saved_estimate_check" CHECK ("tokens_saved_estimate" >= 0)
);

-- CreateIndexes
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");
CREATE INDEX "refresh_tokens_user_id_revoked_at_idx" ON "refresh_tokens"("user_id", "revoked_at");

CREATE INDEX "provider_keys_user_id_priority_idx" ON "provider_keys"("user_id", "priority");
CREATE UNIQUE INDEX "provider_keys_user_id_provider_key" ON "provider_keys"("user_id", "provider");

CREATE UNIQUE INDEX "api_keys_key_hash_key" ON "api_keys"("key_hash");
CREATE INDEX "api_keys_user_id_is_active_idx" ON "api_keys"("user_id", "is_active");
CREATE INDEX "api_keys_user_id_created_at_idx" ON "api_keys"("user_id", "created_at" DESC);

CREATE INDEX "usage_logs_user_id_created_at_idx" ON "usage_logs"("user_id", "created_at" DESC);
CREATE INDEX "usage_logs_api_key_id_created_at_idx" ON "usage_logs"("api_key_id", "created_at" DESC);
CREATE INDEX "usage_logs_user_id_provider_created_at_idx" ON "usage_logs"("user_id", "provider", "created_at" DESC);
CREATE INDEX "usage_logs_user_id_cached_created_at_idx" ON "usage_logs"("user_id", "cached", "created_at" DESC);

-- Partial index for successful spend aggregates (DATABASE.md Section 6.5)
CREATE INDEX "usage_logs_user_id_created_at_success_idx" ON "usage_logs"("user_id", "created_at" DESC) WHERE "status" = 'success';

CREATE INDEX "cache_entries_api_key_id_created_at_idx" ON "cache_entries"("api_key_id", "created_at" DESC);

-- AddForeignKeys
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "provider_keys" ADD CONSTRAINT "provider_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "api_keys"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cache_entries" ADD CONSTRAINT "cache_entries_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "api_keys"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

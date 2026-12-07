-- Additive Phase 4B migration: optional per-key model allowlist on api_keys
-- NULL = unrestricted access; non-empty array = explicit allowlist.
ALTER TABLE "api_keys" ADD COLUMN "allowed_models" TEXT[];

ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_allowed_models_check"
  CHECK ("allowed_models" IS NULL OR cardinality("allowed_models") > 0);

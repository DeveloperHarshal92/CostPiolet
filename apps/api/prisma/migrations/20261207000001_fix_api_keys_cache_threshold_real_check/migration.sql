-- Fix float4 (REAL) precision comparison for boundary value 0.99
ALTER TABLE "api_keys" DROP CONSTRAINT "api_keys_cache_threshold_check";
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_cache_threshold_check"
  CHECK ("cache_threshold" >= 0.80::real AND "cache_threshold" <= 0.99::real);

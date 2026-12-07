/**
 * Shared Cloudflare Worker Bindings type.
 *
 * Kept in a leaf module so route files and index.ts can both
 * `import type` it without introducing a runtime cycle:
 *   - index.ts declares the Hono app using Hono<{ Bindings: Env }>.
 *   - routes/*.ts reference Env on their own router generics.
 *
 * `import type` is erased at compile time, so neither side imports
 * a value from the other — only the type sits in the union.
 */

export interface Env {
  DB: D1Database;
  FRONTEND_ORIGIN?: string;
  /**
   * Community write switch (方案 §1.1). `1` (or unset) = writes allowed;
   * `0` / `false` / `off` = `POST /api/feed`, `POST /api/feed/:id/replies`
   * and `DELETE /api/feed/:id` answer `503 feed_write_disabled`, reads
   * are unaffected. Set as a Worker secret for production.
   */
  FEED_WRITE_ENABLED?: string;
  /**
   * Record write switch (方案 §0.6 / §1.2). `1` (or unset) = writes allowed;
   * `0` / `false` / `off` = `POST /api/records` and every records
   * `PATCH` / `DELETE` (both the legacy `:id` path and the
   * `by-client-key` path) answer `503 records_write_disabled`; `GET`
   * is unaffected. Set as a Worker secret for production.
   */
  RECORDS_WRITE_ENABLED?: string;
}

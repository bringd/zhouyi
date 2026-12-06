import { Hono } from "hono";
import { z } from "zod";
import { getDb, type Db } from "../db/client";
import { sharedPosts, sharedReplies, users } from "../db/schema";
import { and, eq, sql, desc, asc, isNull } from "drizzle-orm";
import {
  PUBLISH_SCHEMA,
  isAuthor,
  normalizePublishPayload,
} from "../lib/publishPayload.js";
import type { Env } from "../types.js";

/**
 * Community feed routes.
 *
 *  - GET    /api/feed            list (newest first, paginated)
 *  - POST   /api/feed            publish a new post (requires session)
 *  - GET    /api/feed/:id        one post + its replies + author nickname
 *  - POST   /api/feed/:id/replies  add a reply (requires session)
 *  - DELETE /api/feed/:id        withdraw (soft-delete) your own post
 *
 * Session is provided by the parent router's sessionMiddleware.
 *
 * Contracts (方案 §1.1):
 *  - The publish payload is a strict whitelist (`publish-schema.json`);
 *    any other key — including `userId` / `authorId` / `id` — is a
 *    `400 unknown_field` and nothing is written.
 *  - The author is always the session user; body/query author fields are
 *    never consulted.
 *  - Withdrawn posts (`deleted_at IS NOT NULL`) disappear from the list,
 *    the detail view and the reply target, and stay gone after a code
 *    rollback because the column is never dropped.
 */

const replySchema = z.object({
  content: z.string().min(1).max(500),
});

export const feedRouter = new Hono<{
  Bindings: Env;
  Variables: { userId: string; sessionId: string };
}>();

/**
 * Community write switch. Unset / `1` = writes allowed; `0`, `false` or
 * `off` = every write answers `503 feed_write_disabled` (reads unaffected).
 * Unset counts as enabled so deploying this Worker never silently stops
 * publishing — rollbacks set the secret explicitly.
 */
function feedWriteDisabled(env: Env): boolean {
  const raw = (env.FEED_WRITE_ENABLED ?? "1").trim().toLowerCase();
  return raw === "0" || raw === "false" || raw === "off";
}

function writeDisabledResponse() {
  return { error: "feed_write_disabled" } as const;
}

function asInt(value: number | string | null | undefined): number {
  return value as number;
}

function asText(value: number | string | null | undefined): string | null {
  return typeof value === "string" ? value : null;
}

const POST_COLUMNS = {
  id: sharedPosts.id,
  mainHexagramId: sharedPosts.mainHexagramId,
  changedHexagramId: sharedPosts.changedHexagramId,
  movingLine: sharedPosts.movingLine,
  question: sharedPosts.question,
  aiSummary: sharedPosts.aiSummary,
  note: sharedPosts.note,
  replyCount: sharedPosts.replyCount,
  createdAt: sharedPosts.createdAt,
  authorId: users.id,
  authorNickname: users.nickname,
};

/** One visible (not withdrawn) post with its author nickname, or null. */
async function selectVisiblePost(db: Db, id: string) {
  const rows = await db
    .select(POST_COLUMNS)
    .from(sharedPosts)
    .leftJoin(users, eq(users.id, sharedPosts.userId))
    .where(and(eq(sharedPosts.id, id), isNull(sharedPosts.deletedAt)))
    .limit(1);
  return rows[0] ?? null;
}

/** GET /api/feed — paginated list of shared posts (newest first) */
feedRouter.get("/", async (c) => {
  const limit = Math.min(
    Math.max(parseInt(c.req.query("limit") ?? "20", 10) || 20, 1),
    50,
  );
  const offset = Math.max(parseInt(c.req.query("offset") ?? "0", 10) || 0, 0);
  const db = getDb(c.env.DB);

  // Join users to attach author nickname; left-join so the post shows
  // up even if the user row is missing (shouldn't happen but be safe).
  const rows = await db
    .select(POST_COLUMNS)
    .from(sharedPosts)
    .leftJoin(users, eq(users.id, sharedPosts.userId))
    .where(isNull(sharedPosts.deletedAt))
    .orderBy(desc(sharedPosts.createdAt))
    .limit(limit)
    .offset(offset);

  // A withdrawn post must disappear immediately, so no CDN may keep a copy.
  c.header("Cache-Control", "no-store");
  return c.json({ posts: rows, limit, offset });
});

/** POST /api/feed — publish a new post */
feedRouter.post("/", async (c) => {
  if (feedWriteDisabled(c.env)) {
    return c.json(writeDisabledResponse(), 503);
  }
  const body = await c.req.json().catch(() => null);
  const result = normalizePublishPayload(body, PUBLISH_SCHEMA);
  if (!result.ok) {
    return c.json(
      result.field
        ? { error: result.error, field: result.field }
        : { error: result.error },
      400,
    );
  }
  const payload = result.payload;
  // Author identity comes from the session only — never from the body.
  const userId = c.get("userId");
  const db = getDb(c.env.DB);

  // A nickname in the payload sets the author's display name (it is
  // stored on the user row, which the feed joins for every post/reply).
  const nickname = asText(payload.nickname);
  if (nickname !== null) {
    await db.update(users).set({ nickname }).where(eq(users.id, userId));
  }

  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(sharedPosts).values({
    id,
    userId,
    mainHexagramId: asInt(payload.mainHexagramId),
    changedHexagramId: asInt(payload.changedHexagramId),
    movingLine: asInt(payload.movingLine),
    question: asText(payload.question),
    aiSummary: asText(payload.summary),
    note: asText(payload.note),
    replyCount: 0,
    createdAt: now,
  });

  // Response shape is fixed: `{ post }`, and the id only lives at `post.id`.
  const post = await selectVisiblePost(db, id);
  return c.json({ post }, 201);
});

/** GET /api/feed/:id — one post + all replies, with author nicknames */
feedRouter.get("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);

  const post = await selectVisiblePost(db, id);
  c.header("Cache-Control", "no-store");
  if (!post) return c.json({ error: "PostNotFound" }, 404);

  const replies = await db
    .select({
      id: sharedReplies.id,
      content: sharedReplies.content,
      createdAt: sharedReplies.createdAt,
      authorId: users.id,
      authorNickname: users.nickname,
    })
    .from(sharedReplies)
    .leftJoin(users, eq(users.id, sharedReplies.userId))
    .where(eq(sharedReplies.postId, id))
    .orderBy(asc(sharedReplies.createdAt));

  return c.json({ post, replies });
});

/** POST /api/feed/:id/replies — add a reply (increments reply_count) */
feedRouter.post("/:id/replies", async (c) => {
  if (feedWriteDisabled(c.env)) {
    return c.json(writeDisabledResponse(), 503);
  }
  const postId = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = replySchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "ValidationError", details: parsed.error.flatten() },
      400,
    );
  }
  const db = getDb(c.env.DB);

  // Verify post exists and is visible; 404 if not (avoid silent increments).
  const exists = await db
    .select({ id: sharedPosts.id })
    .from(sharedPosts)
    .where(and(eq(sharedPosts.id, postId), isNull(sharedPosts.deletedAt)))
    .limit(1);
  if (!exists[0]) return c.json({ error: "PostNotFound" }, 404);

  const id = crypto.randomUUID();
  const now = new Date();
  await db.insert(sharedReplies).values({
    id,
    postId,
    userId: c.get("userId"),
    content: parsed.data.content,
    createdAt: now,
  });
  // denormalized counter — keep in sync atomically
  await db
    .update(sharedPosts)
    .set({ replyCount: sql`${sharedPosts.replyCount} + 1` })
    .where(eq(sharedPosts.id, postId));

  return c.json({ id, createdAt: now.toISOString() }, 201);
});

/**
 * DELETE /api/feed/:id — withdraw (soft-delete) your own post.
 *
 * 204 on success (no body); repeating it is idempotent and keeps the first
 * `deleted_at`. 403 `not_author` for anyone else (including legacy rows with
 * no author), 401 when there is no session, 404 when the id is unknown.
 */
feedRouter.delete("/:id", async (c) => {
  if (feedWriteDisabled(c.env)) {
    return c.json(writeDisabledResponse(), 503);
  }
  const sessionUserId = c.get("userId");
  if (!sessionUserId) return c.json({ error: "unauthenticated" }, 401);

  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const rows = await db
    .select({
      userId: sharedPosts.userId,
      deletedAt: sharedPosts.deletedAt,
    })
    .from(sharedPosts)
    .where(eq(sharedPosts.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return c.json({ error: "PostNotFound" }, 404);
  if (!isAuthor(row.userId, sessionUserId)) {
    return c.json({ error: "not_author" }, 403);
  }
  if (row.deletedAt === null) {
    await db
      .update(sharedPosts)
      .set({ deletedAt: new Date().toISOString() })
      .where(eq(sharedPosts.id, id));
  }
  return c.body(null, 204);
});

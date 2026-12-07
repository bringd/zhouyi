import { Hono, type Context } from "hono";
import { z } from "zod";
import { getDb } from "../db/client";
import { records } from "../db/schema";
import { eq, and, desc } from "drizzle-orm";

/**
 * Records routes (divination history).
 * All routes require a session (mounted under sessionMiddleware).
 *
 * Two paths coexist (plan §1.2):
 *   - legacy `/api/records/:id` — TEXT row id, behaviour unchanged.
 *   - keyed  `/api/records/by-client-key/:clientKey` — the browser-generated
 *     identity key. `clientKey` is an RFC 4122 uuid, unique per user; the
 *     Worker generates one when an old client omits it.
 *
 * Writes (POST / PATCH / DELETE on both paths) are gated by the
 * `RECORDS_WRITE_ENABLED` switch; reads never are.
 */

/** Plan §1.2: lowercase hex, version 1-5, RFC 4122 variant. */
const CLIENT_KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const createSchema = z.object({
  type: z.enum(["three-number", "daily"]),
  question: z.string().max(500).optional(),
  numbers: z.tuple([z.number(), z.number(), z.number()]).optional(),
  region: z.string().max(100).optional(),
  timezone: z.string().max(100).optional(),
  mainHexagramId: z.number().int().min(1).max(64),
  movingLine: z.number().int().min(1).max(6),
  changedHexagramId: z.number().int().min(1).max(64),
  aiInterpretation: z.string().max(10_000).optional(),
  userNote: z.string().max(2_000).optional(),
  clientKey: z
    .string()
    .regex(CLIENT_KEY_RE, "clientKey must be an RFC 4122 uuid")
    .optional(),
});

const updateNoteSchema = z.object({
  userNote: z.string().max(2_000),
});

/** Only these four fields may be changed through the by-client-key PATCH. */
type PatchField = "question" | "aiInterpretation" | "userNote" | "movingLine";

const PATCH_SPECS: Record<PatchField, z.ZodTypeAny> = {
  question: z.string().max(500).nullable(),
  aiInterpretation: z.string().max(10_000).nullable(),
  userNote: z.string().max(2_000).nullable(),
  movingLine: z.number().int().min(1).max(6),
};

const PATCHABLE_KEYS = Object.keys(PATCH_SPECS) as PatchField[];

type PatchData = {
  question?: string | null;
  aiInterpretation?: string | null;
  userNote?: string | null;
  movingLine?: number;
};

type PatchResult =
  | { ok: true; data: PatchData }
  | { ok: false; error: "immutable_field" | "field_invalid"; field: string };

function parsePatchBody(body: unknown): PatchResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "field_invalid", field: "body" };
  }
  const raw = body as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!PATCHABLE_KEYS.includes(key as PatchField)) {
      return { ok: false, error: "immutable_field", field: key };
    }
  }
  const data: PatchData = {};
  for (const key of Object.keys(raw) as PatchField[]) {
    const parsed = PATCH_SPECS[key].safeParse(raw[key]);
    if (!parsed.success) {
      return { ok: false, error: "field_invalid", field: key };
    }
    if (key === "movingLine") {
      data.movingLine = parsed.data as number;
    } else {
      data[key] = parsed.data as string | null;
    }
  }
  return { ok: true, data };
}

function recordsWriteDisabled(env: {
  RECORDS_WRITE_ENABLED?: string;
}): boolean {
  const raw = (env.RECORDS_WRITE_ENABLED ?? "").trim().toLowerCase();
  return raw === "0" || raw === "false" || raw === "off";
}

function parseNumbersJson(raw: string | null): [number, number, number] | null {
  if (!raw) return null;
  try {
    const decoded: unknown = JSON.parse(raw);
    if (
      Array.isArray(decoded) &&
      decoded.length === 3 &&
      decoded.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      return decoded as [number, number, number];
    }
  } catch {
    return null;
  }
  return null;
}

type RecordRow = typeof records.$inferSelect;

/**
 * Row -> wire DTO. Additive only: every legacy field keeps its old name and
 * shape (`userId`, `numbersJson`, ISO timestamps) and gains `numbers`,
 * `clientKey` and `legacy`, so old clients ignore what they do not know.
 */
function toDto(row: RecordRow) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    numbers: parseNumbersJson(row.numbersJson),
    clientKey: row.clientKey ?? null,
    legacy: row.clientKey === null,
  };
}

type RecordsEnv = {
  Bindings: { DB: D1Database; RECORDS_WRITE_ENABLED?: string };
  Variables: {
    userId: string;
    sessionId: string;
    mode: "guest" | "registered";
  };
};

function writeDisabled(c: Context<RecordsEnv>) {
  return c.json({ error: "records_write_disabled" }, 503);
}

export const recordsRouter = new Hono<RecordsEnv>();

recordsRouter.post("/", async (c) => {
  // Per-user quota was removed (Phase 2): guests and registered users
  // can save as many records as they want. Spam/abuse protection
  // belongs at a different layer (rate limiter / abuse heuristics).
  if (recordsWriteDisabled(c.env)) return writeDisabled(c);
  const body = await c.req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "ValidationError", details: parsed.error.flatten() },
      400,
    );
  }
  const userId = c.get("userId");
  if (!userId) return c.json({ error: "unauthenticated" }, 401);
  const db = getDb(c.env.DB);
  const now = new Date();
  const id = crypto.randomUUID();
  // Old clients omit the key: mint one so every new row is keyed.
  const clientKey = parsed.data.clientKey ?? crypto.randomUUID();
  const rows = await db
    .insert(records)
    .values({
      id,
      userId,
      type: parsed.data.type,
      question: parsed.data.question ?? null,
      numbersJson: parsed.data.numbers
        ? JSON.stringify(parsed.data.numbers)
        : null,
      region: parsed.data.region ?? null,
      timezone: parsed.data.timezone ?? null,
      mainHexagramId: parsed.data.mainHexagramId,
      movingLine: parsed.data.movingLine,
      changedHexagramId: parsed.data.changedHexagramId,
      aiInterpretation: parsed.data.aiInterpretation ?? null,
      userNote: parsed.data.userNote ?? null,
      clientKey,
      createdAt: now,
      updatedAt: now,
    })
    // Same user + same key = idempotent retry: return the existing row
    // (createdAt keeps its first value) instead of a second row.
    .onConflictDoUpdate({
      target: [records.userId, records.clientKey],
      set: { updatedAt: now },
    })
    .returning();
  const row = rows[0];
  const created = row.id === id;
  return c.json(
    {
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      clientKey: row.clientKey,
      record: toDto(row),
    },
    created ? 201 : 200,
  );
});

recordsRouter.get("/", async (c) => {
  const limit = Math.min(
    Math.max(parseInt(c.req.query("limit") ?? "50", 10) || 50, 1),
    100,
  );
  const offset = Math.max(parseInt(c.req.query("offset") ?? "0", 10) || 0, 0);
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(records)
    .where(eq(records.userId, c.get("userId")))
    // id breaks createdAt ties so paging is deterministic (plan §1.2a).
    .orderBy(desc(records.createdAt), desc(records.id))
    .limit(limit)
    .offset(offset);
  return c.json({ records: rows.map(toDto), limit, offset });
});

// ---- by-client-key path (registered before the legacy `/:id` routes) ----

recordsRouter.get("/by-client-key/:clientKey", async (c) => {
  const userId = c.get("userId");
  if (!userId) return c.json({ error: "unauthenticated" }, 401);
  const clientKey = c.req.param("clientKey");
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(records)
    .where(and(eq(records.clientKey, clientKey), eq(records.userId, userId)))
    .limit(1);
  // Not found and "belongs to somebody else" share one body: no enumeration.
  if (!rows[0]) return c.json({ error: "record_not_found" }, 404);
  return c.json({ record: toDto(rows[0]) });
});

recordsRouter.patch("/by-client-key/:clientKey", async (c) => {
  if (recordsWriteDisabled(c.env)) return writeDisabled(c);
  const userId = c.get("userId");
  if (!userId) return c.json({ error: "unauthenticated" }, 401);
  const body = await c.req.json().catch(() => null);
  const patch = parsePatchBody(body);
  if (!patch.ok) {
    return c.json({ error: patch.error, field: patch.field }, 400);
  }
  const clientKey = c.req.param("clientKey");
  const db = getDb(c.env.DB);
  const updated = await db
    .update(records)
    .set({ ...patch.data, updatedAt: new Date() })
    .where(and(eq(records.clientKey, clientKey), eq(records.userId, userId)))
    .returning();
  if (!updated[0]) return c.json({ error: "record_not_found" }, 404);
  return c.json({ record: toDto(updated[0]) });
});

recordsRouter.delete("/by-client-key/:clientKey", async (c) => {
  if (recordsWriteDisabled(c.env)) return writeDisabled(c);
  const userId = c.get("userId");
  if (!userId) return c.json({ error: "unauthenticated" }, 401);
  const clientKey = c.req.param("clientKey");
  const db = getDb(c.env.DB);
  const deleted = await db
    .delete(records)
    .where(and(eq(records.clientKey, clientKey), eq(records.userId, userId)))
    .returning({ id: records.id });
  // A repeat delete is "not found" (idempotent semantics).
  if (!deleted[0]) return c.json({ error: "record_not_found" }, 404);
  return c.body(null, 204);
});

// ---- legacy id path (unchanged behaviour, additive response fields) ----

recordsRouter.get("/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(records)
    .where(and(eq(records.id, id), eq(records.userId, c.get("userId"))))
    .limit(1);
  if (!rows[0]) return c.json({ error: "RecordNotFound" }, 404);
  return c.json(toDto(rows[0]));
});

recordsRouter.patch("/:id", async (c) => {
  if (recordsWriteDisabled(c.env)) return writeDisabled(c);
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => null);
  const parsed = updateNoteSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "ValidationError", details: parsed.error.flatten() },
      400,
    );
  }
  const db = getDb(c.env.DB);
  const now = new Date();
  const updated = await db
    .update(records)
    .set({ userNote: parsed.data.userNote, updatedAt: now })
    .where(and(eq(records.id, id), eq(records.userId, c.get("userId"))))
    .returning();
  if (!updated[0]) return c.json({ error: "RecordNotFound" }, 404);
  return c.json(toDto(updated[0]));
});

recordsRouter.delete("/:id", async (c) => {
  if (recordsWriteDisabled(c.env)) return writeDisabled(c);
  const id = c.req.param("id");
  const db = getDb(c.env.DB);
  const deleted = await db
    .delete(records)
    .where(and(eq(records.id, id), eq(records.userId, c.get("userId"))))
    .returning({ id: records.id });
  if (!deleted[0]) return c.json({ error: "RecordNotFound" }, 404);
  return c.body(null, 204);
});

// PolyTrack brain store: one trained AI driver per track.
//
//   GET  /v1/brain?trackId=<id>  -> { trackId, brain, runs, bestMs, updatedAt } | null
//   GET  /v1/brain               -> { tracks: [ { trackId, runs, bestMs, updatedAt } ] }
//   PUT  /v1/brain               -> { ok: true }   body: { trackId, brain, runs, bestMs }
//   DELETE /v1/brain?trackId=<id> -> { ok: true, deleted }   (removes one track's brain)
//
// `brain` is the driver JSON the in-game trainer writes (its line, settings, and the best runs
// it drove), so the next session continues from it instead of starting over. A D1 row per
// track; the worker also creates its table on first use, which keeps a fresh deployment
// self-contained.
//
// Writes are open by default so the tool works out of the box. Set the BRAIN_KEY secret to
// require a matching x-brain-key header on PUT (and on GET, so a private brain stays private).

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, PUT, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, x-brain-key",
  "access-control-max-age": "86400",
};

// A driver with its line, settings and up to ten stored replays fits well inside this.
const MAX_BRAIN = 1024 * 1024;

const SCHEMA = `CREATE TABLE IF NOT EXISTS brains (
  track_id TEXT PRIMARY KEY,
  brain TEXT NOT NULL,
  runs INTEGER NOT NULL DEFAULT 0,
  best_ms INTEGER,
  updated_at INTEGER NOT NULL
)`;

let ready = false;

async function ensureSchema(env) {
  if (ready) return;
  await env.DB.prepare(SCHEMA).run();
  ready = true;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS },
  });

async function readJson(req) {
  try {
    return JSON.parse(await req.text());
  } catch {
    return null;
  }
}

const cleanTrack = (value) => {
  if (typeof value !== "string") return "";
  const id = value.trim().slice(0, 120);
  return /^[A-Za-z0-9_.:-]+$/.test(id) ? id : "";
};

const int = (value) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : 0;
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    const path = url.pathname.replace(/^\/+/, "").replace(/^v1\//, "").replace(/\/+$/, "");
    if (path !== "brain") return json({ error: "not found" }, 404);

    const key = env.BRAIN_KEY || "";
    if (key && req.headers.get("x-brain-key") !== key) return json({ error: "forbidden" }, 403);

    try {
      await ensureSchema(env);

      if (req.method === "GET") {
        const trackId = cleanTrack(url.searchParams.get("trackId") || "");
        if (!trackId) {
          const rows = await env.DB.prepare(
            "SELECT track_id, runs, best_ms, updated_at FROM brains ORDER BY updated_at DESC LIMIT 100",
          ).all();
          return json({
            tracks: (rows.results || []).map((r) => ({
              trackId: r.track_id,
              runs: r.runs,
              bestMs: r.best_ms,
              updatedAt: r.updated_at,
            })),
          });
        }
        const row = await env.DB.prepare(
          "SELECT brain, runs, best_ms, updated_at FROM brains WHERE track_id = ?",
        ).bind(trackId).first();
        if (!row) return json(null);
        let brain = null;
        try {
          brain = JSON.parse(row.brain);
        } catch {
          return json({ error: "stored brain is not JSON" }, 500);
        }
        return json({
          trackId, brain, runs: row.runs, bestMs: row.best_ms, updatedAt: row.updated_at,
        });
      }

      if (req.method === "PUT" || req.method === "POST") {
        const data = await readJson(req);
        if (!data) return json({ error: "body is not JSON" }, 400);
        const trackId = cleanTrack(data.trackId);
        if (!trackId) return json({ error: "missing trackId" }, 400);
        const brain = data.brain;
        const oldBrain = brain && typeof brain.weights === "object";
        const newBrain = brain && typeof brain === "object" &&
          (brain.version >= 3 || Array.isArray(brain.px));
        if (!brain || typeof brain !== "object" || (!oldBrain && !newBrain)) {
          return json({ error: "brain must be an object with weights or a driver line" }, 400);
        }
        const text = JSON.stringify(brain);
        if (text.length > MAX_BRAIN) return json({ error: "brain is too large" }, 413);
        const runs = Math.min(1e9, Math.max(0, int(data.runs) || int(brain.runs)));
        const bestMs = int(data.bestMs) || int(brain.bestMs) || null;
        await env.DB.prepare(
          `INSERT INTO brains (track_id, brain, runs, best_ms, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(track_id) DO UPDATE SET
             brain = excluded.brain,
             runs = excluded.runs,
             best_ms = excluded.best_ms,
             updated_at = excluded.updated_at`,
        ).bind(trackId, text, runs, bestMs, Date.now()).run();
        return json({ ok: true, trackId, runs, bestMs });
      }

      if (req.method === "DELETE") {
        const body = await readJson(req);
        const trackId = cleanTrack((body && body.trackId) || url.searchParams.get("trackId") || "");
        if (!trackId) return json({ error: "missing trackId" }, 400);
        const info = await env.DB.prepare("DELETE FROM brains WHERE track_id = ?").bind(trackId).run();
        return json({ ok: true, trackId, deleted: (info.meta && info.meta.changes) || 0 });
      }

      return json({ error: "method not allowed" }, 405);
    } catch (err) {
      return json({ error: String((err && err.message) || err) }, 500);
    }
  },
};

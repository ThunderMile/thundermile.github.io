import { applyEvent, EventError, publicStatus, workoutLabels } from "./state.mjs";
import { Providers } from "./providers.mjs";
import { saveHealthSummary } from "./health.mjs";
import { QQMusic } from "./qqmusic.mjs";

const json = (body, status = 200, headers = {}) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", ...headers }
});
const publicHeaders = { "Access-Control-Allow-Origin": "*" };
const healthPath = "/api/health/summaries";

// Shortcuts stores request headers in the editable workflow. Give those
// workflows a separate, revocable credential with no summary or location access.
async function shortcutAccess(authorization, setting) {
  const match = /^(check:)?([a-f0-9]{64})$/.exec(setting ?? "");
  if (!match || !/^Bearer [a-f0-9]{48}$/.test(authorization)) return null;
  const bytes = new TextEncoder().encode(authorization.slice(7));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const expected = Uint8Array.from(match[2].match(/../g), pair => parseInt(pair, 16));
  if (!crypto.subtle.timingSafeEqual(digest, expected)) return null;
  return match[1] ? "check" : "write";
}

async function shortcutEvent(request, env, access) {
  const body = await request.text();
  if (body.length > 4096) return json({ error: "Event too large." }, 413);
  let input;
  try { input = JSON.parse(body); } catch { return json({ error: "Invalid JSON." }, 400); }
  const { source, action, kind, at } = input ?? {};
  if (!["workout", "bedtime"].includes(source) || !["start", "end"].includes(action))
    return json({ error: "Unsupported shortcut event." }, 403);
  const event = { source, action, at };
  if (source === "workout" && action === "start") {
    if (typeof kind !== "string" || !Object.hasOwn(workoutLabels, kind))
      return json({ error: "Unknown workout type." }, 400);
    event.kind = kind;
  }
  if (access === "check") {
    // Validate the exact production format without reading or mutating live state.
    try { applyEvent({}, event, env, Date.now()); }
    catch (error) {
      if (error instanceof EventError) return json({ error: error.message }, 400);
      throw error;
    }
    return json({ checked: true, applied: false, ...event });
  }
  return env.ROOM.get(env.ROOM.idFromName("mile")).fetch(request.url, {
    method: "POST", body: JSON.stringify(event)
  });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/api/status") {
      if (request.method !== "GET") return json({ error: "Use GET." }, 405, { ...publicHeaders, Allow: "GET" });
    } else if (path === "/api/events" || path === healthPath) {
      if (request.method !== "POST") return json({ error: "Use POST." }, 405, { Allow: "POST" });
      const authorization = request.headers.get("authorization");
      const full = [env.WRITE_TOKEN, env.IPHONE_WRITE_TOKEN].some(token => token && authorization === "Bearer " + token);
      const access = !full && path === "/api/events" && await shortcutAccess(authorization, env.SHORTCUT_TOKEN_SHA256);
      if (!full && !access) return json({ error: "Authentication required." }, 401);
      if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
        return json({ error: "Use application/json." }, 415);
      if (Number(request.headers.get("content-length")) > 4096) return json({ error: "Event too large." }, 413);
      if (access) return shortcutEvent(request, env, access);
    } else return json({ error: "Unknown endpoint." }, 404);
    return env.ROOM.get(env.ROOM.idFromName("mile")).fetch(request);
  }
};

export class StatusRoom {
  constructor(ctx, env) {
    this.env = env;
    this.storage = ctx.storage;
    this.providers = new Providers(env, ctx.storage);
    this.qqMusic = new QQMusic(env, ctx.storage);
  }
  async alarm() {
    await this.qqMusic.refresh();
  }
  async fetch(request) {
    if (request.method === "GET") {
      const [discord, steam, spotify, qqMusic] = await Promise.all([
        this.providers.discord(), this.providers.steam(), this.providers.spotify(), this.qqMusic.selection()
      ]);
      const rows = await this.storage.get("sources") || {};
      const status = publicStatus(rows, steam, spotify, this.env, Date.now(), discord, this.providers.gameUpdatedAt, qqMusic);
      return json(status, 200, publicHeaders);
    }
    try {
      const body = await request.text();
      if (body.length > 4096) return json({ error: "Event too large." }, 413);
      const event = JSON.parse(body);
      const applied = await this.storage.transaction(async txn => {
        if (new URL(request.url).pathname === healthPath) return saveHealthSummary(txn, event, Date.now());
        const rows = await txn.get("sources") || {};
        const changed = applyEvent(rows, event, this.env, Date.now());
        if (changed) await txn.put("sources", rows);
        return changed;
      });
      return json({ applied });
    } catch (error) {
      if (error instanceof EventError || error instanceof SyntaxError) return json({ error: error.message }, 400);
      throw error;
    }
  }
}

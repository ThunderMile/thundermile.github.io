import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare, createFetchMock } from "miniflare";
import { setTimeout as delay } from "node:timers/promises";

test("native Shortcuts can check without publishing and only write workout and bedtime transitions", async () => {
  const token = randomBytes(24).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const options = { modules: true, modulesRoot: src, scriptPath: join(src, "worker.mjs"), host: "127.0.0.1",
    compatibilityDate: "2026-03-01", durableObjects: { ROOM: { className: "StatusRoom", useSQLite: true } },
    bindings: { SHORTCUT_TOKEN_SHA256: "check:" + hash, PUBLIC_HEART_RATE: "true" } };
  const runtime = new Miniflare(options);
  const read = async () => (await runtime.dispatchFetch("http://local/api/status")).json();
  const post = (data, key = token, path = "/api/events") => runtime.dispatchFetch("http://local" + path, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify(data)
  });
  const now = Date.now() - 30000;
  const iso = n => new Date(now + n).toISOString();
  const run = { source: "workout", action: "start", at: iso(1), kind: "running" };
  try {
    assert.equal((await post(run, randomBytes(24).toString("hex"))).status, 401);
    assert.equal((await post(run, hash)).status, 401);
    assert.deepEqual(await (await post(run)).json(), { checked: true, applied: false, ...run });
    assert.equal((await read()).activity, null);
    assert.equal((await post({ ...run, at: "today" })).status, 400);
    await runtime.setOptions({ ...options, bindings: { ...options.bindings, SHORTCUT_TOKEN_SHA256: hash } });
    assert.equal((await post(run, token, "/api/health/summaries")).status, 401);
    for (const source of ["heart", "location", "music", "last_sleep", "video", "riot", "sleep_stage"])
      assert.equal((await post({ ...run, source })).status, 403);
    assert.equal((await post({ ...run, action: "pause" })).status, 403);
    assert.equal((await post({ ...run, kind: "unknown" })).status, 400);
    assert.deepEqual(await (await post(run)).json(), { applied: true });
    assert.equal((await read()).activity.label, "Running");
    assert.deepEqual(await (await post({ ...run, action: "end", at: iso(2) })).json(), { applied: true });
    assert.deepEqual(await (await post(run)).json(), { applied: false });
    assert.equal((await read()).activity, null);
    await post({ ...run, source: "bedtime", at: iso(3) });
    assert.equal((await read()).activity.label, "Bedtime");
    await post({ ...run, source: "bedtime", action: "end", at: iso(4) });
    assert.equal((await read()).activity, null);
  } finally { await runtime.dispose(); }
});

test("Worker authentication, concurrent source updates, restart persistence and public redaction", async () => {
  const base = fileURLToPath(new URL("../", import.meta.url));
  const scratch = resolve(base, ".preview-data");
  await mkdir(scratch, { recursive: true });
  const folder = await mkdtemp(join(scratch, "api-test-"));
  const token = randomBytes(32).toString("hex");
  const phoneToken = randomBytes(32).toString("hex");
  const options = { modules: true, scriptPath: join(base, "src/worker.mjs"), modulesRoot: join(base, "src"),
    compatibilityDate: "2026-03-01", host: "127.0.0.1", durableObjectsPersist: folder,
    durableObjects: { ROOM: { className: "StatusRoom", useSQLite: true } },
    bindings: { WRITE_TOKEN: token, IPHONE_WRITE_TOKEN: phoneToken, MUSIC_PROVIDER: "push",
      VIDEO_APPS: '["Test app"]', PUBLIC_HEART_RATE: "false" } };
  let runtime = new Miniflare(options);
  const at = Date.now() - 2000;
  const put = (source,action,ms,extra={},bearer=token) => runtime.dispatchFetch("http://local/api/events", {
    method:"POST", headers:{ "Content-Type":"application/json", Authorization:"Bearer " + bearer },
    body:JSON.stringify({source,action,at:new Date(at+ms).toISOString(),...extra})
  });
  const read = async () => (await runtime.dispatchFetch("http://local/api/status")).json();
  try {
    assert.equal((await put("workout","start",0,{kind:"running"},"wrong")).status,401);
    assert.equal((await put("heart","reading",1,{bpm:110})).status,400);
    assert.equal((await put("video","start",2,{app:"Unshared"})).status,400);
    const writes = await Promise.all([
      put("workout","start",10,{kind:"running"}), put("riot","start",9,{game:"VALORANT"}),
      put("video","start",7,{app:"Test app"}), put("music","start",8,{track:"One",artist:"Two"},phoneToken)
    ]);
    for (const r of writes) assert.equal(r.status,200);
    let state = await read();
    assert.equal(state.activity.label,"Running"); assert.equal(state.music.track,"One"); assert.equal(state.heart,null);
    assert.deepEqual(Object.keys(state).sort(),["activity","heart","lastUpdatedAt","music","serverTime"]);
    assert.equal(state.lastUpdatedAt,at+10);
    await runtime.dispose(); runtime = new Miniflare(options);
    assert.equal((await read()).activity.label,"Running");
    await put("workout","end",15);
    assert.deepEqual(await (await put("workout","start",10,{kind:"running"})).json(),{applied:false});
    state = await read();
    assert.equal(state.lastUpdatedAt,at+15);
    assert.equal(state.activity.label,"Playing · VALORANT"); assert.equal(state.activity.timer,undefined);
    await put("video","end",16,{app:"Test app"}); await put("riot","end",17); await put("music","end",18);
    state = await read(); assert.equal(state.activity,null); assert.equal(state.music,null);
  } finally {
    await runtime.dispose();
    if (resolve(folder).startsWith(join(scratch,"api-test-"))) await rm(folder,{recursive:true,force:true,maxRetries:3});
  }
});

test("Worker runtime fetches Lanyard and publishes only the game label", async () => {
  const id = "123456789012345678";
  const fetchMock = createFetchMock();
  fetchMock.disableNetConnect();
  fetchMock.get("https://api.lanyard.rest").intercept({ method: "GET", path: "/v1/users/" + id })
    .reply(200, { success: true, data: { discord_user: { id }, activities: [
      { type: 2, name: "Music" }, { type: 0, name: "Example title", state: "Private detail" }
    ] } });
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const runtime = new Miniflare({
    modules: true, modulesRoot: src, scriptPath: join(src, "worker.mjs"), host: "127.0.0.1",
    compatibilityDate: "2026-03-01", durableObjects: { ROOM: { className: "StatusRoom", useSQLite: true } },
    bindings: { LANYARD_USER_ID: id }, fetchMock
  });
  try {
    const request = await runtime.dispatchFetch("http://local/api/status");
    assert.equal(request.status, 200);
    const status = await request.json();
    assert.deepEqual(status.activity, {
      kind: "gaming", label: "Playing · Example title", expiresAt: status.activity?.expiresAt
    });
    assert(status.activity.expiresAt > status.serverTime);
    assert(status.lastUpdatedAt <= status.serverTime);
    assert.equal((await (await runtime.dispatchFetch("http://local/api/status")).json()).lastUpdatedAt, status.lastUpdatedAt);
    assert.equal(status.music, null);
    assert.equal(status.heart, null);
  } finally {
    await runtime.dispose();
    await fetchMock.close();
  }
});

test("the Worker alarm fetches the QQ daily report once and publishes the same single song to visitors", async () => {
  const mock = createFetchMock();
  mock.disableNetConnect();
  mock.get("https://a.y.qq.com").intercept({ method: "POST", path: "/me/report",
    headers: { authorization: "Bearer dummy-test-key" } })
    .reply(200, { dayData: { songListen: [{ songName: "Fixture track", singerName: "Fixture artist", songMid: "unshared" }] } });
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const runtime = new Miniflare({
    modules: true, modulesRoot: src, scriptPath: join(src, "worker.mjs"), host: "127.0.0.1",
    compatibilityDate: "2026-03-01", durableObjects: { ROOM: { className: "StatusRoom", useSQLite: true } },
    bindings: { QQMUSIC_API_KEY: "dummy-test-key" }, fetchMock: mock
  });
  const read = async () => {
    const response = await runtime.dispatchFetch("http://local/api/status");
    assert.equal(response.status, 200);
    return (await response.json()).recentQQMusic;
  };
  try {
    let song;
    for (let attempt = 0; attempt < 50 && !song; attempt += 1) {
      song = await read();
      if (!song) await delay(100);
    }
    assert.deepEqual(song, { track: "Fixture track", artist: "Fixture artist", expiresAt: song?.expiresAt });
    assert(song.expiresAt > Date.now());
    assert.deepEqual(await Promise.all([read(), read()]), [song, song]);
    mock.assertNoPendingInterceptors();
  } finally {
    await runtime.dispose();
    await mock.close();
  }
});

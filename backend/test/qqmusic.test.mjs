import { test } from "node:test";
import assert from "node:assert/strict";
import { QQMusic } from "../src/qqmusic.mjs";

const minute = 60_000;
const midnight = Date.parse("2026-11-28T00:00:00+08:00");
const nextMidnight = midnight + 24 * 60 * minute;
const first = { track: "First fixture", artist: "Fixture singer", expiresAt: nextMidnight };
const second = { track: "Second fixture", artist: "Fixture singer", expiresAt: nextMidnight };
const entry = song => ({ songName: song.track, singerName: song.artist });

test("QQ Music caches the daily report separately from a shared, durable five-minute rotation", async () => {
  const rows = new Map();
  let alarm = null;
  const storage = {
    get: key => rows.get(key), put: (key, value) => rows.set(key, value),
    getAlarm: () => alarm, setAlarm: at => { alarm = at; },
    transaction: callback => callback(storage)
  };
  let now = midnight + 1;
  let requests = 0;
  let songs = [entry(first), entry(first), entry(second), { songName: "Incomplete" }];
  const options = {
    clock: () => now, random: () => 0,
    fetchReport: async (url, request) => {
      requests += 1;
      assert.equal(url, "https://a.y.qq.com/me/report");
      assert.equal(request.method, "POST");
      assert.equal(request.headers.Authorization, "Bearer dummy-test-key");
      assert.equal(request.redirect, "manual");
      assert.deepEqual(JSON.parse(request.body), {
        params: { timeKey: "d", startTime: (now < nextMidnight ? midnight : nextMidnight) / 1000 },
        comm: { skill_version: "0.0.3" }
      });
      return Response.json({ dayData: { songListen: songs } });
    }
  };
  const env = { QQMUSIC_API_KEY: "dummy-test-key" };
  const qq = new QQMusic(env, storage, options);
  assert.equal(await qq.selection(), null);
  assert.equal(alarm, now);
  assert.equal(requests, 0);
  await qq.refresh();
  assert.equal(alarm, now + 15 * minute);
  assert.deepEqual(await qq.selection(), first);
  assert.deepEqual(await new QQMusic(env, storage, { ...options, random: () => 0.99 }).selection(), first);
  now += 5 * minute;
  assert.deepEqual(await qq.selection(), second);
  assert.deepEqual(await qq.selection(), second);
  assert.equal(requests, 1);

  songs = [entry(second)];
  now += 10 * minute;
  await qq.refresh();
  assert.deepEqual(await qq.selection(), second);
  now += 5 * minute;
  assert.deepEqual(await qq.selection(), second);
  assert.equal(requests, 2);

  songs = [entry(first)];
  await qq.refresh();
  assert.deepEqual(await qq.selection(), second);
  now += 5 * minute;
  assert.deepEqual(await qq.selection(), first);

  now = nextMidnight;
  assert.equal(await qq.selection(), null);
  assert.equal(requests, 3);
  songs = [];
  await qq.refresh();
  assert.equal(await qq.selection(), null);
  assert.equal(requests, 4);
  assert.equal(await new QQMusic({}, storage, options).selection(), null);
});

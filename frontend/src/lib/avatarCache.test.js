import { test } from "node:test";
import assert from "node:assert/strict";
import { createAvatarCache } from "./avatarCache.js";

function fakes() {
  const loads = [];
  const revoked = [];
  let next = 0;
  return {
    loads, revoked,
    load: (key) => { loads.push(key); return Promise.resolve({ key }); },
    toUrl: (blob) => `blob:${blob.key ?? "x"}#${next++}`,
    revoke: (url) => revoked.push(url),
  };
}

test("a photo is fetched once however many avatars ask for it at once", async () => {
  const f = fakes();
  const cache = createAvatarCache(f);
  const [a, b] = await Promise.all([cache.get("u1:1"), cache.get("u1:1")]);
  assert.equal(a, b);
  assert.deepEqual(f.loads, ["u1:1"]);
  assert.equal(cache.peek("u1:1"), a);
  assert.equal(await cache.get("u1:1"), a);
  assert.deepEqual(f.loads, ["u1:1"]);
});

test("a new version is a new photo", async () => {
  const f = fakes();
  const cache = createAvatarCache(f);
  await cache.get("u1:1");
  await cache.get("u1:2");
  assert.deepEqual(f.loads, ["u1:1", "u1:2"]);
});

test("the least recently used photo is freed when the cache is full", async () => {
  const f = fakes();
  const cache = createAvatarCache({ ...f, limit: 2 });
  const one = await cache.get("a:1");
  await cache.get("b:1");
  cache.peek("a:1"); // a is now the most recently used
  await cache.get("c:1");
  assert.equal(cache.size, 2);
  assert.equal(cache.peek("b:1"), null);
  assert.equal(cache.peek("a:1"), one);
  assert.equal(f.revoked.length, 1);
});

test("a failed download is not remembered, so it can be tried again", async () => {
  let fail = true;
  const cache = createAvatarCache({
    load: () => (fail ? Promise.reject(new Error("offline")) : Promise.resolve({ key: "ok" })),
    toUrl: () => "blob:ok", revoke: () => {},
  });
  await assert.rejects(cache.get("u:1"));
  fail = false;
  assert.equal(await cache.get("u:1"), "blob:ok");
});

test("a photo just uploaded shows without a download", async () => {
  const f = fakes();
  const cache = createAvatarCache(f);
  cache.put("me:9", { key: "upload" });
  assert.match(cache.peek("me:9"), /^blob:upload/);
  assert.equal(await cache.get("me:9"), cache.peek("me:9"));
  assert.deepEqual(f.loads, []);
});

test("signing out frees every photo, and a download finishing afterwards is not kept", async () => {
  let release;
  const f = fakes();
  const cache = createAvatarCache({ ...f, load: () => new Promise((resolve) => { release = resolve; }) });
  cache.put("a:1", { key: "a" });
  const pending = cache.get("b:1");
  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(f.revoked.length, 1);
  release({ key: "b" });
  await assert.rejects(pending);
  assert.equal(cache.peek("b:1"), null);
});

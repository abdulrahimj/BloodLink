/* BloodLink — the browser's memory of profile photos (Business Rule 41). A photo cannot be an ordinary <img src>,
   because the request must carry the sign-in token, so each one is fetched once, kept as an object URL (a short
   local address for bytes already downloaded) and reused by every avatar on the page. Each version is a new key, so a
   changed photo is fetched again and an unchanged one never is. Tested in avatarCache.test.js with fakes. */

/**
 * A photo cache. load(key) fetches a photo's bytes (a Blob); toUrl and revoke make and free object URLs.
 * At most `limit` photos are kept: the least recently used is freed first.
 */
export function createAvatarCache({ load, toUrl, revoke, limit = 300 }) {
  // Insertion order is use order: a used entry is deleted and set again, so the first key is the oldest.
  const ready = new Map();
  const loading = new Map();
  // Bumped by clear(), so a load that finishes after a sign-out is thrown away rather than kept for the next person.
  let generation = 0;

  function remember(key, url) {
    if (ready.has(key)) {
      if (ready.get(key) !== url) revoke(ready.get(key));
      ready.delete(key);
    }
    ready.set(key, url);
    while (ready.size > limit) {
      const [oldest, oldUrl] = ready.entries().next().value;
      ready.delete(oldest);
      revoke(oldUrl);
    }
  }

  return {
    /** The URL already held for this key (marking it used), or null. Lets an avatar draw its photo at once. */
    peek(key) {
      if (!key || !ready.has(key)) return null;
      const url = ready.get(key);
      ready.delete(key);
      ready.set(key, url);
      return url;
    },

    /** The photo's URL, fetching it once however many avatars ask at the same moment. A failure is not kept. */
    get(key) {
      const held = this.peek(key);
      if (held) return Promise.resolve(held);
      if (loading.has(key)) return loading.get(key);
      const started = generation;
      const promise = load(key)
        .then((blob) => {
          if (started !== generation) throw new Error("The photo cache was cleared.");
          const url = toUrl(blob);
          remember(key, url);
          return url;
        })
        .finally(() => loading.delete(key));
      loading.set(key, promise);
      return promise;
    },

    /** Keeps a photo the browser already has (the one just uploaded), so it shows without a download. */
    put(key, blob) {
      if (key) remember(key, toUrl(blob));
    },

    /** Frees every photo: on sign-out, so nothing seen in one session is kept for the next. */
    clear() {
      generation += 1;
      ready.forEach((url) => revoke(url));
      ready.clear();
      loading.clear();
    },

    /** How many photos are held, for tests. */
    get size() {
      return ready.size;
    },
  };
}

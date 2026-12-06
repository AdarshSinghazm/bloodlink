// Address search through OpenStreetMap Nominatim (free). Their usage policy requires an identifying
// User-Agent, at most 1 request per second, and caching, so all three are enforced here.
// The server calls Nominatim (not the browser), so users' IP addresses are not shared with it.
const CACHE_MS = 3600_000;
const cache = new Map(); // query -> { at, results }
let lastCall = 0;
let chain = Promise.resolve();

export const geocodeDeps = { fetch: (...args) => fetch(...args) }; // swapped out in tests

export function geocode(query) {
  const key = query.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit.results);

  // Serialise calls and keep 1 s between them.
  const run = chain.then(async () => {
    const wait = lastCall + 1000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(query)}`;
    const res = await geocodeDeps.fetch(url, {
      headers: { 'User-Agent': 'BloodLink/1.0 (student project)', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`geocoder responded ${res.status}`);
    const rows = await res.json();
    const results = rows.map((r) => ({ label: r.display_name, lng: Number(r.lon), lat: Number(r.lat) }));
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), results });
    return results;
  });
  chain = run.catch(() => {}); // a failure must not block the queue
  return run;
}

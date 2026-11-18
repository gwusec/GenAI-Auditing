// configHash — a short fingerprint of a study config, stored on every session
// and conversation and exported with each row. `configVersion` is the schema
// version (the same for every study); the hash changes whenever the config's
// content changes, so an analyst can tell data collected before and after an
// edit apart.
//
// Not a security hash: it only has to tell configs apart. It is synchronous and
// deterministic (key order doesn't matter), so the same config gives the same
// hash in every browser.

/** JSON with object keys sorted at every level (undefined values dropped, as JSON does). */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    const json = JSON.stringify(value);
    return json === undefined ? 'null' : json;
  }
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

// cyrb53 (public domain, bryc): a fast 53-bit string hash.
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** A 14-character hex fingerprint of a (completed) study config. */
export function studyConfigHash(config) {
  return cyrb53(stableStringify(config ?? null)).toString(16).padStart(14, '0');
}

export default studyConfigHash;

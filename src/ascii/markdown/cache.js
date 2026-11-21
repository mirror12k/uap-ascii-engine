/** Tiny LRU (Map keeps insertion order). */
export class LRU {
  constructor(max = 256) { this.max = max; this.map = new Map(); this.hits = 0; this.misses = 0; }
  get(key) {
    if (!this.map.has(key)) { this.misses++; return undefined; }
    const v = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, v);
    this.hits++;
    return v;
  }
  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
    return value;
  }
  get size() { return this.map.size; }
  clear() { this.map.clear(); }
  stats() { return { size: this.map.size, hits: this.hits, misses: this.misses }; }
}

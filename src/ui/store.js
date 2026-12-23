/**
 * A tiny observable state container. Views subscribe and re-render when the keys they care about
 * change, so no view ever talks to another view directly.
 * @module ui/store
 */

export class Store {
  /** @param {Record<string, any>} initial */
  constructor(initial) {
    this.state = {
      ...initial,
    };
    this.listeners = new Set();
  }

  /**
   * Merge a patch into the state and notify listeners with the set of keys that changed.
   * @param {Record<string, any>} patch
   */
  set(patch) {
    const changed = new Set();
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.is(this.state[key], value)) {
        this.state[key] = value;
        changed.add(key);
      }
    }
    if (changed.size) for (const listener of [...this.listeners]) listener(this.state, changed);
  }

  /**
   * @param {(state: Record<string, any>, changed: Set<string>) => void} listener
   * @returns {() => void} unsubscribe
   */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** True if any of `keys` is in the `changed` set. */
export const touches = (changed, ...keys) => keys.some((key) => changed.has(key));

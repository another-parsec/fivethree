/**
 * Runs auto-annotation in Web Workers when possible, otherwise on the main thread after yielding
 * to the browser. Only the latest request's result is ever delivered.
 *
 * A long sequence is shared out: the library is split into slices, one per worker, and the hits
 * are joined on the main thread. Short ones go to a single worker, where starting more would
 * cost more than it saves.
 * @module ui/detectClient
 */
import { detect_features, finish_detection } from '../core/detect.js';

// Injected by the build (see scripts/build.js); undefined when running from source.
const WORKER_SOURCE =
  typeof __DETECT_WORKER_SOURCE__ === 'undefined' ? null : __DETECT_WORKER_SOURCE__;
/** Below this many bases one worker does the whole job; above it the library is split up. */
export const POOL_MIN_LENGTH = 30_000;
const MAX_WORKERS = 6;
const default_workers = () =>
  Math.min(MAX_WORKERS, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
export class DetectClient {
  /**
   * @param {Object} [config]
   * @param {string|null} [config.source]    worker script (defaults to the one built in)
   * @param {number} [config.max_workers]     size limit of the pool (defaults to cores - 1, at most 6)
   */
  constructor({ source = WORKER_SOURCE, max_workers = default_workers() } = {}) {
    this.source = source;
    this.max_workers = Math.max(1, max_workers);
    this.workers = [];
    this.next_id = 1;
    this.pending = new Map();
    this.worker_failed = false;
  }

  /**
   * @param {import('../core/model.js').DnaRecord} record
   * @param {import('../core/detect.js').DetectOptions} options
   * @returns {Promise<import('../core/model.js').Feature[]|null>}  null if superseded
   */
  run(record, options) {
    this.cancel_pending();
    const id = this.next_id++;
    const count = this.slices_for(record, options);
    const workers = this.ensure_workers(count);
    if (!workers.length) return this.run_on_main_thread(id, record, options);
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve,
        reject,
        record,
        options,
        hits: [],
        waiting: workers.length,
      });
      const message = {
        id,
        seq: record.seq,
        topology: record.topology,
        options,
      };
      workers.forEach((worker, shard) =>
        worker.postMessage(
          workers.length === 1
            ? {
                ...message,
                features: record.features.map(({ type, segments, source }) => ({
                  type,
                  segments,
                  source,
                })),
              }
            : {
                ...message,
                features: [],
                partial: true,
                shard,
                shards: workers.length,
              },
        ),
      );
    });
  }

  /** How many workers a job should use: one for short sequences and for exact search. */
  slices_for(record, options) {
    if (options?.mode === 'exact' || record.seq.length < POOL_MIN_LENGTH) return 1;
    return this.max_workers;
  }
  ensure_workers(count) {
    if (this.worker_failed || !this.source || typeof Worker === 'undefined') return [];
    try {
      if (this.workers.length < count) {
        const url = URL.createObjectURL(
          new Blob([this.source], {
            type: 'text/javascript',
          }),
        );
        try {
          while (this.workers.length < count) this.workers.push(this.start_worker(url));
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    } catch {
      this.worker_failed = true;
      this.terminate_workers();
    }
    return this.workers.slice(0, count);
  }
  start_worker(url) {
    const worker = new Worker(url);
    worker.onmessage = ({ data }) => this.receive(data);
    worker.onerror = () => {
      // e.g. blocked by a Content-Security-Policy: fall back to the main thread from now on.
      this.worker_failed = true;
      this.terminate();
    };
    return worker;
  }
  receive(data) {
    const job = this.pending.get(data.id);
    if (!job) return;
    if (data.error) {
      this.pending.delete(data.id);
      job.reject(new Error(data.error));
    } else if (data.hits) {
      job.hits.push(...data.hits);
      if (--job.waiting > 0) return;
      this.pending.delete(data.id);
      try {
        job.resolve(finish_detection(job.record, job.options, job.hits));
      } catch (error) {
        job.reject(error);
      }
    } else {
      this.pending.delete(data.id);
      job.resolve(data.features);
    }
  }
  run_on_main_thread(id, record, options) {
    this.latest_main_thread = id;
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        if (this.latest_main_thread !== id) return resolve(null);
        try {
          resolve(detect_features(record, options));
        } catch (error) {
          reject(error);
        }
      }, 0);
    });
  }
  cancel_pending() {
    // A worker cannot be interrupted, and the next job would wait behind the stale one.
    const stale = this.pending.size > 0;
    for (const { resolve } of this.pending.values()) resolve(null);
    this.pending.clear();
    if (stale) this.terminate_workers();
  }
  terminate_workers() {
    for (const worker of this.workers) worker.terminate();
    this.workers = [];
  }
  terminate() {
    this.cancel_pending();
    this.terminate_workers();
  }
}

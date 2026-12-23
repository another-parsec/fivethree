/**
 * One unit of detection work, as a worker receives it. Kept apart from the worker's `self.onmessage`
 * so it can be tested, and so the main-thread fallback runs the very same code.
 *
 * In:  { id, seq, topology, features, options, partial?, shard?, shards? }
 * Out: { id, features } for a whole job, or { id, hits } when `partial` (one slice of the library,
 *      to be joined with the other slices by `finish_detection`), or { id, error }.
 * @module core/detectJob
 */
import { detect_features, detect_hits } from './detect.js';

/** @param {Object} message @returns {Object} */
export function run_detect_job(message) {
  const { id, seq, topology, features, options, partial, shard, shards } = message;
  const record = {
    seq,
    topology,
    features,
  };
  try {
    if (partial) return { id, hits: detect_hits(record, options, { shard, shards }) };
    return { id, features: detect_features(record, options) };
  } catch (error) {
    return { id, error: String(error?.message ?? error) };
  }
}

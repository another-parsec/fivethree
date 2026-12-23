import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detect_features } from '../src/core/detect.js';
import { run_detect_job } from '../src/core/detectJob.js';
import { reverse_complement } from '../src/core/dna.js';
import { create_record } from '../src/core/model.js';
import { LIBRARY } from '../src/data/features.js';
import { DetectClient, POOL_MIN_LENGTH } from '../src/ui/detectClient.js';
import { random_dna } from './helpers/fixtures.js';

// A stand-in for a Web Worker that runs the real job code, one task later, on a copy of the message.
class FakeWorker {
  static all = [];
  constructor() {
    this.messages = [];
    this.terminated = false;
    FakeWorker.all.push(this);
  }
  postMessage(data) {
    this.messages.push(data);
    setTimeout(() => {
      if (!this.terminated) this.onmessage({ data: run_detect_job(structuredClone(data)) });
    }, 0);
  }
  terminate() {
    this.terminated = true;
  }
}
const names = (features) => features.map((f) => `${f.name}@${f.start}-${f.end}:${f.strand}`).sort();
const build = (length, seed) => {
  const half = Math.floor((length - 700) / 2);
  const seq = `${random_dna(half, seed)}${LIBRARY.dna.find((e) => e.name === 'WPRE').sequence}${random_dna(half, seed + 1)}${reverse_complement(LIBRARY.dna.find((e) => e.name === 'CMV promoter').sequence)}`;
  return create_record({
    seq,
    topology: 'linear',
  });
};
let saved;
beforeEach(() => {
  FakeWorker.all = [];
  saved = globalThis.Worker;
  globalThis.Worker = FakeWorker;
});
afterEach(() => {
  globalThis.Worker = saved;
});
describe('DetectClient worker pool', () => {
  it('gives a short sequence to a single worker, whole', async () => {
    const record = build(5_000, 1);
    const client = new DetectClient({
      source: 'x',
      max_workers: 4,
    });
    const found = await client.run(record, {});
    expect(FakeWorker.all).toHaveLength(1);
    expect(FakeWorker.all[0].messages[0].partial).toBeUndefined();
    expect(names(found)).toEqual(names(detect_features(record)));
    expect(names(found).join()).toMatch(/WPRE/);
    client.terminate();
  });
  it('splits a long sequence across the pool and joins the same result', async () => {
    const record = build(POOL_MIN_LENGTH + 2_000, 3);
    const client = new DetectClient({
      source: 'x',
      max_workers: 3,
    });
    const found = await client.run(record, {});
    expect(FakeWorker.all).toHaveLength(3);
    expect(FakeWorker.all.map((w) => w.messages[0].shard)).toEqual([0, 1, 2]);
    expect(FakeWorker.all.every((w) => w.messages[0].partial && w.messages[0].shards === 3)).toBe(
      true,
    );
    expect(names(found)).toEqual(names(detect_features(record)));
    expect(names(found).join()).toMatch(/CMV promoter/);
    client.terminate();
  });
  it('does not split an exact search, which is already fast', async () => {
    const client = new DetectClient({
      source: 'x',
      max_workers: 4,
    });
    await client.run(build(POOL_MIN_LENGTH + 2_000, 5), {
      mode: 'exact',
    });
    expect(FakeWorker.all).toHaveLength(1);
    client.terminate();
  });
  it('resolves a superseded request with null and drops its workers', async () => {
    const client = new DetectClient({
      source: 'x',
      max_workers: 2,
    });
    const first = client.run(build(POOL_MIN_LENGTH + 2_000, 7), {});
    const second = client.run(build(5_000, 8), {});
    expect(await first).toBeNull();
    expect(FakeWorker.all.slice(0, 2).every((w) => w.terminated)).toBe(true);
    expect(names(await second).join()).toMatch(/WPRE/);
    client.terminate();
  });
  it('rejects when a worker reports an error', async () => {
    const client = new DetectClient({
      source: 'x',
      max_workers: 2,
    });
    const record = build(5_000, 9);
    const pending = client.run(record, {});
    FakeWorker.all[0].terminated = true; // the real reply never comes; send an error instead
    client.receive({
      id: 1,
      error: 'boom',
    });
    await expect(pending).rejects.toThrow('boom');
    client.terminate();
  });
  it('falls back to the main thread without Workers', async () => {
    delete globalThis.Worker;
    const record = build(5_000, 11);
    const client = new DetectClient({
      source: 'x',
    });
    expect(names(await client.run(record, {}))).toEqual(names(detect_features(record)));
    expect(FakeWorker.all).toHaveLength(0);
  });
});

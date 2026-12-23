/**
 * Thinning of crowded maps: keep the largest features, spread fairly around the ring.
 * @module core/thin
 */

/** Total bases a feature covers. */
const span_of = (f) => f.segments.reduce((sum, s) => sum + (s.end - s.start), 0);

/** Middle of a feature's longest segment, used to decide which region it belongs to. */
function middle_of(f) {
  let best = f.segments[0];
  for (const s of f.segments) if (s.end - s.start > best.end - best.start) best = s;
  return best ? (best.start + best.end) / 2 : 0;
}

/**
 * Keep at most `limit` features. The ring is cut into `regions` equal slices; each slice offers
 * its largest feature first, then its second largest, and so on, so the biggest features of
 * every region win over a pile of small ones in a single crowded spot. Features in `keep`
 * (e.g. the selected one) are always kept. Order of the input is preserved.
 * @param {Array<{ id: string, segments: Array<{ start: number, end: number }> }>} features
 * @param {number} length  sequence length
 * @param {{ limit?: number, regions?: number, keep?: Iterable<string> }} [options]
 * @returns {{ features: typeof features, hidden: number }}
 */
export function thin_features(features, length, { limit = 500, regions = 60, keep = [] } = {}) {
  if (features.length <= limit) return { features, hidden: 0 };
  const forced = new Set(keep);
  const buckets = Array.from({ length: regions }, () => []);
  for (const f of features) {
    if (forced.has(f.id)) continue;
    const region = Math.min(
      regions - 1,
      Math.max(0, Math.floor((middle_of(f) / length) * regions)),
    );
    buckets[region].push({ f, span: span_of(f) });
  }
  for (const bucket of buckets) bucket.sort((a, b) => b.span - a.span);
  const chosen = new Set(features.filter((f) => forced.has(f.id)));
  let budget = limit - chosen.size;
  for (let round = 0; budget > 0; round++) {
    let any = false;
    // Within a round, larger features go first so a tight budget still favors them.
    const tier = [];
    for (const bucket of buckets) if (bucket[round]) tier.push(bucket[round]);
    tier.sort((a, b) => b.span - a.span);
    for (const item of tier) {
      any = true;
      if (budget <= 0) break;
      chosen.add(item.f);
      budget--;
    }
    if (!any) break;
  }
  const kept = features.filter((f) => chosen.has(f));
  return { features: kept, hidden: features.length - kept.length };
}

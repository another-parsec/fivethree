/**
 * Lane packing: assigns overlapping items to separate rows so they can be drawn without
 * covering each other. Pure geometry, shared by the linear and circular views.
 * @module core/layout
 */

/**
 * @typedef {{ id: string, spans: [number, number][] }} PackItem  spans are [from, to) in any unit
 */

/**
 * Greedy first-fit lane assignment. An item with several spans (a feature wrapping the origin)
 * gets one lane that is free for all of its spans.
 * @param {PackItem[]} items
 * @param {number} [gap]  minimum free distance between two items in the same lane
 * @returns {{ lanes: Map<string, number>, lane_count: number }}
 */
export function pack_lanes(items, gap = 0) {
  const order = [...items].sort(
    (a, b) => (a.priority ?? 0) - (b.priority ?? 0) || min_start(a) - min_start(b),
  );
  /** @type {[number, number][][]} */
  const lane_spans = [];
  /** Furthest end in each lane: an item starting past it (the usual case) fits without a scan. */
  const lane_reach = [];
  const lanes = new Map();
  for (const item of order) {
    const first = min_start(item);
    let lane = -1;
    for (let i = 0; i < lane_spans.length; i++) {
      if (first >= lane_reach[i] + gap || !collides(lane_spans[i], item.spans, gap)) {
        lane = i;
        break;
      }
    }
    if (lane === -1) {
      lane = lane_spans.length;
      lane_spans.push([]);
      lane_reach.push(-Infinity);
    }
    for (const span of item.spans) {
      lane_spans[lane].push(span);
      if (span[1] > lane_reach[lane]) lane_reach[lane] = span[1];
    }
    lanes.set(item.id, lane);
  }
  return {
    lanes,
    lane_count: lane_spans.length,
  };
}
/** Extra cost of an option that reaches over where the next item starts, tried mild and strong. */
const CROWDING = [0.5, 1.5];

/**
 * @typedef {{ top: number, choice: number }} Placement
 * @typedef {{ id: string, height?: number } &
 *   ({ spans: [number, number][] } | { options: { spans: [number, number][], cost?: number }[] })} HoistItem
 */

/**
 * Vertical placement for the items in one window of a long track, steady from one window to the
 * next. Rules, in order:
 *
 * 1. Once placed, an item stays at its top (and keeps its option) for as long as it is in the
 *    window, whatever comes or goes around it. Only when something it was clear of has grown into
 *    it (a bar that got taller) does it have to move, and then the lower of the two moves.
 * 2. A new item goes as high as it fits: it tries the top and works down to the first gap that
 *    holds it, slipping between items already placed where there is room.
 *
 * Nothing is squeezed up while the track moves, so it can keep empty room at the top that newer
 * items fill. Once it is still, a call with `rise` lets each placed item (highest first, keeping its
 * option) move up into room that opened above it; nothing ever moves down for it.
 * `top` and `height` are in any unit: give every item height 1 and the tops are lane numbers.
 *
 * An item may offer `options` instead of `spans`: other ways to draw it (its label on the other
 * side, shortened, ...), each with a `cost`. It gets the option that fits highest, the cheapest of
 * those that fit equally high. Placing items one by one cannot see that a label will block the
 * next item, so among equally high options one reaching over the next item costs extra; new items
 * are placed with a mild and a strong extra, and the pass that keeps them higher (then cheaper) wins.
 * @param {HoistItem[]} items
 * @param {Map<string, Placement>} [previous]  `placed` from the last call
 * @param {number} [gap]  minimum free horizontal distance between two items side by side
 * @param {{ rise?: boolean }} [opts]
 * @returns {{ tops: Map<string, number>, choices: Map<string, number>, height: number,
 *             placed: Map<string, Placement> }}  `height` is the bottom of the lowest item
 */
export function hoist_window(items, previous = new Map(), gap = 0, { rise = false } = {}) {
  const kept = [];
  const fresh = [];
  for (const item of items) {
    const was = previous.get(item.id);
    if (was && was.choice < options_of(item).length) kept.push([item, was]);
    else fresh.push(item);
  }
  // Highest first, so when two kept items now collide the lower one is the one that moves.
  kept.sort((a, b) => a[1].top - b[1].top);
  const base = [];
  const placed = new Map();
  for (const [item, was] of kept) {
    const height = item.height ?? 1;
    const options = options_of(item);
    // Everything above has only moved up, so the old spot is still free unless something grew.
    const top = rise
      ? Math.min(was.top, highest_fit(base, options[was.choice].spans, height, gap))
      : was.top;
    const order = [was.choice, ...options.keys()].filter((i, k) => k === 0 || i !== was.choice);
    const choice = order.find((i) => !overlaps(base, options[i].spans, top, top + height, gap));
    if (choice === undefined) {
      fresh.push(item);
      continue;
    }
    base.push({ spans: options[choice].spans, top, bottom: top + height });
    placed.set(item.id, { top, choice });
  }
  fresh.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0) || min_start(a) - min_start(b));
  let best = null;
  const passes = fresh.some((item) => options_of(item).length > 1) ? CROWDING : [0];
  for (const crowding of passes) {
    const pass = hoist_ordered(fresh, base, gap, crowding);
    if (
      !best ||
      pass.sum < best.sum - 1e-9 ||
      (Math.abs(pass.sum - best.sum) <= 1e-9 && pass.cost < best.cost)
    )
      best = pass;
  }
  for (const [id, place] of best.placed) placed.set(id, place);
  const tops = new Map();
  const choices = new Map();
  let height = 0;
  const by_id = new Map(items.map((item) => [item.id, item]));
  for (const [id, { top, choice }] of placed) {
    tops.set(id, top);
    choices.set(id, choice);
    height = Math.max(height, top + (by_id.get(id).height ?? 1));
  }
  return { tops, choices, height, placed };
}

/**
 * Places `order` (sorted by start) one by one around the rects in `base`, each as high as it fits.
 * @returns {{ placed: Map<string, Placement>, sum: number, cost: number }}  `sum` adds up the tops
 */
function hoist_ordered(order, base, gap, crowding) {
  const rects = [...base];
  const placed = new Map();
  let sum = 0;
  let cost = 0;
  order.forEach((item, i) => {
    const height = item.height ?? 1;
    const next_item = i + 1 < order.length ? order[i + 1] : null;
    const next =
      next_item && (next_item.priority ?? 0) === (item.priority ?? 0)
        ? min_start(next_item)
        : Infinity;
    const options = options_of(item);
    let best = null;
    options.forEach((option, k) => {
      const top = highest_fit(rects, option.spans, height, gap);
      const crowds = options.length > 1 && option.spans.some(([, to]) => to > next);
      const price = (option.cost ?? 0) + (crowds ? crowding : 0);
      if (!best || top < best.top || (top === best.top && price < best.price))
        best = { top, choice: k, price, cost: option.cost ?? 0 };
    });
    const { spans } = options[best.choice];
    rects.push({ spans, top: best.top, bottom: best.top + height });
    placed.set(item.id, { top: best.top, choice: best.choice });
    sum += best.top;
    cost += best.cost;
  });
  return { placed, sum, cost };
}

/** The highest top at which `spans`, `height` tall, clears every rect it would sit beside. */
function highest_fit(rects, spans, height, gap) {
  const in_the_way = rects
    .filter((rect) => collides(rect.spans, spans, gap))
    .sort((a, b) => a.top - b.top);
  let top = 0;
  for (const rect of in_the_way) {
    if (rect.top >= top + height) break;
    if (rect.bottom > top) top = rect.bottom;
  }
  return top;
}

/** Whether `spans` at [top, bottom) runs into any of `rects`. */
function overlaps(rects, spans, top, bottom, gap) {
  return rects.some(
    (rect) => rect.top < bottom && rect.bottom > top && collides(rect.spans, spans, gap),
  );
}

const options_of = (item) => item.options ?? [{ spans: item.spans }];
const min_start = (item) => {
  let min = Infinity;
  for (const span of options_of(item)[0].spans) if (span[0] < min) min = span[0];
  return min;
};
function collides(taken, spans, gap) {
  const n = taken.length;
  for (const [from, to] of spans) {
    for (let i = n - 1; i >= 0; i--) {
      if (from < taken[i][1] + gap && to + gap > taken[i][0]) return true;
    }
  }
  return false;
}

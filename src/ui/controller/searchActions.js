/**
 * Find-in-sequence behavior.
 * @module ui/controller/searchActions
 */
import { find_query, search_kind } from '../../core/search.js';

/**
 * Past this many matching features the map is left alone: dimming and naming hundreds of features
 * is slow, and a one-letter search that matches half the genome tells nothing anyway.
 */
export const MAX_MAP_MATCHES = 150;

/**
 * @param {import('../viewer.js').Viewer} viewer
 * @param {ReturnType<import('./selectionActions.js').create_selection_actions>} selection_actions
 */
export function create_search_actions(viewer, selection_actions) {
  const { store } = viewer;
  const actions = {
    /** Run a search; the first hit at or after the caret becomes the current one. */
    search(query, { keep_index = false } = {}) {
      const { record, caret, features, search_mode, enzymes } = store.state;
      if (!record) return;
      const hits = query.trim()
        ? find_query(record.seq, query, {
            features,
            circular: record.topology === 'circular',
            mode: search_mode,
            enzymes,
          })
        : [];
      let hit_index = -1;
      if (hits.length) {
        const previous = store.state.hit_index;
        const after = hits.findIndex((h) => h.start >= (caret ?? 0));
        hit_index =
          keep_index && previous >= 0 && previous < hits.length
            ? previous
            : after === -1
              ? 0
              : after;
      }
      // Names that matched get highlighted wherever they are drawn.
      const search_name = hits.some((h) => h.label)
        ? {
            needle: query.trim().toLowerCase(),
            exact: search_kind(query, search_mode, record.seq.length) !== null,
          }
        : null;
      // Features found by name stay in full colour; everything else is dimmed. (Not when the text
      // also matched the sequence itself.)
      const found = hits.every((h) => h.label)
        ? hits.filter((h) => h.feature_id).map((h) => h.feature_id)
        : [];
      store.set({
        query,
        hits,
        hit_index,
        search_name,
        match_ids: found.length && found.length <= MAX_MAP_MATCHES ? new Set(found) : null,
      });
      if (hit_index >= 0 && !keep_index) viewer.current_view?.reveal(hits[hit_index].start);
    },
    /** Go to the next (+1) or previous (-1) hit and select it. */
    step_hit(direction) {
      const { hits, hit_index } = store.state;
      if (!hits.length) return;
      const next = (hit_index + direction + hits.length) % hits.length;
      const hit = hits[next];
      // One state change for the hit and the selection, so the views draw once per step.
      const extra = { hit_index: next };
      // A feature found by name is selected as a feature (its details open); a peptide is read on
      // the strand it was found on, so its amino acids are shown.
      if (hit.feature_id) selection_actions.select_feature(hit.feature_id, false, extra);
      else
        selection_actions.select_range(
          hit.start,
          hit.end,
          hit.protein ? hit.strand : null,
          false,
          extra,
        );
      // The selection may have been refused (selection disabled, feature gone): still show the hit.
      if (store.state.hit_index !== next) store.set(extra);
      viewer.current_view?.reveal(hit.start);
    },
    /**
     * Mark ranges on the map for the feature list's filter, the way a search marks its hits. The
     * search bar wins while it is open.
     * @param {{ start: number, end: number, strand?: 1|-1 }[]} ranges
     * @param {string[]} [feature_ids]  features to keep in full colour, the rest are dimmed
     * @param {string} [needle]  the filter text, lower-case, to mark inside names
     * @param {number} [count]  how many rows match (shown on the toolbar chip)
     */
    set_list_hits(ranges, feature_ids = [], needle = '', count = ranges.length) {
      const { search_open, query, hits, match_ids, search_name, list_filter, list_count } =
        store.state;
      if (search_open && query.trim()) return;
      if (ranges.length > MAX_MAP_MATCHES) {
        ranges = [];
        feature_ids = [];
      }
      const next = ranges.map((r) => ({ start: r.start, end: r.end, strand: r.strand || 1 }));
      if (
        !next.length &&
        !hits.length &&
        !match_ids &&
        !search_name &&
        list_filter === needle &&
        list_count === count
      )
        return;
      store.set({
        hits: next,
        hit_index: -1,
        match_ids: feature_ids.length ? new Set(feature_ids) : null,
        list_filter: needle,
        list_count: count,
        // The typed text is marked in yellow wherever a matching name is drawn.
        search_name: feature_ids.length && needle ? { needle, exact: false } : null,
      });
    },
    /**
     * Select the next (+1) or previous (-1) of `rows` after the one selected now (wrapping) and
     * bring it into view, in whichever view is open. For stepping through the list filter.
     * @param {{ id?: string, start: number, end: number }[]} rows
     */
    step_rows(rows, direction = 1) {
      if (!rows.length) return;
      const { selection } = store.state;
      const at = rows.findIndex((r) =>
        r.id
          ? r.id === selection?.feature_id
          : r.start === selection?.start && r.end === selection?.end,
      );
      const next =
        rows[
          (at === -1 ? (direction > 0 ? 0 : rows.length - 1) : at + direction + rows.length) %
            rows.length
        ];
      if (next.id) selection_actions.select_feature(next.id);
      else selection_actions.select_range(next.start, next.end);
      viewer.current_view?.reveal(next.start);
    },
    /** The x on the toolbar's search chip: drop the search and the list filter. */
    clear_search_marks() {
      if (store.state.query.trim() || store.state.search_open) actions.toggle_search(false);
      store.set({ list_filter_clear: (store.state.list_filter_clear ?? 0) + 1 });
    },
    /** Read the query as DNA or as a peptide (all six frames), then search again. */
    set_search_mode(mode) {
      store.set({
        search_mode: mode === 'protein' ? 'protein' : 'dna',
      });
      actions.search(store.state.query);
    },
    toggle_search(open, { focus = true } = {}) {
      const search_open = open ?? !store.state.search_open;
      if (search_open && store.state.ui?.search === false) return;
      if (!search_open)
        store.set({
          search_open,
          query: '',
          hits: [],
          hit_index: -1,
          search_name: null,
          match_ids: null,
        });
      else
        store.set({
          search_open,
        });
      if (!search_open && focus) viewer.focus();
    },
  };
  return actions;
}

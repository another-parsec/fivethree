// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { $ } from '../src/ui/mini.js';
import { Viewer } from '../src/ui/viewer.js';
import { SCOPED_SITE_SEQUENCE } from '../src/core/restriction.js';
import { random_dna } from './helpers/fixtures.js';

/** Build a large FASTA sequence (> SCOPED_SITE_SEQUENCE) with known EcoRI/BamHI sites in a locus. */
function large_fasta(length = SCOPED_SITE_SEQUENCE + 50_000) {
  const dna = random_dna(length, 19);
  const patched = `${dna.slice(0, 10_000)}GAATTC${'A'.repeat(200)}GGATCC${dna.slice(10_212)}`;
  return `>large_genome\n${patched}\n`;
}

function mount_viewer(options = {}) {
  const host = document.createElement('div');
  host.style.width = '900px';
  host.style.height = '600px';
  document.body.append(host);
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 900 });
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 600 });
  const viewer = new Viewer($(host), {
    auto_annotate: false,
    ...options,
  });
  viewer.store.set({ width: 900, height: 600 });
  return {
    viewer,
    host,
    cleanup: () => {
      viewer.destroy();
      host.remove();
    },
  };
}

describe('scoped restriction sites on large sequences', () => {
  it('avoids scanning the whole sequence in circular view and scopes to a selection', async () => {
    const { viewer, host, cleanup } = mount_viewer({
      view: 'circular',
      restriction: { show: true, filter: 'all' },
    });
    try {
      await viewer.load(large_fasta());
      expect(viewer.store.state.site_scope).toMatchObject({
        kind: 'too_wide',
        reason: 'circular',
      });
      expect(viewer.store.state.all_sites).toEqual([]);

      // Switch feature list to Enzymes tab: should show guidance rather than freezing.
      host.querySelector('[data-tab="enzymes"]').click();
      expect(host.querySelector('.f3-feature-list-empty')?.textContent).toMatch(/Select a region/i);

      // Select a 5 kb region around our known EcoRI + BamHI sites.
      viewer.actions.select_range(9_500, 14_500);
      expect(viewer.store.state.site_scope).toEqual({
        kind: 'selection',
        start: 9_500,
        end: 14_500,
      });
      const enzymes = new Set(viewer.store.state.all_sites.map((s) => s.enzyme));
      expect(enzymes.has('EcoRI')).toBe(true);
      expect(enzymes.has('BamHI')).toBe(true);
      expect(viewer.store.state.all_sites.every((s) => s.cut >= 9_500 && s.cut <= 14_500)).toBe(
        true,
      );
      expect(host.querySelector('[data-role="status-bar"]')?.textContent).toMatch(/In selection/i);

      // Clicking a restriction site keeps the surrounding selection scope and labels the count clearly.
      const eco = viewer.store.state.all_sites.find(
        (s) => s.enzyme === 'EcoRI' && s.start === 10_000,
      );
      expect(eco).toBeTruthy();
      viewer.actions.select_site(eco.start, eco.start + eco.length, eco.enzyme);
      expect(viewer.store.state.site_scope).toEqual({
        kind: 'selection',
        start: 9_500,
        end: 14_500,
      });
      expect(host.querySelector('.f3-panel')?.textContent).toContain('Cuts in selection');
    } finally {
      cleanup();
    }
  });

  it('scopes to the visible window in Linear view when zoomed in and prompts to zoom in when wide', async () => {
    const { viewer, host, cleanup } = mount_viewer({
      view: 'linear',
      restriction: { show: true, filter: 'all' },
    });
    try {
      await viewer.load(large_fasta());
      // Zoomed all the way out to fit 300 kb: too wide to scan sites.
      viewer.zoom_fit();
      viewer.current_view.draw();
      expect(viewer.store.state.site_scope).toMatchObject({
        kind: 'too_wide',
        reason: 'view',
      });
      expect(host.querySelector('.f3-lin-note')?.textContent).toMatch(
        /Zoom in to see restriction sites/i,
      );

      // Zoom into a 10 kb window around base 10,000.
      viewer.current_view.zoom_to_range(8_000, 18_000, 1);
      viewer.current_view.draw();
      expect(viewer.store.state.site_scope?.kind).toBe('window');
      expect(viewer.store.state.all_sites.length).toBeGreaterThan(0);
      expect(viewer.store.state.all_sites.some((s) => s.enzyme === 'EcoRI')).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('scopes to the visible rows in Sequence view', async () => {
    const { viewer, cleanup } = mount_viewer({
      view: 'sequence',
      restriction: { show: true, filter: 'common' },
    });
    try {
      await viewer.load(large_fasta());
      expect(viewer.store.state.site_scope?.kind).toBe('window');
      expect(viewer.store.state.site_scope.scan_end).toBeLessThan(SCOPED_SITE_SEQUENCE);
      expect(viewer.store.state.all_sites.length).toBeGreaterThan(0);
    } finally {
      cleanup();
    }
  });
});

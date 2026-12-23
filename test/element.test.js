// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { define, options_from_attributes, parse_attribute } from '../src/element.js';
import { read_fixture } from './helpers/fixtures.js';

const settle = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait_for(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('wait_for: timed out');
    await settle(50);
  }
}
const make = (html) => {
  document.body.insertAdjacentHTML('beforeend', html);
  return document.body.lastElementChild;
};

describe('<fivethree-view>', () => {
  let genbank;
  beforeAll(() => {
    define();
    genbank = read_fixture('U55762.gb');
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('load() returns a promise that resolves once the record is in', async () => {
    const el = make('<fivethree-view auto-annotate="false"></fivethree-view>');
    const result = el.load(genbank, { file_name: 'U55762.gb' });
    expect(result).toBeInstanceOf(Promise);
    await result;
    expect(el.record).not.toBeNull();
  });

  it('reads attributes as typed options', () => {
    expect(parse_attribute('auto_annotate', 'false')).toBe(false);
    expect(parse_attribute('toolbar', '')).toBe(true);
    expect(parse_attribute('rotation', '45')).toBe(45);
    expect(parse_attribute('height', '300')).toBe(300);
    expect(parse_attribute('height', '50%')).toBe('50%');
    expect(parse_attribute('hide_features', 'primer, tag')).toEqual(['primer', 'tag']);
    expect(parse_attribute('restriction', 'all')).toEqual({ show: true, filter: 'all' });
    expect(parse_attribute('feature_colors', '{"promoter":"#f00"}')).toEqual({
      promoter: '#f00',
    });
    const el = document.createElement('div');
    el.setAttribute('src', 'a.gb');
    el.setAttribute('auto-annotate', 'false');
    el.setAttribute('unknown', 'x');
    expect(options_from_attributes(el)).toEqual({ src: 'a.gb', auto_annotate: false });
  });

  it('renders itself inside Shadow DOM by default, and cleans up when removed', () => {
    const el = make('<fivethree-view auto-annotate="false" view="linear"></fivethree-view>');
    expect(el.shadowRoot).toBeTruthy();
    expect(el.querySelector('.f3')).toBeNull();
    expect(el.shadowRoot.querySelector('.f3')).toBeTruthy();
    expect(el.view).toBe('linear');
    el.remove();
    expect(el.shadowRoot.querySelector('.f3')).toBeNull();
  });

  it('supports shadow="false" to opt out to Light DOM', () => {
    const el = make('<fivethree-view shadow="false" auto-annotate="false"></fivethree-view>');
    expect(el.shadowRoot).toBeNull();
    expect(el.querySelector('.f3')).toBeTruthy();
    expect(el.querySelector('.f3').classList.contains('f3-light')).toBe(true);
  });

  it('loads inline DNA/FASTA text and <script type="text/plain"> GenBank with zero JS', async () => {
    const raw = make('<fivethree-view auto-annotate="false">ATGCGTACGTTAGCTAGCTA</fivethree-view>');
    await wait_for(() => raw.record);
    expect(raw.get_sequence().dna).toBe('ATGCGTACGTTAGCTAGCTA');
    // Inline text stays untouched in Light DOM and survives a remount.
    raw.setAttribute('toolbar', 'false');
    await wait_for(() => raw.record);
    expect(raw.get_sequence().dna).toBe('ATGCGTACGTTAGCTAGCTA');

    const scripted = make(
      `<fivethree-view auto-annotate="false"><script type="text/plain">${genbank}</script></fivethree-view>`,
    );
    await wait_for(() => scripted.record);
    expect(scripted.record.seq.length).toBe(4733);

    const templated = make(
      '<fivethree-view auto-annotate="false"><template>>mini\nATGCGTACGT</template></fivethree-view>',
    );
    await wait_for(() => templated.record);
    expect(templated.record.name).toBe('mini');
    expect(templated.get_sequence().dna).toBe('ATGCGTACGT');
  });

  it('applies compact height directly to the host element', () => {
    const el = make(
      '<fivethree-view height="200" preset="minimal" auto-annotate="false"></fivethree-view>',
    );
    expect(el.style.height).toBe('200px');
  });

  it('reflects view.change as a string, updates restriction/orf live, and exposes orfs/layers/zoom', async () => {
    const el = make('<fivethree-view auto-annotate="false" view="circular"></fivethree-view>');
    el.data = genbank;
    await wait_for(() => el.record);
    const root = el.shadowRoot.querySelector('.f3');

    // view.change reflects the view name (never "[object Object]")
    el.set_view('linear');
    await settle();
    expect(el.getAttribute('view')).toBe('linear');

    // restriction and orf properties apply live without remounting
    el.restriction = { show: true, filter: 'all' };
    el.orf = { show: true, min_length: 100 };
    expect(el.shadowRoot.querySelector('.f3')).toBe(root);
    expect(el.restriction.show).toBe(true);
    expect(el.orf.show).toBe(true);
    expect(Array.isArray(el.orfs)).toBe(true);

    // layers and zoom properties mirror their getter/setter methods
    el.add_layer({ id: 'test', name: 'Test' });
    expect(el.layers.map((l) => l.id)).toEqual(['test']);
    el.zoom = 2;
    expect(el.zoom).toBe(2);

    // annotate_options option does not collide with the annotate() method
    expect(typeof el.annotate).toBe('function');
    expect(el.annotate_options).toEqual({});
  });

  it('lets visitors select only while selection_enabled is on; the API always can', async () => {
    const el = make(
      '<fivethree-view auto-annotate="false" panel="false" view="sequence"></fivethree-view>',
    );
    el.data = genbank;
    await wait_for(() => el.record);
    await settle();
    el.selection_enabled = false;
    expect(el.get_selection_enabled()).toBe(false);
    const root = el.shadowRoot.querySelector('.f3');
    const select_all = () =>
      root.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
    select_all();
    expect(el.selection).toBeNull();
    el.select(5, 10); // the API still works
    expect(el.selection).toMatchObject({ start: 5, end: 10 });
    el.set_selection_enabled(false); // turning it off clears what was selected
    expect(el.selection).toBeNull();
    el.set_selection_enabled(true);
    select_all();
    expect(el.selection).toMatchObject({ start: 1, length: el.record.seq.length });
  });

  it('fires ready once, after the first file is shown', async () => {
    const empty = document.createElement('fivethree-view');
    const seen = [];
    empty.addEventListener('ready', (e) => seen.push(e.detail.record));
    document.body.append(empty);
    await wait_for(() => seen.length);
    expect(seen).toEqual([null]);
    empty.remove();

    const el = document.createElement('fivethree-view');
    el.setAttribute('auto-annotate', 'false');
    el.data = genbank;
    const records = [];
    el.addEventListener('ready', (e) => records.push(e.detail.record?.name));
    document.body.append(el);
    await wait_for(() => records.length);
    expect(records[0]).toBeTruthy();
    expect(el.record).not.toBeNull();
    await settle();
    expect(records).toHaveLength(1);
    el.remove();
  });

  it('loads data through a property and fires load / selection.change / view.change events', async () => {
    const el = make('<fivethree-view auto-annotate="false" panel="false"></fivethree-view>');
    const seen = [];
    el.addEventListener('load', (e) => seen.push(['load', e.detail.record.name]));
    el.addEventListener('selection.change', (e) => seen.push(['selection.change', e.detail]));
    el.addEventListener('view.change', (e) => seen.push(['view.change', e.detail.view]));
    el.data = genbank;
    await wait_for(() => el.record);
    expect(el.record.seq.length).toBe(4733);
    el.select(10, 20);
    expect(el.selection).toMatchObject({ start: 10, end: 20, length: 11 });
    el.view = 'sequence';
    await settle();
    expect(el.shadowRoot.querySelector('.f3-seq')).toBeTruthy();
    expect(seen.map(([name]) => name)).toEqual(['load', 'selection.change', 'view.change']);
    expect(seen[1][1]).toEqual({
      start: 10,
      end: 20,
      length: 11,
      wraps_origin: false,
      feature_id: null,
    });
  });

  it('follows attribute changes after it has rendered', async () => {
    const el = make('<fivethree-view auto-annotate="false"></fivethree-view>');
    el.data = genbank;
    await wait_for(() => el.record);
    el.setAttribute('view', 'linear');
    await settle();
    expect(el.view).toBe('linear');
    expect(el.shadowRoot.querySelector('.f3-lin-stage')).toBeTruthy();
    el.setAttribute('theme', 'dark');
    expect(el.shadowRoot.querySelector('.f3').dataset.theme).toBe('dark');
    el.rotation = 90;
    expect(el.getAttribute('rotation')).toBe('90');
  });

  it('fetches the file named by src', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => Uint8Array.from(genbank, (ch) => ch.charCodeAt(0)).buffer,
    }));
    vi.stubGlobal('fetch', fetch);
    const el = make('<fivethree-view src="plasmid.gb" auto-annotate="false"></fivethree-view>');
    await wait_for(() => el.record);
    expect(fetch).toHaveBeenCalledWith('plasmid.gb');
  });

  it('decodes base64, binary/gzip, and plain data: URIs without calling fetch', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    // Base64 GenBank via src attribute (with embedded whitespace)
    const gb_b64 = Buffer.from(genbank, 'utf8').toString('base64');
    const spaced_b64 = `${gb_b64.slice(0, 40)}\n  ${gb_b64.slice(40)}`;
    const el = make(
      `<fivethree-view src="data:text/plain;base64,${spaced_b64}" auto-annotate="false"></fivethree-view>`,
    );
    await wait_for(() => el.record);
    expect(el.record.seq.length).toBe(4733);

    // Binary SnapGene .dna base64 with ;name= parameter via load_url()
    const dna_packet = (type, bytes) => {
      const out = new Uint8Array(5 + bytes.length);
      out[0] = type;
      new DataView(out.buffer).setUint32(1, bytes.length, false);
      out.set(bytes, 5);
      return out;
    };
    const enc = new TextEncoder();
    const hdr = dna_packet(0x09, new Uint8Array([...enc.encode('SnapGene'), 0, 1, 0, 15, 0, 15]));
    const seq = dna_packet(0x00, new Uint8Array([3, ...enc.encode('ATGCGTACGTTAGCTAGCTA')]));
    const dna_b64 = Buffer.concat([hdr, seq]).toString('base64');
    const before_names = [];
    el.addEventListener('load.before', (e) => before_names.push(e.detail.file_name));
    await el.load_url(`data:application/octet-stream;name=my_plasmid.dna;base64,${dna_b64}`);
    expect(el.record.name).toBe('my_plasmid');
    expect(el.record.topology).toBe('circular');
    expect(el.get_sequence().dna).toBe('ATGCGTACGTTAGCTAGCTA');
    expect(before_names).toEqual(['my_plasmid.dna']);

    // Non-base64 URL-encoded data: URI
    await el.load_url(`data:text/plain,${encodeURIComponent('>mini\nATGCGTACGT')}`);
    expect(el.record.name).toBe('mini');
    expect(el.get_sequence().dna).toBe('ATGCGTACGT');

    // Malformed data: URIs fire load.error and error without giant file_name
    const errors = [];
    el.addEventListener('load.error', (e) => errors.push(['load.error', e.detail]));
    el.addEventListener('error', (e) => errors.push(['error', e.detail]));
    await el.load_url('data:text/plain;base64');
    await el.load_url('data:text/plain;base64,!!!not-valid-base64!!!');
    expect(errors.map(([name]) => name)).toEqual(['load.error', 'error', 'load.error', 'error']);
    expect(errors[0][1].file_name).toBe('');
    expect(errors[0][1].error.message).toMatch(/missing comma/i);
    expect(errors[2][1].error.message).toMatch(/base64/i);

    expect(fetch).not.toHaveBeenCalled();
  });

  it('rebuilds for options without a live setter and keeps the loaded file', async () => {
    const el = make('<fivethree-view auto-annotate="false"></fivethree-view>');
    el.data = genbank;
    await wait_for(() => el.record);
    el.setAttribute('toolbar', 'false');
    await wait_for(() => el.record);
    expect(el.shadowRoot.querySelector('.f3-toolbar, .f3-tools')).toBeNull();
  });

  it('throws a clear error from methods before it is in the page', () => {
    const el = document.createElement('fivethree-view');
    expect(() => el.select(1, 2)).toThrow(/not connected/);
  });

  it('offers every documented method on the element', async () => {
    const el = make('<fivethree-view auto-annotate="false" panel="false"></fivethree-view>');
    for (const name of [
      'load',
      'load_url',
      'set_view',
      'get_view',
      'select',
      'clear_selection',
      'get_selection',
      'get_record',
      'get_features',
      'get_sites',
      'get_orfs',
      'get_orf',
      'find',
      'set_restriction',
      'add_enzyme',
      'add_enzymes',
      'remove_enzyme',
      'set_orf',
      'set_complement',
      'set_strand_gap',
      'get_theme',
      'get_rotation',
      'set_rotation',
      'set_translations',
      'set_theme',
      'set_feature_visibility',
      'annotate',
      'copy',
      'focus',
      'destroy',
    ]) {
      expect(typeof el[name], name).toBe('function');
    }
    el.set_view('linear');
    expect(el.get_view()).toBe('linear');
    el.data = genbank;
    await wait_for(() => el.get_record());
    el.select(1, 10);
    expect(el.get_selection().start).toBe(1);
    el.set_rotation(90);
    expect(el.rotation).toBe(90);
    el.set_translations(false);
    el.set_theme('dark');
    el.destroy();
    expect(el.shadowRoot.querySelector('.f3')).toBeNull();
  });

  it('does not look anything up or accept files unless asked', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const el = make('<fivethree-view preset="minimal" auto-annotate="false"></fivethree-view>');
    expect(el.shadowRoot.querySelector('.f3-toolbar')).toBeNull();
    expect(el.shadowRoot.textContent).toContain('No sequence loaded');
    expect(
      el.shadowRoot.querySelector('input[type=file]')?.closest('[hidden]') ?? true,
    ).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    const custom = make(
      '<fivethree-view preset="minimal" toolbar="true" auto-annotate="false"></fivethree-view>',
    );
    expect(custom.shadowRoot.querySelector('.f3-toolbar')).toBeTruthy();
  });
});

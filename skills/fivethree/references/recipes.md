# Bioinformatics Recipes for FiveThree

All viewer API coordinates below are **1-based inclusive** (`end < start` wraps a circular origin).

## 1. Sliding-window GC% numeric data track

```js
el.set_view('linear');
const { dna } = el.get_sequence();
const win = 50;
const gc = new Float32Array(dna.length);

for (let i = 0; i < dna.length; i++) {
  const start = Math.max(0, i - (win >> 1));
  const slice = dna.slice(start, start + win);
  const count = (slice.match(/[GC]/gi) || []).length;
  gc[i] = (count / slice.length) * 100;
}

el.add_track({
  id: 'gc-percent',
  name: 'GC%',
  type: 'area', // 'line' | 'area' | 'bar' | 'heatmap'
  placement: 'above',
  height: 48,
  min: 20,
  max: 80,
  baseline: 50,
  unit: '%',
  color: '#3b82f6',
  values: gc,
});
```

## 2. Non-destructive annotation layers

Layers render in Linear and Sequence views without mutating the underlying record or downloads.

```js
el.add_layer({ id: 'domains', name: 'Domains', placement: 'above' });

el.add_annotation('domains', {
  kind: 'region',
  start: 600,
  end: 1350,
  text: 'Reporter cassette',
  detail: 'CMV + EGFP',
  color: '#6366f1',
});

el.add_annotation('domains', {
  kind: 'bracket',
  start: 679,
  end: 1398,
  text: 'EGFP ORF',
});

el.add_annotation('domains', {
  kind: 'junction',
  after: 678,
  text: 'Start',
  glyph: 'caret', // 'line' | 'caret' | 'triangle' | 'diamond' | 'nick' | 'dot'
});
```

## 3. Per-codon and per-base coloring

```js
el.set_view('sequence');
el.set_translations(true);

const cds = el.get_features({ type: 'CDS' })[0];
if (cds) {
  cds.codon_color = (i, { aa }) => {
    if (aa === 'C') return '#f59e0b';
    if (aa === 'H') return '#8b5cf6';
    return null;
  };
}
```

## 4. Custom restriction enzymes & ORF overlay

```js
el.add_enzyme({ name: 'MyCutI', site: 'GAA^TTC' }); // ^ marks top-strand cut
el.add_enzyme({ name: 'TypeIIS', site: 'GGTCTC', cut: [7, 11], temp: 55 });
el.set_restriction({ show: true, filter: 'unique' });
el.set_orf({ show: true, min_length: 100, strands: 'both' });
```

## 5. IUPAC DNA & six-frame peptide search

```js
const dna_hits = el.find('GAATTC');
const fuzzy_hits = el.find('GATTACAGATTACA', { min_identity: 0.9 });
const peptide_hits = el.find('VSKGEELFT', { protein: true });

if (peptide_hits[0]) {
  el.add_feature({
    ...peptide_hits[0],
    name: 'Matched peptide',
    type: 'misc_feature',
    color: '#10b981',
  });
}
```

## 6. Error handling & cancelable loads

```js
el.addEventListener('load.before', (e) => {
  if (e.detail.file && e.detail.file.size > 20_000_000) {
    e.preventDefault();
    alert('Please choose a file smaller than 20 MB.');
  }
});

el.addEventListener('load.error', (e) => {
  console.error('Failed to load sequence:', e.detail.error.message);
});
```

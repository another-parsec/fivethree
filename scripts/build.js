/**
 * Build script: bundles `<fivethree-view>`, the detection worker (inlined as a string) and the CSS into
 * dist/. Run with `npm run build`, or `npm run dev` to rebuild on change.
 */
import { build, transform } from 'esbuild';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { watch } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { build_icon_css } from './icons.js';
import { write_docs_html } from './docs.js';
const root = path.resolve(fileURLToPath(import.meta.url), '../..');
const dist = path.join(root, 'dist');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const banner = `/*! fivethree v${pkg.version} | MIT | includes Font Awesome Free icons (CC BY 4.0) */`;

/** Order matters: tokens first, then base layout, then components. */
const STYLE_FILES = [
  'tokens.css',
  'base.css',
  'toolbar.css',
  'views.css',
  'featureList.css',
  'panel.css',
];
async function build_worker() {
  const result = await build({
    entryPoints: [path.join(root, 'src/core/detect.worker.js')],
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    target: 'es2020',
  });
  return result.outputFiles[0].text;
}
async function build_script(worker_source, css) {
  const shared = {
    entryPoints: [path.join(root, 'src/index.js')],
    bundle: true,
    format: 'iife',
    globalName: 'Fivethree',
    target: 'es2020',
    banner: {
      js: banner,
    },
    define: {
      __DETECT_WORKER_SOURCE__: JSON.stringify(worker_source),
      __FIVETHREE_CSS__: JSON.stringify(css),
    },
  };
  await build({
    ...shared,
    outfile: path.join(dist, 'fivethree.js'),
  });
  await build({
    ...shared,
    minify: true,
    outfile: path.join(dist, 'fivethree.min.js'),
  });
  // ES module for bundlers and Node: `import { parse } from 'fivethree'`.
  await build({
    ...shared,
    format: 'esm',
    globalName: undefined,
    outfile: path.join(dist, 'fivethree.esm.js'),
  });
  // CommonJS for `require('fivethree')` in Node and older bundlers.
  await build({
    ...shared,
    format: 'cjs',
    globalName: undefined,
    outfile: path.join(dist, 'fivethree.cjs'),
  });
  // Headless core only: no element, no styles, no side effects (`import ... from 'fivethree/core'`).
  const core_shared = {
    entryPoints: [path.join(root, 'src/core.js')],
    bundle: true,
    target: 'es2020',
    banner: { js: banner },
  };
  await build({
    ...core_shared,
    format: 'esm',
    outfile: path.join(dist, 'fivethree.core.esm.js'),
  });
  await build({
    ...core_shared,
    format: 'cjs',
    outfile: path.join(dist, 'fivethree.core.cjs'),
  });
}
async function build_styles() {
  const read = (file) => readFile(path.join(root, 'src/styles', file), 'utf8');
  const parts = await Promise.all(STYLE_FILES.map(read));
  const dark = await read('dark.css');
  const { SVG_CSS } = await import(
    `${pathToFileURL(path.join(root, 'src/ui/svgStyles.js')).href}?t=${Date.now()}`
  );
  const css = [
    banner,
    ...parts,
    await build_icon_css(root),
    `.f3[data-theme="dark"] {\n${dark}\n}`,
    `@media (prefers-color-scheme: dark) {\n  .f3[data-theme="auto"] {\n${dark}\n  }\n}`,
    SVG_CSS,
  ].join('\n\n');
  await writeFile(path.join(dist, 'fivethree.css'), css);
  const minified = await transform(css, {
    loader: 'css',
    minify: true,
  });
  await writeFile(path.join(dist, 'fivethree.min.css'), `${banner}\n${minified.code}`);
  return minified.code;
}

/** One well-used E. coli codon per residue, so the demo construct back-translates readably. */
const DEMO_CODONS = {
  A: 'gcg',
  R: 'cgt',
  N: 'aac',
  D: 'gat',
  C: 'tgc',
  Q: 'cag',
  E: 'gaa',
  G: 'ggc',
  H: 'cat',
  I: 'att',
  L: 'ctg',
  K: 'aaa',
  M: 'atg',
  F: 'ttt',
  P: 'ccg',
  S: 'agc',
  T: 'acc',
  W: 'tgg',
  Y: 'tat',
  V: 'gtg',
  '*': 'taa',
};

/** The parts of the demo fusion, in order; each becomes a feature of its own inside the CDS. */
const FUSION_PARTS = [
  ['MGSSHHHHHHSSG', '6xHis tag', 'misc_feature', 'Nickel affinity handle'],
  ['LVPRGS', 'Thrombin site', 'misc_feature', 'Thrombin cuts LVPR / GS'],
  ['ENLYFQG', 'TEV site', 'misc_feature', 'TEV protease cuts ENLYFQ / G'],
  [null, 'EGFP', 'CDS', 'Enhanced green fluorescent protein'],
  ['GGGGSGGGGS', '(G4S)2 linker', 'misc_feature', 'Flexible linker'],
  ['LEVLFQGP', 'HRV 3C site', 'misc_feature', 'HRV 3C (PreScission) cuts LEVLFQ / GP'],
  ['WSHPQFEK', 'Strep-tag II', 'misc_feature', 'Streptactin affinity handle'],
  ['*', null, null, null],
];

/**
 * An expression construct whose protein carries a thrombin, a TEV and an HRV 3C site around
 * EGFP (its sequence taken from the pEGFP-N1 fixture): what the protease cut marks are for.
 */
async function fusion_genbank() {
  const fixture = await readFile(path.join(root, 'test/fixtures/U55762.gb'), 'utf8');
  const egfp = /\/translation="([^"]+)"/.exec(fixture)[1].replace(/\s+/g, '');
  const lead = 'ttgacaattaatcatcggctcgtataatgtgtggaattgtgagcggataacaatttcacacaggaaacagctatgaccatg'; // trc promoter + RBS
  const tail = 'ctcgagcaccaccaccaccaccactgagatccggctgctaacaaagcccgaaaggaagctgagttggctgctgccaccgct';
  const lines = [
    'DEFINITION  Synthetic His-thrombin-TEV-EGFP-3C-Strep expression construct.',
    'FEATURES             Location/Qualifiers',
    `     promoter        1..${lead.length - 30}`,
    '                     /label=trc promoter',
  ];
  let dna = lead;
  const cds_start = dna.length + 1;
  const feature = (name, type, note, start, end) =>
    lines.push(
      `     ${type.padEnd(16)}${start}..${end}`,
      `                     /label=${name}`,
      `                     /note=${note}`,
    );
  const parts = [];
  for (const [peptide, name, type, note] of FUSION_PARTS) {
    const residues = peptide ?? egfp;
    const start = dna.length + 1;
    dna += [...residues].map((aa) => DEMO_CODONS[aa]).join('');
    if (name) parts.push([name, type, note, start, dna.length]);
  }
  // The whole fusion first, so the parts inside it draw on top of it.
  feature(
    'His-TEV-EGFP-3C-Strep',
    'CDS',
    'The fusion protein, read as one open reading frame',
    cds_start,
    dna.length,
  );
  for (const part of parts) feature(...part);
  dna += tail;
  lines.unshift(`LOCUS       FUSION  ${dna.length} bp    DNA     linear   SYN 01-JAN-2026`);
  lines.push('ORIGIN');
  for (let i = 0; i < dna.length; i += 60)
    lines.push(
      `${String(i + 1).padStart(9)} ${dna
        .slice(i, i + 60)
        .match(/.{1,10}/g)
        .join(' ')}`,
    );
  lines.push('//');
  return lines.join('\n') + '\n';
}

/** A deterministic synthetic GenBank record crowded with features, for the demo. */
function dense_genbank(length = 30000, count = 1200) {
  let seed = 7;
  const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const bases = Array.from({ length }, () => 'acgt'[Math.floor(rand() * 4)]);
  const lines = [
    `LOCUS       DENSE ${length} bp    DNA     circular SYN 01-JAN-2026`,
    'DEFINITION  Synthetic crowded record.',
    'FEATURES             Location/Qualifiers',
  ];
  for (let i = 0; i < count; i++) {
    const big = i % 40 === 0;
    const size = big ? 600 + Math.floor(rand() * 1800) : 20 + Math.floor(rand() * 180);
    const start = 1 + Math.floor(rand() * (length - size));
    const end = start + size - 1;
    const loc = rand() < 0.5 ? `${start}..${end}` : `complement(${start}..${end})`;
    lines.push(
      `     misc_feature    ${loc}`,
      `                     /label=${big ? 'Gene' : 'Part'}${i + 1}`,
    );
  }
  lines.push('ORIGIN');
  for (let i = 0; i < length; i += 60) {
    const chunk = bases.slice(i, i + 60).join('');
    const groups = chunk.match(/.{1,10}/g).join(' ');
    lines.push(`${String(i + 1).padStart(9)} ${groups}`);
  }
  lines.push('//');
  return lines.join('\n') + '\n';
}

/** Embed real plasmid fixtures in examples/samples.js so the example works from file:// too. */
async function build_example_samples() {
  const fixtures = [
    [
      'pEGFP-N1',
      'U55762.gb',
      'Annotated GenBank plasmid with auto-annotated promoters and origins',
    ],
    ['pUC19', 'L09137.gb', 'Unannotated cloning vector (auto-annotated on load)'],
    ['pACYC184', 'X06403.gb', 'Circular plasmid with an origin-spanning CmR gene'],
    ['mCherry cDNA', 'AY678264.gb', 'Short linear coding sequence'],
  ];
  const samples = {};
  for (const [name, file, note] of fixtures) {
    samples[name] = {
      file,
      note,
      text: await readFile(path.join(root, 'test/fixtures', file), 'utf8'),
    };
  }
  samples['Tagged fusion protein'] = {
    file: 'fusion.gb',
    note: 'EGFP with affinity tags and thrombin, TEV, and HRV 3C protease sites',
    text: await fusion_genbank(),
  };
  samples['Dense (1200 features)'] = {
    file: 'dense.gb',
    note: 'Synthetic 30 kb circular record with 1,200 features',
    text: dense_genbank(),
  };
  await mkdir(path.join(root, 'examples'), { recursive: true });
  await writeFile(
    path.join(root, 'examples/samples.js'),
    `window.FIVETHREE_SAMPLES = ${JSON.stringify(samples)};\n`,
  );
}
async function run() {
  const started = Date.now();
  await mkdir(dist, {
    recursive: true,
  });
  await Promise.all([
    Promise.all([build_worker(), build_styles()]).then(([worker, css]) =>
      build_script(worker, css),
    ),
    build_example_samples(),
    write_docs_html(root, path.join(root, 'examples/docs.html'), { asset_prefix: '../docs/' }),
  ]);
  const sizes = await Promise.all(
    (await readdir(dist)).map(
      async (f) => `${f} ${((await readFile(path.join(dist, f))).length / 1024).toFixed(1)} KB`,
    ),
  );
  console.log(`Built in ${Date.now() - started} ms\n  ${sizes.join('\n  ')}`);
}
await run();
if (process.argv.includes('--watch')) {
  let timer = null;
  watch(
    path.join(root, 'src'),
    {
      recursive: true,
    },
    () => {
      clearTimeout(timer);
      timer = setTimeout(() => run().catch((error) => console.error(error.message)), 150);
    },
  );
  console.log('Watching src/ for changes...');
}

/**
 * Assemble a static GitHub Pages site from the example page, build output, and generated
 * agent/SEO assets (`llms.txt`, `llms-full.txt`, `robots.txt`, `sitemap.xml`).
 * Run after `npm run build` (or via `npm run pages`).
 *
 * The example HTML uses `../dist` and `../docs` so it works from `examples/` locally.
 * Pages serves the demo at the site root, so those paths are rewritten here.
 */
import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { write_docs_html } from './docs.js';

const root = path.resolve(fileURLToPath(import.meta.url), '../..');
const site = path.join(root, 'site');
const site_url = 'https://newcambrian.github.io/fivethree';
const repo_url = 'https://github.com/newcambrian/fivethree';
const assets = [
  'icon-light.svg',
  'icon-dark.svg',
  'logo-light.svg',
  'logo-dark.svg',
  'screenshot-circular.png',
  'social-preview.png',
];

async function require_file(file, hint) {
  try {
    await access(file);
  } catch {
    throw new Error(`${hint} (missing ${path.relative(root, file)})`);
  }
}

function build_llms_txt(pkg) {
  return `# ${pkg.name}

> Open-source, zero-dependency, embeddable DNA and plasmid sequence viewer (\`<fivethree-view>\` web component) with Circular, Linear, and Sequence views, built-in sequence analysis, and a DOM-free headless core (\`fivethree/core\`) for Node.js, Web Workers, and SSR. Version ${pkg.version}.

## Quick links

- [Live Interactive Demo & API Playground](${site_url}/)
- [Generated Documentation & Guides](${site_url}/docs.html)
- [Full Machine-Readable Integration Reference (llms-full.txt)](${site_url}/llms-full.txt)
- [npm Package](https://www.npmjs.com/package/${pkg.name})
- [GitHub Repository](${repo_url})

## Documentation & Type Definitions

- [README & Complete API Reference](${repo_url}/blob/main/README.md): Options, methods, events, layers, numeric data tracks, per-residue coloring, keyboard shortcuts, and headless API.
- [UI TypeScript Declarations](${repo_url}/blob/main/types/index.d.ts): Complete types for \`<fivethree-view>\`, options, events, features, layers, and tracks.
- [Core TypeScript Declarations](${repo_url}/blob/main/types/core.d.ts): Complete types for the DOM-free \`fivethree/core\` entry point.
- [Architecture Guide](${repo_url}/blob/main/ARCHITECTURE.md): Module layout, view lifecycle, and contributor guide.

## Agent Integration Skill

- [FiveThree Agent Skill (SKILL.md)](${repo_url}/blob/main/skills/fivethree/SKILL.md): Integration patterns, naming/coordinate rules, and customization guide.
- [Framework Integration Examples](${repo_url}/blob/main/skills/fivethree/references/frameworks.md): React/TypeScript, Next.js (App Router + SSR core), Vue 3, Svelte, and Node.js.
- [Bioinformatics Recipes](${repo_url}/blob/main/skills/fivethree/references/recipes.md): GC% data tracks, custom annotation layers, per-codon coloring, custom restriction enzymes, ORFs, and IUPAC/peptide search.

## Key Facts for Agents

- **Install:** \`npm install ${pkg.name}\` or \`<script src="https://unpkg.com/${pkg.name}@${pkg.version}"></script>\`
- **Entry points:** \`import 'fivethree'\` (browser custom element) and \`import { parse, detect_features, find_sites } from 'fivethree/core'\` (DOM-free Node/SSR/Worker).
- **Formats:** Auto-detects GenBank / ApE, FASTA, SnapGene \`.dna\`, EMBL, GFF3, raw DNA, \`.gz\`, and multi-record files (DNA only; standalone protein files are not supported).
- **Naming:** HTML attributes use \`kebab-case\`; JS properties, options, and methods use \`snake_case\`; events use dot-separated lowercase (\`selection.end\`, \`feature.click\`).
- **Coordinates:** Public viewer APIs (\`select\`, \`add_feature\`, \`feature.range\`, layers, sparse tracks) use **1-based inclusive** coordinates (\`end < start\` wraps circular origin). Stored records (\`get_record()\`, \`feature.start/end/segments\`) and \`fivethree/core\` use **0-based half-open \`[start, end)\`** coordinates.
`;
}

async function build_llms_full_txt(pkg) {
  const [readme, frameworks, recipes, core_types] = await Promise.all([
    readFile(path.join(root, 'README.md'), 'utf8'),
    readFile(path.join(root, 'skills/fivethree/references/frameworks.md'), 'utf8'),
    readFile(path.join(root, 'skills/fivethree/references/recipes.md'), 'utf8'),
    readFile(path.join(root, 'types/core.d.ts'), 'utf8'),
  ]);

  return `# ${pkg.name} v${pkg.version} — Complete Integration Reference

- Package: \`${pkg.name}\` (v${pkg.version}, MIT license, zero runtime dependencies)
- Live demo: ${site_url}/
- Repository: ${repo_url}
- npm: https://www.npmjs.com/package/${pkg.name}
- Pinned CDN: https://unpkg.com/${pkg.name}@${pkg.version}

---

${readme.trim()}

---

${frameworks.trim()}

---

${recipes.trim()}

---

## Headless Core TypeScript Signatures (\`types/core.d.ts\`)

\`\`\`ts
${core_types.trim()}
\`\`\`
`;
}

function build_robots_txt() {
  return `User-agent: *
Allow: /

Sitemap: ${site_url}/sitemap.xml
`;
}

function build_sitemap_xml() {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    `${site_url}/`,
    `${site_url}/use-cases.html`,
    `${site_url}/playground.html`,
    `${site_url}/api.html`,
    `${site_url}/docs.html`,
    `${site_url}/llms.txt`,
    `${site_url}/llms-full.txt`,
  ];
  const entries = urls
    .map((loc) => `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

async function assemble() {
  await require_file(
    path.join(root, 'dist/fivethree.min.js'),
    'Run `npm run build` before assembling the Pages site',
  );
  await require_file(
    path.join(root, 'examples/samples.js'),
    'Run `npm run build` before assembling the Pages site',
  );

  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const html_pages = ['index.html', 'use-cases.html', 'playground.html', 'api.html'];

  await mkdir(path.join(site, 'dist'), { recursive: true });
  await mkdir(path.join(site, 'docs'), { recursive: true });
  for (const page of html_pages) {
    const html = (await readFile(path.join(root, 'examples', page), 'utf8'))
      .replaceAll('../docs/', 'docs/')
      .replace('../dist/fivethree.js', 'dist/fivethree.min.js');
    await writeFile(path.join(site, page), html);
  }
  await write_docs_html(root, path.join(site, 'docs.html'), { asset_prefix: 'docs/' });
  await writeFile(path.join(site, '.nojekyll'), '');
  await writeFile(path.join(site, 'llms.txt'), build_llms_txt(pkg));
  await writeFile(path.join(site, 'llms-full.txt'), await build_llms_full_txt(pkg));
  await writeFile(path.join(site, 'robots.txt'), build_robots_txt());
  await writeFile(path.join(site, 'sitemap.xml'), build_sitemap_xml());
  await cp(path.join(root, 'examples/samples.js'), path.join(site, 'samples.js'));
  await cp(path.join(root, 'examples/site.css'), path.join(site, 'site.css'));
  await cp(path.join(root, 'examples/site.js'), path.join(site, 'site.js'));
  await cp(path.join(root, 'dist/fivethree.min.js'), path.join(site, 'dist/fivethree.min.js'));
  for (const file of assets) {
    await cp(path.join(root, 'docs', file), path.join(site, 'docs', file));
  }
  console.log(`Pages site written to ${path.relative(root, site)}/`);
}

await assemble();

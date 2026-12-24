/**
 * Assemble a static GitHub Pages site from the example page and build output.
 * Run after `npm run build` (or via `npm run pages`).
 *
 * The example HTML uses `../dist` and `../docs` so it works from `examples/` locally.
 * Pages serves the demo at the site root, so those paths are rewritten here.
 */
import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(fileURLToPath(import.meta.url), '../..');
const site = path.join(root, 'site');
const assets = ['icon-light.svg', 'icon-dark.svg', 'logo-light.svg', 'logo-dark.svg'];

async function require_file(file, hint) {
  try {
    await access(file);
  } catch {
    throw new Error(`${hint} (missing ${path.relative(root, file)})`);
  }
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

  const html = (await readFile(path.join(root, 'examples/index.html'), 'utf8'))
    .replaceAll('../docs/', 'docs/')
    .replace('../dist/fivethree.js', 'dist/fivethree.min.js');

  await mkdir(path.join(site, 'dist'), { recursive: true });
  await mkdir(path.join(site, 'docs'), { recursive: true });
  await writeFile(path.join(site, 'index.html'), html);
  await writeFile(path.join(site, '.nojekyll'), '');
  await cp(path.join(root, 'examples/samples.js'), path.join(site, 'samples.js'));
  await cp(path.join(root, 'dist/fivethree.min.js'), path.join(site, 'dist/fivethree.min.js'));
  for (const file of assets) {
    await cp(path.join(root, 'docs', file), path.join(site, 'docs', file));
  }
  console.log(`Pages site written to ${path.relative(root, site)}/`);
}

await assemble();

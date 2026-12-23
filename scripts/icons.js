/**
 * Builds the icon CSS: one tiny inline SVG per icon the UI uses, drawn as a CSS mask so it takes
 * the text color (`currentColor`). Only the icons listed here are shipped (about 26 KB
 * minified in `fivethree.min.css`, 34 icons), not
 * the whole Font Awesome set. The artwork is Font Awesome Free 6.5.2 (CC BY 4.0,
 * https://fontawesome.com/license/free); the package is a dev-only dependency used at build time.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** UI icon name -> [Font Awesome style, Font Awesome file name]. Keep in sync with src/ui/icons.js. */
const ICON_SOURCES = {
  copy: ['regular', 'copy'],
  download: ['solid', 'download'],
  search: ['solid', 'magnifying-glass'],
  filter: ['solid', 'sliders'],
  sort: ['solid', 'sort'],
  zoom_in: ['solid', 'magnifying-glass-plus'],
  zoom_out: ['solid', 'magnifying-glass-minus'],
  fit: ['solid', 'expand'],
  zoom_selection: ['solid', 'magnifying-glass-location'],
  auto: ['solid', 'wand-magic-sparkles'],
  features: ['solid', 'shapes'],
  feature_list: ['solid', 'list-ul'],
  panel: ['solid', 'table-columns'],
  help: ['regular', 'keyboard'],
  prev: ['solid', 'chevron-up'],
  next: ['solid', 'chevron-down'],
  expand: ['solid', 'chevron-right'],
  close: ['solid', 'xmark'],
  clear: ['solid', 'circle-xmark'],
  file: ['regular', 'file-lines'],
  upload: ['solid', 'cloud-arrow-up'],
  warning: ['solid', 'triangle-exclamation'],
  error: ['solid', 'circle-exclamation'],
  check: ['solid', 'check'],
  show: ['regular', 'eye'],
  hide: ['regular', 'eye-slash'],
  loading: ['solid', 'circle-notch'],
  dna: ['solid', 'dna'],
  protein: ['solid', 'circle-nodes'],
  reverse_complement: ['solid', 'right-left'],
  indices: ['solid', 'hashtag'],
  loop: ['solid', 'repeat'],
  strands: ['solid', 'grip-lines'],
  rotate: ['solid', 'rotate-left'],
  settings: ['solid', 'gear'],
};

const BASE = `/* Icons: Font Awesome Free 6.5.2 by @fontawesome (CC BY 4.0, https://fontawesome.com/license/free) */
.f3-i {
  display: inline-block;
  flex: none;
  width: 1em;
  height: 1em;
  vertical-align: -0.125em;
  background-color: currentColor;
  -webkit-mask: var(--fivethree-icon) center / contain no-repeat;
  mask: var(--fivethree-icon) center / contain no-repeat;
}
.f3-i-spin {
  animation: f3-spin 1s linear infinite;
}
@keyframes f3-spin {
  to {
    transform: rotate(360deg);
  }
}`;

/** @param {string} root  package root */
export async function build_icon_css(root) {
  const dir = path.join(root, 'node_modules/@fortawesome/fontawesome-free/svgs');
  const rules = [];
  for (const [name, [style, file]] of Object.entries(ICON_SOURCES)) {
    const svg = (await readFile(path.join(dir, style, `${file}.svg`), 'utf8'))
      .replace(/<!--.*?-->/gs, '')
      .replace(/\s+/g, ' ')
      .trim();
    const uri = `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}`;
    rules.push(`.f3-i-${name} { --fivethree-icon: url('${uri}'); }`);
  }
  return `${BASE}\n${rules.join('\n')}`;
}

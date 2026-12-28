/**
 * Zero-dependency documentation generator.
 * Reads README.md, framework & recipe guides, and TypeScript declarations to emit a
 * self-contained, searchable, light/dark-themed `docs.html` matching the main demo site.
 *
 * Called by `scripts/build.js` (to write `examples/docs.html`) and `scripts/pages.js`
 * (to write `site/docs.html` with site-root asset paths).
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const REPO_URL = 'https://github.com/newcambrian/fivethree';
const SITE_URL = 'https://newcambrian.github.io/fivethree';

function escape_html(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function slugify(text, seen) {
  const base = text
    .toLowerCase()
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const key = base || 'section';
  const count = seen.get(key) || 0;
  seen.set(key, count + 1);
  return count ? `${key}-${count + 1}` : key;
}

function resolve_href(raw) {
  const href = raw.trim();
  if (/^(https?:|mailto:|#)/i.test(href)) return href;
  if (href.startsWith('docs/')) return `${REPO_URL}/blob/main/${href}`;
  return `${REPO_URL}/blob/main/${href.replace(/^\.\//, '')}`;
}

function render_inline(text) {
  const tokens = [];
  const stash = (html) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000${idx}\u0000`;
  };

  // 1. Protect inline code spans first so markdown syntax inside backticks is untouched
  let out = text.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${escape_html(code)}</code>`));

  // 2. Escape remaining raw HTML characters
  out = escape_html(out);

  // 3. Links [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    const href = resolve_href(url);
    const external = /^https?:/i.test(href) ? ' target="_blank" rel="noopener"' : '';
    return stash(`<a href="${escape_html(href)}"${external}>${label}</a>`);
  });

  // 4. Bold and italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])_([^_]+)_(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
  out = out.replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,;:]|$)/g, '$1<em>$2</em>');

  // 5. Restore stashed HTML tokens
  // eslint-disable-next-line no-control-regex
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[Number(i)]);
}

function split_table_row(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let cur = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function is_table_separator(line) {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

/**
 * Render a Markdown document into HTML and extract headings for the sidebar TOC.
 * @param {string} md
 * @param {{ seen_slugs: Map<string, number>, min_toc_level?: number, max_toc_level?: number, id_prefix?: string }} opts
 */
function render_markdown(md, opts) {
  const { seen_slugs, min_toc_level = 2, max_toc_level = 3, id_prefix = '' } = opts;
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const headings = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      const lang = fence[1] || 'text';
      const code_lines = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        code_lines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      const code_text = code_lines.join('\n');
      html.push(
        `<div class="code-block">` +
          `<div class="code-block-head"><span class="code-lang">${escape_html(lang)}</span>` +
          `<button class="copy-btn" type="button">Copy</button></div>` +
          `<pre><code>${escape_html(code_text)}</code></pre></div>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      html.push('<hr />');
      i++;
      continue;
    }

    // Headings
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      const level = h[1].length;
      const raw_title = h[2].trim();
      const plain = raw_title.replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      const slug = slugify(`${id_prefix}${plain}`, seen_slugs);
      if (level >= min_toc_level && level <= max_toc_level) {
        headings.push({ level, id: slug, text: plain });
      }
      html.push(
        `<h${level} id="${slug}">${render_inline(raw_title)}` +
          `<a class="anchor" href="#${slug}" aria-label="Link to ${escape_html(plain)}">#</a></h${level}>`,
      );
      i++;
      continue;
    }

    // Table
    if (line.includes('|') && i + 1 < lines.length && is_table_separator(lines[i + 1])) {
      const headers = split_table_row(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(split_table_row(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((c) => `<th>${render_inline(c)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${render_inline(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      html.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quote_lines = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote_lines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      html.push(`<blockquote><p>${render_inline(quote_lines.join(' '))}</p></blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*[-*]\s+/, '');
        i++;
        while (
          i < lines.length &&
          lines[i].trim() &&
          !/^\s*[-*]\s+/.test(lines[i]) &&
          !/^#{1,4}\s/.test(lines[i]) &&
          !/^```/.test(lines[i])
        ) {
          item += ' ' + lines[i].trim();
          i++;
        }
        items.push(`<li>${render_inline(item)}</li>`);
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*\d+\.\s+/, '');
        i++;
        while (
          i < lines.length &&
          lines[i].trim() &&
          !/^\s*\d+\.\s+/.test(lines[i]) &&
          !/^#{1,4}\s/.test(lines[i]) &&
          !/^```/.test(lines[i])
        ) {
          item += ' ' + lines[i].trim();
          i++;
        }
        items.push(`<li>${render_inline(item)}</li>`);
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (coalesce consecutive plain lines)
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,4}\s/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*---+\s*$/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && is_table_separator(lines[i + 1]))
    ) {
      para.push(lines[i].trim());
      i++;
    }
    if (para.length) {
      html.push(`<p>${render_inline(para.join(' '))}</p>`);
    }
  }

  return { html: html.join('\n'), headings };
}

function strip_readme_preamble(readme) {
  const idx = readme.indexOf('## Features');
  return idx >= 0 ? readme.slice(idx) : readme;
}

function strip_leading_h1(md) {
  return md.replace(/^#\s+[^\n]+\n+/, '');
}

function build_toc_group(title, headings) {
  const links = headings
    .map(
      (h) =>
        `<a class="toc-link toc-l${h.level}" href="#${h.id}" data-toc-id="${h.id}">${escape_html(h.text)}</a>`,
    )
    .join('\n');
  return `<div class="toc-group"><div class="toc-group-title">${escape_html(title)}</div>${links}</div>`;
}

/**
 * Generate the full `docs.html` string.
 * @param {string} root  repository root directory
 * @param {{ asset_prefix?: string }} [options]  `'../docs/'` for `examples/docs.html`, `'docs/'` for `site/docs.html`
 */
export async function build_docs_html(root, { asset_prefix = '../docs/' } = {}) {
  const [pkg_raw, readme_raw, frameworks_raw, recipes_raw, index_dts, core_dts] = await Promise.all(
    [
      readFile(path.join(root, 'package.json'), 'utf8'),
      readFile(path.join(root, 'README.md'), 'utf8'),
      readFile(path.join(root, 'skills/fivethree/references/frameworks.md'), 'utf8'),
      readFile(path.join(root, 'skills/fivethree/references/recipes.md'), 'utf8'),
      readFile(path.join(root, 'types/index.d.ts'), 'utf8'),
      readFile(path.join(root, 'types/core.d.ts'), 'utf8'),
    ],
  );

  const pkg = JSON.parse(pkg_raw);
  const seen_slugs = new Map();

  const guide = render_markdown(strip_readme_preamble(readme_raw), {
    seen_slugs,
    min_toc_level: 2,
    max_toc_level: 3,
  });

  const frameworks = render_markdown(strip_leading_h1(frameworks_raw), {
    seen_slugs,
    min_toc_level: 2,
    max_toc_level: 2,
    id_prefix: 'framework-',
  });

  const recipes = render_markdown(strip_leading_h1(recipes_raw), {
    seen_slugs,
    min_toc_level: 2,
    max_toc_level: 2,
    id_prefix: 'recipe-',
  });

  const types_toc = [
    { level: 2, id: 'types-ui', text: 'UI Types (types/index.d.ts)' },
    { level: 2, id: 'types-core', text: 'Core Types (types/core.d.ts)' },
  ];

  const toc_html = [
    build_toc_group('Guide & API', guide.headings),
    build_toc_group('Frameworks', frameworks.headings),
    build_toc_group('Recipes', recipes.headings),
    build_toc_group('TypeScript', types_toc),
  ].join('\n');

  const generated_date = new Date().toISOString().slice(0, 10);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>fivethree Docs — API Reference, Guides &amp; TypeScript Types</title>
    <meta
      name="description"
      content="Auto-generated documentation for fivethree v${escape_html(pkg.version)}: options, methods, events, framework integration (React, Next.js, Vue, Svelte, Node), bioinformatics recipes, and TypeScript declarations."
    />
    <link rel="canonical" href="${SITE_URL}/docs.html" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="fivethree" />
    <meta property="og:title" content="fivethree Docs — API Reference, Guides & TypeScript Types" />
    <meta
      property="og:description"
      content="Documentation for fivethree v${escape_html(pkg.version)}: options, methods, events, framework integration (React, Next.js, Vue, Svelte, Node), bioinformatics recipes, and TypeScript declarations."
    />
    <meta property="og:url" content="${SITE_URL}/docs.html" />
    <meta property="og:image" content="${SITE_URL}/docs/social-preview.png" />
    <meta property="og:image:width" content="1280" />
    <meta property="og:image:height" content="640" />
    <meta
      property="og:image:alt"
      content="fivethree — Embeddable DNA & Plasmid Sequence Viewer (<fivethree-view>)"
    />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="fivethree Docs — API Reference, Guides & TypeScript Types" />
    <meta
      name="twitter:description"
      content="Documentation for fivethree v${escape_html(pkg.version)}: options, methods, events, framework integration, bioinformatics recipes, and TypeScript declarations."
    />
    <meta name="twitter:image" content="${SITE_URL}/docs/social-preview.png" />
    <link
      rel="icon"
      type="image/svg+xml"
      href="${asset_prefix}icon-light.svg"
      media="(prefers-color-scheme: light)"
    />
    <link
      rel="icon"
      type="image/svg+xml"
      href="${asset_prefix}icon-dark.svg"
      media="(prefers-color-scheme: dark)"
    />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap"
    />
    <style>
      :root {
        --bg: #fafafa;
        --panel: #ffffff;
        --surface: #f4f4f5;
        --surface-hover: #eaecef;
        --text: #181818;
        --muted: #666666;
        --faint: #8e8e93;
        --line: #e4e4e7;
        --line-strong: #d4d4d8;
        --accent: #181818;
        --accent-text: #ffffff;
        --link: #2563eb;
        --code-bg: #f6f7f8;
        --badge-bg: #eef2ff;
        --badge-text: #3730a3;
        --radius: 10px;
        --radius-sm: 6px;
        --font: Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        --mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }

      body.dark {
        --bg: #121212;
        --panel: #181818;
        --surface: #222222;
        --surface-hover: #2c2c2c;
        --text: #ececec;
        --muted: #9a9a9a;
        --faint: #707070;
        --line: #2d2d2d;
        --line-strong: #3d3d3d;
        --accent: #ececec;
        --accent-text: #181818;
        --link: #60a5fa;
        --code-bg: #141414;
        --badge-bg: rgba(129, 140, 248, 0.16);
        --badge-text: #c7d2fe;
      }

      * {
        box-sizing: border-box;
      }

      html {
        scroll-behavior: smooth;
      }

      body {
        margin: 0;
        font: 14px/1.65 var(--font);
        color: var(--text);
        background: var(--bg);
        -webkit-font-smoothing: antialiased;
      }

      code,
      pre {
        font-family: var(--mono);
      }

      /* ---- Top navigation (matches index.html) ---- */
      .topbar {
        position: sticky;
        top: 0;
        z-index: 40;
        background: color-mix(in srgb, var(--panel) 88%, transparent);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        border-bottom: 1px solid var(--line);
      }

      .topbar-inner {
        max-width: 1360px;
        margin: 0 auto;
        padding: 10px 20px;
        display: flex;
        align-items: center;
        gap: 16px;
        flex-wrap: wrap;
      }

      .brand {
        display: inline-flex;
        align-items: center;
        margin-right: 8px;
      }

      .brand img {
        display: block;
        height: 24px;
      }

      .brand .logo-dark {
        display: none;
      }

      body.dark .brand .logo-light {
        display: none;
      }

      body.dark .brand .logo-dark {
        display: block;
      }

      .nav-links {
        display: flex;
        align-items: center;
        gap: 4px;
      }

      .nav-links a {
        padding: 5px 10px;
        font-size: 13px;
        font-weight: 500;
        color: var(--muted);
        text-decoration: none;
        border-radius: var(--radius-sm);
        transition:
          color 0.15s,
          background 0.15s;
      }

      .nav-links a:hover,
      .nav-links a.active {
        color: var(--text);
        background: var(--surface);
      }

      .topbar-right {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .theme-select {
        height: 30px;
        padding: 0 10px;
        font: 13px var(--font);
        color: var(--text);
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: var(--radius-sm);
        cursor: pointer;
      }

      .icon-link {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 10px;
        font-size: 13px;
        font-weight: 500;
        color: var(--text);
        text-decoration: none;
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: var(--radius-sm);
      }

      .icon-link:hover {
        background: var(--surface);
        border-color: var(--line-strong);
      }

      .icon-link svg {
        width: 15px;
        height: 15px;
        fill: currentColor;
      }

      /* ---- Docs layout ---- */
      .docs-shell {
        max-width: 1360px;
        margin: 0 auto;
        padding: 24px 20px 72px;
        display: grid;
        grid-template-columns: 260px minmax(0, 1fr);
        gap: 32px;
        align-items: start;
      }

      @media (max-width: 960px) {
        .docs-shell {
          grid-template-columns: 1fr;
          gap: 20px;
        }
      }

      .sidebar {
        position: sticky;
        top: 68px;
        max-height: calc(100vh - 88px);
        overflow-y: auto;
        padding-right: 8px;
      }

      @media (max-width: 960px) {
        .sidebar {
          position: static;
          max-height: none;
          padding: 14px;
          background: var(--panel);
          border: 1px solid var(--line);
          border-radius: var(--radius);
        }
      }

      .toc-search {
        width: 100%;
        height: 34px;
        padding: 0 10px;
        margin-bottom: 14px;
        font: 13px var(--font);
        color: var(--text);
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: var(--radius-sm);
        outline: none;
      }

      .toc-search:focus {
        border-color: var(--line-strong);
      }

      .toc-group {
        margin-bottom: 16px;
      }

      .toc-group-title {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--faint);
        margin: 0 0 6px 8px;
      }

      .toc-link {
        display: block;
        padding: 4px 8px;
        font-size: 12.5px;
        color: var(--muted);
        text-decoration: none;
        border-radius: 5px;
        line-height: 1.4;
      }

      .toc-link.toc-l3 {
        padding-left: 18px;
        font-size: 12px;
      }

      .toc-link:hover {
        color: var(--text);
        background: var(--surface);
      }

      .toc-link.active {
        color: var(--text);
        font-weight: 600;
        background: var(--surface);
      }

      .toc-link.hidden,
      .toc-group.hidden {
        display: none;
      }

      /* ---- Article content ---- */
      .docs-content {
        min-width: 0;
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: var(--radius);
        padding: 28px 34px 44px;
      }

      @media (max-width: 640px) {
        .docs-content {
          padding: 20px 18px 32px;
        }
      }

      .docs-hero {
        padding-bottom: 20px;
        margin-bottom: 24px;
        border-bottom: 1px solid var(--line);
      }

      .docs-hero-top {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }

      .docs-hero h1 {
        margin: 0;
        font-size: 24px;
        font-weight: 600;
        letter-spacing: -0.02em;
      }

      .version-pill {
        font: 500 11.5px var(--mono);
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--badge-bg);
        color: var(--badge-text);
      }

      .docs-hero p {
        margin: 0;
        font-size: 13.5px;
        color: var(--muted);
      }

      .docs-divider {
        margin: 40px 0 12px;
        padding-top: 24px;
        border-top: 1px solid var(--line);
        font-size: 11.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--faint);
      }

      .docs-content h2 {
        margin: 30px 0 10px;
        padding-bottom: 6px;
        border-bottom: 1px solid var(--line);
        font-size: 19px;
        font-weight: 600;
        letter-spacing: -0.015em;
        scroll-margin-top: 72px;
      }

      .docs-content h3 {
        margin: 22px 0 8px;
        font-size: 15.5px;
        font-weight: 600;
        scroll-margin-top: 72px;
      }

      .docs-content h4 {
        margin: 16px 0 6px;
        font-size: 14px;
        font-weight: 600;
        scroll-margin-top: 72px;
      }

      .docs-content .anchor {
        margin-left: 6px;
        color: var(--faint);
        text-decoration: none;
        opacity: 0;
        transition: opacity 0.15s;
      }

      .docs-content h2:hover .anchor,
      .docs-content h3:hover .anchor,
      .docs-content h4:hover .anchor {
        opacity: 1;
      }

      .docs-content p {
        margin: 0 0 12px;
      }

      .docs-content a {
        color: var(--link);
        text-decoration: none;
      }

      .docs-content a:hover {
        text-decoration: underline;
      }

      .docs-content ul,
      .docs-content ol {
        margin: 0 0 14px;
        padding-left: 22px;
      }

      .docs-content li {
        margin-bottom: 5px;
      }

      .docs-content blockquote {
        margin: 12px 0;
        padding: 10px 14px;
        border-left: 3px solid var(--line-strong);
        background: var(--surface);
        border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
        color: var(--muted);
      }

      .docs-content blockquote p:last-child {
        margin-bottom: 0;
      }

      .docs-content :not(pre) > code {
        font-size: 12.5px;
        padding: 1.5px 5px;
        background: var(--surface);
        border-radius: 4px;
      }

      .code-block {
        margin: 12px 0 16px;
        border: 1px solid var(--line);
        border-radius: var(--radius-sm);
        overflow: hidden;
        background: var(--code-bg);
      }

      .code-block-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 5px 10px;
        background: var(--surface);
        border-bottom: 1px solid var(--line);
      }

      .code-lang {
        font: 500 11px var(--mono);
        color: var(--muted);
        text-transform: uppercase;
      }

      .copy-btn {
        appearance: none;
        border: 1px solid var(--line);
        background: var(--panel);
        color: var(--text);
        font: 500 11.5px var(--font);
        padding: 3px 8px;
        border-radius: 4px;
        cursor: pointer;
      }

      .copy-btn:hover {
        background: var(--surface-hover);
      }

      .code-block pre {
        margin: 0;
        padding: 12px 14px;
        overflow-x: auto;
        font-size: 12.5px;
        line-height: 1.55;
      }

      .table-wrap {
        margin: 12px 0 18px;
        overflow-x: auto;
        border: 1px solid var(--line);
        border-radius: var(--radius-sm);
      }

      .docs-content table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
      }

      .docs-content th {
        text-align: left;
        font-size: 11.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--muted);
        padding: 9px 12px;
        background: var(--surface);
        border-bottom: 1px solid var(--line);
      }

      .docs-content td {
        padding: 9px 12px;
        border-bottom: 1px solid var(--line);
        vertical-align: top;
      }

      .docs-content tr:last-child td {
        border-bottom: none;
      }

      .dts-details {
        margin: 12px 0 16px;
        border: 1px solid var(--line);
        border-radius: var(--radius-sm);
        overflow: hidden;
      }

      .dts-details summary {
        padding: 10px 14px;
        background: var(--surface);
        font-weight: 500;
        cursor: pointer;
        user-select: none;
      }

      .dts-details .code-block {
        margin: 0;
        border: none;
        border-top: 1px solid var(--line);
        border-radius: 0;
      }

      footer {
        border-top: 1px solid var(--line);
        padding: 20px;
        font-size: 12.5px;
        color: var(--muted);
      }

      .footer-inner {
        max-width: 1360px;
        margin: 0 auto;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .footer-links {
        display: flex;
        gap: 16px;
      }

      .footer-links a {
        color: inherit;
        text-decoration: none;
      }

      .footer-links a:hover {
        color: var(--text);
        text-decoration: underline;
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="index.html" aria-label="fivethree">
          <img class="logo-light" src="${asset_prefix}logo-light.svg" alt="fivethree" />
          <img class="logo-dark" src="${asset_prefix}logo-dark.svg" alt="fivethree" />
        </a>

        <nav class="nav-links" aria-label="Pages">
          <a href="index.html">Viewer</a>
          <a href="use-cases.html">Use Cases</a>
          <a href="playground.html">Playground</a>
          <a href="api.html">API Reference</a>
          <a class="active" href="docs.html">Docs</a>
        </nav>

        <div class="topbar-right">
          <select id="theme" class="theme-select" aria-label="Theme">
            <option value="auto">Theme: Auto</option>
            <option value="light">Theme: Light</option>
            <option value="dark">Theme: Dark</option>
          </select>

          <a
            class="icon-link"
            href="https://www.npmjs.com/package/${escape_html(pkg.name)}"
            target="_blank"
            rel="noopener"
          >
            npm
          </a>

          <a class="icon-link" href="${REPO_URL}" target="_blank" rel="noopener">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
              />
            </svg>
            GitHub
          </a>
        </div>
      </div>
    </header>

    <div class="docs-shell">
      <aside class="sidebar" aria-label="Documentation table of contents">
        <input
          id="toc-search"
          class="toc-search"
          type="search"
          placeholder="Filter sections…"
          aria-label="Filter documentation sections"
        />
        <nav id="toc-nav">${toc_html}</nav>
      </aside>

      <main class="docs-content">
        <div class="docs-hero">
          <div class="docs-hero-top">
            <h1>fivethree Documentation</h1>
            <span class="version-pill">v${escape_html(pkg.version)}</span>
          </div>
          <p>
            Auto-generated from <code>README.md</code>, framework &amp; bioinformatics guides, and
            TypeScript declarations (<code>types/index.d.ts</code>, <code>types/core.d.ts</code>).
            Updated ${generated_date}.
          </p>
        </div>

        ${guide.html}

        <div class="docs-divider">Framework Integration</div>
        ${frameworks.html}

        <div class="docs-divider">Bioinformatics Recipes</div>
        ${recipes.html}

        <div class="docs-divider">TypeScript Declarations</div>
        <h2 id="types-ui">
          UI Types (<code>types/index.d.ts</code>)
          <a class="anchor" href="#types-ui" aria-label="Link to UI Types">#</a>
        </h2>
        <details class="dts-details" open>
          <summary>View complete <code>types/index.d.ts</code></summary>
          <div class="code-block">
            <div class="code-block-head">
              <span class="code-lang">ts</span>
              <button class="copy-btn" type="button">Copy</button>
            </div>
            <pre><code>${escape_html(index_dts.trim())}</code></pre>
          </div>
        </details>

        <h2 id="types-core">
          Core Types (<code>types/core.d.ts</code>)
          <a class="anchor" href="#types-core" aria-label="Link to Core Types">#</a>
        </h2>
        <details class="dts-details">
          <summary>View complete <code>types/core.d.ts</code></summary>
          <div class="code-block">
            <div class="code-block-head">
              <span class="code-lang">ts</span>
              <button class="copy-btn" type="button">Copy</button>
            </div>
            <pre><code>${escape_html(core_dts.trim())}</code></pre>
          </div>
        </details>
      </main>
    </div>

    <footer>
      <div class="footer-inner">
        <span>fivethree v${escape_html(pkg.version)} · Zero-dependency DNA sequence viewer · MIT License</span>
        <div class="footer-links">
          <a href="index.html">Live Demo</a>
          <a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>
          <a href="https://www.npmjs.com/package/${escape_html(pkg.name)}" target="_blank" rel="noopener">npm</a>
          <a href="llms.txt">llms.txt</a>
        </div>
      </div>
    </footer>

    <script>
      document.addEventListener('DOMContentLoaded', () => {
        const STORAGE_KEY = 'fivethree-site-theme';
        const themeSelect = document.getElementById('theme');
        const prefersDark = matchMedia('(prefers-color-scheme: dark)');
        let mode = 'auto';
        try {
          const saved = localStorage.getItem(STORAGE_KEY);
          if (['auto', 'light', 'dark'].includes(saved)) mode = saved;
        } catch {
          // storage unavailable
        }

        function applyTheme(next) {
          mode = next;
          const dark = next === 'dark' || (next === 'auto' && prefersDark.matches);
          document.body.classList.toggle('dark', dark);
          try {
            localStorage.setItem(STORAGE_KEY, next);
          } catch {
            // storage unavailable
          }
        }

        themeSelect.value = mode;
        themeSelect.addEventListener('change', () => applyTheme(themeSelect.value));
        prefersDark.addEventListener('change', () => {
          if (mode === 'auto') applyTheme('auto');
        });
        applyTheme(mode);

        // Copy buttons on all code blocks
        for (const btn of document.querySelectorAll('.copy-btn')) {
          btn.addEventListener('click', async () => {
            const code = btn.closest('.code-block')?.querySelector('code')?.textContent || '';
            try {
              await navigator.clipboard.writeText(code);
              const prev = btn.textContent;
              btn.textContent = 'Copied';
              setTimeout(() => (btn.textContent = prev), 1200);
            } catch {
              // Clipboard unavailable
            }
          });
        }

        // Sidebar TOC search filter
        const searchInput = document.getElementById('toc-search');
        const groups = [...document.querySelectorAll('.toc-group')];
        searchInput.addEventListener('input', () => {
          const q = searchInput.value.trim().toLowerCase();
          for (const group of groups) {
            let visible = 0;
            for (const link of group.querySelectorAll('.toc-link')) {
              const match = !q || link.textContent.toLowerCase().includes(q);
              link.classList.toggle('hidden', !match);
              if (match) visible++;
            }
            group.classList.toggle('hidden', visible === 0);
          }
        });

        // Scroll spy for active TOC link
        const tocLinks = new Map(
          [...document.querySelectorAll('.toc-link')].map((a) => [a.dataset.tocId, a]),
        );
        const headings = [...document.querySelectorAll('.docs-content h2[id], .docs-content h3[id]')];
        if ('IntersectionObserver' in window && headings.length) {
          let activeId = headings[0].id;
          const setActive = (id) => {
            activeId = id;
            for (const [k, el] of tocLinks) el.classList.toggle('active', k === id);
          };
          setActive(activeId);
          const obs = new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                if (entry.isIntersecting) {
                  setActive(entry.target.id);
                  break;
                }
              }
            },
            { rootMargin: '-72px 0px -75% 0px', threshold: 0 },
          );
          for (const h of headings) obs.observe(h);
        }
      });
    </script>
  </body>
</html>
`;
}

/**
 * Write `docs.html` to `out_file`.
 * @param {string} root
 * @param {string} out_file
 * @param {{ asset_prefix?: string }} [options]
 */
export async function write_docs_html(root, out_file, options) {
  const html = await build_docs_html(root, options);
  await writeFile(out_file, html);
}

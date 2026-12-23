/**
 * A tiny, dependency-free XML reader for the simple documents embedded in SnapGene files.
 * Works anywhere (main thread, worker, Node) because it does not use DOMParser.
 * @module core/xml
 */

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};
function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, body) => {
    if (body[0] === '#') {
      const code =
        body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return String.fromCodePoint(code);
    }
    return ENTITIES[body] ?? match;
  });
}
function parse_attributes(source) {
  const attrs = {};
  for (const m of source.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[m[1]] = decode(m[2] ?? m[3]);
  }
  return attrs;
}

/**
 * @typedef {{ name: string, attrs: Object<string,string>, children: XmlNode[] }} XmlNode
 */

/**
 * Parse an XML string into a lightweight element tree (text nodes are ignored).
 * @param {string} xml
 * @returns {XmlNode}
 */
export function parse_xml(xml) {
  const root = {
    name: '#root',
    attrs: {},
    children: [],
  };
  const stack = [root];
  const tag = /<(\/?)([\w:.-]+)([^>]*?)(\/?)>/g;
  let match;
  while ((match = tag.exec(xml))) {
    const [, closing, name, attr_source, self_closing] = match;
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node = {
      name,
      attrs: parse_attributes(attr_source),
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    if (!self_closing) stack.push(node);
  }
  return root.children[0] ?? root;
}

/** All descendants (depth-first) with the given tag name. */
export function find_all(node, name) {
  const found = [];
  for (const child of node.children) {
    if (child.name === name) found.push(child);
    found.push(...find_all(child, name));
  }
  return found;
}

/**
 * Copy-to-clipboard with a fallback for browsers or contexts without the async Clipboard API.
 * @module ui/clipboard
 */

/**
 * @param {string} text
 * @returns {Promise<boolean>} whether the text was copied
 */
export async function copy_text(text) {
  if (navigator.clipboard?.writeText && globalThis.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or document not focused: use the fallback below.
    }
  }
  return legacy_copy(text);
}
function legacy_copy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:-1000px;opacity:0';
  document.body.appendChild(area);
  const previously_focused = document.activeElement;
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  previously_focused?.focus?.();
  return ok;
}

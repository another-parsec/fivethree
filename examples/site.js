/**
 * Shared theme helper across demo/docs pages (persists Auto / Light / Dark across navigation).
 */
window.FivethreeSite = (() => {
  const STORAGE_KEY = 'fivethree-site-theme';
  const prefers_dark = matchMedia('(prefers-color-scheme: dark)');

  function is_dark(mode) {
    return mode === 'dark' || (mode === 'auto' && prefers_dark.matches);
  }

  function read_saved_theme() {
    const param = new URLSearchParams(location.search).get('theme');
    if (['auto', 'light', 'dark'].includes(param)) return param;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (['auto', 'light', 'dark'].includes(saved)) return saved;
    } catch {
      // storage unavailable
    }
    return 'auto';
  }

  function init_theme(on_change) {
    const select = document.getElementById('theme');
    let current = read_saved_theme();

    function apply(mode) {
      current = mode;
      document.body.classList.toggle('dark', is_dark(mode));
      try {
        localStorage.setItem(STORAGE_KEY, mode);
      } catch {
        // storage unavailable
      }
      if (on_change) on_change(mode);
    }

    if (select) {
      select.value = current;
      select.addEventListener('change', () => apply(select.value));
    }

    prefers_dark.addEventListener('change', () => {
      if (current === 'auto') {
        document.body.classList.toggle('dark', prefers_dark.matches);
      }
    });

    apply(current);
    return {
      get: () => current,
      apply,
    };
  }

  function escape_html(str) {
    return String(str).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }

  return { init_theme, escape_html };
})();

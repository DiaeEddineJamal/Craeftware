/*
 * Runs before the first paint, as a file (the content security policy allows no inline script): the
 * theme and the language, so the page never shows in the wrong one for a moment. The app then keeps
 * them (ui/theme/theme.tsx, i18n/i18n.tsx), with the same rules.
 */
/* global document, matchMedia */
(function () {
  try {
    var root = document.documentElement;
    var data = document.getElementById('fk-brand');
    var brand = data ? JSON.parse(data.textContent) : {};
    var mode = localStorage.getItem('fk-admin-theme') || brand.theme || 'system';
    var dark = mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', dark);
    var known = ['fr', 'en', 'ar'];
    var wanted = [localStorage.getItem('fk-admin-locale')]
      .concat(navigator.languages || [])
      .map(function (l) {
        return String(l || '').split('-')[0];
      })
      .filter(function (l) {
        return known.indexOf(l) >= 0;
      })[0];
    root.lang = wanted || 'fr';
    root.dir = root.lang === 'ar' ? 'rtl' : 'ltr';
  } catch {
    /* the app sets them a moment later */
  }
})();

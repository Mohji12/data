/** Injected into admin WebView — targets production markup (no custom class names required). */
export const ADMIN_WEB_MOBILE_INJECT_CSS = `
html.ccc-mobile-admin, html.ccc-mobile-admin body {
  width: 100% !important;
  max-width: 100% !important;
  margin: 0 !important;
  overflow-x: hidden !important;
}
html.ccc-mobile-admin #root {
  width: 100% !important;
  max-width: 100vw !important;
  overflow-x: hidden !important;
}
html.ccc-mobile-admin div[class*="lg:ml-"] {
  margin-left: 0 !important;
  width: 100% !important;
  max-width: 100vw !important;
}
html.ccc-mobile-admin aside {
  display: none !important;
}
html.ccc-mobile-admin .admin-shell,
html.ccc-mobile-admin .admin-shell-main,
html.ccc-mobile-admin .admin-page,
html.ccc-mobile-admin .bg-chalk-warm {
  width: 100% !important;
  max-width: 100% !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
}
html.ccc-mobile-admin .admin-page > div,
html.ccc-mobile-admin .bg-chalk-warm > div {
  padding: 1rem !important;
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}
html.ccc-mobile-admin .admin-stat-grid,
html.ccc-mobile-admin .bg-chalk-warm .grid,
html.ccc-mobile-admin .admin-page .grid {
  display: grid !important;
  grid-template-columns: minmax(0, 1fr) !important;
  gap: 0.75rem !important;
  width: 100% !important;
}
html.ccc-mobile-admin .admin-stat-card,
html.ccc-mobile-admin .bg-chalk-warm .grid > div {
  min-width: 0 !important;
  width: 100% !important;
  overflow: hidden !important;
  box-sizing: border-box !important;
}
html.ccc-mobile-admin .admin-stat-value,
html.ccc-mobile-admin .bg-chalk-warm .grid .font-black,
html.ccc-mobile-admin .bg-chalk-warm .grid .font-display {
  font-size: 1.25rem !important;
  line-height: 1.3 !important;
  word-break: break-word !important;
  overflow-wrap: anywhere !important;
  white-space: normal !important;
}
html.ccc-mobile-admin .admin-mobile-header {
  padding-top: 0.5rem !important;
  width: 100% !important;
}
`;

export const ADMIN_WEB_LAYOUT_FIX_JS = `
(function() {
  function compactRevenue() {
    var cards = document.querySelectorAll('.bg-chalk-warm .grid > div, .admin-stat-grid > div');
    cards.forEach(function(card) {
      var text = (card.textContent || '').toUpperCase();
      if (text.indexOf('REVENUE') < 0) return;
      var el = card.querySelector('.font-black, .font-display, .admin-stat-value');
      if (!el) return;
      var raw = (el.textContent || '').replace(/[^0-9.]/g, '');
      var n = parseFloat(raw);
      if (!isFinite(n) || n < 100000) return;
      var compact;
      if (n >= 1e7) compact = '₹' + (n / 1e7).toFixed(2) + ' Cr';
      else if (n >= 1e5) compact = '₹' + (n / 1e5).toFixed(2) + ' L';
      else if (n >= 1e3) compact = '₹' + (n / 1e3).toFixed(1) + 'K';
      else compact = el.textContent;
      if (compact && el.textContent !== compact) {
        el.setAttribute('title', el.textContent);
        el.textContent = compact;
      }
    });
  }
  function tick() {
    document.documentElement.classList.add('ccc-mobile-admin');
    compactRevenue();
  }
  tick();
  setTimeout(tick, 800);
  setTimeout(tick, 2500);
})();
true;
`;
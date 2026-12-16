import { ADMIN_WEB_MOBILE_INJECT_CSS, ADMIN_WEB_LAYOUT_FIX_JS } from '@/src/lib/adminWebMobileCss';

/** Matches critical-pulse-hub-main `ADMIN_TOKEN_KEY` / `STUDENT_TOKEN_KEY`. */
export const WEB_ADMIN_TOKEN_KEY = 'admin_access_token';
export const WEB_STUDENT_TOKEN_KEY = 'access_token';

const injectedCssLiteral = JSON.stringify(ADMIN_WEB_MOBILE_INJECT_CSS);

export function buildAdminWebInjectionScript(accessToken: string): string {
  const tokenLiteral = JSON.stringify(accessToken);
  return `
(function() {
  try {
    sessionStorage.setItem(${JSON.stringify(WEB_ADMIN_TOKEN_KEY)}, ${tokenLiteral});
    localStorage.removeItem(${JSON.stringify(WEB_STUDENT_TOKEN_KEY)});
    window.__CCC_MOBILE_ADMIN__ = true;
    document.documentElement.classList.add('ccc-mobile-admin');
    var vp = document.querySelector('meta[name="viewport"]');
    if (!vp) {
      vp = document.createElement('meta');
      vp.setAttribute('name', 'viewport');
      document.head.appendChild(vp);
    }
    vp.setAttribute(
      'content',
      'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover'
    );
    var path = (location.pathname || '').replace(/\\/$/, '');
    if (path === '/admin/login' && sessionStorage.getItem(${JSON.stringify(WEB_ADMIN_TOKEN_KEY)})) {
      location.replace('/admin');
    }
    if (!document.getElementById('ccc-mobile-admin-css')) {
      var st = document.createElement('style');
      st.id = 'ccc-mobile-admin-css';
      st.textContent = ${injectedCssLiteral};
      document.head.appendChild(st);
    }
  } catch (e) {}
})();
${ADMIN_WEB_LAYOUT_FIX_JS}
`;
}

export function buildAdminWebLayoutFixScript(): string {
  return ADMIN_WEB_LAYOUT_FIX_JS;
}
// A small router: the current URL path decides which screen shows, so a page
// refresh keeps your place and screens can be linked (e.g. /join?code=ABC).
// Browser mode uses the History API (the relay serves the app for any path);
// memory mode keeps the location in state, for tests and embedding. A basePath
// (e.g. '/trails') puts every screen under that path when TRAILS is embedded in
// another site; screens still name their paths from '/'.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const RouterContext = createContext(null);

/** '' or '/a/b': a leading slash, no trailing one. */
const normalizeBase = (base) => {
  const trimmed = String(base || '').trim().replace(/\/+$/, '');
  return !trimmed ? '' : trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

function stripBase(pathname, base) {
  if (!base) return pathname || '/';
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : pathname || '/';
}

const readBrowserLocation = (base) => ({
  pathname: stripBase(window.location.pathname || '/', base),
  search: window.location.search || '',
});

function splitPath(to) {
  const i = to.indexOf('?');
  return i < 0 ? { pathname: to || '/', search: '' } : { pathname: to.slice(0, i) || '/', search: to.slice(i) };
}

/**
 * @param {{mode?: 'browser'|'memory', initialPath?: string, basePath?: string,
 *          children: React.ReactNode}} props
 */
export function RouterProvider({ mode = 'browser', initialPath = '/', basePath = '', children }) {
  const browser = mode === 'browser' && typeof window !== 'undefined';
  const base = normalizeBase(basePath);
  const [location, setLocation] = useState(() => (browser ? readBrowserLocation(base) : splitPath(initialPath)));

  useEffect(() => {
    if (!browser) return undefined;
    const onPop = () => setLocation(readBrowserLocation(base));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [browser, base]);

  const href = useCallback((to) => `${base}${to}`, [base]);

  const navigate = useCallback((to, { replace = false } = {}) => {
    if (browser) {
      window.history[replace ? 'replaceState' : 'pushState'](null, '', href(to));
      setLocation(readBrowserLocation(base));
      if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    } else {
      setLocation(splitPath(to));
    }
  }, [browser, base, href]);

  const value = useMemo(() => ({ location, navigate, href }), [location, navigate, href]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

function useRouter() {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('This component must be rendered inside <RouterProvider>.');
  return ctx;
}

/** @returns {{pathname: string, search: string}} */
export const useLocation = () => useRouter().location;

/** @returns {(to: string, options?: {replace?: boolean}) => void} */
export const useNavigate = () => useRouter().navigate;

/**
 * The URL path for an in-app path (adds the basePath), for links that leave the
 * app, e.g. a join link to share.
 * @returns {(to: string) => string}
 */
export const useHref = () => useRouter().href;

/** The current query string as URLSearchParams. */
export function useSearchParams() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

/**
 * Match a path against a pattern like '/studies/:id/:section?'.
 * @returns {Record<string,string>|null} the params, or null when it doesn't match
 */
export function matchPath(pattern, pathname) {
  const want = pattern.split('/').filter(Boolean);
  const got = String(pathname || '/').split('/').filter(Boolean);
  const params = {};
  for (let i = 0; i < want.length; i += 1) {
    const seg = want[i];
    const optional = seg.endsWith('?');
    const name = seg.replace(/^:/, '').replace(/\?$/, '');
    if (got[i] === undefined) {
      if (optional) continue;
      return null;
    }
    if (seg.startsWith(':')) {
      // A damaged address (/studies/%) is just a page that doesn't exist.
      try { params[name] = decodeURIComponent(got[i]); } catch { return null; }
    } else if (seg !== got[i]) return null;
  }
  return got.length > want.length ? null : params;
}

/** An <a> that navigates in-app (modifier-clicks still open a new tab). */
export function Link({ to, onClick, children, ...rest }) {
  const { navigate, href } = useRouter();
  return (
    <a
      href={href(to)}
      onClick={(e) => {
        if (onClick) onClick(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

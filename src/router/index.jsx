// A small router: the current URL path decides which screen shows, so a page
// refresh keeps your place and screens can be linked (e.g. /join?code=ABC).
// Browser mode uses the History API (the relay serves the app for any path);
// memory mode keeps the location in state, for tests and embedding.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const RouterContext = createContext(null);

const readBrowserLocation = () => ({ pathname: window.location.pathname || '/', search: window.location.search || '' });

function splitPath(to) {
  const i = to.indexOf('?');
  return i < 0 ? { pathname: to || '/', search: '' } : { pathname: to.slice(0, i) || '/', search: to.slice(i) };
}

/**
 * @param {{mode?: 'browser'|'memory', initialPath?: string, children: React.ReactNode}} props
 */
export function RouterProvider({ mode = 'browser', initialPath = '/', children }) {
  const browser = mode === 'browser' && typeof window !== 'undefined';
  const [location, setLocation] = useState(() => (browser ? readBrowserLocation() : splitPath(initialPath)));

  useEffect(() => {
    if (!browser) return undefined;
    const onPop = () => setLocation(readBrowserLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [browser]);

  const navigate = useCallback((to, { replace = false } = {}) => {
    if (browser) {
      window.history[replace ? 'replaceState' : 'pushState'](null, '', to);
      setLocation(readBrowserLocation());
      if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    } else {
      setLocation(splitPath(to));
    }
  }, [browser]);

  const value = useMemo(() => ({ location, navigate }), [location, navigate]);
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
    if (seg.startsWith(':')) params[name] = decodeURIComponent(got[i]);
    else if (seg !== got[i]) return null;
  }
  return got.length > want.length ? null : params;
}

/** An <a> that navigates in-app (modifier-clicks still open a new tab). */
export function Link({ to, onClick, children, ...rest }) {
  const navigate = useNavigate();
  return (
    <a
      href={to}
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

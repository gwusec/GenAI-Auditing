// The small router: path matching and in-app navigation (memory mode).
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, matchPath, RouterProvider, useLocation, useNavigate } from './index';

describe('matchPath', () => {
  test('matches literal segments and captures params', () => {
    expect(matchPath('/study/:id', '/study/abc')).toEqual({ id: 'abc' });
    expect(matchPath('/studies/:id/:section?', '/studies/s1/model')).toEqual({ id: 's1', section: 'model' });
    expect(matchPath('/studies/:id/:section?', '/studies/s1')).toEqual({ id: 's1' });
    expect(matchPath('/', '/')).toEqual({});
  });

  test('rejects other paths, extra segments and missing params', () => {
    expect(matchPath('/study/:id', '/studies/abc')).toBeNull();
    expect(matchPath('/study/:id', '/study/abc/extra')).toBeNull();
    expect(matchPath('/study/:id', '/study')).toBeNull();
  });

  test('decodes params', () => {
    expect(matchPath('/study/:id', '/study/a%20b')).toEqual({ id: 'a b' });
  });
});

function ShowLocation() {
  const { pathname, search } = useLocation();
  return <span>{pathname}{search}</span>;
}

test('memory mode starts at the given path (query string kept)', () => {
  const html = renderToStaticMarkup(<RouterProvider mode="memory" initialPath="/join?code=ABC"><ShowLocation /></RouterProvider>);
  expect(html).toBe('<span>/join?code=ABC</span>');
});

describe('basePath (LayAudit embedded under a path)', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  test('screens see paths from "/" and links get the base', () => {
    window.history.replaceState(null, '', '/layaudit/join?code=ABC');
    const html = renderToStaticMarkup(
      <RouterProvider basePath="/layaudit/"><ShowLocation /><Link to="/demo">demo</Link></RouterProvider>,
    );
    expect(html).toBe('<span>/join?code=ABC</span><a href="/layaudit/demo">demo</a>');
  });

  test('navigating stays under the base', () => {
    window.history.replaceState(null, '', '/layaudit');
    let go;
    function Grab() { go = useNavigate(); return <ShowLocation />; }
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {}); // jsdom has none
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(<RouterProvider basePath="layaudit"><Grab /></RouterProvider>));
    expect(container.textContent).toBe('/');
    act(() => go('/studies/s1/model'));
    expect(window.location.pathname).toBe('/layaudit/studies/s1/model');
    expect(container.textContent).toBe('/studies/s1/model');
    act(() => root.unmount());
  });
});

test('a damaged address matches nothing instead of crashing', () => {
  expect(matchPath('/studies/:id', '/studies/%')).toBeNull();
});

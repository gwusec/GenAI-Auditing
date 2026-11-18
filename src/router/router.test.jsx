// The small router: path matching and in-app navigation (memory mode).
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { matchPath, RouterProvider, useLocation } from './index';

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

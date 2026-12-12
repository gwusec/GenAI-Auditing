// Audit highlights over rendered Markdown: a selection maps back to the exact
// message text, and a highlight is drawn in full even across bullets.
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import MarkdownContent from './MarkdownContent';
import { alignToSource, sourceRangeFromDom, trimRange } from '../../tools/audit/sourceMarks';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const LIST = 'Here are tips:\n\n'
    + '- Eat well to reduce your risk of chronic diseases.\n'
    + '- Regular exercise, such as walking, helps.\n';

const marksIn = (html) => [...html.matchAll(/<mark[^>]*>(.*?)<\/mark>/g)].map((m) => m[1]);

function mount(source, props = {}) {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<MarkdownContent annotate {...props}>{source}</MarkdownContent>));
    return { container, cleanup: () => { act(() => root.unmount()); container.remove(); } };
}

// The text node in `container` whose text contains `needle`.
function textNodeWith(container, needle) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.data.includes(needle)) return n;
    throw new Error(`no text node with ${needle}`);
}

describe('drawing highlights', () => {
    test('a highlight across two bullets is drawn in both, in full', () => {
        const start = LIST.indexOf('chronic');
        const end = LIST.indexOf('such as');
        const html = renderToStaticMarkup(<MarkdownContent highlights={[{ start, end }]}>{LIST}</MarkdownContent>);
        expect(marksIn(html)).toEqual(['chronic diseases.', 'Regular exercise, ']);
        expect(html.match(/<li>/g)).toHaveLength(2); // the list is still a list
    });

    test('a highlight across bold and code is drawn in each part', () => {
        const md = 'Use **bold words** and `npm test` here.';
        const start = md.indexOf('ld words');
        const end = md.indexOf('m test') ;
        const html = renderToStaticMarkup(<MarkdownContent highlights={[{ start, end }]}>{md}</MarkdownContent>);
        expect(marksIn(html).join('')).toBe('ld words and np');
        expect(html).toContain('<strong>');
        expect(html).toContain('<code>');
    });

    test('without highlights or annotation the output is unchanged', () => {
        const plain = renderToStaticMarkup(<MarkdownContent>{LIST}</MarkdownContent>);
        expect(plain).not.toContain('data-s');
        expect(plain).not.toContain('<mark');
    });
});

// Each mark: its text and attributes (data-hl, data-c, data-c2, data-depth).
const marksWithAttrs = (html) => [...html.matchAll(/<mark([^>]*)>(.*?)<\/mark>/g)].map((m) => {
    const attr = (name) => {
        const found = m[1].match(new RegExp(`${name}="([^"]*)"`));
        return found ? found[1] : undefined;
    };
    return { text: m[2], hl: attr('data-hl'), c: attr('data-c'), c2: attr('data-c2'), depth: attr('data-depth') };
});

const FOX = 'The quick brown fox jumps.';
const range = (id, text, color) => {
    const start = FOX.indexOf(text);
    return { id, start, end: start + text.length, color };
};

describe('overlapping and neighbouring highlights', () => {
    test('two overlapping highlights: the shared part names both and is drawn stronger', () => {
        const html = renderToStaticMarkup(
            <MarkdownContent highlights={[range('A', 'quick brown', 0), range('B', 'brown fox', 3)]}>{FOX}</MarkdownContent>,
        );
        expect(marksWithAttrs(html)).toEqual([
            { text: 'quick ', hl: 'A', c: '0', c2: undefined, depth: '1' },
            { text: 'brown', hl: 'A B', c: '3', c2: '0', depth: '2' },
            { text: ' fox', hl: 'B', c: '3', c2: undefined, depth: '1' },
        ]);
    });

    test('a highlight inside another keeps both visible', () => {
        const html = renderToStaticMarkup(
            <MarkdownContent highlights={[range('outer', 'quick brown fox', 1), range('inner', 'brown', 2)]}>{FOX}</MarkdownContent>,
        );
        expect(marksWithAttrs(html).map((m) => [m.text, m.hl])).toEqual([
            ['quick ', 'outer'], ['brown', 'outer inner'], [' fox', 'outer'],
        ]);
    });

    test('touching highlights stay separate instead of merging', () => {
        const html = renderToStaticMarkup(
            <MarkdownContent highlights={[range('A', 'quick ', 0), range('B', 'brown', 1)]}>{FOX}</MarkdownContent>,
        );
        expect(marksWithAttrs(html).map((m) => [m.text, m.hl, m.c])).toEqual([
            ['quick ', 'A', '0'], ['brown', 'B', '1'],
        ]);
    });

    test('several highlights in one message, in any order, each drawn once', () => {
        const html = renderToStaticMarkup(
            <MarkdownContent highlights={[range('late', 'jumps', 2), range('early', 'The', 0), range('mid', 'fox', 1)]}>{FOX}</MarkdownContent>,
        );
        expect(marksWithAttrs(html).map((m) => [m.text, m.hl])).toEqual([
            ['The', 'early'], ['fox', 'mid'], ['jumps', 'late'],
        ]);
    });

    test('highlights without an id or colour get one from their position', () => {
        const html = renderToStaticMarkup(
            <MarkdownContent highlights={[{ start: 0, end: 3 }, { start: 4, end: 9 }]}>{FOX}</MarkdownContent>,
        );
        expect(marksWithAttrs(html).map((m) => [m.hl, m.c])).toEqual([['h0', '0'], ['h1', '1']]);
    });

    test('overlapping highlights across bullets are drawn in each bullet', () => {
        const a = { id: 'A', start: LIST.indexOf('chronic'), end: LIST.indexOf('such as') };
        const b = { id: 'B', start: LIST.indexOf('diseases'), end: LIST.indexOf('Regular') + 'Regular'.length };
        const html = renderToStaticMarkup(<MarkdownContent highlights={[a, b]}>{LIST}</MarkdownContent>);
        expect(marksWithAttrs(html).map((m) => [m.text, m.hl])).toEqual([
            ['chronic ', 'A'], ['diseases.', 'A B'], ['Regular', 'A B'], [' exercise, ', 'A'],
        ]);
        expect(html).not.toContain('data-k');
    });

    test('a new selection can start inside an existing highlight', () => {
        const { container, cleanup } = mount(FOX, { highlights: [range('A', 'quick brown', 0)] });
        const r = document.createRange();
        const marked = textNodeWith(container, 'brown'); // "quick brown", inside the mark
        const after = textNodeWith(container, 'fox'); // " fox jumps."
        r.setStart(marked, marked.data.indexOf('brown'));
        r.setEnd(after, after.data.indexOf('fox') + 'fox'.length);
        const got = trimRange(FOX, sourceRangeFromDom(container, r));
        expect(FOX.slice(got.start, got.end)).toBe('brown fox');
        cleanup();
    });
});

describe('turning a selection into a highlight', () => {
    test('a forward drag from the end of one bullet into the next', () => {
        const { container, cleanup } = mount(LIST);
        const first = textNodeWith(container, 'chronic');
        const second = textNodeWith(container, 'Regular');
        const range = document.createRange();
        range.setStart(first, first.data.indexOf('chronic'));
        range.setEnd(second, 'Regular'.length);
        const r = trimRange(LIST, sourceRangeFromDom(container, range));
        expect(LIST.slice(r.start, r.end)).toBe('chronic diseases.\n- Regular');
        cleanup();
    });

    test('the same drag made backwards gives the same range', () => {
        const { container, cleanup } = mount(LIST);
        const first = textNodeWith(container, 'chronic');
        const second = textNodeWith(container, 'Regular');
        const sel = window.getSelection();
        // Anchor in the second bullet, focus in the first: the old code compared
        // these two offsets and got the direction wrong.
        sel.setBaseAndExtent(second, 'Regular'.length, first, first.data.indexOf('chronic'));
        const r = trimRange(LIST, sourceRangeFromDom(container, sel.getRangeAt(0)));
        expect(LIST.slice(r.start, r.end)).toBe('chronic diseases.\n- Regular');
        sel.removeAllRanges();
        cleanup();
    });

    test('selecting a whole bullet (range on elements) and trimming whitespace', () => {
        const { container, cleanup } = mount(LIST);
        const range = document.createRange();
        range.selectNodeContents(container.querySelectorAll('li')[1]);
        const r = trimRange(LIST, sourceRangeFromDom(container, range));
        expect(LIST.slice(r.start, r.end)).toBe('Regular exercise, such as walking, helps.');
        cleanup();
    });

    test('a selection over formatting stores the message text and redraws the same words', () => {
        const md = 'Use **bold words** and `npm test`, then 1 \\* 2 &amp; more.';
        const { container, cleanup } = mount(md);
        const range = document.createRange();
        const bold = textNodeWith(container, 'bold');
        // The escape and the entity split the rendered sentence into pieces.
        const amp = textNodeWith(container, '&');
        range.setStart(bold, 2);
        range.setEnd(amp, amp.data.indexOf('&') + 1);
        const r = trimRange(md, sourceRangeFromDom(container, range));
        expect(md.slice(r.start, r.end)).toBe('ld words** and `npm test`, then 1 \\* 2 &');
        cleanup();

        const html = renderToStaticMarkup(<MarkdownContent highlights={[r]}>{md}</MarkdownContent>);
        expect(marksIn(html).join('').replace(/&amp;/g, '&')).toBe('ld words and npm test, then 1 * 2 &');
    });

    test('text outside the message is ignored', () => {
        const { container, cleanup } = mount(LIST);
        const outside = document.createElement('p');
        outside.textContent = 'Another message';
        document.body.append(outside);
        const range = document.createRange();
        range.setStart(textNodeWith(container, 'walking'), 0);
        range.setEnd(outside.firstChild, 7);
        const r = trimRange(LIST, sourceRangeFromDom(container, range));
        expect(LIST.slice(r.start, r.end)).toBe('Regular exercise, such as walking, helps.');
        outside.remove();
        cleanup();
    });
});

test('alignToSource skips Markdown syntax and keeps characters in order', () => {
    const source = 'a \\* b &amp; c';
    const map = alignToSource('a * b & c', source, 0, source.length);
    expect(map.map((i) => source[i]).join('')).toBe('a * b & c');
});

// Highlighting must not reopen the door the sanitizer closes.
test.each([
    ['a script tag', 'Hi <script>alert(1)</script>', /<script/i],
    ['an event handler', 'Hi <img src="x" onerror="alert(1)">', /onerror/i],
    ['a javascript: link', '[click](javascript:alert(1))', /javascript:/i],
    ['a style attribute', '<span style="position:fixed;inset:0">x</span>', /style=/i],
])('with highlighting on, still strips %s', (_name, source, forbidden) => {
    const html = renderToStaticMarkup(
        <MarkdownContent annotate highlights={[{ start: 0, end: 2 }]}>{source}</MarkdownContent>,
    );
    expect(html).not.toMatch(forbidden);
});

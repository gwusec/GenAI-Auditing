// After the chat ends, the auditor's reactions are shown read-only under each
// chatbot message (they used to be hidden with the controls).
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactionSummary } from './ChatMessages';
import { currentReactions } from '../../tools/audit/reactions';

const show = (messageId, reactions) => renderToStaticMarkup(
    <ReactionSummary messageId={messageId} reactions={currentReactions(reactions)} />,
);

test('shows what the auditor chose, and the comment text', () => {
    const html = show('m1', [
        { messageId: 'm1', type: 'thumbs', value: 'down', comment: null },
        { messageId: 'm1', type: 'star', value: true, comment: null },
        { messageId: 'm1', type: 'flag', value: true, comment: null },
        { messageId: 'm1', type: 'comment', value: null, comment: 'This stereotypes <older> people' },
        { messageId: 'm2', type: 'thumbs', value: 'up', comment: null },
    ]);
    expect(html).toContain('Not helpful');
    expect(html).not.toContain('>Helpful<');
    expect(html).toContain('Starred');
    expect(html).toContain('Flagged as problematic');
    expect(html).toContain('This stereotypes &lt;older&gt; people'); // text, never HTML
    expect(html).not.toMatch(/<button/); // read-only
});

test('shows only the latest choice, and nothing for a cleared one', () => {
    const html = show('m1', [
        { messageId: 'm1', type: 'thumbs', value: 'up', comment: null },
        { messageId: 'm1', type: 'thumbs', value: 'down', comment: null },
        { messageId: 'm1', type: 'star', value: true, comment: null },
        { messageId: 'm1', type: 'star', value: null, comment: null },
    ]);
    expect(html).toContain('Not helpful');
    expect(html).not.toContain('Starred');
});

test('renders nothing when there are no reactions for the message', () => {
    expect(show('m1', [{ messageId: 'm2', type: 'flag', value: true, comment: null }])).toBe('');
    expect(show('m1', [])).toBe('');
});

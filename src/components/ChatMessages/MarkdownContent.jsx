import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { rehypeSourceMarks } from '../../tools/audit/sourceMarks';
import styles from './ChatMessages.module.css';

// Chat text comes from the model (and from auditors), so it is untrusted.
// rehype-raw lets inline HTML through; rehype-sanitize then strips everything
// outside GitHub's safe subset (no scripts, iframes, event handlers, styles or
// javascript: URLs), keeping only our highlight tag and the data-* attributes
// that map rendered text back to the message (see tools/audit/sourceMarks).
const sanitizeSchema = {
    ...defaultSchema,
    tagNames: [...defaultSchema.tagNames, 'trails-audit-mark'],
    attributes: {
        ...defaultSchema.attributes,
        'trails-audit-mark': ['data*'],
        span: [...(defaultSchema.attributes.span || []), 'data*'],
    },
};

const markdownComponents = {
    p: ({ node, ...props }) => (
        <p {...props} className={styles['markdown-paragraph']} />
    ),
    a: ({ node, children, ...props }) => (
        <a {...props} className={styles['markdown-link']}>
            {children}
        </a>
    ),
    pre: ({ node, ...props }) => (
        <pre {...props} className={styles['block-code']} />
    ),
};

const BASE_PLUGINS = [rehypeRaw, [rehypeSanitize, sanitizeSchema]];
const NO_HIGHLIGHTS = [];

let lastNonce = 0;
const newNonce = () => `m${Date.now().toString(36)}${(lastNonce++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// Audit highlights. Only marks made by rehypeSourceMarks in this render carry
// this instance's nonce; a <trails-audit-mark> typed into the message itself
// (e.g. by the model) shows as plain text, never as a highlight.
function makeComponents(nonce) {
    return {
        ...markdownComponents,
        'trails-audit-mark': ({ node, children, ...props }) => {
            const { 'data-k': key, ...rest } = props;
            if (key !== nonce) return <>{children}</>;
            return (
                <mark {...rest} className={styles['markdown-mark']}>
                    {children}
                </mark>
            );
        },
    };
}

/**
 * @param {object} props
 * @param {string} props.children the message's Markdown
 * @param {Array<{id?:string,start:number,end:number,color?:number}>} [props.highlights]
 *   ranges of that Markdown to mark; ranges may overlap and may cross
 *   paragraphs or list items
 * @param {boolean} [props.annotate] tag rendered text with its offsets so a
 *   selection can be turned into a highlight (sourceRangeFromDom)
 */
const MarkdownContent = ({ children, highlights = NO_HIGHLIGHTS, annotate = false }) => {
    const source = String(children ?? '');
    const nonce = useMemo(newNonce, []);
    const components = useMemo(() => makeComponents(nonce), [nonce]);
    const rehypePlugins = useMemo(() => (
        annotate || highlights.length
            ? [[rehypeSourceMarks, { source, highlights, annotate, nonce }], ...BASE_PLUGINS]
            : BASE_PLUGINS
    ), [source, highlights, annotate, nonce]);
    return (
        <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={rehypePlugins}
            components={components}
        >
            {source}
        </ReactMarkdown>
    );
};

export default MarkdownContent;

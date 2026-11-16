import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import styles from './ChatMessages.module.css';

// Chat text comes from the model (and from auditors), so it is untrusted.
// rehype-raw lets inline HTML through so audit highlights can be embedded as
// <trails-audit-mark>; rehype-sanitize then strips everything outside GitHub's
// safe subset (no scripts, iframes, event handlers, styles or javascript: URLs),
// keeping only our highlight tag and its data-* attributes.
const sanitizeSchema = {
    ...defaultSchema,
    tagNames: [...defaultSchema.tagNames, 'trails-audit-mark'],
    attributes: { ...defaultSchema.attributes, 'trails-audit-mark': ['data*'] },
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
    // Audit highlights are serialized into message Markdown as a custom tag.
    'trails-audit-mark': ({ node, children, ...props }) => (
        <mark {...props} className={styles['markdown-mark']}>
            {children}
        </mark>
    ),
};

const MarkdownContent = ({ children }) => (
    <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema]]}
        components={markdownComponents}
    >
        {children}
    </ReactMarkdown>
);

export default MarkdownContent;

// The npm package's entry (built by `npm run build:lib` into dist/; see
// vite.lib.config.js and the README's "Embed LayAudit in a React app"). Hosts
// render <LayAuditApp config={...} /> and import 'layaudit/style.css'.
import './index.css';

export { default as LayAuditApp } from './LayAuditApp';
export { createLayAuditConfig } from './config/layauditConfig';

// The npm package's entry (built by `npm run build:lib` into dist/; see
// vite.lib.config.js and the README's "Embed TRAILS in a React app"). Hosts
// render <TrailsApp config={...} /> and import 'trails-ui-chatbot/style.css'.
import './index.css';

export { default as TrailsApp } from './TrailsApp';
export { createTrailsConfig } from './config/trailsConfig';

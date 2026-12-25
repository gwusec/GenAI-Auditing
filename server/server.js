// LayAudit relay entry point: `node server.js`.
//
// Reads configuration from the environment (config.js; documented in
// .env.example), builds the Express app (app.js) and starts listening.
// Requiring this file without running it (e.g. CI's load check) builds the app
// but does not open a port; call listen() to start it (dev.js does).

const { loadConfig } = require('./config');
const { createApp, findBuildDir, readBuildInfo } = require('./app');

const buildDir = findBuildDir({ buildDir: process.env.BUILD_DIR });
const config = loadConfig(process.env, { buildInfo: readBuildInfo(buildDir) });
for (const warning of config.warnings) console.warn(`[config] ${warning}`);

const staticDir = config.isDevelopment ? null : buildDir;
if (!config.isDevelopment && !staticDir) console.warn('[config] No built app found; run npm run build first.');

const app = createApp(config, { staticDir });

function listen() {
  return app.listen(config.port, () => {
    console.log(`LayAudit relay listening on port ${config.port} (${config.isDevelopment ? 'development' : 'production'} mode)`);
    console.log(`Backend: ${config.browser.backend}; sign-in checks: ${config.auth ? 'on (Supabase)' : 'off'}`);
    if (config.demo) console.log(`Demo chat: ${config.demo.model} at ${config.demo.url}`);
    if (config.demoOnly) console.log('Demo only: studies and accounts are off');
    console.log(`Allowed Ollama servers: ${config.ollamaUrls.join(', ') || '(none)'}`);
    console.log(`Allowed vLLM servers: ${config.vllmUrls.join(', ') || '(none)'}`);
  });
}

if (require.main === module) listen();

module.exports = { app, config, listen };

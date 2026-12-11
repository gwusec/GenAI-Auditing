// `npm run relay`: the relay for local development, next to the Vite dev
// server (`npm run dev`, which forwards /api and /chat here). Development mode
// on port 3001 unless NODE_ENV / PORT say otherwise; the dev server serves the
// app itself, so this relay doesn't.
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.PORT = process.env.PORT || '3001';
require('./server.js').listen();

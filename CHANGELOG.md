# Changelog

Notable changes to TRAILS, for people who run the app or use the npm package.
Versions follow [Semantic Versioning](https://semver.org).

## Unreleased

The first public release of the npm package, named `trails-audit`.

- The whole platform as one React component, `TrailsApp`, with `createTrailsConfig` to check
  settings, a stylesheet, and TypeScript types.
- Two backends: `local` (data stays in the browser) and `supabase` (a shared database).

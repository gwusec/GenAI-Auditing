# Changelog

Notable changes to LayAudit, for people who run the app or use the npm package.
Versions follow [Semantic Versioning](https://semver.org).

## Unreleased

The tool is now called LayAudit (it was TRAILS). Settings, saved data and Docker names are unchanged.

The first public release of the npm package, named `layaudit`.

- The whole platform as one React component, `LayAuditApp`, with `createLayAuditConfig` to check
  settings, a stylesheet, and TypeScript types.
- Two backends: `local` (data stays in the browser) and `supabase` (a shared database).

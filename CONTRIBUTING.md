# Contributing to LayAudit

Thanks for helping. Bug reports, fixes, documentation and new ideas are all welcome.

## Report a bug or suggest a change

Open an [issue](https://github.com/gwusec/GenAI-Auditing/issues). For a bug, say what you did,
what you expected, what happened, which backend you use (`local` or `supabase`), and your
browser. Never paste participant data, access codes or API keys.

Report security problems privately instead: see [`SECURITY.md`](SECURITY.md).

For a large change, open an issue before you write the code, so we can agree on the approach.
[`ROADMAP.md`](ROADMAP.md) lists what is planned.

## Set up

You need Node 22 or newer. Follow [Develop](README.md#develop) in the README. To chat with a
model on your own machine, run [Ollama](https://ollama.com) and start the relay with
`OLLAMA_URLS=http://localhost:11434 npm run relay`.

## Open a pull request

1. Branch from `main` and keep the change to one topic.
2. Add or update tests for behavior you change.
3. Run what CI runs:

   ```bash
   npm run lint
   npm test
   npm run build
   npm pack --dry-run
   ```

4. If users of the app or the npm package will notice the change, add a line under
   "Unreleased" in [`CHANGELOG.md`](CHANGELOG.md).
5. Say in the pull request what changed, why, and how you checked it.

Two rules protect studies that are already running:

- **Database changes are new files.** Add a migration to `supabase/migrations/`; never edit one
  that has been released.
- **Keys stay in the relay.** Provider API keys must never reach the browser, the study
  configuration or the database.

## License of contributions

By contributing, you agree that your contribution is licensed under the project's
[Apache-2.0 license](LICENSE), and you confirm that you have the right to submit it.

# Releasing the npm package

`package.json` has `"private": true`, which makes npm refuse to publish. Removing it is the
last step before the first release.

## Before the first release

- [ ] The right to release is confirmed (university and contributors), and the copyright line
      at the end of `LICENSE` names the right owner.
- [x] The package name is final: `trails-audit`, published from Monica Kodwani's npm account.
- [ ] The version is set in `package.json`, and `CHANGELOG.md` has a dated section for it.
- [ ] A second maintainer is added to the package once it exists, and both accounts have
      two-factor sign-in.
- [ ] Private vulnerability reporting is on (repository Settings, Security), because
      `SECURITY.md` points to it.
- [ ] `"private": true` is removed.

## The first release

The package's page on npm has to exist before GitHub can be connected to it, so publish the first
version from a computer:

```bash
npm ci && npm test
npm pack --dry-run             # check the list of files
npm login
npm publish --access public    # runs build:lib first
```

Then, in the package's settings on npmjs.com, add a
[trusted publisher](https://docs.npmjs.com/trusted-publishers): GitHub Actions, repository
`gwusec/GenAI-Auditing`, workflow `publish.yml`, with direct publishing allowed.

## Later releases

1. Set the new version with `npm version <version> --no-git-tag-version`, date its section in
   `CHANGELOG.md`, and merge that to `main`.
2. Create a GitHub release with the tag `v<version>`.

The release starts `.github/workflows/publish.yml`, which tests, builds and publishes the
package. It needs no npm token.

A published version can't be replaced, and removing one is restricted. To fix a bad release,
publish a new version and run `npm deprecate` on the bad one.

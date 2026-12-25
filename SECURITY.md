# Security policy

LayAudit handles research data and model provider keys, so please report security problems
privately and not in a public issue.

## Report a problem

On GitHub, open the repository's **Security** tab and choose **Report a vulnerability**
([direct link](https://github.com/gwusec/GenAI-Auditing/security/advisories/new)). Say what the
problem is, how to reproduce it, and what someone could do with it. Don't include real
participant data.

## Supported versions

Fixes go into the latest version on `main`. Older versions don't get separate fixes.

## If you run LayAudit

[Security notes](README.md#security-notes) in the README explains what the relay and the
database protect, and what you need to set up. In particular, the `local` backend has no
accounts to check, so keep a local relay that holds provider keys on a trusted network.

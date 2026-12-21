# GitHub settings

These files record the repository settings that live on GitHub, not in git. GitHub does not read them. Change a setting on GitHub, then update the file here in the same pull request.

| File                | Setting                                                                                                                                                                                                                                            | Where it lives on GitHub               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `repo.json`         | Squash merge only, the PR title and body become the commit, branches are deleted after merge, and branch updates are allowed                                                                                                                       | **Settings → General → Pull Requests** |
| `ruleset-main.json` | `main` accepts changes only through a squash-merged pull request and blocks force-pushes and deletion. It requires no approvals and no status checks, and sets `require_extra_approval_for_unattributed_changes`. Repository admins can bypass it. | **Settings → Rules → Rulesets → main** |

CI is not a setting. The `verify` and `e2e` jobs in `.github/workflows/ci.yml` run on every pull request and on every push to `main`, and they do not block merging.

## Apply the settings

To apply these files to a repository, run `just github-settings` with the GitHub CLI signed in. To target another repository, pass its name:

```bash
just github-settings owner/repo
```

The recipe updates the merge settings, then updates the `main` ruleset if the repository has one, or creates it.

## Export the current settings

To refresh these files from GitHub after you change a setting there:

```bash
just github-settings-export
```

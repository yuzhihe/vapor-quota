# Building from source

Use Node.js 24 or 26 and the pnpm version in `package.json`.

```sh
git clone https://github.com/yuzhihe/vapor-quota.git
cd vapor-quota
pnpm install --frozen-lockfile
pnpm verify
```

`verify` builds first. The desktop and terminal tests load files from `dist`,
so running them against an old build can hide a regression. Tests use temporary
home directories and simulated accounts.

On Windows, the config file tests need permission to create symbolic links.
If they fail with `EPERM` on `symlink`, use a development environment with
symlink support or run the suite on Linux.

To try a build locally, point `plugins` in your OpenCode config at the absolute
path of this directory. Remove any other installation of the plugin first.
Rebuild after changes and reload the plugin in OpenCode.

## Where to make a change

- `src/core` owns quota readings, account selection and usage history.
- `src/providers` contains the provider adapters. Shared clients live in `src/lib`.
- `src/gui` builds the view models. `src/rune` renders the desktop panel.
- `src/tui` renders the terminal UI. `src/rpc.ts` defines the shared protocol.

For a header change, run `pnpm build` followed by `pnpm test:header`.
For a provider change, add a simulated response under `tests` and check account
switches as well as normal refreshes. Do not include real credentials or account
identifiers in a fixture.

## Planned features

Keep ideas awaiting approval in the [backlog](../BACKLOG.md). When a feature
is implemented and verified, remove its entry and add it to the changelog in
the same commit. Only completed changes belong in release notes.

## Release

Record user-visible changes under `## Unreleased` in [CHANGELOG.md](../CHANGELOG.md)
in the same commit as the change. Before tagging, compare the entries with
`git log --oneline <previous-tag>..HEAD`. Move the entries under a new heading
such as `## 0.2.12` immediately below the empty `## Unreleased` heading.
Run `node .github/scripts/release-notes.mjs 0.2.12` with the target version
to preview the notes. Tag CI requires this section and includes it in the draft.

Update `version` in `package.json`, run `pnpm verify` and merge the change
into `main`. Tag that commit `v<version>` and push the tag. Use a stable
version higher than the latest release.

CI checks the tag, builds the plugin and installs the archive in a clean
directory. It attaches that same `vapor-quota.tgz` and `SHA256SUMS` to a
draft GitHub release. Review the notes, mention any configuration changes
and publish the draft as the latest release. Keep both filenames unchanged.

After publishing, follow the README update instructions from a previous
installation and check the version in the panel. The project uses GitHub
Releases for distribution. `private: true` prevents accidental npm publication.

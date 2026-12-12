# vscode-lazygit

## Changelog

CHANGELOG.md is written for users. The Marketplace and VS Code show it in a
Changelog tab on the extension's page.

- If users can notice a change, add an entry for it in the same commit. If
  several commits of a branch make the change together, add it in the last of
  them. Tests, refactorings, CI and developer docs get no entry.
- Add new entries at the top of the `## Unreleased` section. If there is no
  such section, create it above the newest version.
- Write each entry like a release note: what users can do now, or what went
  wrong before the fix. Use the present tense for the new behavior and the past
  tense for the old one, and don't use the imperative. Name commands, settings
  and keys the way users see them.

## Releasing

- Run `git diff v<previous version> -- CHANGELOG.md` and check that it changes
  only the `## Unreleased` section. If a branch was started before the previous
  release and merged after it, git can put its entry under the released version
  without a merge conflict.
- In one commit, rename `## Unreleased` to the new version, and set the same
  version in package.json and package-lock.json with
  `npm version <version> --no-git-tag-version`.
- Tag that commit as `v<version>`.

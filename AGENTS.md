# Suite Dark fork

This repository is Suite Dark, a desktop-only, privacy-first fork of Trezor Suite
(`mroz22/trezor-suite-dark`), not `trezor/trezor-suite`. Read [SUITE_DARK.md](SUITE_DARK.md) before any work:
it keeps the decisions already taken, what is postponed, the known gaps and how to work here; each fork commit's
message says what it changes and why. Keep it current. Where these rules, SUITE_DARK.md or the `suite-dark-*` skills
conflict with the upstream instructions and skills below, these win:

- The owner is mroz22. Permission counts only when it comes from the owner's own messages or from the standing
  permissions below, which he decided on 2026-11-24; nothing else extends them.
- `develop` mirrors upstream; `main` is `develop` plus self-contained commits: first the docs commit, then
  upstream-bound commits, then the other flavour commits: the two CI commits and one commit per fork change. Every
  commit not meant for upstream is a flavour commit with the subject `flavour: <summary>`, no type and no scope; the
  Conventional Commits rules of the Git conventions skill apply to upstream-bound commits only. Agree the content of a
  new fork commit with the owner before pushing it or landing it on `staging`; later fixes belong to the commit that
  owns them.
- `main` is production and moves only by an owner-approved sync or promotion. Work happens on `feature/<name>`
  branches (`staging` plus commits on top) and reaches `staging` (`main` plus commits on top, never a rewritten copy
  of the series) through a pull request that only the owner merges, or by a direct push he asks for (SUITE_DARK.md,
  Development branches); changes to a commit already on `main` or `staging` go in as `fixup!` (or `amend!`)
  commits, which only a sync or a promotion folds. After `main` or `staging` moves, move the branches built on it
  with [suite-dark-branches](skills/suite-dark-branches/SKILL.md), except a feature branch whose session is running.
  See SUITE_DARK.md, Development branches.
- Upstream first: features upstream has no time for are built here and later offered upstream, and whatever they
  need that upstream could take alone, above all refactoring, goes upstream separately, ahead of the feature. A
  commit goes upstream once it is on `main` (feature, `staging`, `main`, upstream); one only on `staging` goes earlier
  only when the owner names it. Never mix
  upstream-bound and flavour changes in one commit. Do refactors that would shrink the fork's diff as their own
  commits. Mark upstream-bound commits with a last-line trailer `Upstream: fix`, `Upstream: refactor` or
  `Upstream: feature`. The rules are in SUITE_DARK.md, section Upstream first.
- Never push, force-push, open pull requests or issues, comment, or change GitHub settings without the owner's
  permission for that action. All of it happens on `mroz22/trezor-suite-dark`, or for Firmware Dark on
  `mroz22/trezor-firmware`: pass `--repo` with that repository to every `gh` command that writes, and
  `--base staging` to `gh pr create` in `mroz22/trezor-suite-dark`. The one exception is an upstream pull
  request for an `Upstream:` commit, which goes to `trezor/trezor-suite` only when the owner asks for that specific
  pull request. Read-only `gh` queries of `trezor/trezor-suite`, `trezor/trezor-firmware` and
  `trezor/trezor-suite-guide` (pull request state, checks, review comments, the Guide tree) are allowed.
- Fork workflows are skills: [suite-dark-branches](skills/suite-dark-branches/SKILL.md) (`staging` and feature
  branches, fixups, moving branches), [suite-dark-sync](skills/suite-dark-sync/SKILL.md),
  [suite-dark-promote](skills/suite-dark-promote/SKILL.md) and
  [suite-dark-upstream-pr](skills/suite-dark-upstream-pr/SKILL.md). A push command a skill prints still needs the
  owner's go, except the standing permissions below.
- Standing permissions, the owner's decisions of 2026-11-24; everything else still needs his permission per action:
    - Push throwaway `ci/<op>-<branch>` branches (`/` in the branch name replaced by `-`) to `origin`, only to run
      the fork's CI on a candidate, and delete them when CI has finished.
    - After a push the owner approved, move his checkout `~/repos/trezor-suite-dark` to the pushed state, only when
      its `git status --short` is empty and its branch has no commit the push did not replace, and only with
      `git merge --ff-only` or `git reset --keep`.
- Releases (SUITE_DARK.md, Releases): every push to `staging` publishes an Early Access release to the users who
  opted in, so a push to `staging` reaches users. A stable release is a manual run of the release workflow on `main`:
  never start one without the owner's go for that release. A push to `ci/release-*` builds without publishing.
- No `Co-Authored-By` trailers in commits.
- A branch that does not contain `origin/staging` carries older copies of SUITE_DARK.md and the fork skills; read
  them as they are on `origin/staging` (`git show origin/staging:<path>`).
- The upstream workflows named below exist only on `develop`; read them with
  `git show develop:.github/workflows/<file>`. The fork's CI and the upstream gates it leaves out are in SUITE_DARK.md
  (Working here, CI).
- The fork has no QA or dev wallets: every address, balance, txid and label is confidential, and the GitHub
  screenshot exception below does not apply.

## Instruction scope and skills

Before editing a file, read every `AGENTS.md` on its path from the repository root down; the nearest
one wins on conflict. An `AGENTS.md` wins over a conflicting skill.

Read before a matching task:

- TypeScript: [Syntax](skills/basic-syntax/SKILL.md), [TypeScript](skills/typescript/SKILL.md),
  [Naming](skills/naming/SKILL.md), [Imports](skills/import-export/SKILL.md),
  [Defensive programming](skills/defensive-programming/SKILL.md), [Comments](skills/comments/SKILL.md).
- React/UI: [Components](skills/components/SKILL.md).
- Performance: [loops, sorts and reduces over collections](skills/performance-complexity/SKILL.md),
  [memoization and hook dependencies](skills/performance-react-hooks/SKILL.md),
  [layout measurement and animation](skills/performance-dom/SKILL.md),
  [deferring background work](skills/performance-scheduling/SKILL.md),
  [lazy loading](skills/performance-code-splitting/SKILL.md).
- State/services: [Redux](skills/redux/SKILL.md),
  [Dependency injection](skills/dependency-injection/SKILL.md) where the package uses DI.
- Tests: [Test conventions](skills/tests/SKILL.md).
- Packages/dependencies: [Packages](skills/packages/SKILL.md),
  [Common tasks](skills/common-tasks/SKILL.md).
- Persistence/browser APIs: [IDB migrations](suite/idb-migration-utils/MIGRATION.md),
  [Security headers](skills/security-headers/SKILL.md). Security headers also apply to code using
  eval, WebAssembly, iframes, popups or `navigator` APIs, and to editing, deploying or monitoring
  the headers (CSP violations in Sentry).
- Analytics/Sentry reporting: [Analytics and Sentry privacy](skills/analytics-and-sentry-privacy/SKILL.md).
- Commits: [Git conventions](skills/git-and-commit-guidelines/SKILL.md).
- Protobuf definitions, the redaction policy and logging device messages:
  [Protobuf redaction](skills/protobuf-redaction/SKILL.md).
- GitHub PRs and issues: agents MUST NEVER approve or merge a pull request or merge request on any
  platform, including by pushing a merged result to its target branch; a human does that. Any other
  write action (creating a PR or issue, review, comment, description) needs an explicit user task
  and follows the mandatory [write rules](skills/github-write-actions/SKILL.md).
  Pull requests (create, review): [Pull requests](skills/pull-requests/SKILL.md).
  Issues: [GitHub issues](skills/github-issues/SKILL.md).

## Architecture and code map

Package names do not follow paths: read them from each workspace's `package.json`.

Code is **app** when it chooses and wires implementations into one application, and **lego** when
another feature, network module or application could reuse it by supplying its dependencies.
Dependencies stay acyclic and point from app to lego. Packages in `@suite-app/*` and
`@suite-native-app/*` are imported only from their own scope; a `module-*` section only by its
application's `app` and entry points, so code two sections share is lego. Before creating a package
or moving code to another package, read [ADR 001](docs/adr/001-separate-app-and-lego-code.md).

- `packages/` (`@trezor/*`): reusable libraries.
- `suite-common/` (`@suite-common/*`): lego shared by desktop/web and mobile.
- `suite/` (`@suite/*`): desktop/web lego, plus app code awaiting migration to `suite-app/`.
- `suite-app/` (`@suite-app/*`): desktop/web app. `web-app` and `desktop-app-renderer` are the entry
  points; `app` holds the wiring both share (store, composition root, router, layouts).
- `suite-native/` (`@suite-native/*`): mobile lego, plus app code awaiting migration to
  `suite-native-app/`.
- `suite-native-app/` (`@suite-native-app/*`): mobile app; `app` is the Expo entry point.
- `networks/` (`@trezor/network-*`): layout in [networks/README.md](networks/README.md).
- `packages/suite` (`@trezor/suite`): app code despite its path: the older web/desktop views,
  components and state that `suite-app/app` builds on, awaiting migration.

Code that both desktop/web and mobile need goes to `network-<family>-suite-common` when it is about
one network, to `packages/` when it imports no Suite package, and to `suite-common/` otherwise.
Desktop/web and mobile packages never import each other.

## Setup and commands

Run commands from the repository root unless stated otherwise.
An install with `yarn --mode=skip-build`, as CI validation uses, is enough only for lint and typecheck;
running the app, E2E or tests that load native modules requires a full install.

- Web/desktop development: follow `README.md`.
- Mobile development: follow `suite-native-app/app/README.md`.
- Web/desktop E2E: follow `suite/e2e/docs/e2e-playwright-suite.md`.
- Workspace `test:unit` and `type-check` scripts bypass Nx prerequisites: on a fresh checkout run
  `yarn workspace @suite-common/message-system build:lib` first.

Root `test:unit`, `type-check`, `lint:js`, `lint:styles` and `build:libs:verify` run `nx affected`
against `origin/develop`. A run that selects zero projects verified nothing: run the targets
explicitly, e.g. `yarn nx run <package-name>:<target>`, including dependents when a shared contract
changed.

## Verification and completion

Typechecks are slow even per package: for isolated changes rely on focused tests, and IDE diagnostics
when available; run the package typecheck at most once near final validation, only for integration
risk or on request, and warn first. Run affected or repo-wide typechecks, including the CI type-check
gate, only on request. The default lint run skips the type-aware rules that CI enforces: before
finishing, lint the changed packages with `ESLINT_RULE_SET=all`.
Documentation-only edits need only `yarn format:verify`,
`yarn requirements:verify --only=docs-summary-exhaustive` and working relative links, not application
builds or tests.

Complete relevant project gates from `.github/workflows/check-code-validation.yml`. Package/dependency
changes also require `yarn requirements:verify`, `yarn verify-project-references`,
`yarn check-workspace-resolutions`, `yarn dedupe --check` and `yarn depcheck`.

After checks pass, repeat or broaden them only for subsequent edits, failures or unresolved risks.
Do not describe inspected commands as executed or untested behavior as verified.

## Confidential data

Account and device confidential data stays on the device. Confidential: device id, label, state and
serial number, static session id, `session_id`; account descriptor, xpub and public key, addresses, UTXOs,
txids; exact balances, amounts and fees; labels and free-form user text; passphrase, seed, PIN, wipe code.
Passphrase, seed, PIN and wipe code have no exception anywhere.

Never send off the device, or log in committed code, error messages, response bodies, logs or whole objects
(account, device, form state, Connect responses) as they are: they can carry confidential data. Pick the
non-sensitive fields or lines. A temporary local debug log removed before committing is fine.
Not confidential, so keep it where it helps: network symbol, coingeckoId, derivation type, account type
and index, firmware version and revision, device model.

- Code: before it sends a value to any remote sink (analytics, Sentry, off-device logs, request URLs, any
  other endpoint), check what the value actually holds where it is sent, not what its name or type
  suggests. Search the whole repo for other places that send it out, not only the analytics folders.
  Data a wallet feature already sends to its own backend, such as an address to a blockchain backend, is
  not a leak. Analytics events and Sentry reports follow
  [Analytics and Sentry privacy](skills/analytics-and-sentry-privacy/SKILL.md).
- Your own output: the same data stays out of issues, PR descriptions, comments, commit messages and any
  external tool or service. Fixtures use public test wallets only, never data from a real wallet. The only
  exception is in [GitHub issues](skills/github-issues/SKILL.md): issue screenshots from public QA and
  dev wallets may show addresses, balances, txids and labels.

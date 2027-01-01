# AGENTS.md: guide for coding agents working on kirimasim-vscode

[日本語](AGENTS.ja.md) · The English text is authoritative.

Read [HANDOFF.md](HANDOFF.md) before changing anything. It holds the current status, the open checks, the known limitations and the boundaries of this repository. Claude Code loads it through [CLAUDE.md](CLAUDE.md), and other tools have to open it themselves. If the untracked file `HANDOFF.local.md` exists, read it too. It describes this computer only and stays out of Git.

## Checks

| When | Command |
|---|---|
| After each change | `./check.sh`, which is what CI runs: type check, Python and TypeScript tests, translations and the package |
| Before pushing from macOS | The [pre-push hook](scripts/pre-push) runs [`./scripts/check-macos.sh`](scripts/check-macos.sh) in the main worktree. In a linked worktree or without the hook, run the script yourself on the final commit after rebasing. See [setup](README.md#building-and-testing) |
| After a change to the extension or the service | `npm run test:vscode` with the variables of [the integration checks](HANDOFF.md#ci-and-integration-checks). It opens windows of VS Code, so run one suite at a time |
| After a change to what a real tool writes or reads | The scripts `check-*.py` in [`scripts/`](scripts) with a trusted tool |

A new message of the extension needs its Japanese text in [the bundle](l10n/bundle.l10n.ja.json), or `npm test` fails.

## Documents

- Change `X.md` and `X.ja.md` in the same commit, and take the terms from the [glossary](docs/glossary.md).
- After a change to a command, setting, preset or message, update the [reference](docs/reference.md) and [troubleshooting](docs/troubleshooting.md), and add the change to [CHANGELOG.md](CHANGELOG.md).
- Put the record of each check at the end of the [development history](docs/history.md), with what was not run. [HANDOFF.md](HANDOFF.md) keeps only the current state.

## Commits and other repositories

- Write commit messages in English. If you add a line that names the coding agent, name the tool that did the work.
- Fetch before a push. Several sessions push to `main`, so rebase and keep the changes of both.
- The sibling repositories, such as kirimasim, kirimaspice and the formal checkers, have rules of their own. Read their `AGENTS.md` or `CLAUDE.md` before changing them.
- The maintainer decides on releases. [Next work](HANDOFF.md#next-work) names the stages that wait for a contract or a proposal.
- Before adding a dependency, check that its license is compatible with [that of this repository](README.md#license).

## AI assistance and verification evidence

Follow the [AI policy](AI_POLICY.md). Record AI assistance with `Assisted-by: <tool>:<model and version>`. Do not credit AI as a co-author. Separate changes to existing test expectations from implementation.

### Use of commercial simulators and other commercial EDA tools

Commercial software licenses may restrict reverse engineering, use of a product to develop competing products, and publication of comparisons and evaluation results.

To avoid license violations, keep development independent and make verification reproducible, this project prohibits the following activities regardless of the license terms of any individual product.

- Running commercial simulators or other commercial electronic design automation (EDA) tools for the purpose of development, investigation, comparison, or verification within this project
- Comparing behavior, performance or results with those of these products
- Reverse engineering these products or investigating how they work internally
- Asking a third party to perform any of the above activities
- Using or posting output or diagnostics from these products

This prohibition also covers third-party results, anonymized excerpts and summaries. Sharing this material through file attachments or external links is also prohibited.

Base implementation and verification on published standards and specifications, minimal examples you create to reproduce the behavior, analytical solutions, independent reference models and [open-source tools approved by the project](docs/OPEN_SOURCE_TOOLS.md).

When reporting a problem, cite the relevant clause or specification section and provide your own minimal example.

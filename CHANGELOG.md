# Changelog

## 0.2.1

- Unify repository-root-only harness-layer rules (`.github/agents`, `.github/instructions`, `.github/skills`, `.cline/rules`, `.clinerules`) vs. nested-capable layers (`.agents`, `.claude`, `.codex`, `.cursor`, `.devin`, `.gemini`, `.opencode`, `.vscode`, `.windsurf`), add singular OpenCode paths (`.opencode/agent/`, `.opencode/command/`, `.opencode/skill/`), exclude `.hv` from discovery and symlink traversal, and allow skills named `node_modules` while still skipping nested dependency trees.
- Link per-finding source line hashes in memory during same-process comparisons so top insertions and same-line body replacements are reported as new findings without exposing raw input or internal hashes in reports; reloaded JSON results fall back to position and count matching.
- Add repeatable `--exclude <glob>` filtering to `compare` (applied identically to both directories while ignoring target repository policies), export `compareResults`, `compareDirectories`, and `formatComparison` from the ESM entry point, and exit with code 2 and English errors for invalid `--base`, `--fail-on`, or empty `--exclude` inputs.
- Refine HV005 instruction checks for non-prose fenced code blocks (including indented and blockquoted fences), PowerShell evaluation sinks in inline code, post-protective follow-up commands, extended download destinations (`-O`, attached `-o`/`-O`, `-OutFile`), sentence punctuation boundaries, inline code punctuation, and alphanumeric uppercase evaluation headings.
- Pin `init --with-ci` to the immutable published action commit `xnwlk12-collab/harnessvet@2253cd91f46d5cd07aaa590b57ebadbc35b77f57` (v0.2.0 scanner) instead of `npx`, update PR review workflows to compare the merge commit against its first parent (`HEAD^1`), and validate benchmark manifests, CLI binary integrity, atomic downloads, and per-repository cache scope before scanning.

## 0.2.0

- Compare permissions, hooks, MCP servers, and new findings between a base directory and a target directory.
- Expand instruction scanning to GitHub Copilot, OpenCode, Cline, Windsurf, and Devin paths.
- Reduce false positives on short evaluation headings and document actual coverage scope and limits.
- Add PR job summary output, reusable workflow examples, and a pinned public instruction benchmark corpus.

## 0.1.1

- Distinguish ordinary evaluation language and unrelated tool subcommands in
  instructions from an evaluation command in an execution position. Preserve
  existing remote command-chain and hook detection.
- Recognize explicitly directed inline commands and list entries. Preserve shell
  operand boundaries and physical source lines, and scope protective wording to
  its own clause.
- Clarify incomplete scan exit codes and link the public corpus evaluation.

## 0.1.0

Initial release: offline harness discovery, 24 policy checks, normalized deterministic inventory locks, four report formats, CLI, and a composite CI action.

- Preserve scan and lock coverage across bounded reads and safe in-root file links.
- Redact credential contexts and make effective policy and skipped entries visible.
- Detect documented agent hooks and strengthen the existing 24 policy checks.
- Bound adversarial text-processing cost and pin the workflow dependencies.
- Retain valid sibling settings and fail incomplete parses by default.
- Expand nested configuration coverage and resolve local execution references.
- Mask context-dependent secrets, bound source parsing cost, and validate safe aliases.
- Distinguish executable tokens from inert text and build all public entry points before packaging.
- Refine shell permission checks to separate executable, module, package and
  inline-code selectors from arguments to a fixed target.
- Check command substitutions and statically visible inline expressions in hooks.
  Scans do not run hooks or expand their arguments.
- Rebuild from a clean generated output directory and verify the ESM API, types,
  and CLI using an isolated npm package dry run.

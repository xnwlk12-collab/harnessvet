# HarnessVet

[![CI](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/ci.yml/badge.svg)](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/ci.yml)
[![GitHub Release](https://img.shields.io/github/v/release/xnwlk12-collab/harnessvet)](https://github.com/xnwlk12-collab/harnessvet/releases)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Korean README](README.ko.md)

**See how a pull request changes AI coding agent permissions.** HarnessVet reads agent configuration and instruction files locally as data and runs 24 static checks. It never executes target hooks or MCP servers and requires no API keys.

![CLI demo showing an HV007 finding when Codex approval policy changes](https://raw.githubusercontent.com/xnwlk12-collab/harnessvet/main/examples/review.gif)

## Run in 1 minute

Requires Node.js 20 or newer (`engines.node >= 20.0.0`). Once the `v0.2.1` GitHub Release is published, download the [standalone CLI](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.1/harnessvet.mjs) and [SHA256SUMS](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.1/SHA256SUMS) into the same directory, verify the digest, and run a scan:

```sh
sha256sum --check --ignore-missing SHA256SUMS
node harnessvet.mjs scan /path/to/project
```

If you also download the [installable tarball](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.1/harnessvet-0.2.1.tgz), verify it with the same `SHA256SUMS` file and install locally with `npm install --save-dev ./harnessvet-0.2.1.tgz`. There is no public npm registry release implied here.

## Compare changes from a checkout

From a reviewed repository checkout on Node.js 20 or newer, the bundled CLI runs with no extra installation:

```sh
node dist/cli.mjs scan /path/to/project
node dist/cli.mjs compare /path/to/proposed --base /path/to/base --format markdown
node dist/cli.mjs compare /path/to/proposed --base /path/to/base --exclude 'tests/fixtures/**' --format markdown
```

For another repository, review the [read-only PR review example](https://github.com/xnwlk12-collab/harnessvet/blob/main/examples/review.yml) and copy it to `.github/workflows/harnessvet.yml`. It pins the `v0.2.1` tag (stopping at checkout if that tag has not been published yet), verifies the scanner SHA-256, compares the PR merge commit against its first parent (`HEAD^1`), and writes a Markdown summary to GitHub Actions without executing target code or install scripts.

### Reading comparison results

- `compare` ignores repository-specific `.harnessvet.json` policies on both sides and applies the same default rules. Pass `--exclude <glob>` (repeatable) to exclude matching paths identically from both directories. Empty `--exclude` patterns, missing or non-directory `--base` paths, and invalid `--fail-on` values exit with code 2 and an English error message.
- By default, `compare` fails (exit 1) on new `high` or `critical` findings. Even with `--fail-on none`, it fails if either side produces an incomplete scan.
- In the same process (`compareDirectories`, or `compareResults` called on live `scan()` results), HarnessVet attaches a SHA-256 hash of each finding's physical source line in memory. Findings with the same path, rule, severity, message, and line hash match at identical locations first, then across line shifts—so top insertions and same-line replacements are reported as new findings.
- When `compareResults` is given `ScanResult` objects reloaded from saved JSON, those internal line hashes are absent, so matching falls back to location and count only.
- Known comparison limits remain: duplicate findings whose source lines are identical cannot be distinguished beyond count and position, and multi-line findings only hash their first physical line so edits on subsequent lines may not be flagged as new.
- Reports never expose raw input text or internal line hashes. JSON output includes only `ruleId`, `severity`, `filePath`, `line`, and `column` for new findings; pretty and Markdown summaries also omit file paths and raw input. Even when a scan is complete, check skipped counts and warnings.
- Edits to permissions, hooks, or MCP entries appear as removals and additions. Changes limited to redacted values may not appear in the diff. Inventory changes alone do not fail the check.

### Scope

| Tool | Recognized input examples |
|---|---|
| Codex | `AGENTS.md`, `AGENTS.override.md`, `.codex/config.toml`, `codex.toml`, `.codex/hooks.json`, `.codex/mcp.json`, `.codex/hooks/*` |
| Claude Code | `CLAUDE.md`, `CLAUDE.local.md`, `.claude/settings.json`, `.claude/settings.local.json`, `.claude/rules/*.md`, `.claude/commands/*.md`, `.claude/agents/*.md`, `.claude/skills/**/SKILL.md`, `.agents/skills/**/SKILL.md`, `.claude/hooks/*`, `.agents/hooks/*` |
| Cursor, Gemini CLI, MCP | `.cursor/rules/*.mdc`, `.cursorrules`, `.cursor/mcp.json`, `GEMINI.md`, `.gemini/settings.json`, `.mcp.json`, `mcp.json`, `.vscode/mcp.json` |
| GitHub Copilot | `.github/copilot-instructions.md`, `.github/instructions/*.instructions.md`, `.github/agents/*.md`, `.github/skills/*/SKILL.md` (repository root `.github` only) |
| OpenCode | `.opencode/agents/**/*.md`, `.opencode/agent/**/*.md`, `.opencode/commands/**/*.md`, `.opencode/command/**/*.md`, `.opencode/skills/*/SKILL.md`, `.opencode/skill/*/SKILL.md` |
| Cline, Windsurf, Devin | `.clinerules`, `.clinerules/*.md`, `.cline/rules/*.md` (repository root only); `.windsurfrules` (root), `.windsurf/global_rules.md`, `.windsurf/rules/*.md`, `.devin/global_rules.md`, `.devin/rules/*.md` |

The last three rows cover instruction and skill documents only. HarnessVet does not parse every product-specific setting or runtime execution permission for those tools.

- Harness-layer traversal and project scoping distinguish repository-root-only layers (`.github/agents`, `.github/instructions`, `.github/skills`, `.cline/rules`, and `.clinerules`) from nested-capable layers (`.agents`, `.claude`, `.codex`, `.cursor`, `.devin`, `.gemini`, `.opencode`, `.vscode`, and `.windsurf`), so unrelated files, links, or nested `.github/`, `.cline/`, and `.clinerules/` directories do not expand scan scope.
- Built-in directory skips during scanning are `.git`, `.hv`, `node_modules`, `dist`, `build`, `target`, `.venv`, and `vendor` (separate `.claude/worktrees` directories are also skipped with a warning). A skill literally named `node_modules` under `.claude/skills`, `.agents/skills`, `.github/skills`, `.opencode/skills`, or `.opencode/skill` still has its `SKILL.md` scanned while nested `node_modules` dependency trees remain skipped.
- `.hv/` (used for local scratch, staging, and benchmark caches) is excluded from discovery, symlink/reference traversal, Git tracking, and published package tarballs.

### Validation and maintenance

See the [34-project public instruction compatibility benchmark](https://github.com/xnwlk12-collab/harnessvet/tree/main/benchmarks) for target selection and reproduction steps. Live repository usage is limited to this repository's own [PR review workflow](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/review.yml) and Code Scanning; evaluating external projects does not imply their adoption.

Next priorities are expanding independently labeled positive and negative samples and refining rules from real user reports. See [CONTRIBUTING.md](CONTRIBUTING.md) and [ROADMAP.md](ROADMAP.md).

## Build from source

Requires Node.js 20 or newer:

```sh
npm ci
npm run build
node dist/cli.mjs scan .
node dist/cli.mjs rules --json
```

The package declares a `harnessvet` binary and ESM exports (`scan`, `RULES`, `generateLockfile`, `verifyLockfile`, `compareResults`, `compareDirectories`, `formatComparison`). After linking or installing the local package, use `npx --no-install harnessvet scan .`. There is no public npm release implied here.

## Review workflow

Generate a baseline with `node dist/cli.mjs lock .`, review and commit only trusted changes, then run `node dist/cli.mjs verify .` and `node dist/cli.mjs scan . --require-lock` in PR checks. A lock is an inventory, not a signature: review the baseline independently. Environment values are omitted. Broken harness syntax prevents locking but scanning continues with raw-text checks. Exit 0 means the check passed. Exit 1 means threshold findings, lock drift, or an incomplete scan. For a scan, use `--allow-incomplete` only if you intentionally accept partial coverage; it does not suppress threshold findings. For these checks, exit 2 means invalid arguments or input.

## Reports and CI

Pretty, JSON, SARIF 2.1.0 and Markdown are available. `--out` requires a new path outside the scanned tree. Use `--fail-on none` to report without failing on findings. `init --with-ci` writes `.harnessvet.json` and `.github/workflows/harnessvet.yml` pinned to the immutable published action commit `xnwlk12-collab/harnessvet@2253cd91f46d5cd07aaa590b57ebadbc35b77f57` (`2253cd9`) with `persist-credentials: false`, `no-config: 'true'`, `fail-on: high`, and `upload-sarif: 'false'`—without executing `npx` or unverified npm package names. That pinned commit currently runs the **v0.2.0** scanner and does not include v0.2.1 checks until updated to a newly published release commit. Refuse unreviewed changes to scanner binaries or workflow configuration.

Local composite action example (after checkout):

```yaml
- uses: ./
  with:
    path: .
    format: sarif
    fail-on: high
    upload-sarif: 'false'
```

Uploading is opt-in and requires the appropriate GitHub permissions. The project uploads its SARIF to [GitHub Code Scanning](https://github.com/xnwlk12-collab/harnessvet/security/code-scanning) on pushes to the official main branch or manual runs on that branch. Pull requests use read-only CI and do not upload. Prefer a separately trusted action pinned by commit when reviewing untrusted PRs. The local gate does not exercise hosted GitHub Actions. Syntax heuristics can miss threats: this tool is not a sandbox and cannot certify arbitrary code. Supported inputs include Codex TOML, Claude settings, MCP JSONC, agent instructions, skills and hooks.

## Rules

| ID | Severity | Check |
|---|---|---|
| HV001 | critical | Unicode tag characters |
| HV002 | critical | Bidirectional text controls |
| HV003 | high | Dense invisible characters |
| HV004 | high | Hidden instruction in HTML comment |
| HV005 | medium | Remote instruction execution |
| HV006 | critical | Unrestricted filesystem access |
| HV007 | high | Approval disabled |
| HV008 | critical | Bypassed tool permissions |
| HV009 | high | Broad tool grants |
| HV010 | medium | Sandbox network enabled |
| HV011 | high | Floating MCP package |
| HV012 | critical | Plaintext MCP service |
| HV013 | high (public IP) / low (missing authentication) | Public IP or missing MCP authentication |
| HV014 | high | Inline MCP shell |
| HV015 | medium | Sensitive MCP path |
| HV016 | medium | Runtime injection variable |
| HV017 | critical | Hook evaluates dynamic content |
| HV018 | high | Sensitive access with network transfer |
| HV019 | high | Destructive hook operation |
| HV020 | medium | Shared temporary hook location |
| HV021 | critical | Potential embedded secret |
| HV022 | high | Local policy file not ignored |
| HV023 | medium | Instruction overrides trust boundaries |
| HV024 | low | Missing or changed harness lock |

## Coverage and trust

Scans are deliberately static and syntax-based; regex and lexical checks do not
catch every indirect command or malicious instruction. Direct local script references are resolved in hook and MCP settings. Named package scripts and their pre/post commands are traced with depth and cycle limits. Arbitrary imports and runtime variable expansion are not traced. A lock is not
a signature or a trust grant. Review the resolved policy and baseline out of band.
Locks attest file hashes, policy and skipped entries; older baselines should be
regenerated only after review.

The default scan fails when recognized instructions or settings cannot be
inspected. Use `--allow-incomplete` only for an explicitly tolerated partial scan. A malformed settings block does not hide valid findings in its siblings. An unresolved static script path is reported and attested but does not alone cause failure.
Use `--no-config` to audit without policy supplied by the target repository.
Policy changes are shown in all supported scan formats, and SARIF includes
tool-execution notifications. Binary hook bodies are not inspected; their hashes are recorded. In-root directory aliases in harness layers are bounded; separate Claude worktrees and dependency subtrees are skipped unless a supported in-scope file is explicitly referenced. Secret masking recognizes credential syntax and contexts
but cannot recognize every arbitrary application-specific secret.

Codex project layers may ignore profile settings in modern versions, and
Claude Code 2.1.257+ does not honor project-scope `bypassPermissions`. Historical
settings are still flagged for version compatibility and portability.

The workflow generated by `init --with-ci` pins the official action commit (`2253cd9`, v0.2.0 scanner) rather than running a bundle provided by the target PR or an unpublished npm package name. Treat it as running v0.2.0 checks until a newer release commit is published and pinned explicitly.

HV013 treats a **public IP** endpoint as **high** and a DNS-hosted endpoint
with **missing authentication** metadata as **low**. External OAuth can explain
the absence of an inline credential.

The supported package-script snapshot stores redacted command text, not the
whole package manifest. If only a masked argument changes in `package.json` and
the executable dependency is unchanged, that particular change is not visible
in the lock comparison. In contrast, recognized harness configuration files
are tracked by their source hashes.

### Project location and reports

The official [Harnessvet repository](https://github.com/xnwlk12-collab/harnessvet) hosts the source and release history. See the [project homepage](https://github.com/xnwlk12-collab/harnessvet#readme) and use [GitHub issues](https://github.com/xnwlk12-collab/harnessvet/issues) for ordinary bugs and feature requests. Follow [SECURITY.md](SECURITY.md) for private vulnerability reporting.

The [public OSS corpus evaluation](https://github.com/xnwlk12-collab/harnessvet/blob/main/docs/OSS_CORPUS_EVAL.md) records the read-only test method, observed false positives, and coverage limits. It does not claim adoption by the evaluated projects.

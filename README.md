# Harnessvet

An offline, deterministic security linter for repository-scoped AI agent instructions, policies, hooks and MCP inventories. It reads harness files as data: it never starts servers or runs target hooks.

## Quick start

From this local project on Node.js 20 or newer:

```sh
npm ci
npm run build
node dist/cli.mjs scan .
node dist/cli.mjs rules --json
```

The package declares a harnessvet binary. After linking or installing the local package, use `npx --no-install harnessvet scan .`. There is no public npm release implied here.

## Review workflow

Generate a baseline with `node dist/cli.mjs lock .`, review and commit only trusted changes, then run `node dist/cli.mjs verify .` and `node dist/cli.mjs scan . --require-lock` in PR checks. A lock is an inventory, not a signature: review the baseline independently. Environment values are omitted. Broken harness syntax prevents locking but scanning continues with raw-text checks. Exit 0 means the check passed. Exit 1 means threshold findings, lock drift, or an incomplete scan. For a scan, use `--allow-incomplete` only if you intentionally accept partial coverage; it does not suppress threshold findings. For these checks, exit 2 means invalid arguments or input.

## Reports and CI

Pretty, JSON, SARIF 2.1.0 and Markdown are available. `--out` requires a new path outside the scanned tree. Use `--fail-on none` to report without failing on findings. `init --with-ci` generates a workflow running the pinned package through npx. This workflow does not work until that version is published to a trusted npm registry. Refuse unreviewed changes to scanner binaries or workflow configuration.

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
inspected. Use --allow-incomplete only for an explicitly tolerated partial scan. A malformed settings block does not hide valid findings in its siblings. An unresolved static script path is reported and attested but does not alone cause failure.
Use --no-config to audit without policy supplied by the target repository.
Policy changes are shown in all supported scan formats, and SARIF includes
tool-execution notifications. Binary hook bodies are not inspected; their hashes are recorded. In-root directory aliases in harness layers are bounded; separate Claude worktrees and dependency subtrees are skipped unless a supported in-scope file is explicitly referenced. Secret masking recognizes credential syntax and contexts
but cannot recognize every arbitrary application-specific secret.

Codex project layers may ignore profile settings in modern versions, and
Claude Code 2.1.257+ does not honor project-scope bypassPermissions. Historical
settings are still flagged for version compatibility and portability.

The workflow generated by init --with-ci pins the package version rather than
running a bundle provided by the target PR. Do not enable that workflow until
the exact release is available from a trusted package source.

HV013 treats a **public IP** endpoint as **high** and a DNS-hosted endpoint
with **missing authentication** metadata as **low**. External OAuth can explain
the absence of an inline credential.

The supported package-script snapshot stores redacted command text, not the
whole package manifest. If only a masked argument changes in package.json and
the executable dependency is unchanged, that particular change is not visible
in the lock comparison. In contrast, recognized harness configuration files
are tracked by their source hashes.

### Project location and reports

The official [Harnessvet repository](https://github.com/xnwlk12-collab/harnessvet) hosts the source and release history. See the [project homepage](https://github.com/xnwlk12-collab/harnessvet#readme) and use [GitHub issues](https://github.com/xnwlk12-collab/harnessvet/issues) for ordinary bugs and feature requests. Follow [SECURITY.md](SECURITY.md) for private vulnerability reporting.

The [public OSS corpus evaluation](https://github.com/xnwlk12-collab/harnessvet/blob/main/docs/OSS_CORPUS_EVAL.md) records the read-only test method, observed false positives, and coverage limits. It does not claim adoption by the evaluated projects.

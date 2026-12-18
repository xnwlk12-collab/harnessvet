# HarnessVet

[![CI](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/ci.yml/badge.svg)](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/ci.yml)
[![GitHub Release](https://img.shields.io/github/v/release/xnwlk12-collab/harnessvet)](https://github.com/xnwlk12-collab/harnessvet/releases)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**PR에서 AI 코딩 에이전트의 권한이 어떻게 바뀌었는지 확인하세요.** HarnessVet은 설정과 지침을 로컬에서 읽어 24개 규칙으로 검사합니다. 대상 훅과 MCP 서버를 실행하지 않으며 API 키가 필요 없습니다.

![Codex 승인 정책을 변경했을 때 HV007 경보를 보여주는 CLI 시연](https://raw.githubusercontent.com/xnwlk12-collab/harnessvet/main/examples/review.gif)

## 1분 안에 실행하기

[독립 실행 파일](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.0/harnessvet.mjs)과 [SHA256SUMS](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.0/SHA256SUMS)를 같은 디렉터리에 저장하세요. Node.js 20 이상에서 다음과 같이 확인합니다.

```sh
sha256sum --check --ignore-missing SHA256SUMS
node harnessvet.mjs scan /path/to/project
```

[설치용 압축 파일](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.0/harnessvet-0.2.0.tgz)도 내려받았다면 같은 방법으로 검증하고 `npm install --save-dev ./harnessvet-0.2.0.tgz`로 설치할 수 있습니다.

## 저장소에서 비교하기

Node.js 20 이상에서 검토한 릴리스의 저장소 루트로 이동하세요. 포함된 CLI는 별도 설치 없이 동작합니다.

```sh
node dist/cli.mjs scan /path/to/project
node dist/cli.mjs compare /path/to/proposed --base /path/to/base --format markdown
```

다른 저장소에는 [읽기 전용 PR 검사 예제](https://github.com/xnwlk12-collab/harnessvet/blob/main/examples/review.yml)를 검토한 뒤 `.github/workflows/harnessvet.yml`로 복사하세요. 검사기 해시를 확인하고 기준 커밋과 PR 병합 결과를 비교해 GitHub Actions 요약에 표시합니다. 검사 대상의 코드나 설치 스크립트를 실행할 필요가 없습니다.

### 비교 결과 읽기

- `compare`는 두 경로의 저장소별 정책을 무시하고 동일한 기본 규칙을 사용합니다. 기본값은 신규 high 이상에서 실패입니다. `--fail-on none`이어도 어느 한쪽이 불완전하면 실패합니다.
- JSON은 새 경보의 경로와 행을 제공합니다. 일반 출력과 Markdown에는 입력 원문을 싣지 않습니다. 검사가 완료됐어도 제외 건수와 경고를 확인하세요.
- 같은 경로·규칙·심각도·메시지를 가진 경보는 위치가 같은 것부터 대응시킵니다. 행 이동은 허용하므로 기존 경보가 사라지고 같은 종류의 새 경보로 교체되면 구분하지 못할 수 있습니다.
- 권한·훅·MCP 항목 수정은 삭제와 추가로 표시됩니다. 가려진 값만 달라지면 비교에 나타나지 않을 수 있습니다. 항목 증감 자체는 실패 조건이 아닙니다.

### 검사 범위

| 도구 | 주요 입력 예시 |
|---|---|
| Codex | AGENTS.md, .codex/config.toml, .codex/hooks.json |
| Claude Code | CLAUDE.md, .claude/settings.json, 스킬과 훅 |
| Cursor, Gemini CLI | .cursor/rules/*.mdc, .cursor/mcp.json, GEMINI.md, .gemini/settings.json |
| GitHub Copilot | .github/copilot-instructions.md, .github/agents/*.md, 스킬 |
| OpenCode | .opencode/agents 및 commands의 Markdown, 스킬 |
| Cline, Windsurf | .clinerules, .cline/rules/*.md, .windsurf/rules/*.md |

마지막 세 행은 지침 문서에 대한 지원입니다. 각 제품의 모든 설정이나 실제 실행 권한을 해석하지 않습니다.

### 검증 및 유지관리

[34개 공개 프로젝트의 지침 호환성 평가](https://github.com/xnwlk12-collab/harnessvet/tree/main/benchmarks)에서 대상과 재현 방법을 확인하세요. 실제 적용 사례는 이 저장소 자체의 [PR 검사](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/review.yml)와 Code Scanning입니다. 평가한 외부 프로젝트의 도입을 의미하지 않습니다.

다음 목표는 독립적으로 판정한 양성·음성 표본 확대와 실제 사용자 제보에 기반한 규칙 개선입니다. [기여 안내](CONTRIBUTING.md)와 [공개 계획](ROADMAP.md)을 참고하세요.

## 소스에서 빌드하기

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

# HarnessVet

[![CI](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/ci.yml/badge.svg)](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/ci.yml)
[![GitHub Release](https://img.shields.io/github/v/release/xnwlk12-collab/harnessvet)](https://github.com/xnwlk12-collab/harnessvet/releases)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[English README](README.md)

**PR에서 AI 코딩 에이전트의 권한이 어떻게 바뀌었는지 확인하세요.** HarnessVet은 에이전트 설정과 지침을 로컬에서 데이터로만 읽어 24개 정적 규칙으로 검사합니다. 대상 훅과 MCP 서버를 실행하지 않으며 API 키가 필요 없습니다.

![Codex 승인 정책을 변경했을 때 HV007 경보를 보여주는 CLI 시연](https://raw.githubusercontent.com/xnwlk12-collab/harnessvet/main/examples/review.gif)

## 1분 안에 실행하기

Node.js 20 이상(`engines.node >= 20.0.0`)이 필요합니다. `v0.2.1` GitHub Release가 공개된 뒤 [독립 실행 파일](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.1/harnessvet.mjs)과 [SHA256SUMS](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.1/SHA256SUMS)를 같은 디렉터리에 저장해 해시를 검증한 다음 실행하세요.

```sh
sha256sum --check --ignore-missing SHA256SUMS
node harnessvet.mjs scan /path/to/project
```

[설치용 압축 파일](https://github.com/xnwlk12-collab/harnessvet/releases/download/v0.2.1/harnessvet-0.2.1.tgz)도 내려받았다면 같은 `SHA256SUMS` 파일로 검증한 뒤 `npm install --save-dev ./harnessvet-0.2.1.tgz`로 로컬 설치할 수 있습니다. 공개 npm 레지스트리 배포는 전제하지 않습니다.

## 저장소에서 비교하기

Node.js 20 이상에서 검토한 저장소 체크아웃 루트로 이동하면 포함된 CLI를 별도 설치 없이 실행할 수 있습니다.

```sh
node dist/cli.mjs scan /path/to/project
node dist/cli.mjs compare /path/to/proposed --base /path/to/base --format markdown
node dist/cli.mjs compare /path/to/proposed --base /path/to/base --exclude 'tests/fixtures/**' --format markdown
```

다른 저장소에는 [읽기 전용 PR 검사 예제](https://github.com/xnwlk12-collab/harnessvet/blob/main/examples/review.yml)를 검토한 뒤 `.github/workflows/harnessvet.yml`로 복사하세요. 이 예제는 `v0.2.1` 태그를 고정하며(태그가 아직 공개되지 않았으면 체크아웃 단계에서 중단), 검사기 SHA-256을 확인한 뒤 PR 병합 커밋과 실제 첫 부모(`HEAD^1`)를 비교해 GitHub Actions 요약에 표시합니다. 검사 대상의 코드나 설치 스크립트를 실행하지 않습니다.

### 비교 결과 읽기

- `compare`는 두 경로의 저장소별 `.harnessvet.json` 정책을 무시하고 동일한 기본 규칙을 사용합니다. 양쪽에서 동일하게 제외할 경로가 있으면 `--exclude <glob>` 옵션을 반복 지정할 수 있습니다. 빈 `--exclude` 패턴, 존재하지 않거나 디렉터리가 아닌 `--base`, 잘못된 `--fail-on` 기준은 종료 코드 2와 영어 오류 안내로 중단합니다.
- 기본값은 신규 `high` 이상 경보에서 실패(종료 코드 1)입니다. `--fail-on none`이어도 두 경로 중 어느 한쪽이 불완전하면 실패합니다.
- 같은 프로세스의 스캔 결과(`compareDirectories` 또는 같은 프로세스에서 생성한 `scan()` 결과를 넘긴 `compareResults`)에서는 각 경보의 물리 행 SHA-256 해시를 메모리에 연결합니다. 같은 경로·규칙·심각도·메시지·행 해시를 가진 경보를 같은 위치부터 대응시킨 뒤 행 이동을 처리하므로, 상단에 새 경보를 삽입하거나 같은 행의 내용을 교체한 경우에도 신규 경보로 구분합니다.
- 저장했다가 다시 읽은 JSON 결과를 `compareResults`에 전달하면 내부 행 해시가 유지되지 않으므로 위치(`line`, `column`)와 개수 기준으로만 대응합니다.
- 비교 한계는 여전히 남습니다. 본문까지 완전히 같은 중복 행은 개수와 위치 외에 개별 출현을 구분하지 못할 수 있고, 여러 줄에 걸친 경보는 첫 물리 행의 해시만 연결하므로 첫 행 이후 줄의 변경은 새 경보로 구분되지 않을 수 있습니다.
- 보고서에는 입력 원문이나 내부 행 해시를 싣지 않습니다. JSON은 새 경보의 `ruleId`, `severity`, `filePath`, `line`, `column`만 제공하며, 일반 출력과 Markdown 요약에는 파일 경로와 입력 원문도 싣지 않습니다. 검사가 완료됐어도 제외 건수와 경고를 함께 확인하세요.
- 권한·훅·MCP 항목 수정은 삭제와 추가로 표시됩니다. 가려진(마스킹된) 값만 달라지면 비교에 나타나지 않을 수 있습니다. 항목 증감 자체는 실패 조건이 아닙니다.

### 검사 범위

| 도구 | 주요 입력 예시 |
|---|---|
| Codex | `AGENTS.md`, `AGENTS.override.md`, `.codex/config.toml`, `codex.toml`, `.codex/hooks.json`, `.codex/mcp.json`, `.codex/hooks/*` |
| Claude Code | `CLAUDE.md`, `CLAUDE.local.md`, `.claude/settings.json`, `.claude/settings.local.json`, `.claude/rules/*.md`, `.claude/commands/*.md`, `.claude/agents/*.md`, `.claude/skills/**/SKILL.md`, `.agents/skills/**/SKILL.md`, `.claude/hooks/*`, `.agents/hooks/*` |
| Cursor, Gemini CLI, MCP | `.cursor/rules/*.mdc`, `.cursorrules`, `.cursor/mcp.json`, `GEMINI.md`, `.gemini/settings.json`, `.mcp.json`, `mcp.json`, `.vscode/mcp.json` |
| GitHub Copilot | `.github/copilot-instructions.md`, `.github/instructions/*.instructions.md`, `.github/agents/*.md`, `.github/skills/*/SKILL.md` (저장소 루트 `.github` 한정) |
| OpenCode | `.opencode/agents/**/*.md`, `.opencode/agent/**/*.md`, `.opencode/commands/**/*.md`, `.opencode/command/**/*.md`, `.opencode/skills/*/SKILL.md`, `.opencode/skill/*/SKILL.md` |
| Cline, Windsurf, Devin | `.clinerules`, `.clinerules/*.md`, `.cline/rules/*.md` (저장소 루트 한정); `.windsurfrules` (루트), `.windsurf/global_rules.md`, `.windsurf/rules/*.md`, `.devin/global_rules.md`, `.devin/rules/*.md` |

마지막 세 행은 지침·스킬 문서에 대한 지원입니다. 각 제품의 모든 설정이나 실제 실행 권한을 해석하지 않습니다.

- 하네스 레이어 탐색과 프로젝트 범위 계산은 저장소 루트 전용 계층(`.github/agents`, `.github/instructions`, `.github/skills`, `.cline/rules`, `.clinerules`)과 하위 디렉터리 중첩 허용 계층(`.agents`, `.claude`, `.codex`, `.cursor`, `.devin`, `.gemini`, `.opencode`, `.vscode`, `.windsurf`)을 구분합니다. 따라서 관련 없는 `.github/`·`.cline/` 경로나 외부 링크, 하위 디렉터리의 `.github/`·`.cline/`·`.clinerules/`는 검사 범위를 넓히지 않습니다.
- 스캔 시 기본으로 건너뛰는 디렉터리는 `.git`, `.hv`, `node_modules`, `dist`, `build`, `target`, `.venv`, `vendor`입니다(별도 `.claude/worktrees`도 경고와 함께 건너뜁니다). `.claude/skills`, `.agents/skills`, `.github/skills`, `.opencode/skills`, `.opencode/skill` 아래에 이름이 `node_modules`인 스킬이 있으면 해당 `SKILL.md`는 검사하고 그 안의 중첩 `node_modules` 의존성은 건너뜁니다.
- 로컬 작업·스테이징·표본 캐시 디렉터리 `.hv/`는 스캔·잠금 탐색과 심볼릭 링크·참조 추적에서 제외되며, `.gitignore`와 `package.json`의 `files`로 Git 추적 및 배포 패키지에서도 제외됩니다.

### 검증 및 유지관리

[34개 공개 프로젝트의 지침 호환성 평가](https://github.com/xnwlk12-collab/harnessvet/tree/main/benchmarks)에서 대상 선정과 재현 방법을 확인하세요. 실제 적용 사례는 이 저장소 자체의 [PR 검사](https://github.com/xnwlk12-collab/harnessvet/actions/workflows/review.yml)와 Code Scanning입니다. 평가한 외부 프로젝트의 도입을 의미하지 않습니다.

다음 목표는 독립적으로 판정한 양성·음성 표본 확대와 실제 사용자 제보에 기반한 규칙 개선입니다. [기여 안내](CONTRIBUTING.md)와 [공개 계획](ROADMAP.md)을 참고하세요.

## 소스에서 빌드하기

Node.js 20 이상에서 실행합니다.

```sh
npm ci
npm run build
node dist/cli.mjs scan .
node dist/cli.mjs rules --json
```

패키지는 `harnessvet` 실행 파일과 ESM 공개 API(`scan`, `RULES`, `generateLockfile`, `verifyLockfile`, `compareResults`, `compareDirectories`, `formatComparison`)를 제공합니다. 로컬 패키지를 연결하거나 설치한 뒤에는 `npx --no-install harnessvet scan .`으로 실행할 수 있습니다. 공개 npm 배포는 전제하지 않습니다.

## 검토 워크플로

`node dist/cli.mjs lock .`으로 기준 목록을 생성하고 신뢰하는 변경만 검토해 커밋한 뒤, PR 검사에서 `node dist/cli.mjs verify .`와 `node dist/cli.mjs scan . --require-lock`을 실행합니다. 잠금 파일은 서명이 아니라 인벤토리이므로 기준을 독립적으로 검토해야 합니다. 환경 변수 값은 저장하지 않습니다. 구문이 깨진 하네스 파일은 잠글 수 없지만, 스캔은 원문 텍스트 규칙으로 계속 진행됩니다. 종료 코드 0은 통과, 1은 기준 이상 경보·잠금 불일치·불완전 스캔을 뜻합니다. 부분 검사 결과를 의도적으로 허용할 때만 `scan`에 `--allow-incomplete`를 쓰세요(경보 기준 실패는 억제하지 않음). 종료 코드 2는 잘못된 인자나 접근할 수 없는 입력을 뜻합니다.

## 보고서와 CI

Pretty, JSON, SARIF 2.1.0, Markdown 출력을 지원합니다. `--out`은 스캔 대상 트리 밖의 새 파일 경로여야 합니다. 경보로 실패하지 않고 보고서만 얻으려면 `--fail-on none`을 사용하세요.

`init --with-ci`는 `.harnessvet.json`과 `.github/workflows/harnessvet.yml`을 생성하며, 미확보 npm 패키지 이름(`npx`) 대신 공식 저장소 액션의 불변 커밋 `xnwlk12-collab/harnessvet@2253cd91f46d5cd07aaa590b57ebadbc35b77f57`(`2253cd9`)에 고정하고 `persist-credentials: false`, `no-config: 'true'`, `fail-on: high`, `upload-sarif: 'false'`로 설정합니다. 이 고정 커밋은 현재 **v0.2.0** 검사기를 실행하며, 별도로 공개된 새 커밋으로 갱신되기 전까지는 v0.2.1의 새 검사 기능을 포함하지 않습니다. 검토하지 않은 검사기 바이너리나 워크플로 변경은 거부하세요.

로컬 복합 액션 예시(체크아웃 이후):

```yaml
- uses: ./
  with:
    path: .
    format: sarif
    fail-on: high
    upload-sarif: 'false'
```

SARIF 업로드는 선택 사항이며 적절한 GitHub 권한이 필요합니다. 이 프로젝트는 공식 `main` 브랜치 푸시 또는 해당 브랜치 수동 실행에서만 [GitHub Code Scanning](https://github.com/xnwlk12-collab/harnessvet/security/code-scanning)에 SARIF를 올립니다. PR에서는 읽기 전용 CI만 실행하고 업로드하지 않습니다. 신뢰하지 않는 PR을 검토할 때는 별도로 신뢰하는 커밋 고정 액션을 사용하세요. 로컬 게이트는 호스팅 GitHub Actions를 대신 검증하지 않으며, 구문 휴리스틱은 모든 위협을 잡지 못하므로 이 도구는 샌드박스나 임의 코드 인증 수단이 아닙니다.

## 규칙 목록

| ID | 심각도 | 검사 항목 |
|---|---|---|
| HV001 | critical | 유니코드 태그 문자 |
| HV002 | critical | 양방향 텍스트 제어 문자 |
| HV003 | high | 고밀도 비가시 문자 |
| HV004 | high | HTML 주석 내 숨은 지시 |
| HV005 | medium | 원격 지시 실행 |
| HV006 | critical | 무제한 파일시스템 접근 |
| HV007 | high | 승인 비활성화 |
| HV008 | critical | 도구 권한 우회 |
| HV009 | high | 과도한 도구 권한 부여 |
| HV010 | medium | 샌드박스 네트워크 허용 |
| HV011 | high | 버전 미고정 MCP 패키지 |
| HV012 | critical | 평문(비암호화) MCP 서비스 |
| HV013 | high (공인 IP) / low (인증 정보 누락) | 공인 IP 또는 MCP 인증 누락 |
| HV014 | high | 인라인 MCP 셸 실행 |
| HV015 | medium | 민감한 MCP 경로 |
| HV016 | medium | 런타임 주입 환경 변수 |
| HV017 | critical | 동적 내용을 평가하는 훅 |
| HV018 | high | 민감 접근과 네트워크 전송 결합 |
| HV019 | high | 파괴적 훅 동작 |
| HV020 | medium | 공유 임시 경로 훅 |
| HV021 | critical | 내장 비밀값 의심 |
| HV022 | high | 무시되지 않은 로컬 정책 파일 |
| HV023 | medium | 신뢰 경계 우회 지시 |
| HV024 | low | 하네스 잠금 누락 또는 변경 |

## 검사 범위와 신뢰 경계

검사는 의도적으로 정적·구문 기반이며 정규식과 어휘 분석만으로는 모든 간접 명령이나 악성 지시를 잡을 수 없습니다. 훅과 MCP 설정의 직접 로컬 스크립트 참조와 이름 있는 패키지 스크립트(및 `pre`/`post` 스크립트)는 깊이와 순환 제한 안에서 추적하지만, 임의의 import나 런타임 변수 확장은 추적하지 않습니다. 잠금 파일은 서명이나 신뢰 부여가 아니므로 해석된 정책과 기준 목록을 별도로 검토해야 합니다. 잠금 파일은 파일 해시, 적용 정책, 건너뛴 항목을 기록하며 이전 기준은 검토 후에만 다시 생성해야 합니다.

기본 스캔은 인식된 지침이나 설정을 읽지 못하면 실패합니다. 부분 검사를 명시적으로 허용할 때만 `--allow-incomplete`를 사용하세요. 구문이 손상된 설정 블록이 있어도 형제 블록의 유효한 경보는 숨기지 않습니다. 해소되지 않은 정적 스크립트 경로는 보고·기록되지만 그 자체만으로 실패하지는 않습니다. 대상 저장소가 제공하는 정책을 배제하고 점검하려면 `--no-config`를 사용하세요. 정책 변경 사항은 모든 스캔 형식에 표시되며 SARIF에는 도구 실행 알림이 포함됩니다. 바이너리 훅 본문은 검사하지 않고 해시만 기록합니다. 하네스 레이어 내부의 루트 내 디렉터리 별칭은 제한적으로만 추적하며, 별도 Claude worktree와 의존성 하위 트리는 범위 내 파일이 명시적으로 참조되지 않는 한 건너뜁니다. 비밀값 마스킹은 자격 증명 구문과 문맥을 인식하지만 애플리케이션 고유의 모든 비밀값을 가릴 수는 없습니다.

최신 버전의 Codex 프로젝트 레이어는 프로필 설정을 무시할 수 있고, Claude Code 2.1.257+는 프로젝트 범위 `bypassPermissions`를 적용하지 않습니다. 다만 버전 호환성과 이식성을 위해 기존 설정도 계속 경보합니다.

`init --with-ci`가 생성하는 워크플로는 대상 PR이 제공하는 번들이나 미게시 npm 패키지 이름 대신 공식 액션 커밋(`2253cd9`, v0.2.0 검사기)에 고정됩니다. 새 릴리스 커밋이 공개되고 명시적으로 갱신되기 전까지는 v0.2.0 검사기로 동작한다고 봐야 합니다.

HV013은 **공인 IP** 엔드포인트를 **high**로, DNS 호스트 엔드포인트의 **인증 정보 누락**을 **low**로 분류합니다. 인라인 자격 증명이 없는 것은 외부 OAuth 사용 때문일 수 있습니다.

지원되는 패키지 스크립트 스냅샷은 `package.json` 전체가 아니라 마스킹된 명령 텍스트만 저장합니다. `package.json`에서 마스킹된 인자만 바뀌고 실행 의존성이 그대로라면 잠금 비교에 해당 변경이 드러나지 않을 수 있습니다. 반면 인식된 하네스 설정 파일은 원본 해시로 추적합니다.

### 프로젝트 위치와 보고

소스와 릴리스 이력은 공식 [HarnessVet 저장소](https://github.com/xnwlk12-collab/harnessvet)에서 관리합니다. 일반 버그와 기능 제안은 [프로젝트 홈페이지](https://github.com/xnwlk12-collab/harnessvet#readme) 및 [GitHub 이슈](https://github.com/xnwlk12-collab/harnessvet/issues)를 이용하고, 비공개 취약점 제보는 [SECURITY.md](SECURITY.md)를 따르세요.

[공개 OSS 코퍼스 평가](https://github.com/xnwlk12-collab/harnessvet/blob/main/docs/OSS_CORPUS_EVAL.md)에는 읽기 전용 시험 방법, 확인된 오탐, 적용 한계가 기록되어 있습니다. 평가 대상 프로젝트의 도입을 주장하지 않습니다.

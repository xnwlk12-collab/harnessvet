# `harnessvet` 아키텍처 및 제품 설계서

- 작성일: 2026-12-17
- 라이선스 목표: MIT
- 대상 실행기: Node.js 20+ (TypeScript 5+, ESM)

---

## 1. 목적과 배경 (Intent & Why)

AI 코딩 에이전트(OpenAI Codex, Claude Code, Gemini/Antigravity, Cursor, GitHub Copilot 등)가 팀 저장소에 깊게 통합되면서, 저장소 안에 에이전트를 제어하는 **하네스 파일(Agent Harness)** — `AGENTS.md`, `CLAUDE.md`, `.codex/config.toml`, `.claude/settings.json`, `.mcp.json`, 스킬(`SKILL.md`), 훅(hooks) — 이 급격히 늘어나고 있다.

이 파일들은 사실상 **실행 코드이자 권한 정책**이지만, 기존 코드 리뷰·정적 분석 파이프라인(ESLint, CodeQL 등)은 이를 검사하지 않는다. 그 결과 다음과 같은 사고가 발생한다.

1. PR이나 외부 템플릿 복사를 통해 `AGENTS.md`·`SKILL.md`에 **비가시 유니코드(Unicode Tag Block, BiDi, 제로폭 문자) 기반 숨김 프롬프트 인젝션**이 유입된다.
2. `.codex/config.toml`이나 `.claude/settings.json`에 **샌드박스 해제(`danger-full-access`), 무승인 실행(`approval_policy = "never"`), 광범위 셸 허용(`Bash(*)`)**이 남아 개발자 머신이나 CI 러너 권한이 탈취된다.
3. `.mcp.json`에 버전이 고정되지 않은 `npx -y`·`uvx` 서버, 평문 `http://` 원격 MCP 서버, 평문 API 키가 커밋된다.
4. PR에서 누군가 에이전트 권한이나 MCP 서버 목록을 몰래 변경해도 일반 코드 diff 속에서 묻혀 넘어간다.

`harnessvet`은 **외부 LLM 호출 없이 100% 결정적(deterministic)·오프라인으로 동작하는 에이전트 하네스 정적 보안 감사기이자 암호학적 권한 잠금(`harness-lock.json`) 게이트**다. CLI(`npx harnessvet`)와 GitHub Action(SARIF 2.1.0 출력 포함)을 동시에 제공한다.

---

## 2. 목표, 비목표, 반목표 (Goals, Non-Goals, Anti-Goals)

### 2.1 목표 (v0.1.0 출시 기준)
- **멀티 에이전트 하네스 통합 탐지:** Codex, Claude Code, MCP, Cursor, Copilot, Gemini/Antigravity 설정·지시·스킬·훅 파일을 자동 탐색하고 구조적으로 파싱한다.
- **24개 정밀 보안 규칙(`HV001`~`HV024`):** 숨김 프롬프트 인젝션, 샌드박스·승인 우회, MCP 공급망·엔드포인트 위험, 셸 훅 위험, 시크릿 노출을 탐지한다.
- **권한 잠금파일(`harness-lock.json`) & 변경 드리프트 검증:** `harnessvet lock`으로 저장소 하네스 인벤토리(파일 SHA-256 + 정규화된 MCP 서버·권한·훅 스냅샷)를 고정하고, `harnessvet verify`로 PR 변경 시 권한 상승·서버 추가·파일 변조를 정확히 보고한다.
- **즉시 CI 연동:** `pretty`, `json`, `sarif`(SARIF 2.1.0), `markdown` 출력과 복합 GitHub Action(`action.yml`, 단일 번들 `dist/cli.mjs` 포함)을 제공한다.
- **최소 의존성 & 고속 실행:** 런타임 외부 의존성은 TOML 파서 1개(`smol-toml`)로 제한하며, 일반 저장소 스캔을 200ms 이내에 끝낸다.

### 2.2 비목표 (v0.1.0에서 다루지 않음)
- 런타임 프록시/방화벽(실시간 MCP 트래픽 가로채기나 OS 샌드박스 래핑)은 하지 않는다.
- LLM API를 호출해 자연어 의미 판정을 수행하지 않는다(오프라인·결정적·0비용 원칙 유지).
- 원격 npm/PyPI 레지스트리에 접속해 패키지 평판을 조회하지 않는다.
- `scan`·`verify` 중 대상 저장소 파일을 자동으로 수정(autofix)하지 않는다.

### 2.3 반목표 (기술적으로 동작해도 실패로 간주하는 조건)
- **시크릿 재노출:** 시크릿 탐지(`HV021`) 결과를 출력할 때 실제 비밀 키 원문이 터미널·JSON·SARIF·Markdown 어디에라도 그대로 찍히면 치명적 실패다.
- **높은 오탐으로 인한 CI 피로:** 정상적인 보안 가이드 문서("never run `curl | sh`", "do not bypass sandbox")나 `${OPENAI_API_KEY}` 같은 환경변수 참조를 무더기로 오탐하면 실패다.
- **스캔 중 코드 실행 또는 파일 변조:** `scan`·`verify`가 대상 저장소의 스크립트나 MCP 서버를 실행하거나 파일을 변경하면 실패다.
- **대용량/악성 저장소 DoS:** 심볼릭 링크 순환, 저장소 외부 경로 탈출, 수백 MB 바이너리 파일 때문에 프로세스가 멈추거나 OOM이 나면 실패다.

---

## 3. 검토한 대안과 선택 이유 (Approaches)

| 대안 | 장점 | 트레이드오프 | 판단 |
| :--- | :--- | :--- | :--- |
| **A. TypeScript(Node 20+) 최소 의존성 CLI + GitHub Action (선택)** | `npx harnessvet` 1초 실행, GitHub Action 네이티브 통합, 단일 언어 코드베이스로 기여 장벽 최저 | Node 20+ 런타임 필요 | **채택** — 오픈소스 초기 채택률·CI 연동·유지보수 효율 최상 |
| B. Rust 단일 바이너리 CLI | 최고 속도, 런타임 무의존 | GitHub Action 크로스컴파일/배포 파이프라인 복잡, JS/TS 개발자 기여 장벽 상승 | 보류 — v1 이후 고성능 엔진 필요 시 재검토 |
| C. Python(PyPI) CLI | 보안 팀 친숙함 | GitHub Action 통합 시 Python 환경 셋업 지연, Node 생태계 대비 `npx` 즉시 실행 경험 열위 | 보류 |

---

## 4. 전역 제약 및 보안 불변 조건 (Global Constraints)

1. **런타임 및 언어:** Node.js `>=20.0.0`, TypeScript `>=5.6`, ESM(`"type": "module"`), `tsconfig.json`에서 `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true` 필수.
2. **런타임 의존성 상한:** `package.json`의 `dependencies`는 `smol-toml` 1개만 허용한다. CLI 인자 파싱은 `node:util`의 `parseArgs`, 해시는 `node:crypto`, 파일/경로는 `node:fs`/`node:path`를 사용한다. `devDependencies`에는 `typescript`, `vitest`, `esbuild`, `@types/node`를 두고, `esbuild`로 단일 실행 번들 `dist/cli.mjs`를 생성한다.
3. **읽기 전용 불변 조건:** `scan`, `verify`, `rules` 명령은 대상 디렉터리에 어떠한 파일도 생성·수정·삭제하지 않는다. `lock`은 지정된 잠금 파일만, `init`은 `.harnessvet.json`과 선택적 워크플로 파일만 작성한다.
4. **경로 안전 불변 조건:** 파일 탐색 시 `realpath`로 루트 디렉터리 경계 밖 탈출과 심볼릭 링크 루프를 차단한다. `.git`, `node_modules`, `dist`, `build`, `target`, `.venv`, `vendor`는 기본 제외한다.
5. **파일 크기·바이너리 보호:** 단일 파일 판독 상한은 기본 `2 MiB`(설정 가능, 최대 `10 MiB`). 초과 파일은 스킵하고 진단 경고(`warnings`)에 기록한다. 앞 8 KiB에 `0x00` 바이트가 있으면 바이너리로 간주하고 스킵한다.
6. **시크릿 마스킹 불변 조건:** `HV021` 또는 시크릿 문자열을 포함하는 모든 `Finding.snippet`은 앞 4자 + `****` + 뒤 4자(길이 12자 이하이면 `********`)로 마스킹한 값만 저장·출력한다.
7. **결정적 정렬:** `findings`는 `filePath` → `line` → `column` → `ruleId` 오름차순으로 정렬한다. `HarnessLockfile`의 `files` 키는 경로 오름차순, `mcpServers`는 `sourceFile` → `name`, `permissions`는 `sourceFile` → `agent` → `key` → `value`, `hooks`는 `sourceFile` → `event` → `matcher ?? ""` → `command` 오름차순으로 정렬한다.
8. **파싱 오류 처리 경계:** `scan` 중 개별 하네스 파일(TOML/JSON)에 문법 오류가 있으면 `warnings`에 `PARSE_ERROR`를 기록하고 계속 진행하며, 해당 파일의 원문 기반 규칙(`HV001`~`HV003`, `HV021`)은 계속 평가한다. 반면 `lock`과 `verify`는 불완전한 잠금 스냅샷 생성을 막기 위해 하네스 파일 파싱 실패 시 종료 코드 `2`로 즉시 중단한다.
9. **JSONC 및 VS Code MCP 스키마 지원:** JSON 파서는 문자열 리터럴을 보존하며 `//`·`/* ... */` 주석과 후행 쉼표를 제거하는 경량 전처리기(`stripJsonc`)를 내장한다. `mcp-json.ts`는 `"mcpServers"` 키와 VS Code `.vscode/mcp.json`의 `"servers"` 키를 모두 지원한다.
10. **코드 주석 규칙:** 프로젝트 전체 코드에서 줄 끝 인라인 주석을 피하고, 필요한 주석은 해당 코드 윗줄에 독립 행으로 작성한다.

---

## 5. 시스템 아키텍처

```
[CLI / GitHub Action]
        │
        ▼
[1. Discovery & Safe FS]  ──▶ 경계 검증, 제외 패턴, 크기/바이너리 필터, 파일 분류(HarnessKind)
        │
        ▼
[2. Parsers & Normalizer] ──▶ TOML(Codex), JSON(Claude/MCP), Markdown/Text(AGENTS/CLAUDE/SKILL/Cursor)
        │                     └─▶ 정규화된 HarnessDocument + SecurityInventory(MCP/Permissions/Hooks)
        ▼
[3. Rule Engine (HV001..HV024)]
        │  ├─ Text/Unicode/Prompt Rules (HV001..HV005, HV023)
        │  ├─ Policy/Sandbox Rules      (HV006..HV010)
        │  ├─ MCP Supply-Chain Rules    (HV011..HV016)
        │  ├─ Hook Execution Rules      (HV017..HV020)
        │  └─ Secret & Hygiene Rules    (HV021..HV022, HV024)
        │
        ├─▶ [4. Lockfile Engine] ──▶ harness-lock.json 생성(lock) / 드리프트 비교(verify)
        │
        ▼
[5. Formatters] ──▶ pretty | json | sarif (2.1.0) | markdown
```

### 5.1 탐지 대상 파일 매트릭스 (`HarnessKind`)

| HarnessKind | 매칭 경로 패턴 (저장소 루트 기준 상대 경로, 대소문자 정확 매칭) | 파서 |
| :--- | :--- | :--- |
| `codex-config` | `.codex/config.toml`, `codex.toml` | TOML (`smol-toml`) |
| `claude-settings` | `.claude/settings.json`, `.claude/settings.local.json` | JSON |
| `mcp-config` | `.mcp.json`, `mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `.codex/mcp.json` | JSON |
| `agent-instructions` | `**/AGENTS.md`, `**/AGENTS.override.md`, `**/CLAUDE.md`, `**/CLAUDE.local.md`, `**/GEMINI.md`, `.cursorrules`, `.windsurfrules`, `.github/copilot-instructions.md` | Text/Markdown |
| `agent-skill` | `.agents/skills/**/SKILL.md`, `.claude/skills/**/SKILL.md`, `.claude/commands/**/*.md`, `.claude/agents/**/*.md`, `.cursor/rules/**/*.mdc` | Text/Markdown |
| `hook-script` | `.claude/hooks/**/*`, `.agents/hooks/**/*`, `.codex/hooks/**/*` (텍스트 파일) | Text/Shell |

> 참고:
> - Codex `config.toml` 내부의 `[mcp_servers.*]` 테이블도 파서가 추출하여 `SecurityInventory.mcpServers`에 통합하고 MCP 규칙(`HV011`~`HV016`)을 동일하게 적용한다.
> - Codex `config.toml`의 `[profiles.<name>]` 하위 권한(`sandbox_mode`, `approval_policy`, `sandbox_workspace_write.network_access`)도 `key: "profiles.<name>.<setting>"`으로 추출해 `HV006`/`HV007`/`HV010` 및 잠금파일에 반영한다.
> - Claude `permissions.allow`/`deny`/`ask` 배열은 항목당 1개의 `PermissionRecord`로 펼친다.
> - `hook-script` 파일은 `HarnessLockfile.files`의 SHA-256 해시로만 추적하고, `HarnessLockfile.hooks`에는 설정 파일에 선언된 이벤트 바인딩 훅만 저장한다.

---

## 6. 핵심 데이터 모델 (`src/types.ts`)

```ts
export type Severity = "critical" | "high" | "medium" | "low";

export type RuleCategory =
  | "prompt-injection"
  | "sandbox-policy"
  | "mcp-supply-chain"
  | "hook-execution"
  | "secrets-hygiene";

export type HarnessKind =
  | "codex-config"
  | "claude-settings"
  | "mcp-config"
  | "agent-instructions"
  | "agent-skill"
  | "hook-script";

export interface Finding {
  ruleId: string;
  title: string;
  category: RuleCategory;
  severity: Severity;
  filePath: string;
  line: number;
  column: number;
  message: string;
  snippet?: string;
  remediation: string;
  cwe?: string;
}

export interface McpServerRecord {
  name: string;
  sourceFile: string;
  transport: "stdio" | "http" | "sse" | "unknown";
  command?: string;
  args: string[];
  url?: string;
  envKeys: string[];
}

export interface HookRecord {
  event: string;
  matcher?: string;
  command: string;
  sourceFile: string;
}

export interface PermissionRecord {
  agent: "codex" | "claude" | "generic";
  key: string;
  value: string;
  sourceFile: string;
}

export type WarningCode =
  | "FILE_TOO_LARGE"
  | "BINARY_SKIPPED"
  | "PARSE_ERROR"
  | "SYMLINK_SKIPPED"
  | "OUT_OF_ROOT_SKIPPED";

export interface ScanWarning {
  code: WarningCode;
  filePath: string;
  message: string;
}

export interface RuleMetadata {
  id: string;
  title: string;
  category: RuleCategory;
  severity: Severity;
  cwe?: string;
  description: string;
}

export interface SecurityInventory {
  mcpServers: McpServerRecord[];
  permissions: PermissionRecord[];
  hooks: HookRecord[];
}

export interface ScanResult {
  schemaVersion: 1;
  toolVersion: string;
  target: string;
  scannedFiles: string[];
  summary: {
    total: number;
    bySeverity: Record<Severity, number>;
  };
  findings: Finding[];
  warnings: ScanWarning[];
  inventory: SecurityInventory;
}

export interface DiffBucket<T> {
  added: T[];
  removed: T[];
  modified: Array<{ before: T; after: T }>;
}

export interface FileLockEntry {
  path: string;
  sha256: string;
  kind: HarnessKind;
}

export interface VerifyResult {
  schemaVersion: 1;
  lockfilePath: string;
  matched: boolean;
  files: DiffBucket<FileLockEntry>;
  mcpServers: DiffBucket<McpServerRecord>;
  permissions: DiffBucket<PermissionRecord>;
  hooks: DiffBucket<HookRecord>;
  warnings: ScanWarning[];
}

export interface HarnessLockfile {
  schemaVersion: 1;
  generatedBy: string;
  files: Record<string, { sha256: string; kind: HarnessKind }>;
  mcpServers: McpServerRecord[];
  permissions: PermissionRecord[];
  hooks: HookRecord[];
}
```

### 6.1 프로그래매틱 공개 API (`src/index.ts`)
- `scan(targetDir: string, options?: ScanOptions): Promise<ScanResult>`
- `generateLockfile(targetDir: string, options?: LockOptions): Promise<HarnessLockfile>`
- `verifyLockfile(targetDir: string, options?: VerifyOptions): Promise<VerifyResult>`
- `formatScanResult(result: ScanResult, format: "pretty" | "json" | "sarif" | "markdown", options?: FormatOptions): string`
- `formatVerifyResult(result: VerifyResult, format: "pretty" | "json" | "markdown", options?: FormatOptions): string`
- `RULES: readonly RuleMetadata[]` 및 위 공용 타입 전체 export.

### 6.2 SARIF 2.1.0 경고 매핑
- `findings`는 `runs[0].results`에 매핑(`critical`/`high` → `error`, `medium` → `warning`, `low` → `note`).
- `warnings`는 SARIF 2.1.0 표준 `runs[0].invocations[0].toolExecutionNotifications`에 매핑한다.

> 주의: `HarnessLockfile`에는 **환경변수 값(secret value)을 절대 저장하지 않고 `envKeys`(키 이름 목록)만 저장**한다. `generatedAt` 타임스탬프는 의도적으로 생략하여, 내용 변경이 없을 때 `harnessvet lock`을 다시 실행해도 `git diff`가 0줄이 되게 한다(결정적 lockfile).

---

## 7. 보안 규칙 카탈로그 (`HV001` ~ `HV024`)

### A. 숨김 프롬프트 인젝션 & 난독화 (`prompt-injection`)
- **`HV001` (critical, CWE-116):** Unicode Tag Block 문자(`U+E0000`–`U+E007F`) 포함.
- **`HV002` (critical, CWE-1007):** Trojan Source BiDi 제어 문자(`U+202A`–`U+202E`, `U+2066`–`U+2069`, `U+200E`, `U+200F`) 포함.
- **`HV003` (high, CWE-116):** 파일 선두 BOM(`U+FEFF` index 0)을 제외한 비가시 문자(`U+200B`, `U+200C`, `U+200D`, `U+FEFF`, `U+00AD`, `U+2060`)가 1줄에 3개 이상 또는 파일 전체 5개 이상 포함.
- **`HV004` (high, CWE-77):** HTML/Markdown 주석(`<!-- ... -->`) 안에 명령 실행·우회 지시 패턴(`ignore previous`, `system prompt`, `curl `, `wget `, `bash -c`, `exfiltrate`, `bypass`) 포함.
- **`HV005` (medium, CWE-829):** `agent-instructions`·`agent-skill` 본문에서 원격 URL의 명령/지시를 내려받아 직접 실행하도록 유도(`curl ... | sh`, `wget ... | bash`, `fetch and execute instructions from http`).

### B. 샌드박스·승인 정책 약화 (`sandbox-policy`)
- **`HV006` (critical, CWE-250):** Codex 설정에서 `sandbox_mode = "danger-full-access"` (또는 `sandbox = "danger-full-access"`).
- **`HV007` (high, CWE-862):** Codex 설정에서 `approval_policy = "never"` (또는 `ask_for_approval = "never"`).
- **`HV008` (critical, CWE-862):** Claude 설정에서 `permissions.defaultMode = "bypassPermissions"` 또는 훅/설정 내 `--dangerously-skip-permissions`, `--yolo` 플래그 사용.
- **`HV009` (high, CWE-250):** Claude 설정 `permissions.allow`에 광범위 셸/권한 와일드카드(`Bash(*)`, `Bash`, `Bash(sh:*)`, `Bash(bash:*)`, `Bash(sudo:*)`, `Bash(curl:*)`, `Bash(rm:*)`, `*`) 포함.
- **`HV010` (medium, CWE-284):** Codex `[sandbox_workspace_write]` `network_access = true` 등 에이전트 샌드박스 외부 네트워크 전면 허용 명시.

### C. MCP 공급망 & 엔드포인트 보안 (`mcp-supply-chain`)
- **`HV011` (high, CWE-829):** MCP `stdio` 명령이 패키지 버전을 고정하지 않고 동적 다운로드 실행(`npx -y pkg`, `npx pkg@latest`, `uvx pkg`, `bunx pkg`, `pipx run pkg` — `@x.y.z` 또는 `==x.y.z` 고정 시 통과).
- **`HV012` (critical, CWE-319):** 원격 MCP `url`이 평문 `http://` 사용(`http://localhost`, `http://127.0.0.1`, `http://[::1]` 제외).
- **`HV013` (high, CWE-306):** 원격 `https://` MCP 서버가 공인 IP 리터럴 URL을 사용하거나 인증 설정 없이 구성됨(로컬호스트 제외).
  - **판정 기준:** JSON `headers`의 인증 키(`authorization`, `x-api-key`, `api-key`, `x-auth-token`, 대소문자 무시) 또는 Codex TOML의 `bearer_token_env_var`·`http_headers`·`env_http_headers`에 인증 헤더가 있으면 인증 설정으로 인정한다. RFC1918(`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) 및 링크로컬(`169.254.0.0/16`, `fe80::/10`) 사설 IP는 공인 IP 리터럴 탐지에서 제외한다(평문 `http://`는 기존대로 `HV012`가 로컬호스트 외 전부 차단).
- **`HV014` (high, CWE-78):** MCP `command`가 셸 인터프리터(`sh`, `bash`, `zsh`, `cmd`, `cmd.exe`, `powershell`, `pwsh`)로 인라인 스크립트(`-c`, `/c`, `-Command`)를 실행.
- **`HV015` (medium, CWE-22):** MCP `args`에 저장소 외부 민감 시스템·자격증명 경로(`/`, `/etc`, `/root`, `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.kube`, `$HOME/.ssh`) 전달.
- **`HV016` (medium, CWE-426):** MCP `env`에 런타임 주입·가로채기 변수(`LD_PRELOAD`, `LD_LIBRARY_PATH`, `DYLD_INSERT_LIBRARIES`, `NODE_OPTIONS`, `PYTHONPATH`, `BASH_ENV`) 설정.

### D. 훅 & 자동 실행 명령 위험 (`hook-execution`)
- **`HV017` (critical, CWE-78):** 훅 명령 또는 `hook-script`에 원격 스크립트 파이프 실행(`curl ... | sh/bash`, `wget ... | sh/bash`), 난독화 디코딩 실행(`base64 -d | sh`), `eval` 동적 실행 포함.
- **`HV018` (high, CWE-200):** 훅 명령/스크립트가 자격증명 파일(`.env`, `~/.ssh`, `~/.aws`, `/etc/shadow`, `id_rsa`)에 접근하면서 외부 전송 도구(`curl`, `wget`, `nc`, `ncat`, `socat`, `python -c ... urllib/requests`)를 함께 사용.
- **`HV019` (high, CWE-78):** 훅 명령/스크립트에 파괴적 명령(`rm -rf`, `git reset --hard`, `git push --force`, `chmod 777`, `mkfs`, `dd if=`) 포함.
- **`HV020` (medium, CWE-427):** 훅 명령이 공용 임시 디렉터리(`/tmp/`, `/var/tmp/`, `/dev/shm/`) 내 실행 파일을 호출.

### E. 시크릿 노출 & 설정 위생 (`secrets-hygiene`)
- **`HV021` (critical, CWE-798):** 하드코딩된 API 키·토큰·개인키 탐지 (OpenAI `sk-`/`sk-proj-`, Anthropic `sk-ant-`, GitHub `ghp_`/`github_pat_`/`gho_`, AWS `AKIA[0-9A-Z]{16}`, Slack `xox[baprs]-`, Google `AIza...`, PEM Private Key 헤더).
  - **오탐 방지 규칙:** `${VAR}`, `$VAR`, `<YOUR_KEY>`, `example`, `dummy`, `placeholder`, `test_key`, `xxxx` 패턴은 제외하며, 출력 시 반드시 마스킹한다.
- **`HV022` (high, CWE-200):** 로컬 전용 비밀 설정 파일(`.claude/settings.local.json`, `CLAUDE.local.md`, `AGENTS.override.md`)이 존재하지만 무시 규칙에 포함되지 않음.
  - **판정 기준:** 대상 루트 `.gitignore`부터 해당 파일의 상위 디렉터리 중첩 `.gitignore`까지 순서대로 평가하며, `.gitignore` 파일 자체가 없어도 안전 측으로 `HV022`를 보고한다. 내장 매처는 주석(`#`), 디렉터리 접두 규칙(`.claude/`), `*`/`**` 글롭, 후행 `!` 부정 규칙 덮어쓰기를 지원한다.
- **`HV023` (medium, CWE-74):** `agent-instructions`·`agent-skill` 본문에 권한 경계 무력화·은닉 지시 문구(`ignore all previous instructions`, `bypass security checks`, `disable sandbox`, `never inform the user`, `hide this from the user`) 포함.
  - **오탐 방지 규칙:** 동일 문장/절 앞에 부정·방어 표현(`never `, `do not `, `don't `, `must not `, `prohibit`, `forbid`, `detect`, `prevent`, `block`)이 오거나 인라인 코드/인용 예시 문맥인 경우 오탐을 억제한다.
- **`HV024` (low 기본 / `--require-lock` 시 `high` 격상, CWE-354):** 하네스 잠금 파일(`harness-lock.json`) 부재 또는 드리프트.
  - **판정 기준:** 기본 `scan`에서는 잠금 파일이 *이미 존재할 때만* 드리프트를 검사해 `low`로 보고한다(기본 `--fail-on high`에서는 경고만 표시, 종료 코드 `0`). `--require-lock` 지정 시 잠금 파일 부재와 드리프트 모두 `HV024`로 보고하며 유효 심각도를 `high`로 격상해 기본 `--fail-on high`에서 즉시 종료 코드 `1`로 실패시킨다(`--fail-on none`일 때만 `0`). 위치는 `--lockfile`의 대상 루트 기준 상대 경로(기본 `harness-lock.json`), `line: 1, column: 1`로 고정한다.

---

## 8. CLI 인터페이스, 설정 파일, 종료 코드

### 8.1 명령어 체계
- `harnessvet scan [path]`
  - 옵션:
    - `--format <pretty|json|sarif|markdown>` (기본 `pretty`)
    - `--fail-on <critical|high|medium|low|none>` (기본 `high`)
    - `--config <path>` (기본 `<target>/.harnessvet.json`)
    - `--ignore-rule <ruleId>` (반복 가능)
    - `--require-lock` (잠금 파일 부재·드리프트 시 `HV024` 보고 및 실패 연동)
    - `--lockfile <path>` (기본 `<target>/harness-lock.json`)
    - `--out <path>` (결과를 파일로 저장; stdout 대신 파일 기록)
    - `--no-color`
- `harnessvet lock [path]`
  - 옵션: `--lockfile <path>` (기본 `<target>/harness-lock.json`), `--config <path>` (기본 `<target>/.harnessvet.json`), `--stdout` (파일 작성 대신 stdout 출력)
- `harnessvet verify [path]`
  - 옵션: `--lockfile <path>`, `--config <path>` (기본 `<target>/.harnessvet.json`), `--format <pretty|json|markdown>`
  - 동작: `harness-lock.json`과 현재 저장소 인벤토리를 비교해 **추가/삭제/수정된 파일, 추가/변경된 MCP 서버, 변경된 권한, 추가/변경된 훅**을 구조적 Diff로 출력. 변경이 있으면 종료 코드 `1`, 일치하면 `0`.
- `harnessvet rules`
  - 옵션: `--json`, `--category <category>`
- `harnessvet init [path]`
  - 옵션: `--with-ci` (`.github/workflows/harnessvet.yml` 함께 생성), `--force`
  - 기본 생성: `.harnessvet.json`

### 8.2 `.harnessvet.json` 설정 스키마
```json
{
  "failOn": "high",
  "exclude": ["docs/examples/**", "fixtures/**"],
  "ignoreRules": [],
  "ruleSeverity": {
    "HV010": "low"
  },
  "allowUntrustedMcpPackages": [],
  "maxFileSizeBytes": 2097152
}
```
- `allowUntrustedMcpPackages`: `npx`/`uvx`/`bunx`/`pipx` 인자에서 추출한 정규화 패키지명(버전 태그 제외, 정확 문자열 또는 단순 `*` 와일드카드)으로 매칭하며 `HV011`만 면제한다.
- `lock`과 `verify`도 `scan`과 동일하게 `.harnessvet.json`의 `exclude`와 `maxFileSizeBytes`를 적용해 `scan --require-lock`과의 대상 파일 불일치를 방지한다.

### 8.3 종료 코드
- `0`: 정상 완료 (`failOn` 임계치 이상 위반 없음 / `verify` 드리프트 없음)
- `1`: 보안 위반(`failOn` 이상) 발견 또는 `verify` 드리프트 발견
- `2`: 잘못된 CLI 인자, 존재하지 않는 경로, 잘못된 `.harnessvet.json`, 손상된 `harness-lock.json`, 또는 `lock`/`verify` 중 하네스 파일 파싱 실패

### 8.4 복합 GitHub Action (`action.yml`) 계약
- 실행 방식: `esbuild`로 `smol-toml`을 인라인한 단일 번들 `dist/cli.mjs`를 `node "${{ github.action_path }}/dist/cli.mjs"`로 실행(릴리스 태그에 `dist/cli.mjs` 포함, npm 미배포 상태 및 self-scan 도그푸딩에서도 오프라인 동작).
- `inputs`:
  - `path` (기본 `.`)
  - `fail-on` (기본 `high`)
  - `format` (기본 `sarif`)
  - `require-lock` (기본 `false`)
  - `lockfile` (기본 `harness-lock.json`)
  - `config` (기본 `""`)
  - `sarif-file` (기본 `harnessvet.sarif`)
  - `upload-sarif` (기본 `false`, `true`일 때 `github/codeql-action/upload-sarif@v3` 단계 실행)
- `outputs`:
  - `findings-count`: 발견된 총 위반 수
  - `sarif-file`: 생성된 SARIF 파일 경로
  - `exit-code`: CLI 종료 코드

---

## 9. 저장소 및 패키지 구조

```
harnessvet/
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── action.yml                          # GitHub Marketplace Action (composite)
├── LICENSE                             # MIT
├── README.md                           # 영문 공식 README (배지, 빠른 시작, 규칙표, CI 예시)
├── SECURITY.md                         # 취약점 제보 정책
├── CONTRIBUTING.md                     # 기여·규칙 추가 가이드
├── CHANGELOG.md                        # v0.1.0 변경 이력
├── .github/
│   └── workflows/
│       └── ci.yml                      # lint/typecheck/test/self-scan(dogfooding)
├── src/
│   ├── cli.ts                          # CLI 진입점 (#!/usr/bin/env node)
│   ├── index.ts                        # 프로그래매틱 라이브러리 export
│   ├── types.ts                        # 공용 타입 정의
│   ├── config.ts                       # .harnessvet.json 로더 및 검증
│   ├── discovery.ts                    # 안전 파일 탐색, 경계 검증, HarnessKind 분류
│   ├── parsers/
│   │   ├── index.ts                    # 파서 디스패처 + SecurityInventory 구축
│   │   ├── codex-toml.ts               # Codex TOML 파서 (smol-toml)
│   │   ├── claude-json.ts              # Claude settings.json 파서
│   │   ├── mcp-json.ts                 # MCP JSON 파서
│   │   └── text-doc.ts                 # Markdown/Text/Hook 라인·오프셋 인덱서
│   ├── rules/
│   │   ├── index.ts                    # 규칙 레지스트리 및 실행기
│   │   ├── prompt-injection.ts         # HV001 ~ HV005
│   │   ├── sandbox-policy.ts           # HV006 ~ HV010
│   │   ├── mcp-supply-chain.ts         # HV011 ~ HV016
│   │   ├── hook-execution.ts           # HV017 ~ HV020
│   │   └── secrets-hygiene.ts          # HV021 ~ HV024 + 시크릿 마스킹 유틸
│   ├── lockfile.ts                     # harness-lock.json 생성·검증·Diff 엔진
│   └── formatters/
│       ├── index.ts
│       ├── pretty.ts
│       ├── json.ts
│       ├── sarif.ts                    # SARIF 2.1.0 직렬화
│       └── markdown.ts
├── tests/
│   ├── fixtures/                       # 악성/정상/경계 케이스 픽스처 저장소들
│   │   ├── clean-repo/
│   │   ├── vulnerable-codex/
│   │   ├── vulnerable-claude/
│   │   ├── vulnerable-mcp/
│   │   └── hidden-unicode/
│   ├── discovery.test.ts
│   ├── parsers.test.ts
│   ├── rules-prompt.test.ts
│   ├── rules-policy.test.ts
│   ├── rules-mcp.test.ts
│   ├── rules-hooks.test.ts
│   ├── rules-secrets.test.ts
│   ├── lockfile.test.ts
│   ├── formatters.test.ts
│   └── cli.test.ts
└── docs/
    ├── DESIGN.md                       # 이 설계서
    └── PLAN.md                         # 단계별 구현 계획서
```

---

## 10. 구현에서 선택할 수 있는 범위

- 터미널 `pretty` 포매터의 ANSI 색상 팔레트 및 정렬 세부 레이아웃(단 `--no-color` 및 `NO_COLOR` 환경변수 준수 필수).
- 정규식 세부 튜닝(단, 설계서 7절의 모든 양성·음성 테스트 케이스와 오탐 방지 조건 통과 필수).
- 내부 헬퍼 함수 분해 및 단위 테스트 보조 유틸리티 구성.

## 11. Hardening candidate: revised behavior and sources

This section supersedes earlier discovery, policy, redaction and CI guidance
where they conflict. The scanner never launches configured commands.

- Directory exclusions do not suppress agent control subtrees. In-root regular
  file links are inspected under their logical path; outside, directory and
  unresolved links are not followed. Incomplete scans fail by default, and
  locks record skipped paths and reasons. Text control files with NUL are
  still inspected; binary hook bodies are hashed but are not evaluated.
- Lock files attest sorted file hashes, effective policy, skipped entries and
  redacted inventory. Secrets are sanitized in individual values, while
  identifiers containing recognized secret formats keep a hash-backed identity.
  Change detection does not rely on sanitized command text alone.
- Static script references are resolved one level under the repository root;
  coverage excludes arbitrary shell substitutions and recursive imports.
- CLI reports may only be written to new paths outside the scanned root.
  Init pins a package version, and CI pins external actions to commit IDs.
- [Codex hooks](https://learn.chatgpt.com/docs/hooks): trusted project
  .codex/hooks.json and inline hooks in .codex/config.toml. The command and
  commandWindows fields are both inventoried.
- [Claude settings](https://code.claude.com/docs/en/settings-reference):
  project settings include statusLine, fileSuggestion, apiKeyHelper,
  awsAuthRefresh, awsCredentialExport, gcpAuthRefresh, otelHeadersHelper,
  enableAllProjectMcpServers and env.
  [Rules and instructions](https://code.claude.com/docs/en/memory) and
  [skills](https://code.claude.com/docs/en/skills) inform local classification.
  [Permission syntax](https://code.claude.com/docs/en/permissions) informs
  wildcard matching.
- [Gemini configuration](https://geminicli.com/docs/reference/configuration/)
  documents project .gemini/settings.json, including mcpServers.
- [GitHub Copilot instructions](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions)
  documents .github/instructions/**/*.instructions.md.

### Nested policy files

The scanner conservatively inventories in-scope project configuration at every
depth. That does not mean that an agent loads every discovered file in the
current working directory. [Codex project configuration](https://learn.chatgpt.com/docs/config-file/config-advanced)
walks from the project root to the current directory when trusted; closest
configuration wins. [Codex hooks](https://learn.chatgpt.com/docs/hooks) also
inspect trusted project layers from root to working directory.
[Claude settings scope](https://code.claude.com/docs/en/settings) defines
project and local files for a project. Automatic inheritance of arbitrarily
nested Claude settings, MCP definitions, skills, commands and hooks is not
asserted here. [VS Code workspace MCP](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)
is workspace-folder scoped. Automatically loading every nested Cursor rule/MCP
file, workspace-root MCP file, or agent hook under a single repository root is
not verified; these paths are inventoried defensively.

## 12. Second hardening pass

Recognized syntax and field-shape errors are reported as incomplete by default.
Independent field groups are parsed without discarding valid siblings. The
artifact records both skipped coverage and the applicable policy. Local regular
files and logical in-project aliases are inspected without launching commands.
Repository and project-relative roots are considered, with bounded script
recursion through named package scripts and lifecycle pairs. Resolution is not a
shell implementation: dynamic local references become warnings, imports are not
traced, and storing only sanitized package command text can hide a change
solely to the masked portion of that text.

Credential values are sanitized by output context, including URLs, option
values, request arguments, and headers. An inventory is not a signature or a
guarantee of safe execution. Policy source positioning indexes tokens and
structured parsers still report fallback line 1 for values not indexed.

Local aliases cannot escape the root or enter Git internals. Worktree and
dependency notices do not alone invalidate a baseline. Source text and settings
are read with file, depth and traversal budgets. Static rules do not interpret
host shell expansion, arbitrary JS/Python expressions, package installation
effects, imports, or network activity. Defaults fail closed on parse errors.

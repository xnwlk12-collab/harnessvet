export type Severity = "critical" | "high" | "medium" | "low";

export type RuleCategory =
  | "prompt-injection"
  | "sandbox-policy"
  | "mcp-supply-chain"
  | "hook-execution"
  | "secrets-hygiene";

export type HarnessKind =
  | "codex-config"
  | "codex-hooks"
  | "gemini-config"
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
  | "OUT_OF_ROOT_SKIPPED"
  | "UNSUPPORTED_FILE"
  | "DIRECTORY_SKIPPED"
  | "POLICY_RELAXED"
  | "SCRIPT_UNRESOLVED";

export interface SkippedEntry { path:string; code:WarningCode; target?:string; sha256?:string }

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
  complete:boolean;
  policy:PolicyReport;
  skipped:SkippedEntry[];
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
  policyChanged:boolean;
  skipped:DiffBucket<SkippedEntry>;
  files: DiffBucket<FileLockEntry>;
  mcpServers: DiffBucket<McpServerRecord>;
  permissions: DiffBucket<PermissionRecord>;
  hooks: DiffBucket<HookRecord>;
  warnings: ScanWarning[];
}

export interface HarnessLockfile {
  schemaVersion: 1;
  generatedBy: string;
  policy:PolicyReport;
  skipped:SkippedEntry[];
  files: Record<string, { sha256: string; kind: HarnessKind }>;
  mcpServers: McpServerRecord[];
  permissions: PermissionRecord[];
  hooks: HookRecord[];
}

export type FailOn = Severity | 'none'
export interface HarnessvetConfig {
  failOn: FailOn
  exclude: string[]
  ignoreRules: string[]
  ruleSeverity: Record<string, Severity>
  allowUntrustedMcpPackages: string[]
  maxFileSizeBytes: number
}
export type PolicyReport=Partial<HarnessvetConfig>&{source:string}
export interface LockOptions { config?: string; lockfile?: string; noConfig?:boolean }
export interface VerifyOptions extends LockOptions {}
export interface ScanOptions extends LockOptions {
  ignoreRules?: string[]
  requireLock?: boolean
  failOn?: FailOn
}
export interface FormatOptions { noColor?: boolean }
export type ScanFormat = 'pretty' | 'json' | 'sarif' | 'markdown'
export type VerifyFormat = Exclude<ScanFormat,'sarif'>

import {compare} from '../discovery.js'
import type {Finding,RuleMetadata} from '../types.js'
import type {RuleContext} from './common.js'
import {PROMPT_INJECTION_RULES} from './prompt-injection.js'
import {SANDBOX_POLICY_RULES} from './sandbox-policy.js'
import {MCP_RULES} from './mcp-supply-chain.js'
import {HOOK_RULES} from './hook-execution.js'
import {HYGIENE_RULES,safeData} from './secrets-hygiene.js'

export type {RuleDefinition,RuleContext} from './common.js'
const definitions=[...PROMPT_INJECTION_RULES,...SANDBOX_POLICY_RULES,...MCP_RULES,...HOOK_RULES,...HYGIENE_RULES]
export const RULES:readonly RuleMetadata[]=Object.freeze(definitions.map(r=>Object.freeze(r.meta)))
export function runRules(ctx:RuleContext):Finding[]{
  const hits:Finding[]=[]
  for(const rule of definitions){
    const id=rule.meta.id
    const required=ctx.requireLock&&id==='HV024'
    if(!required&&ctx.config.ignoreRules.includes(id))continue
    for(const f of rule.evaluate(ctx)){
      f.severity=required?'high':ctx.config.ruleSeverity[id]??f.severity
      hits.push(f)
    }
  }
  return safeData(hits.sort((a,b)=>compare(a.filePath,b.filePath)||a.line-b.line||a.column-b.column||compare(a.ruleId,b.ruleId)))
}

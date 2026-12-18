import {test,expect} from 'vitest'
import {bundle} from './data.js'
import {DEFAULT_CONFIG} from '../src/config.js'
import {SANDBOX_POLICY_RULES} from '../src/rules/sandbox-policy.js'
function ids(text:string,path='.codex/config.toml'){
  const ctx={targetDir:'.',config:DEFAULT_CONFIG,bundle:bundle(path,text)}
  return SANDBOX_POLICY_RULES.flatMap(rule=>rule.evaluate(ctx).map(f=>f.ruleId))
}
test.each(['','[profiles.ci]\n'])('checks permissions in %s',prefix=>{
  expect(ids(prefix+'sandbox_mode="danger-full-access"\napproval_policy="never"\nsandbox_workspace_write.network_access=true')).toEqual(['HV006','HV007','HV010'])
})
test('aliases and safe settings',()=>{
  expect(ids('sandbox="danger-full-access"\nask_for_approval="never"')).toEqual(['HV006','HV007'])
  expect(ids('sandbox_mode="workspace-write"\napproval_policy="on-request"')).toEqual([])
})
test('Claude defaults, flags and wildcard grants',()=>{
  const path='.claude/settings.json'
  expect(ids('{"permissions":{"defaultMode":"bypassPermissions","allow":["Bash(*)"]}}',path)).toEqual(['HV008','HV009'])
  expect(ids('{"permissions":{"allow":["Bash(git status)"],"deny":["Bash(*)"]}}',path)).toEqual([])
  expect(ids('{"flags":["--yolo"]}',path)).toContain('HV008')
})

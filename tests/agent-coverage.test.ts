import {expect,test} from 'vitest'
import {classifyHarnessFile as kind} from '../src/discovery.js'
import {scan} from '../src/index.js'
import {put,temp} from './helpers.js'

const instructions=[
 '.clinerules','.clinerules/01-review.md','.cline/rules/review.md',
 '.windsurf/rules/review.md','app/.windsurf/rules/review.md','.windsurf/global_rules.md',
 '.devin/rules/review.md','.devin/global_rules.md'
]
const skills=[
 '.github/agents/review.agent.md','.github/agents/review.md','.github/skills/review/SKILL.md',
 '.opencode/agents/team/review.md','.opencode/commands/check.md','app/.opencode/skills/review/SKILL.md'
]
test.each(instructions)('에이전트 지침을 분류한다 %s',p=>expect(kind(p)).toBe('agent-instructions'))
test.each(skills)('에이전트 프로필과 스킬을 분류한다 %s',p=>expect(kind(p)).toBe('agent-skill'))
test.each([
 '.github/agents.json','.github/agents/demo.agent.md.bak','.github/skills/review/README.md',
 '.clinerules/hooks/check.sh','.cline/rules/readme.json','.opencode/agents/demo.ts',
 '.opencode/skills/demo/examples.md','.windsurf/ruleset/intro.md','.devin/README.md'
])('관련 없는 파일은 검사하지 않는다 %s',p=>expect(kind(p)).toBeNull())

test('새 경로의 지침이 실제 스캔 규칙에 전달된다',async()=>{
 const root=temp(),files=[...instructions.slice(1),...skills]
 for(const path of files)put(root,path,'eval STATIC_POLICY_MARKER')
 put(root,'.opencode/node_modules/demo/AGENTS.md','eval STATIC_POLICY_MARKER')
 const result=await scan(root)
 expect(result.complete).toBe(true)
 expect(result.findings.filter(f=>f.ruleId==='HV005').map(f=>f.filePath).sort()).toEqual(files.sort())
})

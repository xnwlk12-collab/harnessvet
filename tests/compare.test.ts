import {test,expect} from 'vitest'
import {put,temp} from './helpers.js'
import {compareDirectories,compareResults,formatComparison} from '../src/compare.js'
import {scan} from '../src/index.js'

const marker='eval STATIC_POLICY_MARKER'
test('줄 이동은 무시하고 같은 위치의 경보부터 대응시킨다',async()=>{
 const base=temp(),current=temp()
 put(base,'AGENTS.md','\n'+marker)
 put(current,'AGENTS.md','\n\n'+marker)
 expect((await compareDirectories(base,current)).newFindings).toEqual([])
 put(current,'AGENTS.md',marker+'\n'+marker)
 const r=await compareDirectories(base,current)
 expect(r.existingFindings).toBe(1)
 expect(r.newFindings).toEqual([{ruleId:'HV005',filePath:'AGENTS.md',line:1,column:1,severity:'medium'}])
 expect(r.failed).toBe(false)
 expect((await compareDirectories(base,current,'medium')).failed).toBe(true)
})

test('양쪽 정책을 무시하고 요약에 경로 및 입력 원문을 노출하지 않는다',async()=>{
 const base=temp(),current=temp()
 for(const root of [base,current])put(root,'.harnessvet.json','{')
 put(current,'untrusted-name/AGENTS.md','untrusted-body\u202e')
 const r=await compareDirectories(base,current)
 expect(r.failed).toBe(true)
 expect(r.complete).toBe(true)
 expect(JSON.parse(formatComparison(r,'json')).newFindings[0].filePath).toBe('untrusted-name/AGENTS.md')
 for(const format of ['markdown','pretty'] as const){
  const output=formatComparison(r,format)
  expect(output).toContain('HV002')
  expect(output).not.toContain('untrusted')
 }
 expect((await compareDirectories(base,current,'none')).failed).toBe(false)
})

test('한쪽만 불완전해도 경보 기준과 무관하게 실패한다',async()=>{
 const good=temp(),bad=temp()
 put(bad,'.mcp.json','{')
 for(const [base,current] of [[good,bad],[bad,good]] as const){
  expect(await compareDirectories(base,current,'none')).toMatchObject({failed:true,complete:false})
 }
})

test('중복 권한과 훅을 각각 세고 서버 교체를 삭제 및 추가로 나타낸다',async()=>{
 const a=await scan(temp()),b=await scan(temp())
 const p={sourceFile:'fixture',agent:'generic' as const,key:'read',value:'sample'}
 const h={sourceFile:'fixture',event:'event',command:'sample'}
 const m={sourceFile:'fixture',name:'fixture',transport:'stdio' as const,args:[],envKeys:[]}
 a.inventory={permissions:[p],hooks:[h,h],mcpServers:[m]}
 b.inventory={permissions:[p,p],hooks:[h],mcpServers:[{...m,command:'other'}]}
 const r=compareResults(a,b)
 expect(r.inventory).toEqual({permissions:{added:1,removed:0},hooks:{added:0,removed:1},mcpServers:{added:1,removed:1}})
 expect(formatComparison(r,'json')).not.toContain('sample')
})

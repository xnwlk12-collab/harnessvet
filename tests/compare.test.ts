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

test('상단에 같은 규칙의 다른 경보를 삽입하면 새 줄만 가리킨다',async()=>{
 const base=temp(),current=temp()
 put(base,'AGENTS.md',marker+'\n')
 put(current,'AGENTS.md','eval NEW_MARKER\r\n'+marker+'\r\n')
 const result=await compareDirectories(base,current,'medium')
 expect(result.newFindings.map(f=>f.line)).toEqual([1])
 expect(result.existingFindings).toBe(1)
 expect(result.failed).toBe(true)
})

test('같은 행 같은 규칙이라도 본문을 교체한 경보를 새로 검토한다',async()=>{
 const base=temp(),current=temp()
 put(base,'AGENTS.md',marker)
 put(current,'AGENTS.md','eval OTHER_MARKER')
 const result=await compareDirectories(base,current)
 expect(result.newFindings).toHaveLength(1)
 expect(result.existingFindings).toBe(0)
})

test('행 이동과 중복 삽입을 구분하고 원문이나 행 해시를 보고서에 싣지 않는다',async()=>{
 const base=temp(),current=temp()
 put(base,'AGENTS.md',marker+'\n'+marker)
 put(current,'AGENTS.md','eval TOP_MARKER\n'+marker+'\n'+marker)
 const result=await compareDirectories(base,current)
 expect(result.newFindings.map(f=>f.line)).toEqual([1])
 const text=JSON.stringify([result,await scan(current)])
 expect(text).not.toMatch(/TOP_MARKER|STATIC_POLICY_MARKER|[0-9a-f]{64}/i)
})

test('명시된 제외 경로만 양쪽에 동일하게 적용하고 저장소 정책은 무시한다',async()=>{
 const base=temp(),current=temp()
 for(const root of [base,current]){
  put(root,'examples/.mcp.json','{')
  put(root,'extra/AGENTS.md',marker)
  put(root,'.harnessvet.json',JSON.stringify({ignoreRules:['HV005']}))
 }
 put(current,'AGENTS.md',marker)
 const r=await compareDirectories(base,current,'medium',['examples','extra/**'])
 expect(r.base).toMatchObject({complete:true,files:0})
 expect(r.current).toMatchObject({complete:true,files:1})
 expect(r.newFindings.map(f=>f.ruleId)).toEqual(['HV005'])
 expect(r.failed).toBe(true)
})

test('공개 모듈에서 세 가지 비교 함수를 제공한다',async()=>{
 const api=await import('../src/index.js')
 expect(api).toMatchObject({compareDirectories,compareResults,formatComparison})
})

test('직접 전달한 스캔 결과는 파일을 다시 읽지 않고 상단 삽입을 구분한다',async()=>{
 const base=temp(),current=temp()
 put(base,'AGENTS.md',marker)
 put(current,'AGENTS.md','eval FIRST_MARKER\n'+marker)
 const a=await scan(base),b=await scan(current)
 put(current,'AGENTS.md',marker)
 expect(compareResults(a,b).newFindings.map(f=>f.line)).toEqual([1])
 expect(compareResults(JSON.parse(JSON.stringify(b)),b).newFindings).toEqual([])
})

test('빈 제외 항목과 잘못된 실패 기준은 영어로 거부한다',async()=>{
 for(const bad of [[''],['   ']]){
  await expect(compareDirectories(temp(),temp(),'none',bad)).rejects.toThrow(/exclusion/i)
  await expect(compareDirectories(temp(),temp(),'none',bad)).rejects.not.toThrow(/[가-힣]/)
 }
 await expect(compareDirectories(temp(),temp(),'bad' as never)).rejects.toThrow(/threshold/i)
 const empty=await scan(temp())
 expect(()=>compareResults(empty,empty,'bad' as never)).toThrow(/threshold/i)
})

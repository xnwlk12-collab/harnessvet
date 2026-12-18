import {test,expect,beforeAll} from 'vitest'
import {spawnSync} from 'node:child_process'
import {mkdirSync,symlinkSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {temp,put} from './helpers.js'
const cli=resolve('.hv/tmp/h7.mjs')
const run=(...args:string[])=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'})
beforeAll(()=>{
 mkdirSync('.hv/tmp',{recursive:true})
 expect(spawnSync('node_modules/.bin/esbuild',['src/cli.ts','--bundle','--platform=node','--format=esm','--outfile='+cli]).status).toBe(0)
})
test('existing non-lock output cannot be overwritten',()=>{
 const r=temp(),p=put(r,'application.json','{"name":"preserve"}')
 expect(run('lock',r,'--lockfile','application.json').status).toBe(2)
 expect(readFileSync(p,'utf8')).toBe('{"name":"preserve"}')
})
test('report output resolves link parents then checks boundary',()=>{
 const r=temp(),o=temp()
 const toOutside=join(o,'outside'),toInside=join(o,'inside')
 symlinkSync(o,toOutside);symlinkSync(r,toInside)
 expect(run('scan',r,'--out',join(toOutside,'report.txt')).status).toBe(0)
 expect(run('scan',r,'--out',join(toInside,'report.txt')).status).toBe(2)
})
test('trusted workflow pins the package and error cases are distinguished',()=>{
 const r=temp()
 expect(run('init',r,'--with-ci').status).toBe(0)
 expect(readFileSync(join(r,'.github/workflows/harnessvet.yml'),'utf8')).toContain('harnessvet@2253cd91f46d5cd07aaa590b57ebadbc35b77f57')
 put(r,'.harnessvet.json','{"unknownOption":true}')
 expect(run('scan',r).stderr).toContain('unknownOption')
 expect(run('scan',join(r,'not-here')).stderr).toMatch(/target/i)
})

test('변경 비교에서 기존 경보는 유지하고 신규 경보와 불완전 검사를 차단한다',()=>{
 const base=temp(),current=temp()
 for(const dir of [base,current])put(dir,'AGENTS.md','eval STATIC_POLICY_MARKER')
 expect(run('compare',current,'--base',base,'--fail-on','medium').status).toBe(0)
 put(current,'.codex/config.toml','approval_policy = "never"')
 const report=run('compare',current,'--base',base,'--format','json')
 expect(report.status).toBe(1)
 expect(JSON.parse(report.stdout)).toMatchObject({existingFindings:1,newFindings:[{ruleId:'HV007'}]})
 expect(run('compare',current,'--base',base,'--format','markdown').stdout).toContain('HV007')
 expect(run('compare',current).status).toBe(2)
 put(base,'.mcp.json','{')
 expect(run('compare',current,'--base',base,'--fail-on','none').status).toBe(1)
})

test('CI는 npm 이름 대신 공식 액션의 불변 커밋만 실행한다',()=>{
 const r=temp()
 expect(run('init',r,'--with-ci').status).toBe(0)
 const text=readFileSync(join(r,'.github/workflows/harnessvet.yml'),'utf8')
 expect(text).not.toMatch(/\bnpx\b|npm (?:exec|install)|uses: \.\//)
 expect(text).toMatch(/uses: xnwlk12-collab\/harnessvet@[a-f0-9]{40}\b/)
 expect(text).toContain('uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1')
 expect(text).toContain('uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce')
 expect(text).toContain('persist-credentials: false')
 expect(text).toContain("no-config: 'true'")
})
test('기준 폴더 경로 오류와 잘못된 실패 기준은 영어로 안내한다',()=>{
 const r=temp()
 const file=put(r,'file','')
 for(const path of [join(r,'missing'),file]){
  const res=run('compare',r,'--base',path)
  expect(res.status).toBe(2)
  expect(res.stderr).toMatch(/base directory/i)
  expect(res.stderr).not.toMatch(/[가-힣]/)
 }
 const targetFile=run('compare',file,'--base',r)
 expect(targetFile.status).toBe(2)
 expect(targetFile.stderr).toMatch(/target is not a directory/i)
 expect(targetFile.stderr).not.toMatch(/[가-힣]/)
 const badFail=run('compare',r,'--base',r,'--fail-on','bad')
 expect(badFail.status).toBe(2)
 expect(badFail.stderr).toMatch(/threshold/i)
 expect(badFail.stderr).not.toMatch(/[가-힣]/)
 for(const pattern of ['','   ']){
  const emptyEx=run('compare',r,'--base',r,'--exclude',pattern)
  expect(emptyEx.status).toBe(2)
  expect(emptyEx.stderr).toMatch(/exclusion/i)
  expect(emptyEx.stderr).not.toMatch(/[가-힣]/)
 }
 expect(run('--help').stdout).toContain('--exclude')
})
test('fail-on none도 불완전한 scan과 compare 검사를 통과시키지 않는다',()=>{
 const good=temp(),bad=temp()
 put(bad,'.mcp.json','{')
 expect(run('compare',bad,'--base',good,'--fail-on','none').status).toBe(1)
 expect(run('compare',good,'--base',bad,'--fail-on','none').status).toBe(1)
 expect(run('scan',bad,'--fail-on','none').status).toBe(1)
})
test('비교 대상 정책은 무시하고 명시한 표본만 양쪽에서 제외한다',()=>{
 const a=temp(),b=temp()
 put(a,'tests/fixtures/old/AGENTS.md','eval STATIC_POLICY_MARKER')
 put(b,'tests/fixtures/new/.codex/config.toml','approval_policy="never"')
 put(b,'.harnessvet.json',JSON.stringify({exclude:['**']}))
 const compare=()=>run('compare',b,'--base',a,'--exclude','tests/fixtures/**','--format','json')
 expect(compare().status).toBe(0)
 put(b,'.codex/config.toml','approval_policy="never"')
 const result=compare()
 expect(result.status).toBe(1)
 expect(JSON.parse(result.stdout)).toMatchObject({base:{files:0},current:{files:1},newFindings:[{ruleId:'HV007'}]})
})

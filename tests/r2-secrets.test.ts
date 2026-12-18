import {test,expect} from 'vitest'
import {put,temp} from './helpers.js'
import {scan,generateLockfile,verifyLockfile,formatScanResult,formatVerifyResult} from '../src/index.js'
test('closed output boundary across formats, inventory methods, and contextual secrets',async()=>{
 const r=temp()
 const secrets=['PgValuePrivate','RedisValuePrivate','WsValuePrivate','HdrValuePrivate','AuthValuePrivate','OptionValuePrivate','PasswordValuePrivate','BodyValuePrivate','FragmentValuePrivate','HeaderValuePrivate','MysqlValuePrivate']
 const [pg,redis,ws,hdr,auth,opt,pwd,body,fragment,header,mysql]=secrets
 const settings={mcpServers:{host:{url:'wss://account:'+ws+'@example.invalid/mcp#session='+fragment,command:'npm',args:['@fixture/pkg@1.2.3','--auth',auth,'--client-secret',opt,'--db-password='+pwd,'--opaque','unknownSyntheticValue','./main.js','$REF'],headers:{'X-My-Token':header}}},hooks:{Start:[{command:'curl -H "PRIVATE-TOKEN: '+hdr+'" -d \'{"password":"'+body+'"}\' postgresql://admin:'+pg+'@db.invalid/a redis://:'+redis+'@cache.invalid/a; mysql -p'+mysql}]}}
 put(r,'.claude/settings.json','{}')
 put(r,'harness-lock.json',JSON.stringify(await generateLockfile(r)))
 put(r,'.claude/settings.json',JSON.stringify(settings))
 const a=await scan(r),lock=await generateLockfile(r),v=await verifyLockfile(r)
 for(const format of ['pretty','json','sarif','markdown'] as const)for(const s of secrets)expect(formatScanResult(a,format)).not.toContain(s)
 for(const format of ['pretty','json','markdown'] as const)for(const s of secrets)expect(formatVerifyResult(v,format)).not.toContain(s)
 for(const s of [...secrets,'unknownSyntheticValue'])expect(JSON.stringify(lock)).not.toContain(s)
 expect(JSON.stringify(lock)).toContain('@fixture/pkg@1.2.3')
 expect(JSON.stringify(lock)).toContain('$REF')
 expect(v.matched).toBe(false)
})
test('recognizes GitLab and npm credentials but not hexadecimal digests',async()=>{
 const r=temp();put(r,'AGENTS.md','glpat-'+'Yz3'.repeat(9)+' npm_'+'Xk8'.repeat(12)+' '+ 'f'.repeat(64))
 const s=await scan(r);expect(s.findings.filter(x=>x.ruleId==='HV021')).toHaveLength(2)
 expect(JSON.stringify(s)).not.toContain('Yz3'.repeat(9))
})

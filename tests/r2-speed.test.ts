import {test,expect} from 'vitest'
import {performance} from 'node:perf_hooks'
import {put,temp} from './helpers.js'
import {scan} from '../src/index.js'
const sample=(s:string,n:number)=>s.repeat(Math.floor(n/s.length))
test('windowed source indexing and repeated transfer tokens stay within latency budget',async()=>{
 const r=temp(),n=256*1024
 put(r,'.mcp.json','{"opaque":'+sample('"\\ ',n))
 const start=performance.now()
 const report=await scan(r)
 expect(report.complete).toBe(false)
 expect(performance.now()-start).toBeLessThan(2200)
},45000)
test('parse safety keeps other records after long malformed text',async()=>{
 const r=temp()
 const many=Array.from({length:50000},(_,i)=>'Tool(reviewer-'+i+')')
 put(r,'.claude/settings.json',JSON.stringify({permissions:{allow:many}},null,1))
 const start=performance.now();const result=await scan(r)
 expect(result.inventory.permissions).toHaveLength(many.length)
 expect(performance.now()-start).toBeLessThan(2200)
},45000)

test('a long internal punctuation run does not trigger reverse scans',async()=>{
 const r=temp()
 put(r,'AGENTS.md','!'.repeat(32000)+' word')
 const start=performance.now()
 expect((await scan(r)).complete).toBe(true)
 expect(performance.now()-start).toBeLessThan(1000)
},15000)

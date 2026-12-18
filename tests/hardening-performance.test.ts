import {expect,test} from 'vitest'
import {stripJsonc} from '../src/parsers/text-doc.js'
import {performance} from 'node:perf_hooks'
test('JSONC long flat arrays are processed in bounded time',()=>{
 const source='{"arr":['+'0,'.repeat(500000)+'0],}'
 const start=performance.now(), result=JSON.parse(stripJsonc(source))
 expect(result.arr.length).toBe(500001)
 expect(performance.now()-start).toBeLessThan(2000)
},15000)
test('comma syntax is not relaxed except one legal trailing comma',()=>{
 for(const s of ['{,}','[,]', '[1,,]', '[,1]'])expect(()=>JSON.parse(stripJsonc(s))).toThrow()
 expect(JSON.parse(stripJsonc('[1, /* note */ ]'))).toEqual([1])
})

import {expect,test,vi} from 'vitest'
import {commands} from '../src/commands.js'
import {buildLineIndex} from '../src/parsers/text-doc.js'

test('ordinary tokens avoid JSON decoding while escape handling and positions remain intact',()=>{
 const spy=vi.spyOn(JSON,'parse')
 const fixture='"direct" "escaped\\u002dword" "invalid\\q"\n"quote\\\"" "x\tbad"\n"direct" ""'
 let entries:Map<string,number>,n:number
 try{
  entries=buildLineIndex(fixture).positions
  n=spy.mock.calls.length
 }finally{spy.mockRestore()}
 expect([...entries]).toEqual([['direct',1],['escaped-word',1],['quote"',2],['',3]])
 expect(n).toBe(4)
})
test('reuses fully immutable short tokens and skips long tokens',()=>{
 const s='printf "immutable sample"'
 const first=commands(s)
 expect(commands(s)).toBe(first)
 expect(Object.isFrozen(first)).toBe(true)
 expect(Object.isFrozen(first[0])).toBe(true)
 expect(Object.isFrozen(first[0]?.words)).toBe(true)
 expect(Object.isFrozen(first[0]?.words[0])).toBe(true)
 expect(()=>Object.assign(first[0]!.words[0]!,{value:'dirty'})).toThrow()
 expect(commands(s)[0]?.words[0]?.value).toBe('printf')
 const long=s+'x'.repeat(8193)
 expect(commands(long)).not.toBe(commands(long))
 const multibyte='界'.repeat(2731)
 expect(commands(multibyte)).not.toBe(commands(multibyte))
})
test('retains no more than 4096 distinct input keys',()=>{
 const seed='printf cached-seed'
 const first=commands(seed)
 for(let i=0;i<4096;i++)commands('printf entry-'+i)
 expect(commands(seed)).not.toBe(first)
})


test.each(['x'.repeat(8193),'界'.repeat(2731)])('uncached paths preserve the same full immutability contract',long=>{
 const first=commands('printf '+long+'; echo done')
 expect(first).not.toBe(commands('printf '+long+'; echo done'))
 expect(Object.isFrozen(first)).toBe(true)
 expect(first.every(x=>Object.isFrozen(x)&&Object.isFrozen(x.words)&&x.words.every(Object.isFrozen))).toBe(true)
 expect(()=>Object.assign(first[0]!.words[1]!,{value:'not immutable'})).toThrow()
})

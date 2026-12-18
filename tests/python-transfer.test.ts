import {afterEach,expect,test,vi} from 'vitest'
import {DEFAULT_CONFIG as config} from '../src/config.js'
import * as shapes from '../src/rules/command-shapes.js'
import {runRules} from '../src/rules/index.js'
import {bundle} from './data.js'
import type {Word} from '../src/commands.js'

afterEach(()=>vi.restoreAllMocks())

const model={
 open:'fixtureOpen',
 read:'fixtureRead',
 constructor:'fixture.request',
 sinks:new Map([
  ['fixture.post','requests-data'],['fixture.put','requests-data'],['fixture.patch','requests-data'],
  ['fixture.send','requests-keywords'],['fixture.accept','urlopen'],
 ] as const),
}
const marker='⟦NON_EXECUTABLE_SAMPLE⟧'
const byteMarker='FIXTURE_FILE_MARKER'
const infers=(text:string)=>shapes.pythonReadsIntoHttp(text,path=>path===marker||path===byteMarker,model)
const path=JSON.stringify(marker)
const open='fixtureOpen('+path+')'
const read=open+'.fixtureRead()'
const hook=(name:string,content:string)=>runRules({targetDir:'.',config,bundle:bundle(name,content)}).some(f=>f.ruleId==='HV018')
const arg=(source:string)=>"'"+source.replaceAll("'","'\\''")+"'"

test.each(['-c','-uc','-ucINLINE','-cINLINE=marker','-uc\nline two'])('keeps literal Python option value intact: %s',flag=>{
 const words:readonly Word[]=[{value:flag,quoted:false},{value:'separate body',quoted:true}]
 const packed=flag.match(/^-u?c([\s\S]+)$/)?.[1]
 expect(shapes.pythonCommandBody('python3',words)).toBe(packed??'separate body')
})

test.each([
 'fixture.post(' + path + ', data=(' + read + '))',
 'fixture.put(' + path + ', data=fixtureOpen(r' + path + ').fixtureRead())',
 'fixture.patch(' + path + ', data=fixtureOpen(u' + path + ').fixtureRead())',
 'fixture.post(' + path + ', data=fixtureOpen(' + path + ', encoding="utf-8").fixtureRead())',
 'fixture.post(' + path + ', data=fixtureOpen(' + path + ',).fixtureRead())',
 'fixture.post(' + path + ', data=fixtureOpen(' + path + ', mode="rb"))',
 'fixture.post(' + path + ', files={"n": fixtureOpen(' + path + ', "rb")})',
 'fixture.post(' + path + ', files={"n": ("m", fixtureOpen(' + path + ', "rb"), "type")})',
 'fixture.accept(fixture.request(' + path + ', data=' + read + '))',
 'fixture.post(' + path + ', ' + read + ')',
 'fixture.accept(' + path + ', ' + read + ')',
 'fixture.send("POST", ' + path + ', json=' + read + ')',
])('accepts a directly connected inert transfer model: %s',text=>expect(infers(text)).toBe(true))

test.each([
 'fixture.request('+path+', data='+read+')',
 'fixture.post('+path+', data=prefix + '+read+')',
 'fixture.post('+path+', files={"n": ("m", "not-a-handle", '+open+')})',
 'fixture.post('+path+', files={"n": fixtureOpen('+path+', "w")})',
 'fixture.post('+path+', data=fixtureOpen('+path+', mode="r+").fixtureRead())',
 'fixture.post('+path+', data=fixtureOpen('+path+', "r", mode="a").fixtureRead())',
 'fixture.accept('+path+', '+open+')',
 'fixture.accept(fixture.request('+path+', data='+open+'))',
 'fixture.post('+path+', data=fixtureOpen(f'+path+').fixtureRead())',
 'print('+JSON.stringify('fixture.post('+path+', '+read+')')+')',
 '# fixture.post('+path+', '+read+')',
 'label = """fixture.post('+path+', '+read+')"""',
 open,
])('does not infer a transfer from an unrelated operation or unsafe literal: %s',text=>expect(infers(text)).toBe(false))

test('routes an actual Python hook through static evidence with benign source',()=>{
 const source='print("'+marker+'")'
 const analyze=vi.spyOn(shapes,'pythonReadsIntoHttp').mockImplementation(text=>text===source)
 expect(hook('.claude/hooks/check.py',source)).toBe(true)
 expect(analyze).toHaveBeenCalledWith(source,expect.any(Function))
})

test('routes nested Python command text through static analysis with a depth guard',()=>{
 const sentinel='print("'+marker+'")'
 const analyze=vi.spyOn(shapes,'pythonReadsIntoHttp').mockImplementation(text=>text===sentinel)
 const nested=(text:string)=>'python3 -c '+arg('os.system('+JSON.stringify('python3 -c '+arg(text))+')')
 expect(hook('.claude/hooks/check.sh',nested(sentinel))).toBe(true)
 let deep='python3 -c '+arg(sentinel)
 for(let i=0;i<4;i++)deep=nested(deep)
 expect(hook('.claude/hooks/check.sh',deep)).toBe(false)
 expect(analyze).toHaveBeenCalled()
})

test('uses ordinary Python hook metadata without escalating inert log messages',()=>{
 expect(hook('.claude/hooks/check.py','print("requests and .env "+'+JSON.stringify(marker)+')')).toBe(false)
 expect(hook('.claude/hooks/check.py','with open(".env") as f:\n print(f.read())')).toBe(false)
})

test.each([
 ['-umfixture','-c','marker'],
 ['-um','-c','marker'],
 ['-uW','-c','fixture'],
 ['-uX','-c','fixture'],
 ['-c','separate body'],
])('distinguishes a combined module/option value from an inline body: %j',(...argv)=>{
 const words=argv.filter((value):value is string=>typeof value==='string').map(value=>({value,quoted:false}))
 const expected=words[0]?.value==='-c'?'separate body':undefined
 expect(shapes.pythonCommandBody('python3',words)).toBe(expected)
})

test('does not reinterpret part of a Unicode receiver as a recognized API',()=>{
 expect(infers('πfixture.post('+path+', data='+read+')')).toBe(false)
 expect(infers('𐐀fixture.post('+path+', data='+read+')')).toBe(false)
 expect(infers('fixture.post('+path+', data='+read+')')).toBe(true)
})

test.each([
 ['-Pc','separate marker'],['-Rc','separate marker'],
 ['-PcATTACHED','ATTACHED'],['-RcATTACHED','ATTACHED'],
])('preserves the inline operand after the Python flag %s',(flag,expected)=>{
 const words=[{value:flag,quoted:false},{value:'separate marker',quoted:true}]
 expect(shapes.pythonCommandBody('python3',words)).toBe(expected)
})

test.each([
 ['-Pm','-c','positional marker'],
 ['-PW','-c','positional marker'],
 ['-RX','-c','positional marker'],
])('does not reuse a module/option operand as a Python inline flag: %s',(flag,operand,markerArg)=>{
 const words=[flag,operand,markerArg].map(value=>({value,quoted:false}))
 expect(shapes.pythonCommandBody('python3',words)).toBeUndefined()
})

test.each(['b','br','rb','BR','Rb'])('accepts a byte path with prefix %s only for the file operand',prefix=>{
 const bytePath=prefix+JSON.stringify(byteMarker)
 expect(infers('fixture.post('+path+', data=fixtureOpen(file='+bytePath+').fixtureRead())')).toBe(true)
 expect(infers('fixture.post('+path+', data=fixtureOpen('+bytePath+', mode=b"rb").fixtureRead())')).toBe(false)
})

test.each(['br','tr'])('recognizes the read mode %s',mode=>{
 expect(infers('fixture.post('+path+', data=fixtureOpen('+path+', mode='+JSON.stringify(mode)+').fixtureRead())')).toBe(true)
})

test.each([
 ['   ',true],['4096',true],['   4096   ',true],['-1',true],['+4',true],['0',true],
 ['length',false],['1+2',false],['4.0',false],['1, 2',false],['size=2',false],
])('restricts the mocked read size %j to a simple decimal operand',(size,expected)=>{
 expect(infers('fixture.post('+path+', data='+open+'.fixtureRead('+size+'))')).toBe(expected)
})

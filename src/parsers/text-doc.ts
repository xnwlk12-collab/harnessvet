export interface LineIndex {
 lines:string[]
 positions:Map<string,number>
 offsetToLineCol(offset:number):{line:number;column:number}
}
export function buildLineIndex(content:string,indexKeys=true):LineIndex{
 const lines=content.split('\n'),starts=new Array<number>(lines.length),positions=new Map<string,number>()
 for(let i=0,pos=0;i<lines.length;i++){starts[i]=pos;pos+=lines[i]!.length+1}
 if(indexKeys){
  const ordinary=/"([^"\\\u0000-\u001f]*)"/y
  for(let i=0;i<lines.length;i++){
   const line=lines[i]!
   for(let j=0;j<line.length;){
    const c=line[j]!
    if(c==='"'){
     ordinary.lastIndex=j
     const plain=ordinary.exec(line)
     if(plain){
      const key=plain[1]!
      if(!positions.has(key))positions.set(key,i+1)
      j=ordinary.lastIndex
      continue
     }
     const start=j++
     let closed=false
     while(j<line.length){
      const q=line.charCodeAt(j++)
      if(q===92){if(j<line.length)j++;continue}
      if(q===34){closed=true;break}
     }
     if(closed){
      try{
       const key:string=JSON.parse(line.slice(start,j))
       if(!positions.has(key))positions.set(key,i+1)
      }catch{}
     }
    }else if(/[A-Za-z0-9_.-]/.test(c)){
     const start=j++
     while(j<line.length&&/[A-Za-z0-9_.-]/.test(line[j]!))j++
     const key=line.slice(start,j)
     if(!positions.has(key))positions.set(key,i+1)
    }else j++
   }
  }
 }
 return {lines,positions,offsetToLineCol(offset){
  let left=0,right=starts.length
  while(left+1<right){const mid=(left+right)>>>1;if(starts[mid]!<=offset)left=mid;else right=mid}
  return {line:left+1,column:offset-starts[left]!+1}
 }}
}
export function stripJsonc(raw:string):string{
 const out:string[]=[]
 let start=0,pending=-1,last=''
 for(let i=0;i<raw.length;){
  const ch=raw[i]!
  if(ch===' '||ch==='\t'||ch==='\r'||ch==='\n'){i++;continue}
  if(ch==='/'&&raw[i+1]==='/'){
   out.push(raw.slice(start,i),' ');i+=2
   while(i<raw.length&&raw[i]!=='\r'&&raw[i]!=='\n')i++
   start=i;continue
  }
  if(ch==='/'&&raw[i+1]==='*'){
   out.push(raw.slice(start,i),' ')
   const end=raw.indexOf('*/',i+2)
   if(end<0)throw new Error('Unclosed comment')
   i=end+2;start=i;continue
  }
  if(pending>=0&&(ch===']'||ch==='}'))out[pending]=''
  pending=-1
  if(ch===','&&last&&last!=='['&&last!=='{'&&last!==','){
   out.push(raw.slice(start,i),',');pending=out.length-1;start=i+1
  }
  if(ch==='"'){
   i++
   while(i<raw.length){
    if(raw[i]==='\\'){i+=2;continue}
    if(raw[i++]==='"')break
   }
  }else i++
  last=ch
 }
 out.push(raw.slice(start))
 return out.join('')
}
export function locate(idx:LineIndex,key:string){
 return idx.positions.get(key)??1
}

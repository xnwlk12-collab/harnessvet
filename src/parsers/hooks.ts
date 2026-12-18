import {isRecord} from '../config.js'
import {invalid} from './invalid.js'
import {locate} from './text-doc.js'
import type {ParsedDocument} from './index.js'
export function hookCommand(doc:ParsedDocument,event:string,command:unknown,matcher?:string){
 if(command===undefined)return
 if(typeof command!=='string'){invalid(doc,'hook command');return}
 doc.hooks.push({sourceFile:doc.file.relativePath,event,...matcher!==undefined?{matcher}:{},command,line:locate(doc.lineIndex,command)})
}
export function collectHooks(doc:ParsedDocument,data:unknown){
 if(data===undefined)return
 if(!isRecord(data)){invalid(doc,'hooks');return}
 for(const [event,entries] of Object.entries(data)){
  if(!Array.isArray(entries)){invalid(doc,'hook event');continue}
  for(const block of entries){
   if(!isRecord(block)){invalid(doc,'hook entry');continue}
   if(block.hooks!==undefined&&!Array.isArray(block.hooks))invalid(doc,'hook list')
   if(block.matcher!==undefined&&typeof block.matcher!=='string')invalid(doc,'hook matcher')
   const matcher=typeof block.matcher==='string'?block.matcher:undefined
   for(const item of Array.isArray(block.hooks)?block.hooks:[block]){
    if(!isRecord(item)){invalid(doc,'hook action');continue}
    if(item.type==='command'&&item.command===undefined&&item.commandWindows===undefined)invalid(doc,'hook command')
    hookCommand(doc,event,item.command,matcher)
    hookCommand(doc,event,item.commandWindows,matcher)
   }
  }
 }
}

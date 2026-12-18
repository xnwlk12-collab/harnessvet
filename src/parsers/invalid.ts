import type {ParsedDocument} from './index.js'
export function invalid(doc:ParsedDocument,area:string){
 const errors=doc.errors??=[]
 if(!errors.includes(area))errors.push(area)
}

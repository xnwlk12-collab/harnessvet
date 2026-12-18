import {classifyHarnessFile,type DiscoveredFile} from '../src/discovery.js'
import {parseHarnessDocuments} from '../src/parsers/index.js'
export function sample(relativePath:string,content:string):DiscoveredFile {
  return {relativePath,absolutePath:relativePath,kind:classifyHarnessFile(relativePath)!,content,sha256:'0'.repeat(64)}
}
export function bundle(path:string,text:string) {
  return parseHarnessDocuments([sample(path,text)])
}

// The inspector displays actual entry-file imports. Descriptive capability
// links do not count as source dependencies. Never include source text.
import ts from "typescript";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve,dirname,relative} from "node:path";
const root=fileURLToPath(new URL("../../../",import.meta.url));
const rows=JSON.parse(readFileSync(resolve(root,"apps/local/capabilities.json"),"utf8")).modules;
const entries=new Map(rows.map(m=>[resolve(root,m.entry),m.id]));
const refs=new Map();
function connect(row,target,at){
  if(!target||target===row.id)return;
  const key=row.id+"|"+target;
  if(!refs.has(key))refs.set(key,{from:row.id,to:target,file:row.entry,line:at});
}
for(const m of rows){
  const path=resolve(root,m.entry);
  if(!existsSync(path))throw Error("Unknown module entry: "+m.entry);
  const code=readFileSync(path,"utf8");
  if(/\.tsx?$/.test(path)){
    const ast=ts.createSourceFile(path,code,ts.ScriptTarget.ESNext,true);
    for(const item of ast.statements){
      if(!ts.isImportDeclaration(item)&&!ts.isExportDeclaration(item))continue;
      const name=item.moduleSpecifier?.text;
      if(!name?.startsWith("."))continue;
      const file=ts.resolveModuleName(name,path,{moduleResolution:ts.ModuleResolutionKind.NodeJs},ts.sys).resolvedModule?.resolvedFileName;
      if(file)connect(m,entries.get(resolve(file)),1+ast.getLineAndCharacterOfPosition(item.getStart()).line);
    }
  }else if(path.endsWith(".rs")){
    // The local Rust modules use direct crate imports. Only named modules
    // declared in an actual use statement or an included SQL file are linked.
    const clean=code.replace(/\/\/[^\n]*/g,"");
    for(const match of clean.matchAll(/\buse\s+crate::([^;]+);/g)){
      for(const name of match[1].matchAll(/\b(\w+)\s*::/g)){
        const file=resolve(root,"apps/local/src",name[1]+".rs");
        connect(m,entries.get(file),1+clean.slice(0,match.index).split("\n").length-1);
      }
    }
    for(const match of clean.matchAll(/include_str!\("([^"]+\.sql)"\)/g)){
      connect(m,entries.get(resolve(dirname(path),match[1])),clean.slice(0,match.index).split("\n").length);
    }
  }
}
const out=resolve(root,"apps/web/src/local/references.generated.json");
const result=[...refs.values()].sort((a,b)=>(a.from+a.to).localeCompare(b.from+b.to,"en"));
writeFileSync(out,JSON.stringify(result,null,2)+"\n");
console.log("Read",entries.size,"entries,",result.length,"direct dependencies in",relative(root,out));

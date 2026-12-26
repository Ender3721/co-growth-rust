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
const actions=new Map();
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
    const records=[];
    function walk(node) {
      if ((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&node.tagName.getText(ast)==="button") {
        const caption=ts.isJsxElement(node.parent)?node.parent.children.find(ts.isJsxText)?.text?.trim():"";
        const title=caption&&caption.length<45?caption+" · ":"";
        records.push(title+m.entry+":"+(1+ast.getLineAndCharacterOfPosition(node.getStart()).line));
      }
      ts.forEachChild(node,walk);
    }
    walk(ast);
    actions.set(m.id,records);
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
        const folder=resolve(root,"apps/local/src",name[1],"mod.rs");
        connect(m,entries.get(file)??entries.get(folder),1+clean.slice(0,match.index).split("\n").length-1);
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

const declarations=rows.map(({id,name,scope,task,entry,layer})=>({
  id,name,scope,task,entry,layer,actions:actions.get(id)??[],
  role:scope==="信息对象"||scope==="交互"||scope==="界面"?scope:
    scope==="内核"?"内核":id==="storage.sqlite"?"存储":(id.startsWith("ai.")||id.startsWith("device."))?"服务":
    id==="guide.tasks"?"交互":entry.endsWith(".tsx")?"界面":"行为"
}));
const evidence=result.map(r=>({...r,kind:"code"}));
function trace(from,to,kind,label,file,pattern){
 const line=readFileSync(resolve(root,file),"utf8").split("\n").findIndex(s=>pattern.test(s))+1;
 if(!line)throw Error("Missing declaration: "+label);
 evidence.push({from,to,kind,label,file,line});
}
trace("graph.structure","card.content","composition","卡片组成联图","apps/local/src/model.rs",/pub fn graph/);
trace("canvas.library","graph.structure","composition","画布放置联图","apps/local/src/model.rs",/pub struct View/);
trace("canvas.library","card.content","composition","画布可放独立卡片","apps/local/src/model.rs",/pub nodes:/);
trace("space.access","identity","access","设备身份","apps/local/src/db.rs",/fn authorized/);
writeFileSync(resolve(root,"apps/local/architecture.generated.json"),JSON.stringify({declarations,references:evidence},null,2)+"\n");

import { fromMarkdown } from "mdast-util-from-markdown";
import {
  parseObjectReference, projectObjects, type ObjectReference, type Placement, type TextReference
} from "@co-growth/information-core";

export type { ObjectReference };
type MarkdownNode = ReturnType<typeof fromMarkdown>["children"][number];
type Link = TextReference & { label:string };
type Entry = Placement & { content:string; summary?:string };

function plain(nodes:MarkdownNode[]):string {
  return nodes.map(n=>"value" in n ? n.value : "children" in n ? plain(n.children) : "").join("");
}

// Resolve actual Markdown links and definitions. Code examples, raw HTML,
// images and unrelated fragments are not references to other objects.
export function textLinks(node:string|null, text:string, base:string):Link[] {
  if (!text.includes("#") || !text.includes("[")) return [];
  const links:Link[] = [];
  const definitions = new Map<string,string>();
  const pending:MarkdownNode[] = [];
  const visit = (nodes:MarkdownNode[])=>{
    for (const n of nodes) {
      if (n.type==="definition") {
        if (!definitions.has(n.identifier)) definitions.set(n.identifier,n.url);
      } else if (n.type==="link" || n.type==="linkReference") pending.push(n);
      else if ("children" in n) visit(n.children);
    }
  };
  visit(fromMarkdown(text).children);
  for (const item of pending) {
    if (item.type!=="link" && item.type!=="linkReference") continue;
    const url = item.type==="link" ? item.url : definitions.get(item.identifier);
    const target = url && parseObjectReference(url,base);
    if (target) links.push({node,target,label:plain(item.children).trim() || target.id});
  }
  return links;
}

export function describeObjects(owner:ObjectReference, entries:Entry[], groups:string[][], base:string) {
  const links = entries.flatMap(({node,content,summary})=>[
    ...textLinks(node,content,base),
    ...(!summary || summary===content ? [] : textLinks(node,summary,base))
  ]);
  const projection = projectObjects({
    owner,groups,
    placements:entries.map(({node,source,collection,personal})=>({node,source,collection,personal})),
    references:links.map(({node,target})=>({node,target}))
  });
  const references:Link[] = [];
  const saved = new Set<string>();
  const bySource = new Map<string,string[]>();
  for (const relation of projection.relations) {
    if (relation.kind==="reference") references.push(links[relation.index]);
    if (relation.kind==="collectedAs") saved.add(relation.node);
    if (relation.kind==="source") {
      const locations = bySource.get(relation.card) || [];
      locations.push(relation.node);
      bySource.set(relation.card,locations);
    }
  }
  const repeated = [...bySource.values()].filter(nodes=>nodes.length>1);
  return {projection,references,saved,repeated};
}

// Keep links portable between the workbench, a published site and a local
// preview. A pasted link conveys no access and goes through the usual reader.
export function markdownReference({kind,id,teamId,library}:ObjectReference,title:string) {
  const href = (teamId ? "?team_id="+encodeURIComponent(teamId)+(library?"&object=1":"") : "")+"#"+kind+"/"+id;
  if (!parseObjectReference(href,"https://local.invalid/")) return null;
  const name = title.replace(/\s+/g," ").trim().slice(0,160) || id;
  return "[" + name.replace(/[!#*_[\]\\`<>~&$]/g,"\\$&") + "](" + href + ")";
}

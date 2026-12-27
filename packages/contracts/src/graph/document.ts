import {z} from "zod";

// The complete saved graph includes its canvas, reusable cards and structures.
// These display dates are not part of an archive or a client write request.
const instant=z.number().int().positive().max(8640000000000000);
export const documentDates=z.object({createdAt:instant,updatedAt:instant}).strict();
export type DocumentDates=z.infer<typeof documentDates>;

// Part zero contains only the map between file IDs and canvas positions. The
// other names are ZIP entry names. Hashes cover the actual DEFLATE streams.
// A missing payload must resolve in the same authorized canvas and revision.
export const documentHash=z.string().regex(/^[0-9a-f]{64}$/);
export const documentPart=z.object({
  name:z.string().max(512),
  bytes:z.number().int().min(0).max(32*1024*1024),
  hash:documentHash,
  // Present only for a file entry also shown as an inline card. The key
  // includes the exact URL prefix, so a different MIME type never aliases it.
  urlHash:documentHash.optional(),
  data:z.string().max(48*1024*1024).optional()
}).strict();
export const documentArchive=z.object({
  version:z.literal(1),parts:z.array(documentPart).min(2).max(1025),
  // Transient wire coordinates. The receiving side verifies and restores the
  // referenced URL before saving a draft. No path or cross-canvas lookup.
  embedded:z.array(z.tuple([z.number().int().min(0).max(49999),z.number().int().nonnegative(),documentHash])).max(4096).optional()
}).strict().refine(({parts})=>{
  let total=0;
  const seen=new Set<string>();
  for(const [i,{name,bytes}] of parts.entries()){
    if(!i){if(name!==""||bytes>24*1024*1024)return false;continue;}
    const path=name.normalize("NFC").toLowerCase();
    if(!name||seen.has(path)||/[\\:\x00-\x1f]/.test(name)||name.split("/").some(p=>!p||p==="."||p==="..")||
      new TextEncoder().encode(name).length>512)return false;
    seen.add(path);total+=bytes;
  }
  return total<=64*1024*1024&&parts.some(p=>p.name==="graph.txt");
});
export type DocumentArchive=z.infer<typeof documentArchive>;
export type DocumentPart=z.infer<typeof documentPart>;

import { z } from 'zod';
export const fastSessionSchema = z.object({
  project_id: z.string().min(1).max(64), session_id: z.string().uuid(),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), active: z.boolean()
});
export type FastSession = z.infer<typeof fastSessionSchema>;
export const fastModeRequestSchema = z.discriminatedUnion('fast_mode', [
  z.object({ fast_mode: z.literal(true), project_id: z.string().min(1).max(64), fast_session_id: z.string().uuid(), fast_revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }),
  z.object({ fast_mode: z.literal(false).optional() })
]);
export type FastModeRequest = z.infer<typeof fastModeRequestSchema>;
export * from './customSearch.js';
export * from './references.js';
export const questionEntries = ['explain','follow_up','standalone','conversation','guide','card','knowledge','interview','study'] as const;
export const questionEntrySchema = z.enum(questionEntries);
export type QuestionEntry = z.infer<typeof questionEntrySchema>;
export const webSearchProviderSchema = z.enum(['tavily','zhihu','zhihu_global']);
export type WebSearchProvider = z.infer<typeof webSearchProviderSchema>;
export const webSearchProvidersSchema = z.object({providers:z.array(z.object({id:webSearchProviderSchema,configured:z.boolean()}))});
export const sourceSettingsSchema = z.object({
  web: z.enum(['inherit','off','auto','always']).default('inherit'),
  web_provider: webSearchProviderSchema.default('tavily'),
  web_providers: z.array(webSearchProviderSchema).max(3).optional(),
  custom_api_ids: z.array(z.string().uuid()).max(5).optional(),
  profile_mode: z.enum(['off','manual','smart']).optional(),
  library: z.enum(['inherit','off','auto','manual']).default('inherit'),
  card_ids: z.array(z.string().uuid()).max(100).default([]),
  pack_ids: z.array(z.string().uuid()).max(30).default([])
}).strict();
export const sourceEditSchema = z.object({expected:sourceSettingsSchema,settings:sourceSettingsSchema}).strict();
export type SourceSettings = z.infer<typeof sourceSettingsSchema>;
// A canvas sends only choices and IDs. The API resolves current, readable card bodies.
export const canvasQuestionSourcesSchema = sourceSettingsSchema.pick({
  card_ids:true, pack_ids:true
}).extend({
  library:z.enum(['off','auto','manual']),
  web:z.enum(['off','auto','always']),
  web_providers:z.array(webSearchProviderSchema).max(3),
  custom_api_ids:z.array(z.string().uuid()).max(5),
  background_card_ids:z.array(z.string().uuid()).max(100)
}).strict().refine(s => s.library !== 'manual' || s.card_ids.length + s.pack_ids.length > 0, '请选择资料卡或卡牌包');
export type CanvasQuestionSources = z.infer<typeof canvasQuestionSourcesSchema>;
// Only identifiers and display names are returned to the picker. Never include
// authentication headers, API keys or private card IDs in the provider index.
export const questionOptionsSchema=webSearchProvidersSchema.extend({
  custom:z.array(z.object({id:z.string().uuid(),name:z.string()})).optional(),
  defaults:sourceSettingsSchema.pick({web:true,library:true,web_providers:true,custom_api_ids:true}).optional()
});
export type QuestionOptions=z.infer<typeof questionOptionsSchema>;
// A standalone question may override sources without changing the account defaults.
export const questionConsentSchema = z.object({agreed:z.boolean()}).strict();
export const questionSelectionSchema = canvasQuestionSourcesSchema.innerType().partial({
  web:true,web_providers:true,custom_api_ids:true,background_card_ids:true
}).extend({library:z.enum(['inherit','auto','manual','off'])}).strict().refine(value=>{
  const count=value.card_ids.length+value.pack_ids.length;
  const backgrounds=value.background_card_ids?.length||0;
  const providers=value.web_providers, custom=value.custom_api_ids;
  if(value.library==='manual'?count+backgrounds===0:count!==0)return false;
  if(backgrounds&&(value.library==='off'||value.library==='inherit'))return false;
  if(value.library==='inherit'&&!value.web&&!providers&&!custom)return false;
  if(providers||custom){
    if(value.web==='off'||!(providers?.length||custom?.length))return false;
    if(providers&&new Set(providers).size!==providers.length)return false;
    if(custom&&new Set(custom).size!==custom.length)return false;
  }
  return true;
});
export type QuestionSelection = z.infer<typeof questionSelectionSchema>;
export const sourceCatalogIdsSchema = z.array(z.string().uuid()).min(1).max(130);
export const sourceItemSchema = z.object({id:z.string(), title:z.string(), kind:z.enum(['card','pack']), count:z.number().optional(), unavailable:z.boolean().optional()});
export const sourceCatalogSchema = z.object({items:z.array(sourceItemSchema), more:z.boolean()});
export type SourceItem = z.infer<typeof sourceItemSchema>;
// Each adapter must return actual read material and stable provenance, not invented summaries.
export const auxiliaryEvidenceSchema = z.object({
  id:z.string(),title:z.string(),summary:z.string(),content:z.string().optional(),url:z.string(),
  source:z.object({provider:z.string(),library:z.string(),packs:z.array(z.string()),version:z.number().optional(),read_at:z.string().optional(),
    card_created_at:z.string().optional(),card_updated_at:z.string().optional(),event_period:z.string().optional(),
    kind:z.enum(['personal-library','web']).optional(),basis:z.enum(['card-text','search-snippet']).optional(),
    host:z.string().optional(),platform:z.string().optional(),published_at:z.string().nullable().optional()}).optional()
});
export type AuxiliaryEvidence = z.infer<typeof auxiliaryEvidenceSchema>;
export const webSnippetSchema = z.object({title:z.string(),url:z.string(),snippet:z.string(),published_at:z.string().nullable(),provider:z.string().optional()});
export type WebSnippet = z.infer<typeof webSnippetSchema>;
/** A platform label identifies the link's host, never the kind or depth of content read. */
export function webSourceIdentity(value:string) {
  try {
    const url=new URL(value);if(!['https:','http:'].includes(url.protocol))return {host:'',platform:''};
    const host=url.hostname.toLowerCase(),domain=host.replace(/^www\./,'');
    const platform=domain==='bilibili.com'||domain.endsWith('.bilibili.com')||domain==='b23.tv'?'B站':domain==='zhihu.com'||domain.endsWith('.zhihu.com')?'知乎':'';
    return {host,platform};
  } catch {return {host:'',platform:''};}
}
export function webSourceLabel(url:string) {const {host,platform}=webSourceIdentity(url);return [platform,host].filter(Boolean).join(' · ');}
export function auxiliarySourceLabel(evidence:Pick<AuxiliaryEvidence,'url'|'source'>) {
  const source=evidence.source;
  if(source?.kind==='web'||(!source&&/^https?:/i.test(evidence.url)))return ['网页',webSourceLabel(evidence.url)].filter(Boolean).join(' · ');
  return (source?.library||'个人知识库')+(source?.packs.length?' / '+source.packs.join('、'):'');
}
export const referenceFeedbackSchema = z.object({ rating: z.enum(['good','bad']) }).strict();
export const referenceFeedbackStateSchema = z.object({ rating: z.enum(['good','bad']).nullable() });
export type ReferenceFeedback = z.infer<typeof referenceFeedbackSchema>;
export type ReferenceFeedbackState = z.infer<typeof referenceFeedbackStateSchema>;

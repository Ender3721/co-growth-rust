import {z} from 'zod';
const path=z.string().max(160).regex(/^(?:[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)?$/,'字段路径使用点号分隔');
const headers=z.record(z.string().regex(/^[A-Za-z0-9-]{1,80}$/),z.string().max(2000).refine(v=>!/[\r\n]/.test(v),'请求头不能包含换行')).superRefine((value,ctx)=>{
 if(Object.keys(value).length>16)ctx.addIssue({code:'custom',message:'最多16个请求头'});
 for(const key of Object.keys(value))if(/^(host|cookie|content-length|connection|transfer-encoding|proxy-.*|forwarded|x-forwarded-.*)$/i.test(key))ctx.addIssue({code:'custom',path:[key],message:'不支持该请求头'});
});
export const customSearchConfigSchema=z.object({
 name:z.string().trim().min(1).max(80),
 endpoint:z.string().max(2000).url().refine(value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&(!u.port||u.port==='443');}catch{return false;}},'搜索接口必须使用 HTTPS 默认端口，且不包含登录信息或片段'),
 method:z.enum(['GET','POST']),
 headers:headers.default({}),
 request_template:z.string().max(16000).refine(value=>{try{const v=JSON.parse(value);return v&&typeof v==='object'&&!Array.isArray(v)&&value.includes('{{query}}');}catch{return false;}},'请求参数必须是含 {{query}} 的 JSON 对象'),
 results_path:path.default('results'),title_path:path.default('title'),url_path:path.min(1).default('url'),snippet_path:path.min(1).default('content'),date_path:path.default(''),
}).strict().superRefine((value,ctx)=>{try{if(value.method==='GET'&&Object.values(JSON.parse(value.request_template)).some(v=>typeof v==='object'&&v!==null))ctx.addIssue({code:'custom',path:['request_template'],message:'GET 参数只支持字符串、数字和布尔值'});}catch{/* The field validator reports malformed JSON. */}});
export type CustomSearchConfig=z.infer<typeof customSearchConfigSchema>;
export const customSearchWriteSchema=z.object({config:customSearchConfigSchema,api_key:z.string().max(4096).nullable().optional()}).strict();
export const customSearchItemSchema=z.object({id:z.string().uuid(),config:customSearchConfigSchema,has_api_key:z.boolean()});
export const customSearchListSchema=z.object({items:z.array(customSearchItemSchema)});
export type CustomSearchItem=z.infer<typeof customSearchItemSchema>;

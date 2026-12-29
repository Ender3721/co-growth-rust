import {api,post} from "../api";
import {adoptSkin,getSavedSkin,normalizeSkin,saveSkin,type Skin} from "../skin";

// The authenticated local database survives WebView termination and port changes.
// Browser storage remains a startup cache, never the acknowledgement of a save.
type Stored={revision:number;skin:Skin|null};
const path="/runtime/skin";
const read=()=>api<Stored>(path,{cache:"no-store"});
let revision:number|undefined;

function accept(record:Stored){
  if(!Number.isSafeInteger(record.revision)||record.revision<0||
     (record.revision===0?record.skin!==null:record.skin?.version!==1))throw Error("invalid_skin");
  revision=record.revision;
  if(record.skin){
    try{saveSkin(record.skin);}
    catch{adoptSkin(record.skin);}
  }
}

async function write(skin:Skin){
  const expected=revision;
  if(expected===undefined)throw Error("unknown_skin_revision");
  try{
    const stored=await post<Stored>(path,{revision:expected,skin:normalizeSkin(skin)});
    if(stored.revision!==expected+1||!stored.skin)throw Error("invalid_skin");
    accept(stored);
    return true;
  }catch(error){
    if((error as {status?:number}).status!==409)throw error;
    // Another window won the race. Keep the preview, but undo to the newer baseline.
    accept(await read());
    return false;
  }
}

export async function restoreDeviceSkin(){
  try{
    accept(await read());
    // Migrate only an enabled, normalized pre-upgrade cache. Revision zero is
    // create-only, so a saved default or a concurrent edit always takes priority.
    const legacy=getSavedSkin();
    if(revision===0&&legacy.enabled)await write(legacy);
  }catch{
    // A disabled module or an unreadable preference must not block the library.
    revision=undefined;
  }
}

export async function saveDeviceSkin(draft:Skin,baseline:Skin){
  if(revision===undefined)accept(await read());
  const current=()=>JSON.stringify(getSavedSkin());
  if(JSON.stringify(baseline)===current()&&await write(draft))return true;
  // A retry can race a successful commit whose response was lost. A cache
  // match alone, without a committed device record, is never a success.
  return revision!==undefined&&revision>0&&JSON.stringify(normalizeSkin(draft))===current();
}

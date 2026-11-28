import {store} from '../lib/storage.mjs';
import {configuredInter,webhookAuthorized,webhookCodes,reconcileInter,monitorInter} from '../lib/inter-reconcile.mjs';
const empty=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export async function handleWebhook(req,context,{authorize=webhookAuthorized,configured=configuredInter,reconcile=reconcileInter,getStorage=store,monitor=monitorInter}={}){
 if(req.method!=='POST')return empty(405);
 if(context?.deploy?.context!=='production')return empty(404);
 const match=new URL(req.url).pathname.match(/^\/api\/inter-webhook\/([a-f0-9]{64})\/?$/i);
 if(!match||!authorize(match[1]))return empty(404);
 if(!configured())return empty(503);
 // Limite de corpo inclusive em requisições sem Content-Length.
 if(Number(req.headers.get('content-length')||0)>65536)return empty(413);
 let codes;
 try{
  const reader=req.body?.getReader();if(!reader)return empty(400);
  let total=0;const chunks=[];
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>65536){await reader.cancel();return empty(413);}chunks.push(value);}
  codes=webhookCodes(JSON.parse(Buffer.concat(chunks).toString('utf8')));
 }catch{return empty(400);}
 if(!codes.length)return empty(204);
 try{
  const s=getStorage(context),result=await reconcile(s,{codes});await monitor(s,'webhook',result);
  // Banco pode reenviar; as parcelas quitadas já não são consultadas.
  if(result.failed||result.remaining)return empty(503);
  return empty(204);
 }catch{return empty(503);}
}
export default (req,context)=>handleWebhook(req,context);
export const config={path:'/api/inter-webhook/:token',rateLimit:{windowLimit:60,windowSize:60,aggregateBy:'ip',action:'rate_limit'}};

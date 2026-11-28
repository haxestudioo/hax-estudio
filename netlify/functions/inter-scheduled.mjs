import {store} from '../lib/storage.mjs';
import {configuredInter,autoInter,reconcileInter} from '../lib/inter-reconcile.mjs';
export default async(_req,context)=>{
 if(context?.deploy?.context!=='production'||!configuredInter()||!autoInter())return new Response(null,{status:204});
 try{
  const result=await reconcileInter(store(context));
  if(result.failed||result.remaining)console.warn('Inter: verificação diária parcial',JSON.stringify(result));
  return new Response(null,{status:204});
 }catch{console.error('Inter: falha na verificação diária.');return new Response(null,{status:500});}
};
// 09:00 UTC = 06:00 em Brasília (UTC-3).
export const config={schedule:'0 9 * * *'};

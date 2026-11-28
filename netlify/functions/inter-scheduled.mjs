import {backupManagement} from './management.mjs';
import {store} from '../lib/storage.mjs';
import {configuredInter,autoInter,reconcileInter,monitorInter} from '../lib/inter-reconcile.mjs';
export default async(_req,context)=>{
 if(context?.deploy?.context!=='production')return new Response(null,{status:204});
 try{
  const s=store(context);try{await backupManagement(s);}catch{console.warn('Backup diário falhou.');}if(!configuredInter()||!autoInter())return new Response(null,{status:204});const result=await reconcileInter(s);await monitorInter(s,'daily',result);
  if(result.failed||result.remaining)console.warn('Inter: verificação diária parcial',JSON.stringify(result));
  return new Response(null,{status:204});
 }catch{await monitorInter(store(context),'daily',{error:true});console.error('Inter: falha na verificação diária.');return new Response(null,{status:500});}
};
// 09:00 UTC = 06:00 em Brasília (UTC-3).
export const config={schedule:'0 9 * * *'};

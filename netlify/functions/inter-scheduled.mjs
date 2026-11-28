import {store} from '../lib/storage.mjs';
import {configuredInter,autoInter,reconcileInter} from '../lib/inter-reconcile.mjs';
export default async(_req,context)=>{
 if(context?.deploy?.context!=='production'||!configuredInter()||!autoInter())return new Response(null,{status:204});
 try{await reconcileInter(store(context));return new Response(null,{status:204});}
 catch{return new Response('Falha de conciliação; tentar no próximo ciclo.',{status:500});}
};
export const config={schedule:'0 */6 * * *'};

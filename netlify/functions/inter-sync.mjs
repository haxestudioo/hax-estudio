import {store} from '../lib/storage.mjs';
import {authenticated,sameOrigin,json} from '../lib/security.mjs';
import {configuredInter,autoInter,webhookInter,reconcileInter,monitorInter,searchInter} from '../lib/inter-reconcile.mjs';
export default async(req,context)=>{
 if(!authenticated(req))return json({error:'Entre no painel.'},401);
 if(req.method==='GET'){const s=store(context);return json({configured:configuredInter(),automatic:autoInter()&&context?.deploy?.context==='production',webhookConfigured:webhookInter()&&context?.deploy?.context==='production',daily:await s.get('inter-monitor-daily',{type:'json'}),webhook:await s.get('inter-monitor-webhook',{type:'json'}),manual:await s.get('inter-monitor-manual',{type:'json'})});}
 if(req.method!=='POST')return json({error:'Método não permitido.'},405);
 if(!sameOrigin(req))return json({error:'Origem não autorizada.'},403);
 if(!configuredInter())return json({error:'Integração Inter ainda não configurada.'},503);
 if(context?.deploy?.context!=='production')return json({error:'Consultas bancárias reais ficam desativadas fora de produção.'},403);
 try{const s=store(context),body=await req.json();if(body.action==='search')return json({rows:await searchInter(body.reference,body.start,body.end)});const result=await reconcileInter(s);await monitorInter(s,'manual',result);return json(result);}catch{return json({error:'Não foi possível conciliar. Recarregue e tente novamente.'},409);}
};
export const config={path:'/api/inter-sync'};

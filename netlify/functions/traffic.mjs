import {env,sameOrigin,json} from '../lib/security.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const sources=new Set(['instagram','facebook','google','whatsapp','direto','outros','tiktok','youtube','bing']);
export default async req=>{
 if(req.method!=='POST'||!sameOrigin(req))return json({error:'Método/origem inválidos'},403);
 if(env('HAX_SPORTS_SCHEMA')!=='1'||env('HAX_SPORTS_TRAFFIC')!=='1')return json({enabled:false});
 try{
  const body=await req.text();if(body.length>18000)return json({error:'Limite'},413);
  const data=JSON.parse(body);if(!Array.isArray(data)||data.length>25)return json({error:'Lote inválido'},400);
  const rows=[];
  for(const x of data){
   if(!uuid(x.visitor_id)||!uuid(x.session_id)||!['sports','weddings'].includes(x.area)||!sources.has(x.source)||!['visit','event','photo','cart','checkout'].includes(x.action))continue;
   if(x.action!=='visit'&&(x.area!=='sports'||!uuid(x.event_id)))continue;
   if(x.action==='photo'&&!uuid(x.photo_id))continue;
   const count=Number(x.selected_count||0);if(!Number.isInteger(count)||count<0||count>100)continue;
   const event=x.action==='visit'?null:x.event_id,photo=x.action==='photo'?x.photo_id:null;
   rows.push({event_key:[x.session_id,x.area,x.action,event||'',photo||''].join(':'),visitor_id:x.visitor_id,session_id:x.session_id,area:x.area,action:x.action,event_id:event,photo_id:photo,source:x.source,selected_count:count,recorded_at:new Date().toISOString()});
  }
  if(rows.length){
   const key=env('SUPABASE_SECRET_KEY')||env('SUPABASE_SERVICE_ROLE_KEY'),base=env('SUPABASE_URL');
   if(!key||!base)return json({enabled:false});
   const unique=[...new Map(rows.map(r=>[r.event_key,r])).values()];
   const r=await fetch(base.replace(/\/$/,'')+'/rest/v1/hax_traffic?on_conflict=event_key',{method:'POST',headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(unique)});
   if(!r.ok)return json({error:'Métricas indisponíveis'},502);
  }
  return json({enabled:true});
 }catch{return json({error:'Métricas indisponíveis'},400);}
};
export const config={path:'/api/traffic',rateLimit:{windowLimit:30,windowSize:60,aggregateBy:'ip',action:'rate_limit'}};

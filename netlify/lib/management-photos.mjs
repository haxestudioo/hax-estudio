import {env} from './security.mjs';
export function aggregatePhotos(rows){
 const days=new Map(),exceptions=[];let missingDate=0;
 for(const r of rows){
  if(!Number.isSafeInteger(r.total_cents)||r.total_cents<0)throw Error('Valor de pedido inválido.');
  const t=new Date(r.paid_at||'');if(!Number.isFinite(t.getTime())){if(r.status==='approved')missingDate++;continue;}
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
  if(r.status==='approved'){const a=days.get(date)||{date,amount:0,count:0};a.amount+=r.total_cents;a.count++;days.set(date,a);}
  else if(['refunded','charged_back'].includes(r.status))exceptions.push({date,amount:r.total_cents,status:r.status});
 }
 return {ok:true,days:[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)),exceptions,missingDate};
}
export async function readPhotoRevenue(){
 const url=env('SUPABASE_URL'),key=env('SUPABASE_SECRET_KEY')||env('SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!key)return {ok:false,error:'Supabase da HAX Fotos não configurado.',days:[],exceptions:[]};
 try{
  const rows=[],seen=new Set();let offset=0;
  for(let page=0;page<100;page++){
   const u=new URL(url.replace(/\/$/,'')+'/rest/v1/hax_orders');u.search=new URLSearchParams({select:'id,total_cents,status,paid_at',status:'in.(approved,refunded,charged_back)',order:'id.asc',limit:'500',offset:String(offset)});
   const r=await fetch(u,{headers:{apikey:key,Authorization:'Bearer '+key},signal:AbortSignal.timeout(6000)});
   if(!r.ok)throw Error('Consulta indisponível.');const batch=await r.json();if(!Array.isArray(batch))throw Error('Resposta inválida.');
   for(const x of batch)if(!seen.has(x.id)){seen.add(x.id);rows.push(x);}
   if(!batch.length)return aggregatePhotos(rows);
   offset+=batch.length;
  }
  throw Error('Limite de paginação excedido.');
 }catch{return {ok:false,error:'Não foi possível consultar todas as vendas HAX Fotos. Totais consolidados incompletos.',days:[],exceptions:[]};}
}

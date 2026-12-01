import {randomUUID} from 'node:crypto';
import {queryEventConflict} from '../lib/calendar.mjs';
import {store} from '../lib/storage.mjs';
import {authenticated,sameOrigin,json,encrypt,decrypt,env} from '../lib/security.mjs';
import {blank,validateManagement,availabilityIndex,syncTeamExpenses,teamConflict,booked,validatePaymentTerms,entryProgress,confirmPaidEntries,dateCapacityConflict,paidFor,bookingInterval,validateNewFundMovements} from '../../public/admin/management-model.js';
export const managementKey='private-management-v1';
const key=()=>env('MANAGEMENT_ENCRYPTION_KEY')||env('ADMIN_SESSION_SECRET');
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function unpack(raw){if(!raw)return blank();return validateManagement(decrypt(raw.private||raw,raw.private?(raw.keyType==='dedicated'?key():env('ADMIN_SESSION_SECRET')):env('ADMIN_SESSION_SECRET')));}
function pack(data){return {private:encrypt(data,key()),keyType:env('MANAGEMENT_ENCRYPTION_KEY')?'dedicated':'session'};}
export async function readManagement(storage){
 const saved=await storage.getWithMetadata(managementKey,{type:'json'});
 return {data:unpack(saved?.data),revision:saved?.etag||'initial'};
}
function changes(old,next,action){
 const history=[...(old.audit||[])],at=new Date().toISOString();
 for(const entity of ['clients','freelancers','contracts','expenses','receipts','otherIncome','fundMovements']){
  const before=new Map((old[entity]||[]).map(x=>[x.id,x])),after=new Map((next[entity]||[]).map(x=>[x.id,x]));
  for(const id of new Set([...before.keys(),...after.keys()])){
   const a=before.get(id),b=after.get(id);if(JSON.stringify(a)===JSON.stringify(b))continue;
   history.push({id:randomUUID(),at,action:b?.voidedOn&&!a?.voidedOn?'estorno':action||(!a?'criação':!b?'exclusão':'alteração'),entity,recordId:id,before:a||null,after:b||null});
  }
 }
 if(JSON.stringify(old.settings)!==JSON.stringify(next.settings))history.push({id:randomUUID(),at,action:'alteração',entity:'settings',recordId:'settings',before:old.settings,after:next.settings});
 const recent=history.slice(-500);while(recent.length&&JSON.stringify(recent).length>600000)recent.shift();return recent;
}
export async function writeManagement(storage,data,revision,{action='',restore=false}={}){
 const old=await readManagement(storage);if(old.revision!==revision)throw Error('Outro acesso alterou os dados. Recarregue antes de tentar novamente.');
 validateManagement(data);
 if(!restore){
  for(const r of old.data.fundMovements||[]){const n=data.fundMovements.find(x=>x.id===r.id);if(!n||JSON.stringify(n)!==JSON.stringify(r))throw Error('Movimentações de reserva são permanentes. Registre o retorno ao caixa para corrigir ou utilizar valores.');}
  validateNewFundMovements(data,old.data.fundMovements||[],day());
 }
 if(!restore){for(const entity of ['receipts','expenses','otherIncome'])for(const r of old.data[entity]||[]){
  if(entity==='expenses'&&!r.paidOn)continue;
  const n=data[entity].find(x=>x.id===r.id);
  if(!n||JSON.stringify({...r,voidedOn:undefined,feeRefunded:undefined,feeCorrection:undefined})!==JSON.stringify({...n,voidedOn:undefined,feeRefunded:undefined,feeCorrection:undefined})||(r.voidedOn&&(r.voidedOn!==n.voidedOn||r.feeRefunded!==n.feeRefunded)))throw Error('Lançamento realizado é permanente. Use estorno e novo lançamento.');
  if(r.voidedOn&&JSON.stringify(r.feeCorrection)!==JSON.stringify(n.feeCorrection))throw Error('Tarifa de lançamento estornado não pode ser corrigida.');
  if(r.feeCorrection&&!n.feeCorrection)throw Error('Preserve a correção de tarifa.');
  if(r.source==='inter'&&r.voidedOn!==n.voidedOn)throw Error('Baixa Inter exige revisão bancária.');
 }}
 if(!restore)for(const previous of old.data.contracts){
  const c=data.contracts.find(x=>x.id===previous.id);
  if(!c&&previous.installments.some(p=>p.interCode))throw Error('Desvincule os boletos conferidos antes de excluir.');
  if(c&&previous.status!=='cancelled'&&c.status==='cancelled'&&!c.cancellation)throw Error('Use o cancelamento com acerto.');
 }
 for(const c of data.contracts){
  const previous=old.data.contracts.find(x=>x.id===c.id);
  if(!previous||previous.eventDate!==c.eventDate||JSON.stringify(previous.installments)!==JSON.stringify(c.installments))validatePaymentTerms(c);
  if(!restore&&c.installments.some(p=>p.historical&&!previous?.installments.some(q=>q.id===p.id)))throw Error('Histórico de parcelas inválido.');
  if(previous&&!restore){
   if(previous.cancellation&&JSON.stringify(previous.cancellation)!==JSON.stringify(c.cancellation))throw Error('Acerto de cancelamento já registrado; preserve o histórico.');
   for(const p of previous.installments){
    const next=c.installments.find(x=>x.id===p.id),bankReceipt=old.data.receipts.some(r=>r.contractId===c.id&&r.installmentId===p.id&&r.source==='inter');
    if(bankReceipt&&(!next||next.interCode!==p.interCode||next.amount!==p.amount||next.method!==p.method||next.due!==p.due))throw Error('Parcela conciliada pelo Inter não pode ser alterada.');
    if(p.interCode&&paidFor(old.data,c.id,p.id)<p.amount&&(!next||next.amount!==p.amount||next.due!==p.due||next.method!==p.method))throw Error('Desvincule a cobrança externa após conferência, antes de mudar a parcela.');
    if(p.interCode&&next&&next.interCode!==p.interCode&&(!next.interRelease||next.interRelease.code!==p.interCode||!next.interRelease.reason))throw Error('Registre a conferência do cancelamento externo antes de desvincular.');
   }
   for(const p of c.installments.filter(p=>p.historical&&!p.retired&&!previous.installments.some(q=>q.id===p.id&&q.historical)))if(paidFor(data,c.id,p.id)!==p.amount)throw Error('Parcela histórica deve estar paga.');
  }
  // Historical contracts remain intact; a new reservation requires the deposit.
  if(c.paymentPlan==='standard'&&booked(c)&&!booked(previous||{})&&entryProgress(data,c)?.remaining!==0)throw Error('Registre a entrada negociada antes de confirmar a reserva.');
  if(booked(c)&&(!booked(previous||{})||['eventDate','endDate','start','end','bookingMode'].some(k=>previous[k]!==c[k]))&&dateCapacityConflict(data,c))throw Error('Capacidade da agenda atingida. Mantenha aguardando entrada e revise a disponibilidade.');
 }
 for(const c of data.contracts)if(booked(c)&&teamConflict(data,c).length)throw Error('Conflito de escala de freelancer.');
 for(const x of [...data.receipts,...data.expenses,...data.otherIncome,...data.fundMovements])if([x.date,x.paidOn,x.voidedOn,x.feeCorrection?.date].some(v=>v&&v>day()))throw Error('Movimento financeiro futuro não permitido.');
 data.audit=changes(old.data,data,action);validateManagement(data);
 if(JSON.stringify(data).length>2900000)throw Error('Base próxima do limite. Exporte os dados antes de adicionar registros.');
 const next=availabilityIndex(data);
 const saved=await storage.setJSON(managementKey,pack(data),revision==='initial'?{onlyIfNew:true}:{onlyIfMatch:revision});
 if(!saved.modified)throw Error('Outro acesso alterou os dados. Recarregue antes de tentar novamente.');
 try{await storage.setJSON('management-availability-v2',{ready:true,days:next,revision:saved.etag});}catch{console.warn('Índice de agenda indisponível; revisar no próximo salvamento.');}
 return saved.etag;
}
export async function publicAvailability(storage){
 const index=await storage.get('management-availability-v2',{type:'json'});
 const meta=await storage.getMetadata(managementKey);
 if(!meta)return {};
 if(index?.ready&&index.revision===meta.etag)return index.days;
 return null;
}
export async function backupManagement(storage){
 const current=await storage.getWithMetadata(managementKey,{type:'json'});
 if(!current?.data)return;
 const index=await storage.get('management-availability-v2',{type:'json'});
 if(index?.revision!==current.etag)await storage.setJSON('management-availability-v2',{ready:true,days:availabilityIndex(unpack(current.data)),revision:current.etag});
 const week=new Date().toISOString().slice(0,10);
 await storage.setJSON('management-backup-'+week,{at:new Date().toISOString(),revision:current.etag,encrypted:current.data},{onlyIfNew:true});
 // 7 dias de backups, sem consulta a serviços externos.
 const cutoff=new Date(Date.now()-7*86400000).toISOString().slice(0,10);
 const list=await storage.list({prefix:'management-backup-'});
 for(const row of list.blobs||[])if(row.key.slice('management-backup-'.length)<cutoff)await storage.delete(row.key);
}
export default async(req,context)=>{
 if(!authenticated(req))return json({error:'Entre no painel.'},401);
 try{
  const storage=store(context);
  if(req.method==='GET'){
   const action=new URL(req.url).searchParams.get('action');
   if(action==='backups'){const list=await storage.list({prefix:'management-backup-'});return json({backups:(list.blobs||[]).map(x=>x.key).sort().reverse()});}
   return json(await readManagement(storage));
  }
  if(req.method!=='PUT')return json({error:'Método não permitido.'},405);
  if(!sameOrigin(req))return json({error:'Origem não autorizada.'},403);
  const raw=await req.text();if(raw.length>3000000)return json({error:'Base muito grande. Exporte e contate o suporte.'},413);
  let {data,revision,restore=false,backupKey}=JSON.parse(raw);
  const old=await readManagement(storage);if(old.revision!==revision)return json({error:'Dados alterados em outro acesso. Recarregue.'},409);
  if(restore&&backupKey){if(!/^management-backup-\d{4}-\d{2}-\d{2}$/.test(backupKey))throw Error('Backup inválido.');const b=await storage.get(backupKey,{type:'json'});if(!b)throw Error('Backup inexistente.');data=unpack(b.encrypted);}
  validateManagement(data);
  // Não permite introduzir, alterar ou perder baixas bancárias através do backup.
  const bank=d=>d.receipts.filter(x=>x.source==='inter').map(x=>({...x,feeCorrection:undefined}));
  if(bank(data).some(r=>!bank(old.data).some(x=>JSON.stringify(x)===JSON.stringify(r)))||bank(old.data).some(r=>!bank(data).some(x=>JSON.stringify(x)===JSON.stringify(r))))return json({error:'Backup ou registro diverge das baixas Inter existentes. Solicite revisão.'},400);
  if(restore)await storage.setJSON('management-pre-restore',{at:new Date().toISOString(),encrypted:pack(old.data)});
  const warnings=restore?[]:await reviewReservations(storage,old.data,data);
  if(!restore)for(const c of data.contracts){const p=old.data.contracts.find(x=>x.id===c.id);if(booked(c)&&!booked(p||{}))c.closedOn=c.closedOn||p?.closedOn||day();else if(p?.closedOn&&!c.closedOn)c.closedOn=p.closedOn;if(c.closedOn&&c.closedOn>day())throw Error('Data de fechamento futura não permitida.');}
  syncTeamExpenses(data,randomUUID,day());
  const rev=await writeManagement(storage,data,revision,{restore,action:restore?'restauração':''});
  return json({revision:rev,data,warnings});
 }catch(e){return json({error:e.message||'Falha na gestão.'},400);}
};
export const config={path:'/api/management'};

export async function reviewReservations(storage,old,next,{calendarQuery=queryEventConflict}={}){
 const warnings=[],prior=new Map(old.contracts.map(c=>[c.id,c]));
 const ids=next.contracts.filter(c=>c.status==='awaiting_entry'&&entryProgress(next,c)?.remaining===0).filter(c=>{const p=prior.get(c.id);return !p||entryProgress(old,p)?.remaining>0;}).map(c=>c.id);
 const automatic=confirmPaidEntries(next,{ids});for(const id of automatic.review)warnings.push((next.contracts.find(c=>c.id===id)?.plan||'Contrato')+': conflito de capacidade/equipe. Recebimento preservado; reserva aguarda revisão.');
 for(const c of next.contracts){
  const p=prior.get(c.id),changed=!p||!booked(p)||['eventDate','endDate','start','end','bookingMode'].some(k=>p[k]!==c[k]);
  if(!booked(c)||!changed)continue;
  let issue='';
  if(c.paymentPlan==='standard'&&entryProgress(next,c)?.remaining!==0&&!booked(p||{}))issue='Entrada ainda não recebida integralmente.';
  else if(teamConflict(next,c).length||dateCapacityConflict(next,c))issue='Conflito de capacidade ou equipe na agenda interna.';
  else if(bookingInterval(c)) {
   const saved=await storage.get('private-calendar',{type:'json'});
   if(saved){try{if(await calendarQuery(decrypt(saved),c))issue='Horário ocupado no Google Agenda.';}catch{issue='Google Agenda indisponível; confira antes de confirmar.';}}
   else warnings.push(c.plan+': Google Agenda não configurado; conferência apenas interna.');
  }
  if(issue){
   if(booked(p||{}))throw Error(issue+' A reserva anterior foi preservada.');
   c.status=c.paymentPlan==='standard'?'awaiting_entry':'awaiting_review';warnings.push(c.plan+': '+issue+' Pagamentos foram preservados; reserva aguarda revisão.');
  }
 }
 return warnings;
}

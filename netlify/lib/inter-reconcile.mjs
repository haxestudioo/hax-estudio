import https from 'node:https';
import {timingSafeEqual} from 'node:crypto';
import {env} from './security.mjs';
import {financiallyActive,activeInstallments,paidFor,validDate,validateManagement,estimateFee} from '../../public/admin/management-model.js';
import {readManagement,writeManagement} from '../functions/management.mjs';
const host='cdpj.partners.bancointer.com.br';
export const configuredInter=()=>!!(env('INTER_CLIENT_ID')&&env('INTER_CLIENT_SECRET')&&env('INTER_CERT_BASE64')&&env('INTER_KEY_BASE64'));
export const autoInter=()=>env('INTER_AUTO_RECONCILE')==='true';
export const validWebhookSecret=value=>typeof value==='string'&&/^[a-f0-9]{64}$/i.test(value);
export const webhookInter=()=>validWebhookSecret(env('INTER_WEBHOOK_SECRET'));
export function webhookAuthorized(value,secret=env('INTER_WEBHOOK_SECRET')){return validWebhookSecret(value)&&validWebhookSecret(secret)&&timingSafeEqual(Buffer.from(value),Buffer.from(secret));}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let cached=null,tokenPending=null;
function request(path,{method='GET',headers={},body}={}){
 return new Promise((resolve,reject)=>{
  const req=https.request({hostname:host,path,method,headers,cert:Buffer.from(env('INTER_CERT_BASE64'),'base64'),key:Buffer.from(env('INTER_KEY_BASE64'),'base64'),rejectUnauthorized:true,timeout:5000,signal:AbortSignal.timeout(5000)},res=>{
   let raw='';res.setEncoding('utf8');res.on('data',chunk=>{raw+=chunk;if(raw.length>500000)req.destroy(Error('Resposta muito grande.'));});res.on('end',()=>{if(res.statusCode<200||res.statusCode>=300)return reject(Error('Inter HTTP '+res.statusCode));try{resolve(JSON.parse(raw));}catch{reject(Error('Resposta Inter inválida.'));}});
  });req.on('timeout',()=>req.destroy(Error('Tempo limite do Inter.')));req.on('error',reject);req.end(body);
 });
}
async function token(){
 if(cached&&cached.expires>Date.now()+60000)return cached.value;
 if(tokenPending)return tokenPending;
 tokenPending=(async()=>{
 const body=new URLSearchParams({client_id:env('INTER_CLIENT_ID'),client_secret:env('INTER_CLIENT_SECRET'),grant_type:'client_credentials',scope:'boleto-cobranca.read'}).toString();
 const r=await request('/oauth/v2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)},body});
 if(!r.access_token)throw Error('Token não recebido.');cached={value:r.access_token,expires:Date.now()+Number(r.expires_in||3600)*1000};return cached.value;
 })();try{return await tokenPending;}finally{tokenPending=null;}
}
export async function lookupInter(code){
 if(!uuid.test(code))throw Error('Código de cobrança inválido.');
 const account=env('INTER_ACCOUNT_NUMBER');
 return request('/cobranca/v3/cobrancas/'+encodeURIComponent(code),{headers:{Authorization:'Bearer '+await token(),...(account?{'x-conta-corrente':account}:{})}});
}
const toCents=v=>/^\d+(?:\.\d{1,2})?$/.test(String(v))?Math.round(Number(v)*100):NaN;
export function applyInter(data,c,p,response,now=new Date().toISOString(),today=day()){
 const x=response?.cobranca;
 if(!x||String(x.codigoSolicitacao).toLowerCase()!==p.interCode.toLowerCase())throw Error('Identificador da cobrança divergente.');
 p.interCheckedAt=now;p.interStatus=String(x.situacao||'DESCONHECIDO').slice(0,80);p.interReview='';
 if(x.situacao!=='RECEBIDO'){if(x.situacao==='MARCADO_RECEBIDO')p.interReview='Baixa manual no banco: confirme o crédito.';return false;}
 const amount=toCents(x.valorTotalRecebido),nominal=toCents(x.valorNominal),date=String(x.dataSituacao||'').slice(0,10);
 const id='inter-'+p.interCode.toLowerCase();
 if(data.receipts.some(r=>r.id===id))return false;
 if(!validDate(date)||date>today||amount!==p.amount||nominal!==p.amount||paidFor(data,c.id,p.id)!==0){
  p.interReview='Valor, data ou recebimento anterior divergente. Confira no banco antes de lançar.';return false;
 }
 const fee=estimateFee(data,{channel:'inter_boleto',amount,date});if(fee.amount>0){fee.amount=null;fee.note='Cota estimada excedida; confirme no extrato a modalidade e tarifa efetivamente cobrada.';}
 data.receipts.push({id,contractId:c.id,installmentId:p.id,date,amount,notes:'Banco Inter · cobrança confirmada pela API',source:'inter',method:'boleto',fee});
 return true;
}
// A notificação apenas indica quais cobranças consultar. Nunca é fonte do valor ou da baixa.
export function webhookCodes(body){
 const items=Array.isArray(body)?body:[body];
 if(items.length>100||items.some(x=>!x||typeof x!=='object'||Array.isArray(x)))throw Error('Payload inválido.');
 const codes=new Set();
 for(const x of items){
  if(x.situacao!=='RECEBIDO')continue;
  if(typeof x.codigoSolicitacao!=='string'||!uuid.test(x.codigoSolicitacao))throw Error('Código inválido.');
  codes.add(x.codigoSolicitacao.toLowerCase());
 }
 return [...codes];
}
export function pendingInter(data,{codes=null}={}){
 const allowed=codes===null?null:new Set(codes.map(x=>x.toLowerCase()));
 return data.contracts.filter(financiallyActive).flatMap(c=>activeInstallments(c).filter(p=>p.interCode&&paidFor(data,c.id,p.id)<p.amount&&(!allowed||allowed.has(p.interCode.toLowerCase()))).map(p=>({c,p}))).sort((a,b)=>(a.p.interCheckedAt||'').localeCompare(b.p.interCheckedAt||''));
}
export async function reconcileInter(storage,{lookup=lookupInter,limit=40,codes=null,budgetMs=12000,parallel=4,clock=Date.now}={}){
 const started=clock(),{data,revision}=await readManagement(storage),next=structuredClone(data);
 const pending=pendingInter(next,{codes}),candidates=pending.slice(0,limit);
 let checked=0,received=0,failed=0,review=0,attempted=0;
 // Uma rodada reutiliza o token OAuth; lotes pequenos respeitam o prazo da função.
 while(attempted<candidates.length&&clock()-started<budgetMs){
  const batch=candidates.slice(attempted,attempted+parallel);attempted+=batch.length;
  const results=await Promise.allSettled(batch.map(({p})=>lookup(p.interCode)));
  for(let i=0;i<batch.length;i++){
   const {c,p}=batch[i],r=results[i];
   try{
    if(r.status!=='fulfilled')throw Error('Consulta indisponível.');
    if(applyInter(next,c,p,r.value))received++;checked++;if(p.interReview)review++;
   }catch{
    failed++;p.interCheckedAt=new Date().toISOString();p.interReview='Não foi possível consultar. Confira a referência e a configuração.';
   }
  }
 }
 if(attempted){validateManagement(next);await writeManagement(storage,next,revision,{action:'conciliação Inter'});}
 return {checked,received,failed,review,remaining:pending.length-attempted};
}

export async function searchInter(reference,start,end){
 if(typeof reference!=='string'||!reference.trim()||reference.length>80||!validDate(start)||!validDate(end)||start>end||(Date.parse(end)-Date.parse(start))/86400000>90)throw Error('Informe referência e período de até 90 dias.');
 const account=env('INTER_ACCOUNT_NUMBER'),query=new URLSearchParams({seuNumero:reference.trim(),dataInicial:start,dataFinal:end,pagina:'0',tamanhoPagina:'30'});
 const raw=await request('/cobranca/v3/cobrancas?'+query,{headers:{Authorization:'Bearer '+await token(),...(account?{'x-conta-corrente':account}:{})}});
 if(!Array.isArray(raw.cobrancas))throw Error('Formato de resposta inesperado. Consulte pelo UUID.');
 return raw.cobrancas.map(x=>x.cobranca||x).filter(x=>uuid.test(x.codigoSolicitacao)&&String(x.seuNumero)===reference.trim()).slice(0,30).map(x=>({code:x.codigoSolicitacao,reference:x.seuNumero,amount:toCents(x.valorNominal),due:x.dataVencimento,status:x.situacao}));
}
export async function monitorInter(storage,kind,result){
 try{await storage.setJSON('inter-monitor-'+kind,{at:new Date().toISOString(),checked:result.checked||0,received:result.received||0,failed:result.failed||0,review:result.review||0,remaining:result.remaining||0,error:!!result.error});}catch{}
}

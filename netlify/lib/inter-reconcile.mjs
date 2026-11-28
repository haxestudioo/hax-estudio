import https from 'node:https';
import {env} from './security.mjs';
import {booked,paidFor,validDate,validateManagement} from '../../public/admin/management-model.js';
import {readManagement,writeManagement} from '../functions/management.mjs';
const host='cdpj.partners.bancointer.com.br';
export const configuredInter=()=>!!(env('INTER_CLIENT_ID')&&env('INTER_CLIENT_SECRET')&&env('INTER_CERT_BASE64')&&env('INTER_KEY_BASE64'));
export const autoInter=()=>env('INTER_AUTO_RECONCILE')==='true';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let cached=null;
function request(path,{method='GET',headers={},body}={}){
 return new Promise((resolve,reject)=>{
  const req=https.request({hostname:host,path,method,headers,cert:Buffer.from(env('INTER_CERT_BASE64'),'base64'),key:Buffer.from(env('INTER_KEY_BASE64'),'base64'),rejectUnauthorized:true,timeout:5000},res=>{
   let raw='';res.setEncoding('utf8');res.on('data',chunk=>{raw+=chunk;if(raw.length>500000)req.destroy(Error('Resposta muito grande.'));});res.on('end',()=>{if(res.statusCode<200||res.statusCode>=300)return reject(Error('Inter HTTP '+res.statusCode));try{resolve(JSON.parse(raw));}catch{reject(Error('Resposta Inter inválida.'));}});
  });req.on('timeout',()=>req.destroy(Error('Tempo limite do Inter.')));req.on('error',reject);req.end(body);
 });
}
async function token(){
 if(cached&&cached.expires>Date.now()+60000)return cached.value;
 const body=new URLSearchParams({client_id:env('INTER_CLIENT_ID'),client_secret:env('INTER_CLIENT_SECRET'),grant_type:'client_credentials',scope:'boleto-cobranca.read'}).toString();
 const r=await request('/oauth/v2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Content-Length':Buffer.byteLength(body)},body});
 if(!r.access_token)throw Error('Token não recebido.');cached={value:r.access_token,expires:Date.now()+Number(r.expires_in||3600)*1000};return cached.value;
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
 data.receipts.push({id,contractId:c.id,installmentId:p.id,date,amount,notes:'Banco Inter · cobrança confirmada pela API',source:'inter'});
 return true;
}
export async function reconcileInter(storage,{lookup=lookupInter,limit=3}={}){
 const {data,revision}=await readManagement(storage),next=structuredClone(data);
 const candidates=next.contracts.filter(booked).flatMap(c=>c.installments.filter(p=>p.interCode&&paidFor(next,c.id,p.id)<p.amount).map(p=>({c,p}))).sort((a,b)=>(a.p.interCheckedAt||'').localeCompare(b.p.interCheckedAt||'')).slice(0,limit);
 let checked=0,received=0,failed=0,review=0;
 for(const {c,p} of candidates){
  try{const result=await lookup(p.interCode);if(applyInter(next,c,p,result))received++;checked++;if(p.interReview)review++;}
  catch{failed++;p.interCheckedAt=new Date().toISOString();p.interReview='Não foi possível consultar. Confira a referência e a configuração.';}
 }
 if(candidates.length){validateManagement(next);await writeManagement(storage,next,revision);}
 return {checked,received,failed,review};
}

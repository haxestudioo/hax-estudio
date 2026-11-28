import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,monthSummary,freelancerPayments,validateManagement,syncTeamExpenses,forecast,centerSummary,availabilityIndex,paidFor} from '../public/admin/management-model.js';
import {applyInter,webhookCodes,webhookAuthorized,pendingInter} from '../netlify/lib/inter-reconcile.mjs';
import {handleWebhook} from '../netlify/functions/inter-webhook.mjs';
function fixture(){
 const d=blank();d.clients.push({id:'c',name:'Cliente',phone:'',email:'',notes:''});
 d.freelancers.push({id:'f',name:'Parceiro',role:'Foto',phone:'',rate:60000,notes:''});
 const c={id:'a',clientId:'c',plan:'Romance',amount:249000,signedOn:'2026-11-28',eventDate:'2027-01-01',endDate:'2027-01-02',start:'18:00',end:'01:00',location:'',notes:'',status:'confirmed',team:[{id:'f',rate:60000}],installments:[{id:'p',due:'2026-12-10',amount:249000,method:'boleto',interCode:'123e4567-e89b-12d3-a456-426614174000'}]};
 d.contracts.push(c);return {d,c,p:c.installments[0]};
}
test('Receitas avulsas independentes de Supabase e estorno no mês real',()=>{
 const d=blank();d.otherIncome.push({id:'x',date:'2026-11-30',amount:30000,description:'Venda avulsa',center:'photo',voidedOn:'2026-12-01'});validateManagement(d);assert.equal(monthSummary(d,'2026-11','2026-12-02').income,30000);assert.equal(monthSummary(d,'2026-12','2026-12-02').income,-30000);assert.equal(monthSummary(d,'2026-12','2026-12-02').cashBalance,0);
});
test('Inter: baixa exata e idempotente; divergência exige revisão',()=>{
 const {d,c,p}=fixture(),r={cobranca:{codigoSolicitacao:p.interCode,situacao:'RECEBIDO',valorTotalRecebido:'2490.00',valorNominal:'2490.00',dataSituacao:'2026-12-10'}};
 assert.equal(applyInter(d,c,p,{cobranca:{...r.cobranca,valorTotalRecebido:'2489.00'}},'2026-12-11T00:00:00Z','2026-12-11'),false);assert(p.interReview);
 assert.equal(applyInter(d,c,p,r,'2026-12-11T00:00:00Z','2026-12-11'),true);
 assert.equal(applyInter(d,c,p,r,'2026-12-11T00:00:00Z','2026-12-11'),false);
 assert.equal(d.receipts.length,1);validateManagement(d);
 const s=monthSummary(d,'2026-12','2026-12-11');assert.equal(s.serviceIncome,249000);
});
test('Cachê pago parcialmente fica em aberto',()=>{
 const {d}=fixture();d.expenses.push({id:'e',description:'Cachê',category:'freelancer',amount:20000,due:'2027-01-01',paidOn:'2027-01-01',contractId:'a',freelancerId:'f'});
 validateManagement(d);const [r]=freelancerPayments(d,'2027-01');assert.equal(r.status,'partial');assert.equal(r.remaining,40000);assert.equal(monthSummary(d,'2027-01','2027-01-02').byCategory.freelancer,20000);
});

test('webhook filtra estados, deduplica UUID e só consulta parcelas pendentes vinculadas',()=>{
 const {d,c,p}=fixture();const r={codigoSolicitacao:p.interCode,situacao:'RECEBIDO'};
 assert.deepEqual(webhookCodes([r,r,{situacao:'A_RECEBER',codigoSolicitacao:p.interCode}]),[p.interCode]);
 assert.deepEqual(webhookCodes({situacao:'A_RECEBER'}),[]);
 assert.throws(()=>webhookCodes({situacao:'RECEBIDO',codigoSolicitacao:'invalid'}));
 assert.equal(pendingInter(d,{codes:['123e4567-e89b-12d3-a456-426614174001']}).length,0);
 assert.equal(pendingInter(d,{codes:[p.interCode]}).length,1);
 applyInter(d,c,p,{cobranca:{...r,valorTotalRecebido:'2490.00',valorNominal:'2490.00',dataSituacao:'2026-12-10'}},'2026-12-11T00:00:00Z','2026-12-11');
 assert.equal(pendingInter(d,{codes:[p.interCode]}).length,0);
 assert(webhookAuthorized('a'.repeat(64),'a'.repeat(64)));assert(!webhookAuthorized('b'.repeat(64),'a'.repeat(64)));
});
test('webhook ignora chamadas não autorizadas, ambientes de teste e estados irrelevantes; falhas retornam 503',async()=>{
 const key='a'.repeat(64),ctx={deploy:{context:'production'}},r={codigoSolicitacao:'123e4567-e89b-12d3-a456-426614174000',situacao:'RECEBIDO'};
 let calls=0,fail=false;
 const deps={authorize:v=>v===key,configured:()=>true,getStorage:()=>({}),reconcile:async(_s,{codes})=>{calls++;assert.deepEqual(codes,[r.codigoSolicitacao]);return {failed:fail?1:0,remaining:0};}};
 const req=(body,token=key)=>new Request('https://hax.test/api/inter-webhook/'+token,{method:'POST',body:JSON.stringify(body)});
 assert.equal((await handleWebhook(req(r,'b'.repeat(64)),ctx,deps)).status,404);
 assert.equal((await handleWebhook(req(r),{deploy:{context:'branch-deploy'}},deps)).status,404);
 assert.equal((await handleWebhook(req({situacao:'A_RECEBER'}),ctx,deps)).status,204);assert.equal(calls,0);
 assert.equal((await handleWebhook(req([r,r]),ctx,deps)).status,204);assert.equal(calls,1);
 fail=true;assert.equal((await handleWebhook(req(r),ctx,deps)).status,503);
});

test('compromissos automáticos e pagamento parcial sem duplicação',()=>{
 const {d,c}=fixture();let n=0;const sync=()=>syncTeamExpenses(d,()=>String(++n),'2026-11-28');
 sync();sync();assert.equal(d.expenses.length,1);assert.equal(d.expenses[0].amount,60000);
 d.expenses[0].amount=20000;d.expenses[0].paidOn='2026-11-28';sync();assert.equal(d.expenses.find(x=>!x.paidOn).amount,40000);
 c.status='cancelled';sync();assert.equal(d.expenses.filter(x=>!x.paidOn&&!x.voidedOn).length,0);assert.equal(d.expenses[0].amount,20000);
});
test('projeção, centro de atividade, agenda',()=>{
 const {d,c}=fixture();c.center='photo';syncTeamExpenses(d,()=> 'team','2026-11-28');
 assert.equal(forecast(d,'2026-11','2026-11-28')[1].income,249000);
 assert.equal(availabilityIndex(d)['2027-01-01'],'busy');
 d.otherIncome.push({id:'x',date:'2026-11-28',amount:25000,description:'Extra',center:'photo'});assert.equal(centerSummary(d,'2026-11').find(x=>x.center==='photo').income,25000);
});

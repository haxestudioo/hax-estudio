import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,monthSummary,freelancerPayments,validateManagement} from '../public/admin/management-model.js';
import {aggregatePhotos} from '../netlify/lib/management-photos.mjs';
import {applyInter} from '../netlify/lib/inter-reconcile.mjs';
function fixture(){
 const d=blank();d.clients.push({id:'c',name:'Cliente',phone:'',email:'',notes:''});
 d.freelancers.push({id:'f',name:'Parceiro',role:'Foto',phone:'',rate:60000,notes:''});
 const c={id:'a',clientId:'c',plan:'Romance',amount:249000,signedOn:'2026-11-28',eventDate:'2027-01-01',endDate:'2027-01-02',start:'18:00',end:'01:00',location:'',notes:'',status:'confirmed',team:[{id:'f',rate:60000}],installments:[{id:'p',due:'2026-12-10',amount:249000,method:'boleto',interCode:'123e4567-e89b-12d3-a456-426614174000'}]};
 d.contracts.push(c);return {d,c,p:c.installments[0]};
}
test('HAX Fotos: data de confirmação de Brasília, pendências e estornos separados',()=>{
 const photos=aggregatePhotos([{status:'approved',total_cents:2000,paid_at:'2026-12-01T01:00:00Z'},{status:'pending',total_cents:500,paid_at:null},{status:'refunded',total_cents:300,paid_at:'2026-12-01T03:00:00Z'}]);
 assert.deepEqual(photos.days,[{date:'2026-11-30',amount:2000,count:1}]);assert.equal(photos.exceptions.length,1);
 const s=monthSummary(blank(),'2026-11','2026-12-02',photos);assert.equal(s.photoIncome,2000);assert.equal(s.income,2000);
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

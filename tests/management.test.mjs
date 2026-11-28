import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,schedule,validateManagement,monthSummary,occupiedDates,teamConflict,contractSummary} from '../public/admin/management-model.js';
test('parcelas preservam centavos e vencimento no último dia do mês',()=>{
 const p=schedule(10001,3,'2027-01-31','boleto');
 assert.deepEqual(p.map(x=>x.due),['2027-01-31','2027-02-28','2027-03-31']);
 assert.equal(p.reduce((s,x)=>s+x.amount,0),10001);
});
test('venda, recebimento parcial, despesas e capacidade não se confundem',()=>{
 const d=blank();d.clients.push({id:'c',name:'Cliente',phone:'',email:'',notes:''});
 d.freelancers.push({id:'f',name:'Parceiro',role:'Foto',phone:'',rate:60000,notes:''});
 const c={id:'a',clientId:'c',plan:'Romance',amount:249000,signedOn:'2026-11-28',eventDate:'2027-01-01',endDate:'2027-01-02',start:'18:00',end:'01:00',location:'',notes:'',status:'confirmed',team:[{id:'f',rate:60000}],installments:[{id:'p',due:'2026-12-10',amount:249000,method:'boleto'}]};
 d.contracts.push(c);d.receipts.push({id:'r',contractId:'a',installmentId:'p',date:'2026-12-01',amount:100000,notes:''});
 d.expenses.push({id:'e',description:'Diária',category:'freelancer',amount:60000,due:'2027-01-01',paidOn:'',contractId:'a',freelancerId:'f'});
 validateManagement(d);
 const margin=contractSummary(d,c);assert.equal(margin.teamBudget,60000);assert.equal(margin.received,100000);assert.equal(margin.paid,0);
 assert.equal(monthSummary(d,'2026-11','2026-12-02').sold,249000);
 const m=monthSummary(d,'2026-12','2026-12-02');
 assert.equal(m.income,100000);assert.equal(m.out,0);assert.equal(m.receivable,149000);assert.equal(m.reserve,10000);
 assert.deepEqual(occupiedDates(d,'2027-01'),{'2027-01-01':'busy','2027-01-02':'busy'});
 assert.equal(teamConflict(d,{...c,id:'b'}).length,1);
 d.settings.capacity=2;assert.deepEqual(occupiedDates(d,'2027-01'),{});
 d.receipts[0].amount=250000;assert.throws(()=>validateManagement(d));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,schedule,validateManagement,monthSummary,occupiedDates,teamConflict,contractSummary,standardSchedule,firstBoletoDate,maxBoletoInstallments,entryProgress,confirmPaidEntries,receiptMethod,paymentDeadline,contractFinancial,amendContract,cancelContract,amendmentBase,bookingInterval,dateCapacityConflict,availabilityIndex,commercialSummary,filterContracts,eventOnDay,syncTeamExpenses,estimateFee,effectiveFee,validatePaymentTerms,centerSummary,fundBalances,fundPlan,freeCashAt,validateNewFundMovements} from '../public/admin/management-model.js';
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

test('condição padrão: entrada de 30%, saldo até 10 boletos e vencimentos limitados',()=>{
 const signed='2026-11-28',event='2027-04-10';
 assert.equal(firstBoletoDate(signed,event),'2026-12-28');
 assert.equal(maxBoletoInstallments('2026-12-28',event,signed),4);
 assert.equal(maxBoletoInstallments('2026-12-10',event,signed),5);
 const rows=standardSchedule(619000,signed,event,5,'2026-12-10','pix');
 assert.equal(rows[0].amount,185700);assert.equal(rows[1].amount,86660);assert.equal(rows.at(-1).due,event);
 assert.throws(()=>standardSchedule(619000,signed,event,6,'2026-12-10','pix'));
 assert.throws(()=>standardSchedule(619000,signed,'2028-04-10',11,'2026-12-10','pix'));
 assert.equal(standardSchedule(249001,signed,event,5,'2026-12-10','cartao').reduce((s,x)=>s+x.amount,0),249001);
 const soon='2026-12-01';assert.equal(standardSchedule(100000,signed,soon,1,firstBoletoDate(signed,soon))[1].due,soon);
});
test('entrada manual parcial e integral; confirmação só sem conflito de capacidade',()=>{
 const d=blank(),signed='2026-11-28',event='2027-04-10';d.clients.push({id:'c',name:'Cliente',phone:'',email:'',notes:''});
 const c={id:'a',clientId:'c',plan:'Legado',amount:619000,signedOn:signed,eventDate:event,endDate:event,start:'16:00',end:'22:00',location:'',notes:'',status:'awaiting_entry',paymentPlan:'standard',team:[],installments:standardSchedule(619000,signed,event,5,'2026-12-10').map((p,i)=>({...p,id:'p'+i}))};
 d.contracts.push(c);validateManagement(d);assert.equal(confirmPaidEntries(d).confirmed.length,0);
 d.receipts.push({id:'r1',contractId:'a',installmentId:'p0',date:signed,amount:100000,notes:'',source:'manual',method:'pix'});
 assert.equal(entryProgress(d,c).remaining,85700);assert.equal(confirmPaidEntries(d).confirmed.length,0);
 d.receipts.push({id:'r2',contractId:'a',installmentId:'p0',date:signed,amount:85700,notes:'',source:'manual',method:'cartao'});
 validateManagement(d);assert.deepEqual(confirmPaidEntries(d).confirmed,['a']);assert.equal(receiptMethod(d,d.receipts[1]),'cartao');
 assert.equal(monthSummary(d,'2026-11',signed).income,185700);assert.equal(monthSummary(d,'2026-11',signed).receivable,433300);
 d.receipts.push({id:'r3',contractId:'a',installmentId:'p0',date:signed,amount:1,notes:'',source:'manual',method:'pix'});assert.throws(()=>validateManagement(d));d.receipts.pop();
 const b={...c,id:'b',status:'awaiting_entry',installments:c.installments.map((p,i)=>({...p,id:'q'+i}))};d.contracts.push(b);
 d.receipts.push({id:'r4',contractId:'b',installmentId:'q0',date:signed,amount:185700,notes:'',source:'manual',method:'pix'});validateManagement(d);assert.deepEqual(confirmPaidEntries(d).review,['b']);assert.equal(b.status,'awaiting_entry');
});

test('serviço livre, renegociação e cancelamento preservam pagamentos e obrigações',()=>{
 const d=blank();d.clients.push({id:'c',name:'Cliente',phone:'',email:'',notes:''});let n=0;const uid=()=>String(++n);
 const c={id:'free',clientId:'c',plan:'Ensaio gestante',amount:75000,signedOn:'2026-11-28',eventDate:'2026-12-01',endDate:'2026-12-01',start:'14:00',end:'15:00',location:'',notes:'',status:'confirmed',paymentPlan:'free',team:[],installments:[{id:'p',amount:75000,due:'2027-01-01',method:'pix'}]};
 d.contracts.push(c);validateManagement(d);d.receipts.push({id:'r',contractId:'free',installmentId:'p',amount:20000,date:'2026-11-28',notes:'',source:'manual',method:'cartao'});
 const updated=amendContract(d,c,{amount:90000,rows:[{amount:70000,due:'2027-02-01',method:'pix'}],reason:'Extra',date:'2026-11-28',uid});d.contracts[0]=updated;validateManagement(d);
 assert.equal(contractFinancial(d,updated,'2026-11-28').received,20000);assert.equal(contractFinancial(d,updated,'2026-11-28').remaining,70000);
 const cancelled=cancelContract(d,updated,{retention:5000,reason:'Acordo',date:'2026-11-28',due:'2026-12-01',method:'pix',uid});d.contracts[0]=cancelled;validateManagement(d);assert.equal(contractFinancial(d,cancelled,'2026-11-28').refundPending,15000);
 assert.equal(monthSummary(d,'2026-11','2026-11-28').income,20000);assert.equal(paymentDeadline('2027-04-10',7),'2027-04-03');
});

test('agenda por horário, dia inteiro e serviços sem evento',()=>{
 const d=blank();d.clients.push({id:'c',name:'João',phone:'',email:'',notes:''});d.freelancers.push({id:'f',name:'Freela',role:'Foto',phone:'',notes:'',rate:10000});
 const c={id:'a',clientId:'c',plan:'Gestante',amount:50000,signedOn:'2026-11-28',eventDate:'2026-12-10',endDate:'2026-12-10',start:'09:00',end:'11:00',location:'',notes:'',status:'confirmed',paymentPlan:'free',bookingMode:'time',team:[{id:'f',rate:10000}],installments:[{id:'p',amount:50000,due:'2026-12-10',method:'pix'}]};
 d.contracts.push(c);validateManagement(d);
 const adjacent={...c,id:'b',start:'11:00',end:'12:30'},over={...c,id:'over',start:'10:00',end:'12:00'};
 assert.equal(dateCapacityConflict(d,adjacent),false);assert.equal(teamConflict(d,adjacent).length,0);
 assert.equal(dateCapacityConflict(d,over),true);assert.equal(teamConflict(d,over).length,1);
 assert.equal(dateCapacityConflict(d,{...adjacent,bookingMode:'day'}),true);
 assert.equal(availabilityIndex(d)['2026-12-10'],'unknown');
 const no={...c,id:'none',plan:'Edição',eventDate:'',endDate:'',start:'',end:'',bookingMode:'none',deliveryDue:'2026-12-20',installments:[{...c.installments[0],id:'np'}]};
 d.contracts.push(no);validateManagement(d);assert.equal(bookingInterval(no),null);assert.equal(dateCapacityConflict(d,no),false);assert.equal(eventOnDay(no,'2026-12-20'),false);
 let n=0;syncTeamExpenses(d,()=>String(++n),'2026-11-28');validateManagement(d);assert.equal(d.expenses.find(x=>x.contractId==='none').due,'2026-12-20');
 d.settings.capacity=2;assert.equal(dateCapacityConflict(d,over),false);
});
test('conversão por coorte de orçamento, origem e pesquisa por cliente',()=>{
 const d=blank();d.clients.push({id:'c',name:'João',phone:'',email:'',notes:''});
 const c={id:'a',clientId:'c',plan:'Ensaio',amount:50000,signedOn:'2026-11-28',eventDate:'2026-12-10',endDate:'2026-12-10',start:'09:00',end:'11:00',location:'',notes:'',status:'confirmed',paymentPlan:'free',bookingMode:'time',team:[],installments:[{id:'p',amount:50000,due:'2026-12-10',method:'pix'}],origin:'instagram_ads',quoteOn:'2026-11-20',closedOn:'2026-11-28',center:'photo'};
 d.contracts.push(c,{...c,id:'b',status:'lead',quoteOn:'2026-11-22',closedOn:'',origin:'google',installments:[{...c.installments[0],id:'p2'}]});validateManagement(d);
 const s=commercialSummary(d,'2026-11');assert.equal(s.quotes,2);assert.equal(s.converted,1);assert.equal(s.conversion,.5);assert.equal(s.ticket,50000);assert.equal(s.byOrigin.find(x=>x.key==='instagram_ads').count,1);
 assert.equal(filterContracts(d,{query:'joao',center:'photo'},'2026-11-28').length,2);assert.equal(filterContracts(d,{origin:'google',status:'lead'},'2026-11-28').length,1);assert.equal(filterContracts(d,{finance:'late'},'2026-12-11').length,1);
});

test('taxas vinculadas, correção, estornos e caixa líquido',()=>{
 const d=blank(),date='2026-11-28',amount=100000;
 const fee=estimateFee(d,{channel:'mp_credit',amount,date,parts:6});
 assert.equal(fee.amount,14940);assert.equal(estimateFee(d,{channel:'mp_credit',amount,date,parts:6,sellerInterest:false}).amount,4980);
 assert.equal(estimateFee(d,{channel:'inter_credit',amount,date,parts:6}).amount,null);
 assert.equal(estimateFee(d,{channel:'inter_credit',amount,date,parts:6,manualAmount:7500}).amount,7500);
 const hax={id:'h',description:'HAX Fotos',center:'hax',date,amount:10000,fee:estimateFee(d,{channel:'hax_pix',amount:10000,date})};d.otherIncome.push(hax);
 assert.equal(hax.fee.amount,99);validateManagement(d);
 let s=monthSummary(d,'2026-11',date);assert.equal(s.income,10000);assert.equal(s.fees,99);assert.equal(s.netIncome,9901);assert.equal(s.cashBalance,9901);assert.equal(s.cashResult,9901);assert.equal(s.operatingExpenses,0);assert.equal(centerSummary(d,'2026-11').find(r=>r.center==='hax').result,9901);
 hax.feeCorrection={amount:100,date,reason:'Extrato'};validateManagement(d);assert.equal(effectiveFee(hax),100);assert.equal(monthSummary(d,'2026-11',date).cashBalance,9900);
 hax.voidedOn='2026-12-01';assert.equal(monthSummary(d,'2026-12','2026-12-02').cashBalance,-100);
 hax.feeRefunded=true;validateManagement(d);assert.equal(monthSummary(d,'2026-12','2026-12-02').cashBalance,0);
 assert.equal(estimateFee(d,{channel:'inter_boleto',amount,date,extraUsed:30}).amount,249);assert.equal(estimateFee(d,{channel:'inter_boleto_pix',amount,date,extraUsed:30}).amount,99);assert.equal(estimateFee(d,{channel:'inter_boleto',amount,date}).amount,0);
});
test('entrada abaixo ou acima de 30%, boletos desiguais e pagamento integral',()=>{
 const signedOn='2026-11-28',eventDate='2027-04-10',c={paymentPlan:'standard',amount:500000,signedOn,eventDate,installments:[{kind:'entry',amount:200000,due:signedOn,method:'pix'},{kind:'balance',amount:100000,due:'2027-01-10',method:'boleto'},{kind:'balance',amount:200000,due:'2027-03-15',method:'boleto'}]};
 validatePaymentTerms(c);const lower={...c,installments:[{...c.installments[0],amount:100000},c.installments[1],{...c.installments[2],amount:300000}]};validatePaymentTerms(lower);assert.throws(()=>validatePaymentTerms({...c,installments:[{...c.installments[0],amount:0},c.installments[1],{...c.installments[2],amount:400000}]}));assert.throws(()=>validatePaymentTerms({...c,installments:[{...c.installments[0],amount:100000},...c.installments.slice(1)]}));assert.throws(()=>validatePaymentTerms({...c,installments:[...c.installments.slice(0,2),{...c.installments[2],due:'2027-04-11'}]}));
 validatePaymentTerms({...c,installments:[{...c.installments[0],amount:c.amount}]});
});


test('reservas de novembro são metas de dezembro e só os aportes reais reduzem caixa livre',()=>{
 const d=blank(),today='2026-12-01';
 d.otherIncome.push({id:'nov',amount:290000,date:'2026-11-20',description:'Receita de novembro',center:'general'});
 // Usar um centro válido independentemente das demais regras do catálogo.
 const plan=fundPlan(d,'2026-11',today);assert.equal(plan.reserve.target,29000);assert.equal(plan.provision.target,23200);
 d.expenses.push({id:'fixed',category:'fixed',description:'Fixos de dezembro',amount:210000,due:today,paidOn:today});
 let m=monthSummary(d,'2026-12',today);
 assert.equal(m.closingCash,80000);assert.equal(m.previousPlan.reserve.pending,29000);assert.equal(m.fundBalance.reserve,0);
 const a={id:'a1',fund:'reserve',kind:'deposit',amount:29000,date:today,sourceMonth:'2026-11',notes:''};
 const b={id:'a2',fund:'provision',kind:'deposit',amount:10000,date:today,sourceMonth:'2026-11',notes:''};
 d.fundMovements.push(a,b);validateNewFundMovements(d,[],today);
 m=monthSummary(d,'2026-12',today);
 assert.equal(m.closingCash,41000);assert.equal(m.totalClosingCash,80000);assert.equal(m.priorFundUsed,39000);assert.equal(m.priorCashRemaining,41000);assert.equal(m.previousPlan.reserve.pending,0);assert.equal(m.previousPlan.provision.pending,13200);
 assert.deepEqual(fundBalances(d,today),{reserve:29000,provision:10000});assert.equal(freeCashAt(d,today),41000);
 assert.equal(monthSummary(d,'2026-11',today).closingCash,290000);
 d.fundMovements.push({id:'a3',fund:'reserve',kind:'release',amount:9000,date:'2026-12-02',sourceMonth:'',notes:'Retorno'});
 assert.equal(freeCashAt(d,'2026-12-02'),50000);assert.equal(fundBalances(d,'2026-12-02').reserve,20000);
 assert.equal(fundPlan(d,'2026-11','2026-12-02').reserve.deposited,29000);
 assert.equal(monthSummary(d,'2026-12','2026-12-02').totalClosingCash,80000);
});
test('bloqueia aporte sem caixa e competência futura, e resgate sem saldo',()=>{
 const d=blank(),today='2026-12-01';
 d.settings.openingBalance=10000;
 const a={id:'a',fund:'reserve',kind:'deposit',amount:11000,date:today,sourceMonth:'2026-11',notes:''};
 d.fundMovements.push(a);assert.throws(()=>validateNewFundMovements(d,[],today),/insuficiente/);
 a.amount=10000;validateManagement(d);validateNewFundMovements(d,[],today);
 d.fundMovements.push({id:'b',fund:'reserve',kind:'release',amount:10001,date:today,sourceMonth:'',notes:''});
 assert.throws(()=>validateManagement(d),/Resgate superior/);d.fundMovements.pop();
 a.sourceMonth='2026-12';assert.throws(()=>validateManagement(d),/Competência/);
});

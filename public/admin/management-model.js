// Valores monetários em centavos. Sem conexão com bancos ou emissão de boletos.
export const defaults={salary:300000,fixed:50000,monthlyContracts:4,reserve:10,provision:8,profit:15,capacity:1,openingBalance:0,settlementDays:0};
export const categories={freelancer:'Freelancers',materials:'Materiais',rental:'Aluguel de equipamentos',transport:'Deslocamento',food:'Alimentação',editing:'Edição terceirizada',equipment:'Compra/manutenção de equipamentos',adobe:'Adobe',traffic:'Tráfego pago',das:'DAS / impostos',hosting:'Hospedagem / serviços',fixed:'Outros custos fixos',salary:'Retirada do titular',fees:'Taxas financeiras',refund:'Devoluções a clientes',other:'Outros'};
export const blank=()=>({version:1,settings:{...defaults},clients:[],freelancers:[],contracts:[],expenses:[],receipts:[],otherIncome:[],fundMovements:[],audit:[]});
const ok=(condition,msg)=>{if(!condition)throw Error(msg);};
export const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const validTime=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(v);
const str=(v,n=500)=>typeof v==='string'&&v.length<=n;
const cash=(v,min=0)=>Number.isSafeInteger(v)&&v>=min&&v<=10000000000;
const list=(v,n=5000)=>Array.isArray(v)&&v.length<=n;
export function validateManagement(d){
 ok(d&&d.version===1&&d.settings,'Gestão inválida.');
 const s=d.settings;if(s.fees!==undefined)validateFeeSettings(feeSettings(d));if(s.settlementDays===undefined)s.settlementDays=0;ok(Number.isInteger(s.settlementDays)&&s.settlementDays>=0&&s.settlementDays<=30,'Prazo de quitação inválido.');
 for(const k of ['salary','fixed'])ok(cash(s[k]),'Meta financeira inválida.');
 ok(Number.isSafeInteger(s.openingBalance)&&Math.abs(s.openingBalance)<=10000000000,'Saldo inicial inválido.');
 for(const k of ['monthlyContracts','capacity'])ok(Number.isInteger(s[k])&&s[k]>=1&&s[k]<=100,'Capacidade inválida.');
 for(const k of ['reserve','provision','profit'])ok(Number.isFinite(s[k])&&s[k]>=0&&s[k]<=80,'Percentual inválido.');
 ok(s.reserve+s.provision+s.profit<100,'Percentuais devem somar menos de 100%.');
 for(const k of ['clients','freelancers','contracts','expenses','receipts']){ok(list(d[k]),'Lista inválida: '+k);const seen=new Set();for(const row of d[k]){ok(row&&id(row.id)&&!seen.has(row.id),'ID inválido ou duplicado.');seen.add(row.id);}}
 const interCodes=new Set(),referenceCodes=new Set();
 for(const k of ['otherIncome','fundMovements','audit'])if(d[k]===undefined)d[k]=[];
 ok(list(d.otherIncome)&&list(d.audit,500),'Histórico inválido.');
 validateFunds(d);
 const extraIds=new Set();for(const x of d.otherIncome){ok(id(x.id)&&!extraIds.has(x.id)&&cash(x.amount,1)&&validDate(x.date)&&str(x.description,500)&&Object.hasOwn(centers,x.center),'Receita avulsa inválida.');extraIds.add(x.id);}
 for(const x of d.audit)ok(id(x.id)&&str(x.at,40)&&str(x.action,80)&&str(x.entity,80)&&str(x.recordId,80),'Histórico inválido.');
 const clients=new Set(d.clients.map(x=>x.id)),people=new Set(d.freelancers.map(x=>x.id)),contracts=new Map(d.contracts.map(x=>[x.id,x]));
 for(const x of d.clients)ok(str(x.name,160)&&x.name.trim()&&str(x.phone,80)&&str(x.email,200)&&str(x.notes,4000),'Cliente inválido.');
 for(const x of d.freelancers)ok(str(x.name,160)&&x.name.trim()&&str(x.role,120)&&str(x.phone,80)&&cash(x.rate)&&str(x.notes,4000),'Freelancer inválido.');
 for(const x of d.contracts){
  ok(clients.has(x.clientId)&&str(x.plan,200)&&x.plan.trim()&&cash(x.amount,x.status==='cancelled'?0:1)&&validDate(x.signedOn)&&validBooking(x)&&str(x.location,500)&&str(x.notes,8000)&&['lead','awaiting_entry','awaiting_review','confirmed','completed','cancelled'].includes(x.status),'Contrato inválido: confira cliente, valor, datas e horários.');
  if(x.services!==undefined)ok(list(x.services,30)&&x.services.length>=1&&x.services.every(v=>str(v.name,200)&&v.name.trim()&&cash(v.amount)&&(!v.catalog||str(v.catalog,100))), 'Serviços inválidos.');
  if(x.services?.length&&!x.amendment&&!x.cancellation)ok(x.services.reduce((a,v)=>a+v.amount,0)===x.amount,'Os serviços devem somar o valor do contrato.');
  if(x.origin!==undefined)ok(Object.hasOwn(origins,x.origin),'Origem inválida.');if(x.originNote!==undefined)ok(str(x.originNote,200),'Origem inválida.');if(x.quoteOn)ok(validDate(x.quoteOn),'Data do orçamento inválida.');if(x.closedOn)ok(validDate(x.closedOn),'Data de fechamento inválida.');
  ok(list(x.team,100)&&new Set(x.team.map(t=>t.id)).size===x.team.length&&x.team.every(t=>people.has(t.id)&&cash(t.rate)),'Equipe inválida.');
  ok(list(x.installments,120)&&(x.installments.length||x.status==='cancelled')&&new Set(x.installments.map(p=>p.id)).size===x.installments.length&&x.installments.every(p=>id(p.id)&&validDate(p.due)&&cash(p.amount,1)&&['boleto','pix','cartao','dinheiro','transferencia','outro'].includes(p.method))&&x.installments.filter(p=>!p.retired).reduce((a,p)=>a+p.amount,0)===x.amount,'As parcelas devem somar o valor do contrato.');
  if(x.paymentPlan!==undefined)ok(['standard','free'].includes(x.paymentPlan),'Condição de pagamento inválida.');if(x.paymentPlan==='standard'||x.paymentPlan==='free')validatePaymentTerms(x);
  if(x.settlementDays!==undefined)ok(Number.isInteger(x.settlementDays)&&x.settlementDays>=0&&x.settlementDays<=30,'Prazo de quitação inválido.');
  if(x.amendment)ok(str(x.amendment.reason,500)&&validDate(x.amendment.date)&&cash(x.amendment.originalAmount),'Alteração contratual inválida.');
  if(x.cancellation)ok(x.status==='cancelled'&&cash(x.cancellation.retention)&&cash(x.cancellation.originalAmount)&&validDate(x.cancellation.date)&&str(x.cancellation.reason,500)&&cash(x.cancellation.refund),'Cancelamento inválido.');
  if(x.center!==undefined)ok(Object.hasOwn(centers,x.center),'Centro inválido.');if(x.production!==undefined)ok(Object.hasOwn(stages,x.production),'Etapa inválida.');if(x.deliveryDue)ok(validDate(x.deliveryDue),'Prazo inválido.');if(x.productionNotes!==undefined)ok(str(x.productionNotes,4000),'Observações inválidas.');
  for(const p of x.installments){const reference=installmentReference(x,p);ok(!referenceCodes.has(reference),'Referência de parcela duplicada.');referenceCodes.add(reference);if(p.interRelease)ok(str(p.interRelease.code,80)&&str(p.interRelease.reason,500)&&validDate(p.interRelease.date),'Desvinculação inválida.');if(p.retired)ok(!p.interCode&&paidFor(d,x.id,p.id)===0,'Parcela histórica inválida.');if(p.interCode){ok(p.method==='boleto'&&typeof p.interCode==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.interCode)&&!interCodes.has(p.interCode.toLowerCase()),'Código Inter inválido ou já vinculado a outra parcela.');interCodes.add(p.interCode.toLowerCase());}for(const k of ['interStatus','interReview','interCheckedAt'])if(p[k]!==undefined)ok(str(p[k],500),'Registro de conciliação inválido.');}
 }
 for(const x of d.expenses)ok(Object.hasOwn(categories,x.category)&&str(x.description,500)&&x.description.trim()&&cash(x.amount,1)&&validDate(x.due)&&(!x.paidOn||validDate(x.paidOn))&&(!x.contractId||contracts.has(x.contractId))&&(!x.freelancerId||people.has(x.freelancerId)),'Despesa inválida.');
 for(const x of d.expenses){if(x.center!==undefined)ok(Object.hasOwn(centers,x.center),'Centro inválido.');if(x.paymentMethod!==undefined)ok(str(x.paymentMethod,80),'Forma inválida.');if(x.reference!==undefined)ok(str(x.reference,500),'Referência inválida.');}
 for(const x of [...d.receipts,...d.expenses,...d.otherIncome])if(x.voidedOn)ok(validDate(x.voidedOn)&&(!x.date||x.voidedOn>=x.date)&&(!x.paidOn||x.voidedOn>=x.paidOn),'Estorno inválido.');
 for(const x of [...d.receipts,...d.otherIncome]){if(x.fee!==undefined){const f=x.fee;ok(f&&Object.hasOwn(feeChannels,f.channel)&&Number.isInteger(f.parts)&&f.parts>=1&&f.parts<=18&&(f.amount===null||cash(f.amount)&&f.amount<=x.amount)&&['estimate','manual','bank'].includes(f.source)&&str(f.note,500),'Taxa financeira inválida.');}if(x.feeCorrection!==undefined)ok(x.fee&&cash(x.feeCorrection.amount)&&x.feeCorrection.amount<=x.amount&&validDate(x.feeCorrection.date)&&str(x.feeCorrection.reason,500)&&x.feeCorrection.reason.trim(),'Correção da tarifa inválida.');if(x.feeRefunded!==undefined)ok(typeof x.feeRefunded==='boolean'&&(!x.feeRefunded||!!x.voidedOn&&!!x.fee),'Estorno de tarifa inválido.');}
 const sums=new Map();
 for(const x of d.receipts){const p=contracts.get(x.contractId)?.installments.find(p=>p.id===x.installmentId);ok(p&&cash(x.amount,1)&&validDate(x.date)&&str(x.notes,500)&&(!x.source||['manual','inter'].includes(x.source))&&(!x.method||paymentMethods.includes(x.method))&&(x.source!=='inter'||!x.method||x.method==='boleto')&&(!x.reference||str(x.reference,500)),'Recebimento inválido.');const key=x.contractId+'/'+x.installmentId;const sum=(sums.get(key)||0)+(x.voidedOn?0:x.amount);ok(sum<=p.amount,'Recebimentos acima do valor da parcela.');sums.set(key,sum);}
 return d;
}
export function schedule(amount,count,first,method){
 ok(cash(amount,1)&&Number.isInteger(count)&&count>=1&&count<=120&&amount>=count&&validDate(first),'Confira valor, quantidade e primeiro vencimento.');
 const [y,m,day]=first.split('-').map(Number);
 return Array.from({length:count},(_,i)=>{const dt=new Date(Date.UTC(y,m-1+i,1));const end=new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,0)).getUTCDate();dt.setUTCDate(Math.min(day,end));return {due:dt.toISOString().slice(0,10),amount:Math.floor(amount/count)+(i<amount%count?1:0),method};});
}
export const booked=x=>['confirmed','completed'].includes(x.status);
export function paidFor(d,c,p){return d.receipts.filter(r=>!r.voidedOn&&r.contractId===c&&r.installmentId===p).reduce((a,r)=>a+r.amount,0);}
export const fundLabels={reserve:'Reserva da empresa',provision:'Provisão'};
export function previousMonth(month){
 const [y,m]=month.split('-').map(Number);
 return new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7);
}
const fundSign=x=>x.kind==='deposit'?x.amount:-x.amount;
const fundSum=(rows)=>rows.reduce((s,x)=>s+fundSign(x),0);
function fundRows(d){return d.fundMovements||[];}
export function fundBalances(d,cutoff){
 const rows=fundRows(d).filter(x=>x.date<=cutoff);
 return Object.fromEntries(Object.keys(fundLabels).map(k=>[k,fundSum(rows.filter(x=>x.fund===k))]));
}
export function validateFunds(d){
 const rows=fundRows(d),seen=new Set();
 ok(list(rows),'Lista de reservas inválida.');
 for(const x of rows){
  ok(x&&id(x.id)&&!seen.has(x.id)&&Object.hasOwn(fundLabels,x.fund)&&['deposit','release'].includes(x.kind)&&cash(x.amount,1)&&validDate(x.date)&&str(x.notes,500),'Movimentação de reserva inválida.');
  seen.add(x.id);
  ok(x.kind==='deposit'?typeof x.sourceMonth==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(x.sourceMonth)&&x.sourceMonth<x.date.slice(0,7):x.sourceMonth==='','Competência deve ser anterior à data do aporte.');
 }
 const balances={reserve:0,provision:0};
 for(const x of [...rows].sort((a,b)=>a.date.localeCompare(b.date))){
  balances[x.fund]+=fundSign(x);ok(balances[x.fund]>=0,'Resgate superior ao valor efetivamente guardado.');
 }
 return d;
}
function netReceivedForMonth(d,month){
 const inMonth=v=>v?.slice(0,7)===month;
 return [...d.receipts,...(d.otherIncome||[])].reduce((s,x)=>s+(inMonth(x.date)?x.amount:0)-(inMonth(x.voidedOn)?x.amount:0),0);
}
export function fundPlan(d,sourceMonth,today){
 const base=Math.max(0,netReceivedForMonth(d,sourceMonth));
 const rows=fundRows(d).filter(x=>x.kind==='deposit'&&x.sourceMonth===sourceMonth&&x.date<=today);
 return {sourceMonth,base,...Object.fromEntries(Object.keys(fundLabels).map(k=>{
  const target=Math.round(base*d.settings[k]/100),deposited=rows.filter(x=>x.fund===k).reduce((s,x)=>s+x.amount,0);
  return [k,{target,deposited,pending:Math.max(0,target-deposited),status:target===0?(deposited?'extra':'none'):deposited>=target?'complete':deposited?'partial':'pending'}];
 }))};
}
export function consolidatedCashAt(d,cutoff){
 const sum=(rows,key)=>rows.reduce((s,x)=>s+(x[key]&&x[key]<=cutoff?x.amount:0)-(x[key]&&x.voidedOn&&x.voidedOn<=cutoff?x.amount:0),0);
 return d.settings.openingBalance+sum(d.receipts,'date')+sum(d.otherIncome||[],'date')-sum(d.expenses,'paidOn')-sum(feeMovements(d),'date');
}
export function freeCashAt(d,cutoff){
 const b=fundBalances(d,cutoff);return consolidatedCashAt(d,cutoff)-b.reserve-b.provision;
}
// Verifica novos aportes sem impedir que despesas reais ou estornos posteriores revelem insuficiência de caixa.
export function validateNewFundMovements(d,previous=[],today){
 const old=new Set(previous.map(x=>x.id)),rows=fundRows(d);
 for(const x of rows){
  if(x.date>today)throw Error('Movimentação de reserva futura não permitida.');
 }
 const newRows=rows.filter(x=>!old.has(x.id)).sort((a,b)=>a.date.localeCompare(b.date));
 const working={...d,fundMovements:rows.filter(x=>old.has(x.id))};
 for(const x of newRows){
  if(x.kind==='deposit'&&x.amount>Math.max(0,freeCashAt(working,x.date)))throw Error('Caixa livre insuficiente na data informada. Registre somente o valor que conseguiu separar.');
  working.fundMovements.push(x);
 }
 return d;
}
export function monthSummary(d,month,today){
 const sum=(a,key='amount')=>a.reduce((s,x)=>s+x[key],0), inMonth=v=>v&&v.slice(0,7)===month;
 const net=(rows,dateKey,predicate=()=>true)=>sum(rows.filter(x=>predicate(x)&&inMonth(x[dateKey])))-sum(rows.filter(x=>predicate(x)&&x[dateKey]&&inMonth(x.voidedOn)));
 const serviceIncome=net(d.receipts,'date'),otherIncome=net(d.otherIncome||[],'date'),income=serviceIncome+otherIncome,linkedFees=feeMovements(d),fees=net(linkedFees,'date')+net(d.expenses,'paidOn',x=>x.category==='fees'),out=net(d.expenses,'paidOn')+net(linkedFees,'date'),salary=net(d.expenses,'paidOn',x=>x.category==='salary'),operating=out-salary,operatingExpenses=out-fees-salary,netIncome=income-fees,unknownFees=[...d.receipts,...(d.otherIncome||[])].filter(x=>inMonth(x.date)&&x.fee?.amount===null&&!x.feeCorrection).length;
 const sold=sum(d.contracts.filter(x=>booked(x)&&inMonth(x.closedOn||x.signedOn)));
 const all=d.contracts.filter(financiallyActive).flatMap(c=>activeInstallments(c).map(p=>({...p,contractId:c.id,remaining:p.amount-paidFor(d,c.id,p.id)})));
 const pending=all.filter(x=>x.remaining>0),receivable=sum(pending,'remaining'),due=sum(pending.filter(x=>inMonth(x.due)),'remaining'),overdue=sum(pending.filter(x=>x.due<today),'remaining');
 const payables=d.expenses.filter(x=>!x.paidOn&&!x.voidedOn), payable=sum(payables.filter(x=>inMonth(x.due))),totalPayable=sum(payables);
 const reserve=Math.round(Math.max(0,income)*d.settings.reserve/100),provision=Math.round(Math.max(0,income)*d.settings.provision/100),salaryGap=Math.max(0,d.settings.salary-salary);
 const fixedPaid=net(d.expenses,'paidOn',x=>['adobe','traffic','das','hosting','fixed'].includes(x.category));
 const fixedGap=Math.max(0,d.settings.fixed-fixedPaid);
 const cumulative=(rows,key)=>sum(rows.filter(x=>x[key]&&x[key]<=today))-sum(rows.filter(x=>x[key]&&x.voidedOn&&x.voidedOn<=today));
 const cashBalance=d.settings.openingBalance+cumulative(d.receipts,'date')+cumulative(d.otherIncome||[],'date')-cumulative(d.expenses,'paidOn')-cumulative(linkedFees,'date');
 // O saldo anterior é uma fonte de recursos, não uma receita nova.
 const cutoff=month+'-01';
 const before=(rows,key)=>sum(rows.filter(x=>x[key]&&x[key]<cutoff&&x[key]<=today))-sum(rows.filter(x=>x[key]&&x.voidedOn&&x.voidedOn<cutoff&&x.voidedOn<=today));
 const openingConsolidated=d.settings.openingBalance+before(d.receipts,'date')+before(d.otherIncome||[],'date')-before(d.expenses,'paidOn')-before(linkedFees,'date');
 const fundOpening=fundBalances(d,previousMonth(month)+'-31'<today?previousMonth(month)+'-31':today);
 const openingCash=openingConsolidated-fundOpening.reserve-fundOpening.provision;
 const monthEnd=month+'-31',asOf=monthEnd<today?monthEnd:today;
 const fundBalance=fundBalances(d,asOf),fundToday=fundBalances(d,today);
 const fundMonth=fundRows(d).filter(x=>inMonth(x.date)&&x.date<=today);
 const fundDeposits=fundMonth.filter(x=>x.kind==='deposit').reduce((s,x)=>s+x.amount,0),fundReleases=fundMonth.filter(x=>x.kind==='release').reduce((s,x)=>s+x.amount,0);
 const fundTransferNet=fundDeposits-fundReleases;
 const previousPlan=fundPlan(d,previousMonth(month),today);
 const carryCategories=new Set(['salary','adobe','das','hosting','fixed','equipment']);
 const fixedFromMonth=Math.max(0,net(d.expenses,'paidOn',x=>carryCategories.has(x.category)));
 const priorCashUsed=Math.min(Math.max(0,openingCash),fixedFromMonth);
 const priorFundUsed=Math.min(Math.max(0,openingCash-priorCashUsed),fundDeposits);
 const priorCashRemaining=openingCash-priorCashUsed-priorFundUsed;
 const currentMonthResult=income-out-fundTransferNet+priorCashUsed+priorFundUsed;
 const totalClosingCash=openingConsolidated+income-out;
 const closingCash=openingCash+income-out-fundTransferNet;
 const freeCashBalance=cashBalance-fundToday.reserve-fundToday.provision;
 const freeAfterPending=closingCash-previousPlan.reserve.pending-previousPlan.provision.pending;
 const freeAfterBills=closingCash-payable;
 const teamBudget=d.contracts.filter(x=>booked(x)&&inMonth(serviceDate(x))).reduce((s,x)=>s+sum(x.team,'rate'),0);
 return {openingCash,openingConsolidated,priorCashUsed,priorFundUsed,priorCashRemaining,currentMonthResult,closingCash,totalClosingCash,freeCashBalance,freeAfterPending,freeAfterBills,fundBalance,fundToday,fundDeposits,fundReleases,fundTransferNet,previousPlan,income,serviceIncome,otherIncome,sold,out,salary,operating,operatingExpenses,fees,netIncome,unknownFees,cashResult:income-out,operatingResult:income-operating,receivable,due,overdue,payable,totalPayable,reserve,provision,salaryGap,fixedGap,available:income-out-reserve-provision-salaryGap-fixedGap,cashBalance,teamBudget,byCategory:Object.fromEntries(Object.keys(categories).map(k=>[k,net(d.expenses,'paidOn',x=>x.category===k)+(k==='fees'?net(linkedFees,'date'):0)]))};
}
export function occupiedDates(d,month){return Object.fromEntries(Object.entries(availabilityIndex(d)).filter(([day,status])=>day.startsWith(month+'-')&&status==='busy'));}
export function teamConflict(d,c){const span=bookingInterval(c);if(!span||!booked(c))return [];return d.contracts.filter(x=>x.id!==c.id&&booked(x)&&overlap(span,bookingInterval(x))&&x.team.some(t=>c.team.some(u=>u.id===t.id)));}

export function contractSummary(d,c){
 const expenses=d.expenses.filter(x=>!x.voidedOn&&x.contractId===c.id),sum=rows=>rows.reduce((s,x)=>s+x.amount,0);
 const assigned=new Set(c.team.map(t=>t.id));
 const teamBudget=c.team.reduce((s,t)=>s+Math.max(t.rate,sum(expenses.filter(x=>x.category==='freelancer'&&x.freelancerId===t.id))),0)+sum(expenses.filter(x=>x.category==='freelancer'&&!assigned.has(x.freelancerId)));
 const financialFees=sum(expenses.filter(x=>x.category==='fees'))+feeMovements(d).filter(x=>x.contractId===c.id&&!x.voidedOn).reduce((s,x)=>s+x.amount,0);
 const direct=teamBudget+financialFees+sum(expenses.filter(x=>!['freelancer','salary','adobe','traffic','das','hosting','fixed','fees'].includes(x.category)));
 const received=sum(d.receipts.filter(x=>!x.voidedOn&&x.contractId===c.id)),paid=sum(expenses.filter(x=>x.paidOn))+feeMovements(d).filter(x=>x.contractId===c.id&&!x.voidedOn).reduce((s,x)=>s+x.amount,0);
 const salary=Math.round(d.settings.salary/d.settings.monthlyContracts),fixed=Math.round(d.settings.fixed/d.settings.monthlyContracts);
 const base=direct+salary+fixed, reserve=Math.round(c.amount*d.settings.reserve/100),provision=Math.round(c.amount*d.settings.provision/100),result=c.amount-base-reserve-provision;
 const targetPrice=Math.ceil(base/(1-(d.settings.reserve+d.settings.provision+d.settings.profit)/100));
 return {direct,teamBudget,received,paid,salary,fixed,reserve,provision,result,targetPrice,cash:received-paid};
}

export function freelancerPayments(d,month){
 return d.contracts.filter(booked).flatMap(c=>c.team.map(t=>{
  const expenses=d.expenses.filter(x=>!x.voidedOn&&x.category==='freelancer'&&x.contractId===c.id&&x.freelancerId===t.id);
  const paid=expenses.filter(x=>x.paidOn).reduce((s,x)=>s+x.amount,0);
  const pending=expenses.filter(x=>!x.paidOn).reduce((s,x)=>s+x.amount,0);
  return {c,t,paid,pending,remaining:Math.max(0,t.rate-paid),status:paid>=t.rate?'paid':paid>0?'partial':'pending',expenses};
 })).filter(x=>serviceDate(x.c).slice(0,7)===month||x.remaining>0||x.expenses.some(e=>e.paidOn?.slice(0,7)===month));
}

export const centers={photo:'Fotografia',video:'Filmagem',story:'Storymaker',combo:'Fotografia + filmagem',other:'Outros serviços',hax:'HAX Sports',general:'Geral / não alocado'};
export const stages={waiting:'Aguardando início / evento',editing:'Em edição',approval:'Aguardando aprovação',delivered:'Entregue'};
export const centerFor=c=>c?.center||(/story/i.test(c?.plan||'')?'story':['romance','eternidade'].includes(c?.catalog)?'photo':['harmonia','legado'].includes(c?.catalog)?'combo':['highlights','essencial','promessa'].includes(c?.catalog)?'video':'general');
export function syncTeamExpenses(d,uid,today){
 for(const c of d.contracts){
  const targets=new Map(booked(c)?c.team.map(t=>[t.id,t.rate]):[]);
  const rows=d.expenses.filter(x=>!x.voidedOn&&x.category==='freelancer'&&x.contractId===c.id&&x.freelancerId);
  for(const fid of new Set([...targets.keys(),...rows.map(x=>x.freelancerId)])){
   const group=rows.filter(x=>x.freelancerId===fid),paid=group.filter(x=>x.paidOn).reduce((s,x)=>s+x.amount,0),pending=group.filter(x=>!x.paidOn),remaining=Math.max(0,(targets.get(fid)||0)-paid);
   const manual=pending.filter(x=>!x.teamAuto).reduce((s,x)=>s+x.amount,0),auto=pending.filter(x=>x.teamAuto),need=Math.max(0,remaining-manual);
   if(need&&auto.length){auto[0].amount=need;for(const x of auto.slice(1))x.voidedOn=today;}
   else if(need)d.expenses.push({id:uid(),description:'Cachê · '+(d.freelancers.find(f=>f.id===fid)?.name||'Equipe')+' · '+c.plan,category:'freelancer',amount:need,due:serviceDate(c),paidOn:'',contractId:c.id,freelancerId:fid,teamAuto:true});
   else for(const x of auto)x.voidedOn=today;
  }
 }
 return d;
}
export function forecast(d,start,today,count=6){
 const base=new Date(start+'-01T00:00:00Z');let balance=monthSummary(d,today.slice(0,7),today).freeCashBalance;
 return Array.from({length:count},(_,i)=>{const month=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+i,1)).toISOString().slice(0,7);
 const inMonth=v=>v&&v.slice(0,7)===month,receipts=d.contracts.filter(financiallyActive).flatMap(c=>activeInstallments(c).map(p=>({...p,remaining:p.amount-paidFor(d,c.id,p.id)}))).filter(p=>p.remaining>0&&(inMonth(p.due)||(i===0&&p.due<start+'-01')));
 const expenses=d.expenses.filter(x=>!x.paidOn&&!x.voidedOn&&(inMonth(x.due)||(i===0&&x.due<start+'-01')));
 const income=receipts.reduce((s,x)=>s+x.remaining,0),out=expenses.reduce((s,x)=>s+x.amount,0),fixed=expenses.filter(x=>['adobe','traffic','das','hosting','fixed'].includes(x.category)).reduce((s,x)=>s+x.amount,0),salary=expenses.filter(x=>x.category==='salary').reduce((s,x)=>s+x.amount,0);
 const actual=monthSummary(d,month,today),planned=out+Math.max(0,d.settings.fixed-fixed-actual.byCategory.adobe-actual.byCategory.traffic-actual.byCategory.das-actual.byCategory.hosting-actual.byCategory.fixed)+Math.max(0,d.settings.salary-salary-actual.salary);
 balance+=income-planned;return {month,income,out:planned,balance};
 });
}
export function centerSummary(d,month){
 const rows=Object.fromEntries(Object.keys(centers).map(k=>[k,{center:k,income:0,out:0}]));
 const inMonth=v=>v&&v.slice(0,7)===month,contract=id=>d.contracts.find(c=>c.id===id);
 for(const x of d.receipts){const r=rows[centerFor(contract(x.contractId))];if(inMonth(x.date))r.income+=x.amount;if(inMonth(x.voidedOn))r.income-=x.amount;}
 for(const x of d.otherIncome||[]){const r=rows[x.center];if(inMonth(x.date))r.income+=x.amount;if(inMonth(x.voidedOn))r.income-=x.amount;}
 for(const x of d.expenses){const r=rows[x.center||centerFor(contract(x.contractId))];if(inMonth(x.paidOn))r.out+=x.amount;if(x.paidOn&&inMonth(x.voidedOn))r.out-=x.amount;}
 for(const x of feeMovements(d)){const r=rows[x.center||centerFor(contract(x.contractId))];if(inMonth(x.date))r.out+=x.amount;if(inMonth(x.voidedOn))r.out-=x.amount;}
 return Object.values(rows).map(r=>({...r,result:r.income-r.out}));
}
export function availabilityIndex(d){
 const byDay={};
 for(const c of d.contracts.filter(booked)){
  const span=bookingInterval(c);if(!span)continue;
  let day=Math.floor(span.start/86400000)*86400000;
  for(;day<span.end;day+=86400000){const key=new Date(day).toISOString().slice(0,10);(byDay[key]??=[]).push({start:Math.max(day,span.start),end:Math.min(day+86400000,span.end)});}
 }
 const out={};for(const [key,spans] of Object.entries(byDay)){
  const start=Date.parse(key+'T00:00:00Z'),end=start+86400000,segments=saturatedSegments(spans,d.settings.capacity);
  if(segments.length){out[key]=segments[0].start===start&&segments.at(-1).end===end&&segments.every((x,i)=>i===0||segments[i-1].end===x.start)?'busy':'unknown';}
 }
 return out;
}

export function installmentReference(c,p){
 const value=c.id+'/'+p.id;let hash=14695981039346656037n;for(const ch of value){hash^=BigInt(ch.charCodeAt(0));hash=BigInt.asUintN(64,hash*1099511628211n);}
 return 'H'+hash.toString(36).toUpperCase().padStart(13,'0');
}

export const paymentMethods=['boleto','pix','cartao','dinheiro','transferencia','outro'];
export const canReceive=c=>booked(c)||['awaiting_entry','awaiting_review'].includes(c.status)||!!c.cancellation;
export const financiallyActive=c=>booked(c)||!!c.cancellation;
export const activeInstallments=c=>c.installments.filter(p=>!p.retired);
export const entryAmount=amount=>Math.round(amount*30/100);
export function firstBoletoDate(signedOn,eventDate){
 ok(validDate(signedOn)&&validDate(eventDate)&&signedOn<=eventDate,'A data do evento deve ser igual ou posterior ao fechamento.');
 const [y,m,day]=signedOn.split('-').map(Number),next=new Date(Date.UTC(y,m,1));
 const last=new Date(Date.UTC(next.getUTCFullYear(),next.getUTCMonth()+1,0)).getUTCDate();
 next.setUTCDate(Math.min(day,last));return [next.toISOString().slice(0,10),eventDate].sort()[0];
}
export function maxBoletoInstallments(first,eventDate,signedOn){
 if(!validDate(first)||!validDate(eventDate)||!validDate(signedOn)||first<signedOn||first>eventDate)return 0;
 return schedule(1000,10,first,'boleto').filter(p=>p.due<=eventDate).length;
}
export function standardSchedule(amount,signedOn,eventDate,count,first,entryMethod='pix'){
 ok(cash(amount,1)&&entryAmount(amount)>0&&amount-entryAmount(amount)>=1,'Valor insuficiente para dividir entrada e saldo.');
 ok(['pix','cartao'].includes(entryMethod),'Escolha Pix ou cartão para a entrada.');
 const max=maxBoletoInstallments(first,eventDate,signedOn);
 ok(Number.isInteger(count)&&count>=1&&count<=max,'Quantidade inválida: cabem até '+max+' boletos mensais até a data do evento.');
 const entry=entryAmount(amount);
 return [{kind:'entry',due:signedOn,amount:entry,method:entryMethod},...schedule(amount-entry,count,first,'boleto').map(p=>({...p,kind:'balance'}))];
}
export function validatePaymentTerms(c){
 if(c.paymentPlan==='free'||c.cancellation)return c;
 const active=activeInstallments(c),boletos=active.filter(p=>p.method==='boleto');
 ok(boletos.length<=10,'O contrato pode ter no máximo 10 boletos.');
 ok(boletos.every(p=>p.historical||p.due<=paymentDeadline(c.eventDate,c.settlementDays||0)),'Nenhum boleto pode vencer após o prazo de quitação.');
 if(c.amendment){ok(active.every(p=>p.historical||p.due<=paymentDeadline(c.eventDate,c.settlementDays||0)),'Vencimento ultrapassa o prazo de quitação.');return c;}
 if(c.paymentPlan!=='standard')return c;
 const entry=c.installments.filter(p=>p.kind==='entry'),balance=c.installments.filter(p=>p.kind==='balance');
 ok(c.signedOn<=c.eventDate&&entry.length===1&&cash(entry[0].amount,1)&&entry[0].amount<=c.amount&&entry[0].due===c.signedOn&&['pix','cartao'].includes(entry[0].method)&&!entry[0].interCode,'Informe uma entrada positiva, de até o valor total do contrato, no fechamento, via Pix ou cartão.');
 ok(balance.length<=(entry[0].amount===c.amount?0:10)&&(entry[0].amount===c.amount||balance.length>=1)&&entry.length+balance.length===c.installments.length&&balance.every(p=>p.method==='boleto'&&p.due>=c.signedOn),'Saldo deve ser dividido em 1 a 10 boletos.');
 ok(balance.every(p=>p.due<=paymentDeadline(c.eventDate,c.settlementDays||0))&&entry[0].amount+balance.reduce((s,p)=>s+p.amount,0)===c.amount,'Confira valores personalizados e prazo de quitação.');
 return c;
}
export function entryProgress(d,c){
 const p=c.installments.find(p=>p.kind==='entry'&&!p.retired);
 if(!p)return null;
 const paid=paidFor(d,c.id,p.id),required=c.amendment?.entryRequired??p.amount;return {p,paid,remaining:Math.max(0,required-paid)};
}
export function receiptMethod(d,r){
 return r.method||(r.source==='inter'?'boleto':d.contracts.find(c=>c.id===r.contractId)?.installments.find(p=>p.id===r.installmentId)?.method)||'outro';
}
export function dateCapacityConflict(d,c){
 const candidate=bookingInterval(c);if(!candidate)return false;
 const others=d.contracts.filter(x=>x.id!==c.id&&booked(x)).map(bookingInterval).filter(x=>overlap(candidate,x));
 return saturatedSegments(others,d.settings.capacity).some(x=>overlap(candidate,x));
}
export function confirmPaidEntries(d,{ids=null}={}){
 const confirmed=[],review=[];
 for(const c of d.contracts.filter(x=>x.status==='awaiting_entry'&&x.paymentPlan==='standard'&&(!ids||ids.includes(x.id)))){
  if(entryProgress(d,c)?.remaining!==0)continue;
  const candidate={...c,status:'confirmed'};
  if(teamConflict(d,candidate).length||dateCapacityConflict(d,candidate)){review.push(c.id);continue;}
  c.status='confirmed';confirmed.push(c.id);
 }
 return {confirmed,review};
}

export function paymentDeadline(eventDate,days=0){
 ok(validDate(eventDate)&&Number.isInteger(days)&&days>=0&&days<=30,'Prazo de quitação inválido.');
 const dt=new Date(eventDate+'T00:00:00Z');dt.setUTCDate(dt.getUTCDate()-days);return dt.toISOString().slice(0,10);
}
export function contractFinancial(d,c,today){
 const received=d.receipts.filter(r=>r.contractId===c.id&&!r.voidedOn).reduce((s,r)=>s+r.amount,0),pending=activeInstallments(c).filter(p=>paidFor(d,c.id,p.id)<p.amount),remaining=pending.reduce((s,p)=>s+p.amount-paidFor(d,c.id,p.id),0);
 const refundRows=d.expenses.filter(x=>x.contractId===c.id&&x.category==='refund'&&!x.voidedOn),refundPaid=refundRows.filter(x=>x.paidOn).reduce((s,x)=>s+x.amount,0),refundPending=refundRows.filter(x=>!x.paidOn).reduce((s,x)=>s+x.amount,0);
 const status=c.cancellation?'Cancelado'+(remaining?' · multa pendente':refundPending?' · devolução pendente':''):c.status==='cancelled'?'Cancelado':c.status==='lead'?'Orçamento':entryProgress(d,c)?.remaining>0?'Aguardando entrada':remaining===0?'Quitado':pending.some(p=>p.due<today)?'Parcela atrasada':'Em dia';
 return {received,remaining,refundPaid,refundPending,status,pending};
}
// Preserve every historical receipt reference, even when reversed. Open bank charges are locked.
export function amendmentBase(d,c){
 const kept=[],open=[];
 for(const p of c.installments){
  const history=d.receipts.some(r=>r.contractId===c.id&&r.installmentId===p.id),paid=paidFor(d,c.id,p.id);
  if(p.interCode&&paid<p.amount&&!p.retired)throw Error('Confira e desvincule os boletos em aberto no Inter antes de renegociar.');
  if(paid){kept.push({...p,amount:paid,historical:true});}
  else if(history||p.retired){const q={...p,retired:true,historical:true};delete q.interCode;kept.push(q);}
  else open.push(p);
 }
 return {kept,paid:kept.filter(p=>!p.retired).reduce((s,p)=>s+p.amount,0),open};
}
export function amendContract(d,c,{amount,rows,reason,date,uid,settlementDays=c.settlementDays||0}){
 ok(!c.cancellation&&c.status!=='cancelled'&&str(reason,500)&&reason.trim()&&validDate(date),'Informe o motivo da alteração.');
 const {kept,paid}=amendmentBase(d,c);
 ok(cash(amount,1)&&amount>=paid,'O novo valor não pode ser inferior ao valor recebido. Use devolução/cancelamento quando necessário.');
 const outstanding=amount-paid;
 ok(Array.isArray(rows)&&rows.reduce((s,p)=>s+p.amount,0)===outstanding,'As novas parcelas devem somar o saldo devedor.');
 const originalEntry=c.installments.find(p=>p.kind==='entry'&&!p.retired);
 // Renegociação não altera o sinal originalmente acordado. Uma entrada parcialmente paga
 // permanece exigível pelo saldo correspondente, em uma parcela separada.
 let nextRows=rows.map(p=>({...p,id:uid(),kind:'balance'}));
 if(c.paymentPlan==='standard'&&entryProgress(d,c)?.remaining>0)throw Error('Finalize a entrada original antes de renegociar; para cancelar use o acerto de cancelamento.');
 const next={...c,amount,...(c.paymentPlan==='standard'?{settlementDays}:{}),installments:[...kept,...nextRows],amendment:{originalAmount:c.amendment?.originalAmount??c.amount,entryRequired:originalEntry?.amount||0,date,reason:reason.trim()}};
 validatePaymentTerms(next);return next;
}
export function cancelContract(d,c,{retention,reason,date,due,method,uid}){
 ok(!c.cancellation&&str(reason,500)&&reason.trim()&&validDate(date)&&validDate(due)&&cash(retention)&&paymentMethods.includes(method),'Confira o acerto de cancelamento.');
 const {kept,paid}=amendmentBase(d,c),refund=Math.max(0,paid-retention),fee=Math.max(0,retention-paid);
 ok(retention<=c.amount,'Retenção/multa superior ao valor contratado: revise o acordo.');
 const installments=[...kept,...(fee?[{id:uid(),amount:fee,due,method,kind:'settlement'}]:[])];
 const next={...c,status:'cancelled',amount:paid+fee,installments,cancellation:{originalAmount:c.amendment?.originalAmount??c.amount,retention,refund,date,reason:reason.trim()}};
 if(refund)d.expenses.push({id:uid(),description:'Devolução de cancelamento · '+c.plan,category:'refund',amount:refund,due,paidOn:'',contractId:c.id,freelancerId:'',paymentMethod:method});
 return next;
}

export const bookingModes={day:'Dia inteiro',time:'Somente horário contratado',none:'Sem bloqueio de agenda'};
export const origins={unknown:'Não informado',instagram_ads:'Instagram / anúncios',instagram_organic:'Instagram / orgânico',referral:'Indicação',google:'Google',whatsapp:'WhatsApp / contato direto',returning:'Cliente recorrente',other:'Outros'};
export const bookingMode=c=>c.bookingMode||'day'; // legado mantém o bloqueio diário anterior
export const serviceDate=c=>c.eventDate||c.deliveryDue||c.signedOn;
export function validBooking(c){
 const mode=bookingMode(c);
 if(!Object.hasOwn(bookingModes,mode))return false;
 if(mode==='none')return c.paymentPlan!=='standard'&&(!c.eventDate||validDate(c.eventDate))&&(!c.endDate||validDate(c.endDate))&&(!c.start||validTime(c.start))&&(!c.end||validTime(c.end));
 if(!validDate(c.eventDate)||!validDate(c.endDate)||!validTime(c.start)||!validTime(c.end)||c.eventDate+'T'+c.start>=c.endDate+'T'+c.end||(Date.parse(c.endDate)-Date.parse(c.eventDate))/86400000>365)return false;
 return true;
}
export function bookingInterval(c){
 if(!c||bookingMode(c)==='none'||!validDate(c.eventDate)||!validDate(c.endDate))return null;
 const rawStart=Date.parse(c.eventDate+'T'+c.start+':00Z'),rawEnd=Date.parse(c.endDate+'T'+c.end+':00Z');
 if(!Number.isFinite(rawStart)||!Number.isFinite(rawEnd)||rawEnd<=rawStart)return null;
 if(bookingMode(c)==='time')return {start:rawStart,end:rawEnd};
 return {start:Math.floor(rawStart/86400000)*86400000,end:Math.ceil(rawEnd/86400000)*86400000};
}
const overlap=(a,b)=>!!a&&!!b&&a.start<b.end&&b.start<a.end;
function saturatedSegments(intervals,capacity){
 const points=new Map();
 for(const x of intervals){points.set(x.start,(points.get(x.start)||0)+1);points.set(x.end,(points.get(x.end)||0)-1);}
 const sorted=[...points].sort((a,b)=>a[0]-b[0]),segments=[];let used=0;
 for(let i=0;i<sorted.length-1;i++){const [t,delta]=sorted[i];used+=delta;const end=sorted[i+1][0];if(used>=capacity&&end>t)segments.push({start:t,end});}
 return segments;
}
export function eventOnDay(c,day){
 const span=bookingInterval(c);if(!span)return false;
 const start=Date.parse(day+'T00:00:00Z');return overlap(span,{start,end:start+86400000});
}
export function commercialSummary(d,month){
 const inMonth=v=>!!v&&v.slice(0,7)===month,closedDate=c=>c.closedOn||(booked(c)?c.signedOn:'');
 const closed=d.contracts.filter(c=>booked(c)&&inMonth(closedDate(c))),cohort=d.contracts.filter(c=>inMonth(c.quoteOn)),converted=cohort.filter(c=>booked(c));
 const total=closed.reduce((s,c)=>s+c.amount,0);
 const byOrigin=Object.entries(origins).map(([key,label])=>{const rows=closed.filter(c=>(c.origin||'unknown')===key);return {key,label,count:rows.length,value:rows.reduce((s,c)=>s+c.amount,0)};});
 const base=new Date(month+'-01T00:00:00Z'),history=Array.from({length:6},(_,i)=>{const key=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()-5+i,1)).toISOString().slice(0,7);const rows=d.contracts.filter(c=>booked(c)&&closedDate(c)?.slice(0,7)===key);return {month:key,count:rows.length,value:rows.reduce((s,c)=>s+c.amount,0)};});
 return {quotes:cohort.length,converted:converted.length,conversion:cohort.length?converted.length/cohort.length:null,closed:closed.length,total,ticket:closed.length?Math.round(total/closed.length):0,byOrigin,history};
}
export function filterContracts(d,{query='',center='',status='',finance='',delivery='',origin='',from='',to='',period='event'}={},today){
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const q=normalize(query.trim());
 return d.contracts.filter(c=>{
  const client=d.clients.find(x=>x.id===c.clientId),financial=contractFinancial(d,c,today),value=period==='closed'?(c.closedOn||c.signedOn):period==='delivery'?c.deliveryDue:c.eventDate;
  if(q&&!normalize([client?.name,c.plan,c.location].join(' ')).includes(q))return false;
  if(center&&centerFor(c)!==center||status&&c.status!==status||origin&&(c.origin||'unknown')!==origin)return false;
  if(finance==='late'&&!(financial.pending.some(p=>p.due<today)&&financiallyActive(c))||finance==='open'&&(!financial.remaining||!canReceive(c))||finance==='paid'&&(financial.remaining||!booked(c)))return false;
  if(delivery==='pending'&&(!booked(c)||c.production==='delivered')||delivery==='late'&&(!booked(c)||c.production==='delivered'||!c.deliveryDue||c.deliveryDue>=today))return false;
  return !((from||to)&&(!value||from&&value<from||to&&value>to));
 });
}

/* Public tariffs, checked 2026-11-28. Rates in basis points; fixed fees in cents.
 * Null = not verified for this account, never silently assumed free. */
export const feeChannels={direct:'Pix direto / dinheiro / sem tarifa',inter_boleto:'Inter · boleto código de barras',inter_boleto_pix:'Inter · boleto QR Pix',inter_debit:'Inter Tap to Pay · débito',inter_credit:'Inter Tap to Pay · crédito',mp_pix:'Mercado Pago Link · Pix',mp_credit:'Mercado Pago Link · crédito',mp_debit:'Mercado Pago Link · débito virtual CAIXA',mp_boleto:'Mercado Pago Link · boleto',hax_pix:'HAX Sports · Pix do site',manual:'Outra tarifa / valor manual'};
export const feeDefaults={interQuota:30,interBarcode:249,interQr:99,interDebit:63,interCredit:[135,...Array(11).fill(null)],interDebitConfirmed:false,interCreditConfirmed:false,mpCredit:498,mpPix:99,mpDebit:399,mpBoleto:399,mpExtra:[0,253,462,669,866,996,1124,1250,1373,1493,1612,1728,1862,1980,2079,2207,2316,2428],mpSellerInterest:true,haxPix:99};
export const feeSettings=d=>({...feeDefaults,...d.settings.fees});
export function validateFeeSettings(s){
 const rate=x=>Number.isInteger(x)&&x>=0&&x<=10000;
 for(const k of ['interDebit','mpCredit','mpPix','mpDebit','mpBoleto','haxPix'])ok(rate(s[k]),'Taxa percentual inválida.');
 for(const k of ['interBarcode','interQr'])ok(cash(s[k]),'Tarifa fixa inválida.');
 ok(Number.isInteger(s.interQuota)&&s.interQuota>=0&&s.interQuota<=10000,'Cota inválida.');
 ok(Array.isArray(s.interCredit)&&s.interCredit.length===12&&s.interCredit.every(x=>x===null||rate(x)),'Tabela Inter inválida.');
 ok(Array.isArray(s.mpExtra)&&s.mpExtra.length===18&&s.mpExtra.every(rate)&&s.mpExtra.every(x=>x+s.mpCredit<=10000),'Tabela Mercado Pago inválida.');
 for(const k of ['interDebitConfirmed','interCreditConfirmed','mpSellerInterest'])ok(typeof s[k]==='boolean','Configuração de taxa inválida.');
 return s;
}
export function estimateFee(d,{channel,amount,date,parts=1,manualAmount=null,sellerInterest,extraUsed=0}){
 const s=feeSettings(d);ok(Object.hasOwn(feeChannels,channel)&&cash(amount,1)&&validDate(date),'Recebimento/tarifa inválido.');
 ok(Number.isInteger(parts)&&parts>=1&&parts<=(channel==='inter_credit'?12:18),'Parcelamento do cartão inválido.');
 let rate=0,fixed=0,source='estimate',note='';
 if(channel==='inter_boleto'||channel==='inter_boleto_pix'){
  ok(Number.isInteger(extraUsed)&&extraUsed>=0&&extraUsed<=10000,'Cota externa inválida.');
  const used=new Set(d.receipts.filter(r=>r.date.slice(0,7)===date.slice(0,7)&&(r.source==='inter'||['inter_boleto','inter_boleto_pix'].includes(r.fee?.channel))).map(r=>r.contractId+'/'+r.installmentId)).size;
  fixed=used+extraUsed>=s.interQuota?(channel==='inter_boleto'?s.interBarcode:s.interQr):0;
  note='Cota estimada: '+(used+extraUsed)+' liquidações registradas/informadas antes desta. Confira no extrato; inclui boletos externos somente se informados.';
 }else if(channel==='inter_debit'){rate=s.interDebit;note=s.interDebitConfirmed?'Tarifa cadastrada da conta.':'Referência mínima pública; confirme no app Inter.';}
 else if(channel==='inter_credit'){rate=s.interCredit[parts-1];note=rate===null?'Cadastre a taxa efetiva do parcelamento no Inter.':s.interCreditConfirmed?'Tarifa cadastrada da conta.':'Referência pública ou cadastrada; confira no Inter.';}
 else if(channel==='mp_credit'){rate=s.mpCredit+((sellerInterest??s.mpSellerInterest)?s.mpExtra[parts-1]:0);note='Link Mercado Pago; confira prazo e juros do vendedor.';}
 else if(channel==='mp_pix')rate=s.mpPix;
 else if(channel==='mp_debit')rate=s.mpDebit;
 else if(channel==='mp_boleto')rate=s.mpBoleto;
 else if(channel==='hax_pix')rate=s.haxPix;
 else if(channel==='manual')rate=null;
 else if(channel==='direct')source='manual';
 let value=rate===null?null:Math.round(amount*rate/10000)+fixed;
 if(manualAmount!==null){ok(cash(manualAmount)&&manualAmount<=amount,'Taxa manual inválida.');value=manualAmount;source='manual';note='Valor informado no recebimento.';}
 ok(value===null||cash(value)&&value<=amount,'Taxa maior que o valor recebido.');
 return {channel,parts,amount:value,source,rate,fixed,note};
}
export function effectiveFee(x){return x.feeCorrection?.amount??x.fee?.amount??null;}
export function feeMovements(d){
 return [...d.receipts,...(d.otherIncome||[])].flatMap(x=>x.fee&&(x.feeCorrection||x.fee.amount!==null&&x.fee.amount!==undefined)?[{id:x.id,date:x.date,amount:x.feeCorrection?.amount??x.fee.amount,channel:x.fee.channel,source:x.feeCorrection?'manual':x.fee.source,contractId:x.contractId,center:x.center,voidedOn:x.feeRefunded?x.voidedOn:undefined}]:[]);
}

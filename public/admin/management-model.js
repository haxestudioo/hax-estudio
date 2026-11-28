// Valores monetários em centavos. Sem conexão com bancos ou emissão de boletos.
export const defaults={salary:300000,fixed:50000,monthlyContracts:4,reserve:10,provision:8,profit:15,capacity:1,openingBalance:0};
export const categories={freelancer:'Freelancers',materials:'Materiais',rental:'Aluguel de equipamentos',transport:'Deslocamento',food:'Alimentação',editing:'Edição terceirizada',equipment:'Compra/manutenção de equipamentos',adobe:'Adobe',traffic:'Tráfego pago',das:'DAS / impostos',hosting:'Hospedagem / serviços',fixed:'Outros custos fixos',salary:'Retirada do titular',fees:'Taxas financeiras',other:'Outros'};
export const blank=()=>({version:1,settings:{...defaults},clients:[],freelancers:[],contracts:[],expenses:[],receipts:[]});
const ok=(condition,msg)=>{if(!condition)throw Error(msg);};
export const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const validTime=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(v);
const str=(v,n=500)=>typeof v==='string'&&v.length<=n;
const cash=(v,min=0)=>Number.isSafeInteger(v)&&v>=min&&v<=10000000000;
const list=(v,n=5000)=>Array.isArray(v)&&v.length<=n;
export function validateManagement(d){
 ok(d&&d.version===1&&d.settings,'Gestão inválida.');
 const s=d.settings;
 for(const k of ['salary','fixed'])ok(cash(s[k]),'Meta financeira inválida.');
 ok(Number.isSafeInteger(s.openingBalance)&&Math.abs(s.openingBalance)<=10000000000,'Saldo inicial inválido.');
 for(const k of ['monthlyContracts','capacity'])ok(Number.isInteger(s[k])&&s[k]>=1&&s[k]<=100,'Capacidade inválida.');
 for(const k of ['reserve','provision','profit'])ok(Number.isFinite(s[k])&&s[k]>=0&&s[k]<=80,'Percentual inválido.');
 ok(s.reserve+s.provision+s.profit<100,'Percentuais devem somar menos de 100%.');
 for(const k of ['clients','freelancers','contracts','expenses','receipts']){ok(list(d[k]),'Lista inválida: '+k);const seen=new Set();for(const row of d[k]){ok(row&&id(row.id)&&!seen.has(row.id),'ID inválido ou duplicado.');seen.add(row.id);}}
 const interCodes=new Set();
 const clients=new Set(d.clients.map(x=>x.id)),people=new Set(d.freelancers.map(x=>x.id)),contracts=new Map(d.contracts.map(x=>[x.id,x]));
 for(const x of d.clients)ok(str(x.name,160)&&x.name.trim()&&str(x.phone,80)&&str(x.email,200)&&str(x.notes,4000),'Cliente inválido.');
 for(const x of d.freelancers)ok(str(x.name,160)&&x.name.trim()&&str(x.role,120)&&str(x.phone,80)&&cash(x.rate)&&str(x.notes,4000),'Freelancer inválido.');
 for(const x of d.contracts){
  ok(clients.has(x.clientId)&&str(x.plan,200)&&x.plan.trim()&&cash(x.amount,1)&&validDate(x.signedOn)&&validDate(x.eventDate)&&validDate(x.endDate)&&validTime(x.start)&&validTime(x.end)&&x.eventDate+'T'+x.start<x.endDate+'T'+x.end&&str(x.location,500)&&str(x.notes,8000)&&['lead','confirmed','completed','cancelled'].includes(x.status),'Contrato inválido: confira cliente, valor, datas e horários.');
  ok(list(x.team,100)&&new Set(x.team.map(t=>t.id)).size===x.team.length&&x.team.every(t=>people.has(t.id)&&cash(t.rate)),'Equipe inválida.');
  ok(list(x.installments,120)&&x.installments.length&&new Set(x.installments.map(p=>p.id)).size===x.installments.length&&x.installments.every(p=>id(p.id)&&validDate(p.due)&&cash(p.amount,1)&&['boleto','pix','cartao','dinheiro','transferencia','outro'].includes(p.method))&&x.installments.reduce((a,p)=>a+p.amount,0)===x.amount,'As parcelas devem somar o valor do contrato.');
  for(const p of x.installments){if(p.interCode){ok(p.method==='boleto'&&typeof p.interCode==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.interCode)&&!interCodes.has(p.interCode.toLowerCase()),'Código Inter inválido ou já vinculado a outra parcela.');interCodes.add(p.interCode.toLowerCase());}for(const k of ['interStatus','interReview','interCheckedAt'])if(p[k]!==undefined)ok(str(p[k],500),'Registro de conciliação inválido.');}
 }
 for(const x of d.expenses)ok(Object.hasOwn(categories,x.category)&&str(x.description,500)&&x.description.trim()&&cash(x.amount,1)&&validDate(x.due)&&(!x.paidOn||validDate(x.paidOn))&&(!x.contractId||contracts.has(x.contractId))&&(!x.freelancerId||people.has(x.freelancerId)),'Despesa inválida.');
 const sums=new Map();
 for(const x of d.receipts){const p=contracts.get(x.contractId)?.installments.find(p=>p.id===x.installmentId);ok(p&&cash(x.amount,1)&&validDate(x.date)&&str(x.notes,500)&&(!x.source||x.source==='inter'),'Recebimento inválido.');const key=x.contractId+'/'+x.installmentId;const sum=(sums.get(key)||0)+x.amount;ok(sum<=p.amount,'Recebimentos acima do valor da parcela.');sums.set(key,sum);}
 return d;
}
export function schedule(amount,count,first,method){
 ok(cash(amount,1)&&Number.isInteger(count)&&count>=1&&count<=120&&amount>=count&&validDate(first),'Confira valor, quantidade e primeiro vencimento.');
 const [y,m,day]=first.split('-').map(Number);
 return Array.from({length:count},(_,i)=>{const dt=new Date(Date.UTC(y,m-1+i,1));const end=new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,0)).getUTCDate();dt.setUTCDate(Math.min(day,end));return {due:dt.toISOString().slice(0,10),amount:Math.floor(amount/count)+(i<amount%count?1:0),method};});
}
export const booked=x=>['confirmed','completed'].includes(x.status);
export function paidFor(d,c,p){return d.receipts.filter(r=>r.contractId===c&&r.installmentId===p).reduce((a,r)=>a+r.amount,0);}
export function monthSummary(d,month,today,photos={days:[]}){
 const sum=(a,key='amount')=>a.reduce((s,x)=>s+x[key],0), inMonth=v=>v&&v.slice(0,7)===month;
 const serviceIncome=sum(d.receipts.filter(x=>inMonth(x.date))),photoIncome=sum((photos.days||[]).filter(x=>inMonth(x.date))),income=serviceIncome+photoIncome,paid=d.expenses.filter(x=>inMonth(x.paidOn)),out=sum(paid),salary=sum(paid.filter(x=>x.category==='salary')),operating=out-salary;
 const sold=sum(d.contracts.filter(x=>booked(x)&&inMonth(x.signedOn)));
 const all=d.contracts.filter(x=>booked(x)).flatMap(c=>c.installments.map(p=>({...p,contractId:c.id,remaining:p.amount-paidFor(d,c.id,p.id)})));
 const pending=all.filter(x=>x.remaining>0),receivable=sum(pending,'remaining'),due=sum(pending.filter(x=>inMonth(x.due)),'remaining'),overdue=sum(pending.filter(x=>x.due<today),'remaining');
 const payables=d.expenses.filter(x=>!x.paidOn), payable=sum(payables.filter(x=>inMonth(x.due))),totalPayable=sum(payables);
 const reserve=Math.round(income*d.settings.reserve/100),provision=Math.round(income*d.settings.provision/100),salaryGap=Math.max(0,d.settings.salary-salary);
 const fixedPaid=sum(paid.filter(x=>['adobe','traffic','das','hosting','fixed'].includes(x.category)));
 const fixedGap=Math.max(0,d.settings.fixed-fixedPaid);
 const cashBalance=d.settings.openingBalance+sum(d.receipts.filter(x=>x.date<=today))+sum((photos.days||[]).filter(x=>x.date<=today))-sum(d.expenses.filter(x=>x.paidOn&&x.paidOn<=today));
 const teamBudget=d.contracts.filter(x=>booked(x)&&inMonth(x.eventDate)).reduce((s,x)=>s+sum(x.team,'rate'),0);
 return {income,serviceIncome,photoIncome,sold,out,salary,operating,cashResult:income-out,operatingResult:income-operating,receivable,due,overdue,payable,totalPayable,reserve,provision,salaryGap,fixedGap,available:income-out-reserve-provision-salaryGap-fixedGap,cashBalance,teamBudget,byCategory:Object.fromEntries(Object.keys(categories).map(k=>[k,sum(paid.filter(x=>x.category===k))]))};
}
export function occupiedDates(d,month){
 const counts={};
 for(const c of d.contracts.filter(booked)){let date=new Date(month+'-01T00:00:00Z');while(date.toISOString().slice(0,7)===month){const day=date.toISOString().slice(0,10);if(c.eventDate<=day&&c.endDate>=day&&!(c.endDate===day&&c.end==='00:00'))counts[day]=(counts[day]||0)+1;date.setUTCDate(date.getUTCDate()+1);}}
 return Object.fromEntries(Object.entries(counts).filter(([,n])=>n>=d.settings.capacity).map(([day])=>[day,'busy']));
}
export function teamConflict(d,c){return d.contracts.filter(x=>x.id!==c.id&&booked(x)&&booked(c)&&x.eventDate+'T'+x.start<c.endDate+'T'+c.end&&c.eventDate+'T'+c.start<x.endDate+'T'+x.end&&x.team.some(t=>c.team.some(u=>u.id===t.id)));}

export function contractSummary(d,c){
 const expenses=d.expenses.filter(x=>x.contractId===c.id),sum=rows=>rows.reduce((s,x)=>s+x.amount,0);
 const assigned=new Set(c.team.map(t=>t.id));
 const teamBudget=c.team.reduce((s,t)=>s+Math.max(t.rate,sum(expenses.filter(x=>x.category==='freelancer'&&x.freelancerId===t.id))),0)+sum(expenses.filter(x=>x.category==='freelancer'&&!assigned.has(x.freelancerId)));
 const direct=teamBudget+sum(expenses.filter(x=>!['freelancer','salary','adobe','traffic','das','hosting','fixed','fees'].includes(x.category)));
 const received=sum(d.receipts.filter(x=>x.contractId===c.id)),paid=sum(expenses.filter(x=>x.paidOn));
 const salary=Math.round(d.settings.salary/d.settings.monthlyContracts),fixed=Math.round(d.settings.fixed/d.settings.monthlyContracts);
 const base=direct+salary+fixed, reserve=Math.round(c.amount*d.settings.reserve/100),provision=Math.round(c.amount*d.settings.provision/100),result=c.amount-base-reserve-provision;
 const targetPrice=Math.ceil(base/(1-(d.settings.reserve+d.settings.provision+d.settings.profit)/100));
 return {direct,teamBudget,received,paid,salary,fixed,reserve,provision,result,targetPrice,cash:received-paid};
}

export function freelancerPayments(d,month){
 return d.contracts.filter(booked).flatMap(c=>c.team.map(t=>{
  const expenses=d.expenses.filter(x=>x.category==='freelancer'&&x.contractId===c.id&&x.freelancerId===t.id);
  const paid=expenses.filter(x=>x.paidOn).reduce((s,x)=>s+x.amount,0);
  const pending=expenses.filter(x=>!x.paidOn).reduce((s,x)=>s+x.amount,0);
  return {c,t,paid,pending,remaining:Math.max(0,t.rate-paid),status:paid>=t.rate?'paid':paid>0?'partial':'pending',expenses};
 })).filter(x=>x.c.eventDate.slice(0,7)===month||x.remaining>0||x.expenses.some(e=>e.paidOn?.slice(0,7)===month));
}

import {esc} from '../ui.js';
import {blank,validateManagement,categories,schedule,paidFor,monthSummary,teamConflict,booked,contractSummary} from './management-model.js';
export async function mount(panel,{packages=[],preview=false}={}){
 const e=v=>esc(String(v??'')),money=v=>Number(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),rs=v=>(v/100).toFixed(2),today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),date=v=>v?v.split('-').reverse().join('/'):'—',uid=()=>crypto.randomUUID();
 let d,revision,month=today().slice(0,7),view='overview',edit=null,busy=false;
 const methods={boleto:'Boleto',pix:'Pix',cartao:'Cartão',dinheiro:'Dinheiro',transferencia:'Transferência',outro:'Outro'};
 const statuses={lead:'Orçamento',confirmed:'Confirmado',completed:'Realizado',cancelled:'Cancelado'};
 const labels={overview:'Resumo financeiro',clients:'Clientes',contracts:'Contratos e eventos',receipts:'Parcelas e recebimentos',expenses:'Despesas',freelancers:'Freelancers',calendar:'Calendário',reports:'Relatórios',pricing:'Precificação e margens',settings:'Metas e configurações'};
 const selected=(a,b)=>a===b?' selected':'',option=(v,l,current)=>`<option value="${e(v)}"${selected(v,current)}>${e(l)}</option>`;
 const options=(obj,current)=>Object.entries(obj).map(([k,v])=>option(k,v,current)).join('');
 const input=(label,name,value='',type='text',extra='')=>`<label class="admin-field">${e(label)}<input name="${name}" type="${type}" value="${e(value)}" ${extra}></label>`;
 const select=(label,name,opts)=>`<label class="admin-field">${e(label)}<select name="${name}">${opts}</select></label>`;
 const area=(label,name,value='')=>`<label class="admin-field">${e(label)}<textarea name="${name}" maxlength="8000">${e(value)}</textarea></label>`;
 const button=(action,label,id='',cls='')=>`<button type="button" class="mg-btn ${cls}" data-mg="${action}" data-id="${e(id)}">${e(label)}</button>`;
 const clientName=id=>d.clients.find(x=>x.id===id)?.name||'Cliente';
 const personName=id=>d.freelancers.find(x=>x.id===id)?.name||'Freelancer';
 const contractName=id=>{const c=d.contracts.find(x=>x.id===id);return c?clientName(c.clientId)+' · '+c.plan:'—';};
 const clientOptions=current=>option('','Selecione o cliente',current)+d.clients.map(x=>option(x.id,x.name,current)).join('');
 const contractOptions=current=>option('','Sem vínculo',current)+d.contracts.map(x=>option(x.id,contractName(x.id),current)).join('');
 const personOptions=current=>option('','Sem vínculo',current)+d.freelancers.map(x=>option(x.id,x.name,current)).join('');
 const cents=v=>Math.round(Number(v)*100);
 const summary=()=>monthSummary(d,month,today());
 const table=(heads,rows)=>`<div class="mg-scroll"><table class="mg-table"><thead><tr>${heads.map(h=>`<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${heads.length}">Nenhum registro.</td></tr>`}</tbody></table></div>`;
 const metric=(label,value,help='')=>`<div class="mg-metric"><small>${e(label)}</small><strong>${e(money(value))}</strong><small>${e(help)}</small></div>`;
 const note=t=>`<p class="mg-note">${e(t)}</p>`;
 const listInstallments=()=>d.contracts.flatMap(c=>c.installments.map(p=>({c,p,paid:paidFor(d,c.id,p.id)})));
 const form=(title,body)=>`<form id="mg-form" class="admin-box mg-form"><h3>${e(title)}</h3><div class="admin-grid">${body}</div><div class="mg-actions"><button type="submit" class="btn btn-dark">Salvar registro</button>${button('cancel','Cancelar')}</div></form>`;
 async function api(method='GET',body){
  const r=await fetch('/api/management',{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const p=await r.json();if(!r.ok)throw Error(p.error||'Não foi possível acessar a gestão.');return p;
 }
 async function load(){if(preview){d=blank();revision='initial';return;}const r=await api();d=r.data;revision=r.revision;}
 function alive(){return panel.dataset.haxView==='management';}
 function message(t,bad=false){const el=panel.querySelector('#mg-message');if(el){el.textContent=t;el.classList.toggle('mg-error',bad);}}
 async function save(next){if(busy)return;busy=true;try{validateManagement(next);if(!preview){const r=await api('PUT',{data:next,revision});revision=r.revision;}d=next;edit=null;if(alive()){render();message(preview?'Salvo apenas nesta demonstração.':'Registro salvo.');}}catch(err){message(err.message,true);}finally{busy=false;}}
 function replace(next,key,row){const i=next[key].findIndex(x=>x.id===row.id);if(i<0)next[key].push(row);else next[key][i]=row;}
 function overview(){
  const m=summary();return `<div class="mg-metrics">${metric('Contratos fechados no mês',m.sold,'Valor contratado, não é entrada de caixa')}${metric('Recebido no mês',m.income,'Parcelas efetivamente recebidas')}${metric('Despesas pagas',m.out,'Inclui retiradas do titular')}${metric('Resultado de caixa do mês',m.cashResult,'Entradas menos saídas pagas')}${metric('Caixa acumulado',m.cashBalance,'Saldo inicial + movimentos até hoje')}${metric('Contas a receber (total)',m.receivable)}${metric('A receber neste mês',m.due)}${metric('Parcelas em atraso (total)',m.overdue)}${metric('Contas a pagar neste mês',m.payable)}${metric('Contas a pagar (total)',m.totalPayable)}${metric('Diárias previstas para eventos do mês',m.teamBudget,'Não são despesas pagas')}</div><div class="admin-grid"><div class="admin-box"><h3>Divisão gerencial do recebido</h3>${table(['Destino','Valor'],[['Receita efetiva',money(m.income)],['Despesas operacionais pagas',money(m.operating)],['Resultado operacional de caixa antes do titular',money(m.operatingResult)],['Retirada do titular já paga',money(m.salary)],['Complemento para meta salarial',money(m.salaryGap)],['Complemento para meta de custos fixos',money(m.fixedGap)],['Reserva para crescimento ('+d.settings.reserve+'%)',money(m.reserve)],['Provisão ('+d.settings.provision+'%)',money(m.provision)],['Saldo gerencial após destinações',`<strong>${money(m.available)}</strong>`],['Margem gerencial',m.income?(m.available/m.income*100).toFixed(1)+'%':'—'],['Meta de lucro',d.settings.profit+'%']])}${note('Reservas, provisões e metas são destinações planejadas, não saídas bancárias automáticas. Resultado de caixa não equivale ao lucro contábil; despesas pendentes e serviços ainda não entregues precisam ser considerados.')}</div><div class="admin-box"><h3>Despesas pagas por categoria</h3>${categoryTable(m)}</div></div>`;
 }
 function categoryTable(m){return table(['Categoria','Pago'],Object.entries(categories).map(([k,l])=>[e(l),money(m.byCategory[k])]));}
 function contacts(key){
  const isClient=key==='clients',x=edit?.key===key?(d[key].find(v=>v.id===edit.id)||{}):null;
  return `<div class="mg-actions">${button('new',isClient?'Novo cliente +':'Novo freelancer +')}</div>${x?form(isClient?'Cadastro de cliente':'Cadastro de freelancer',input('Nome','name',x.name,'text','required maxlength="160"')+input('Telefone / WhatsApp','phone',x.phone,'tel','maxlength="80"')+(isClient?input('E-mail','email',x.email,'email','maxlength="200"'):input('Função','role',x.role)+input('Diária padrão (R$)','rate',rs(x.rate??60000),'number','required min="0" step="0.01"'))+area('Observações','notes',x.notes)):''}${table(isClient?['Nome','Contato','Observações','Ações']:['Nome','Função','Diária','Contato','Ações'],d[key].map(x=>isClient?[e(x.name),e([x.phone,x.email].filter(Boolean).join(' · ')),e(x.notes),button('edit','Editar',x.id)+button('delete','Excluir',x.id)]:[e(x.name),e(x.role),money(x.rate),e(x.phone),button('edit','Editar',x.id)+button('delete','Excluir',x.id)]))}`;
 }
 function contractForm(x){
  const hasReceipts=d.receipts.some(r=>r.contractId===x.id);
  return form('Contrato e evento',select('Cliente','clientId',clientOptions(x.clientId))+select('Plano do site / personalizado','catalog',option('','Personalizado','')+packages.filter(p=>p.active).map(p=>option(p.id,p.name+' · '+money(Math.round(p.price*100)),x.catalog)).join(''))+input('Nome do plano contratado','plan',x.plan,'text','required maxlength="200"')+input('Valor negociado (R$)','amount',x.amount?rs(x.amount):'','number','required min="0.01" step="0.01"')+input('Data do fechamento','signedOn',x.signedOn||today(),'date','required')+select('Situação','status',options(statuses,x.status||'confirmed'))+input('Data do evento','eventDate',x.eventDate||today(),'date','required')+input('Horário inicial','start',x.start||'16:00','time','required')+input('Data final (inclusive madrugada)','endDate',x.endDate||x.eventDate||today(),'date','required')+input('Horário final','end',x.end||'22:00','time','required')+input('Local','location',x.location,'text','maxlength="500"')+area('Anotações de reuniões, briefing, entregas e condições','notes',x.notes)+`<fieldset class="mg-wide"><legend>Equipe e cachê combinado</legend>${d.freelancers.map(f=>{const t=x.team?.find(t=>t.id===f.id);return `<div class="mg-team"><label><input type="checkbox" name="team" value="${e(f.id)}" ${t?'checked':''}> ${e(f.name)} · ${e(f.role)}</label>${input('Cachê (R$)','rate-'+f.id,rs(t?.rate??f.rate),'number','min="0" step="0.01"')}</div>`;}).join('')||'Cadastre os freelancers primeiro.'}</fieldset><fieldset class="mg-wide"><legend>Condições de pagamento</legend>${hasReceipts?note('Já há recebimentos neste contrato. As parcelas existentes serão preservadas; registre pagamentos adicionais na aba Parcelas.'):'<p>Gere parcelas mensais iguais ou ajuste individualmente os vencimentos, valores e formas de pagamento.</p>'+input('Número de parcelas','count',x.installments?.length||1,'number','min="1" max="120" required')+input('Primeiro vencimento','first',x.installments?.[0]?.due||today(),'date','required')+select('Forma padrão','method',options(methods,x.installments?.[0]?.method||'boleto'))+button('generate','Gerar parcelas')}${!hasReceipts?`<div id="mg-installments">${installmentInputs(x.installments||[])}</div>`:table(['Vencimento','Valor','Forma'],x.installments.map(p=>[date(p.due),money(p.amount),e(methods[p.method])]))}</fieldset>`);
 }
 function installmentInputs(rows){return rows.map(p=>`<div class="mg-installment"><input type="hidden" name="partId" value="${e(p.id||uid())}">${input('Vencimento','partDue',p.due,'date','required')}${input('Valor (R$)','partAmount',rs(p.amount),'number','required min="0.01" step="0.01"')}${select('Forma','partMethod',options(methods,p.method))}</div>`).join('');}
 function contracts(){
  const x=edit?.key==='contracts'?(d.contracts.find(v=>v.id===edit.id)||{}):null;
  return `<div class="mg-actions">${button('new','Novo contrato +')}</div>${x?contractForm(x):''}${table(['Cliente e plano','Evento','Situação','Valor / recebido','Equipe','Ações'],[...d.contracts].sort((a,b)=>a.eventDate.localeCompare(b.eventDate)).map(c=>[e(clientName(c.clientId))+'<br>'+e(c.plan),date(c.eventDate)+' · '+e(c.start)+'<br>'+e(c.location),e(statuses[c.status]),money(c.amount)+'<br>'+money(c.installments.reduce((s,p)=>s+paidFor(d,c.id,p.id),0))+' recebido',c.team.map(t=>e(personName(t.id))+' · '+money(t.rate)).join('<br>')||'—',button('edit','Editar',c.id)+button('team-expenses','Gerar despesas da equipe',c.id)+button('delete','Excluir',c.id)]))}`;
 }
 function receiptForm(x){
  const c=d.contracts.find(c=>c.id===x.contractId),p=c?.installments.find(p=>p.id===x.installmentId);
  if(!p)return note('Selecione uma parcela para lançar o recebimento.');
  return form('Recebimento · '+contractName(c.id),`<p class="mg-wide">Vencimento ${date(p.due)} · Valor ${money(p.amount)} · Em aberto ${money(p.amount-paidFor(d,c.id,p.id))}</p>`+input('Data em que entrou na conta','date',x.date||today(),'date',`required max="${today()}"`)+input('Valor recebido (R$)','amount',rs(x.amount??(p.amount-paidFor(d,c.id,p.id))),'number','min="0.01" step="0.01" required')+area('Observação / comprovante de referência','notes',x.notes));
 }
 function receipts(){
  const x=edit?.key==='receipts'?(d.receipts.find(v=>v.id===edit.id)||edit):null;
  return `${x?receiptForm(x):''}<h3>Parcelas previstas</h3>${note('Pagamentos totais são contratos com uma parcela. Parcelas podem receber mais de um lançamento. Apenas recebimentos registrados entram no caixa.')} ${table(['Cliente / plano','Vencimento','Forma','Valor','Recebido','Saldo / situação','Ações'],listInstallments().sort((a,b)=>a.p.due.localeCompare(b.p.due)).map(({c,p,paid})=>[e(contractName(c.id)),date(p.due),e(methods[p.method]),money(p.amount),money(paid),money(p.amount-paid)+' · '+(paid===p.amount?'Quitada':c.status==='cancelled'?'Cancelada':c.status==='lead'?'Orçamento':p.due<today()?'Em atraso':'Pendente'),paid<p.amount&&booked(c)?button('receive','Registrar recebimento',c.id+'|'+p.id):'—']))}<h3>Recebimentos registrados — ${e(month)}</h3>${table(['Data','Cliente / plano','Valor','Observação','Ações'],d.receipts.filter(r=>r.date.slice(0,7)===month).sort((a,b)=>a.date.localeCompare(b.date)).map(r=>[date(r.date),e(contractName(r.contractId)),money(r.amount),e(r.notes),button('edit','Editar',r.id)+button('delete','Estornar lançamento',r.id)]))}`;
 }
 function expenseForm(x){return form('Despesa / conta a pagar',select('Categoria','category',options(categories,x.category||'other'))+input('Descrição','description',x.description,'text','required maxlength="500"')+input('Valor (R$)','amount',x.amount?rs(x.amount):'','number','required min="0.01" step="0.01"')+input('Vencimento','due',x.due||today(),'date','required')+input('Data do pagamento (vazio = pendente)','paidOn',x.paidOn,'date',`max="${today()}"`)+select('Contrato relacionado','contractId',contractOptions(x.contractId))+select('Freelancer relacionado','freelancerId',personOptions(x.freelancerId)));}
 function expenses(){const x=edit?.key==='expenses'?(d.expenses.find(v=>v.id===edit.id)||{}):null;return `<div class="mg-actions">${button('new','Nova despesa +')}${button('fixed','Lançar custos fixos informados')}</div>${x?expenseForm(x):''}${note('Despesas com data de pagamento entram no resultado daquele mês. Despesas sem pagamento entram nas contas a pagar.')} ${table(['Categoria / descrição','Vencimento','Pago em','Valor','Vínculo','Ações'],d.expenses.filter(x=>x.due.slice(0,7)===month||x.paidOn?.slice(0,7)===month||!x.paidOn).sort((a,b)=>a.due.localeCompare(b.due)).map(x=>[e(categories[x.category])+'<br>'+e(x.description),date(x.due),date(x.paidOn),money(x.amount),e(contractName(x.contractId))+(x.freelancerId?'<br>'+e(personName(x.freelancerId)):''),button('edit','Editar',x.id)+(!x.paidOn?button('pay','Marcar pago hoje',x.id):'')+button('delete','Excluir',x.id)]))}`;}
 function calendar(){
  const [y,m]=month.split('-').map(Number),days=new Date(Date.UTC(y,m,0)).getUTCDate(),first=new Date(Date.UTC(y,m-1,1)).getUTCDay();
  return note('Calendário interno de eventos. Os contratos confirmados e realizados também afetam a disponibilidade pública conforme a capacidade configurada. Google Agenda continua sendo consultado separadamente; não são criados eventos no Google.')+`<div class="mg-calendar">${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(t=>`<strong>${t}</strong>`).join('')}${'<div></div>'.repeat(first)}${Array.from({length:days},(_,i)=>{const day=month+'-'+String(i+1).padStart(2,'0');const events=d.contracts.filter(c=>booked(c)&&c.eventDate<=day&&c.endDate>=day&&!(c.endDate===day&&c.end==='00:00'));return `<div class="mg-day"><strong>${i+1}</strong>${events.map(c=>`<button type="button" data-mg="event" data-id="${e(c.id)}">${e(c.eventDate===day?c.start:'Continuação')} · ${e(clientName(c.clientId))}</button>`).join('')}</div>`;}).join('')}</div>`;
 }
 function settings(){const s=d.settings;return form('Metas financeiras e capacidade',input('Retirada mensal planejada (R$)','salary',rs(s.salary),'number','required min="0" step=".01"')+input('Meta mensal de custos fixos (R$)','fixed',rs(s.fixed),'number','required min="0" step=".01"')+input('Contratos mensais pretendidos','monthlyContracts',s.monthlyContracts,'number','required min="1" max="100"')+input('Reserva de crescimento (%)','reserve',s.reserve,'number','required min="0" max="80" step=".1"')+input('Provisões (%)','provision',s.provision,'number','required min="0" max="80" step=".1"')+input('Margem desejada (%)','profit',s.profit,'number','required min="0" max="80" step=".1"')+input('Capacidade simultânea de eventos por dia','capacity',s.capacity,'number','required min="1" max="100"')+input('Saldo anterior aos lançamentos (R$)','openingBalance',rs(s.openingBalance),'number','required step=".01"')+note('O saldo inicial deve ser anterior a todos os movimentos registrados para evitar duplicidade. As metas iniciais são R$ 3.000 de retirada, R$ 500 de fixos, 10% de reserva, 8% de provisões e 15% de lucro desejado.')); }
 function pricing(){
  return note('Projeções de margem por contrato: consideram toda a equipe, despesas vinculadas, rateio das metas mensais e reservas. Registre todos os custos estimados e reais; margens não são garantidas se houver gastos ainda não lançados. Taxas e tributos são cobertos pela provisão planejada.')+
  '<h3>Simulador de preço mínimo para a meta de lucro</h3><div class="admin-box" id="mg-price-box"><div class="admin-grid">'+input('Número de profissionais','pricePeople',2,'number','min="0" max="100" step="1"')+input('Diária por profissional (R$)','priceRate','600','number','min="0" step=".01"')+input('Demais custos diretos (R$)','priceOther','300','number','min="0" step=".01"')+'</div><p id="mg-price-result"></p>'+note('Rateio por '+d.settings.monthlyContracts+' contratos por mês. Altere as metas na aba Configurações.')+'</div><h3>Margens por contrato</h3>'+
  table(['Cliente / plano','Venda','Recebido / pago','Custo direto previsto','Rateio salário / fixos','Reserva / provisão','Resultado previsto / margem','Preço para meta'],d.contracts.filter(c=>c.status!=='cancelled').map(c=>{const s=contractSummary(d,c);return [e(contractName(c.id)),money(c.amount),money(s.received)+'<br>'+money(s.paid),money(s.direct),money(s.salary)+'<br>'+money(s.fixed),money(s.reserve)+'<br>'+money(s.provision),'<strong>'+money(s.result)+'</strong><br>'+(s.result/c.amount*100).toFixed(1)+'%',money(s.targetPrice)];}));
 }
 function reports(){
  const m=summary(), inc=d.receipts.filter(r=>r.date.slice(0,7)===month),out=d.expenses.filter(x=>x.paidOn?.slice(0,7)===month);
  return `<div class="mg-actions">${button('csv','Baixar relatório CSV')}${button('print','Imprimir / salvar PDF')}${button('backup','Exportar backup JSON')}</div>${note('Relatório gerencial por regime de caixa. Não substitui escrituração fiscal ou contábil. O backup inclui dados pessoais; guarde em local seguro.')}<div id="mg-report"><h2>HAX ESTÚDIO · Relatório ${e(month)}</h2>${overview()}<h3>Entradas realizadas</h3>${table(['Data','Contrato','Valor'],inc.map(r=>[date(r.date),e(contractName(r.contractId)),money(r.amount)]))}<h3>Saídas realizadas</h3>${table(['Data','Categoria','Descrição','Valor'],out.map(x=>[date(x.paidOn),e(categories[x.category]),e(x.description),money(x.amount)]))}</div>`;
 }
 function render(){
  if(!alive())return;
  panel.innerHTML=`<div class="mg"><div class="mg-header"><div><h2>Gestão HAX Estúdio</h2><p>Controle de contratos, fluxo de caixa e equipes.</p></div><label class="admin-field">Mês de análise<input id="mg-month" type="month" value="${e(month)}"></label></div>${preview?note('Demonstração em memória; não insira dados reais. Nenhum registro será salvo no servidor.'):''}<nav class="mg-tabs" aria-label="Gestão">${Object.entries(labels).map(([k,l])=>`<button type="button" data-mg="view" data-id="${k}" class="${view===k?'active':''}">${e(l)}</button>`).join('')}</nav><p id="mg-message" role="status"></p><div class="mg-content">${({overview,clients:()=>contacts('clients'),freelancers:()=>contacts('freelancers'),contracts,receipts,expenses,calendar,settings,reports,pricing})[view]()}</div></div>`;
  panel.querySelector('#mg-month').onchange=ev=>{if(ev.target.value){month=ev.target.value;edit=null;render();}};
  const priceBox=panel.querySelector('#mg-price-box');if(priceBox){const update=()=>{const val=name=>Number(priceBox.querySelector('[name="'+name+'"]').value);const people=val('pricePeople'),rate=val('priceRate'),other=val('priceOther');const direct=cents(people*rate+other),s=d.settings,base=direct+Math.round((s.salary+s.fixed)/s.monthlyContracts),price=Math.ceil(base/(1-(s.reserve+s.provision+s.profit)/100));priceBox.querySelector('#mg-price-result').textContent=[people,rate,other].every(v=>Number.isFinite(v)&&v>=0)?'Preço para atingir a margem: '+money(price)+' · Custo base: '+money(base):'Confira os valores.';};priceBox.oninput=update;update();}
  const f=panel.querySelector('#mg-form');if(f){f.onsubmit=submit;const cat=f.elements.catalog;if(cat)cat.onchange=()=>{const p=packages.find(p=>p.id===cat.value);if(p){f.elements.plan.value=p.name;f.elements.amount.value=p.price.toFixed(2);}};if(f.elements.eventDate)f.elements.eventDate.onchange=()=>{if(f.elements.endDate.value<f.elements.eventDate.value)f.elements.endDate.value=f.elements.eventDate.value;};}
 }
 async function submit(ev){
  ev.preventDefault();if(busy)return;const f=ev.currentTarget,fd=new FormData(f),g=k=>String(fd.get(k)||''),next=structuredClone(d);
  try{
   const id=edit?.id||uid();
   if(view==='clients'||view==='freelancers'){
    const row={id,name:g('name').trim(),phone:g('phone'),notes:g('notes'),...(view==='clients'?{email:g('email')}:{role:g('role'),rate:cents(g('rate'))})};replace(next,view,row);
   }else if(view==='contracts'){
    const old=d.contracts.find(x=>x.id===id),amount=cents(g('amount'));let installments;
    if(old&&d.receipts.some(r=>r.contractId===id))installments=old.installments;
    else if(fd.getAll('partId').length)installments=fd.getAll('partId').map((id,i)=>({id:String(id),due:String(fd.getAll('partDue')[i]),amount:cents(fd.getAll('partAmount')[i]),method:String(fd.getAll('partMethod')[i])}));
    else installments=schedule(amount,Number(g('count')),g('first'),g('method')).map(p=>({...p,id:uid()}));
    const c={id,clientId:g('clientId'),plan:g('plan').trim(),catalog:g('catalog'),amount,signedOn:g('signedOn'),eventDate:g('eventDate'),endDate:g('endDate'),start:g('start'),end:g('end'),location:g('location'),notes:g('notes'),status:g('status'),team:fd.getAll('team').map(id=>({id,rate:cents(g('rate-'+id))})),installments};
    if(teamConflict(d,c).length)throw Error('Há freelancer já escalado em um evento simultâneo. Revise a equipe.');
    replace(next,'contracts',c);
   }else if(view==='receipts'){
    const old=d.receipts.find(x=>x.id===id)||edit;replace(next,'receipts',{id,contractId:old.contractId,installmentId:old.installmentId,date:g('date'),amount:cents(g('amount')),notes:g('notes')});
   }else if(view==='expenses')replace(next,'expenses',{id,description:g('description').trim(),category:g('category'),amount:cents(g('amount')),due:g('due'),paidOn:g('paidOn'),contractId:g('contractId'),freelancerId:g('freelancerId')});
   else if(view==='settings')next.settings={salary:cents(g('salary')),fixed:cents(g('fixed')),openingBalance:cents(g('openingBalance')),monthlyContracts:Number(g('monthlyContracts')),capacity:Number(g('capacity')),reserve:Number(g('reserve')),provision:Number(g('provision')),profit:Number(g('profit'))};
   await save(next);
  }catch(err){message(err.message,true);}
 }
 function download(name,body,type){const url=URL.createObjectURL(new Blob([body],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function csv(){
  const m=summary(),rows=[['Tipo','Data / mês','Categoria','Descrição','Valor (R$)'],['Resumo',month,'Contratos fechados','',rs(m.sold)],['Resumo',month,'Recebido','',rs(m.income)],['Resumo',month,'Despesas pagas','',rs(m.out)],['Resumo',month,'Resultado de caixa','',rs(m.cashResult)],['Resumo',month,'Retirada do titular','',rs(m.salary)],['Resumo',month,'Reserva planejada','',rs(m.reserve)],['Resumo',month,'Provisões planejadas','',rs(m.provision)],['Resumo',month,'Saldo gerencial','',rs(m.available)],...d.receipts.filter(r=>r.date.slice(0,7)===month).map(r=>['Entrada',r.date,'Recebimento',contractName(r.contractId),rs(r.amount)]),...d.expenses.filter(x=>x.paidOn?.slice(0,7)===month).map(x=>['Saída',x.paidOn,categories[x.category],x.description,rs(x.amount)]),...listInstallments().filter(({c,p,paid})=>booked(c)&&p.due.slice(0,7)===month&&p.amount>paid).map(({c,p,paid})=>['A receber',p.due,methods[p.method],contractName(c.id),rs(p.amount-paid)]),...d.expenses.filter(x=>!x.paidOn&&x.due.slice(0,7)===month).map(x=>['A pagar',x.due,categories[x.category],x.description,rs(x.amount)])];
  const cell=(v,i)=>'"'+(i===4?String(v).replace('.',','):String(v).replace(/^[\s\u0000-\u001f]*[=+\-@]/,m=>"'"+m)).replaceAll('"','""')+'"';
  download('hax-relatorio-'+month+'.csv','\ufeff'+rows.map(r=>r.map(cell).join(';')).join('\r\n'),'text/csv;charset=utf-8');
 }
 panel.onclick=async ev=>{
  const b=ev.target.closest('[data-mg]');if(!b||busy||!alive())return;
  const action=b.dataset.mg,id=b.dataset.id;
  try{
   if(action==='view'){view=id;edit=null;render();}
   else if(action==='new'||action==='edit'){edit={key:view,id:action==='edit'?id:''};render();}
   else if(action==='cancel'){edit=null;render();}
   else if(action==='event'){view='contracts';edit={key:view,id};render();}
   else if(action==='receive'){const [contractId,installmentId]=id.split('|');edit={key:'receipts',contractId,installmentId};render();}
   else if(action==='generate'){const f=panel.querySelector('#mg-form'),v=f.elements;const rows=schedule(cents(v.amount.value),Number(v.count.value),v.first.value,v.method.value);panel.querySelector('#mg-installments').innerHTML=installmentInputs(rows);}
   else if(action==='delete'){if(!confirm(view==='receipts'?'Estornar este recebimento? O saldo será recalculado.':'Excluir este registro? Vínculos existentes impedem a exclusão.'))return;const next=structuredClone(d);next[view]=next[view].filter(x=>x.id!==id);await save(next);}
   else if(action==='pay'){if(!confirm('Confirmar pagamento realizado hoje?'))return;const next=structuredClone(d);next.expenses.find(x=>x.id===id).paidOn=today();await save(next);}
   else if(action==='team-expenses'){
    const next=structuredClone(d),c=next.contracts.find(c=>c.id===id);if(!booked(c))throw Error('Confirme o contrato antes de gerar as despesas.');
    let n=0;for(const t of c.team)if(t.rate>0&&!next.expenses.some(x=>x.contractId===id&&x.freelancerId===t.id&&x.category==='freelancer')){next.expenses.push({id:uid(),description:'Cachê · '+personName(t.id)+' · '+c.plan,category:'freelancer',amount:t.rate,due:c.eventDate,paidOn:'',contractId:id,freelancerId:t.id});n++;}
    if(!n){message('Nenhuma nova despesa; equipe sem cachê ou já lançada.');return;}await save(next);
   }else if(action==='fixed'){
    const next=structuredClone(d);let n=0;
    for(const [category,description,amount] of [['adobe','Pacote Adobe',5500],['traffic','Tráfego pago',25000],['das','DAS MEI (estimativa 2026 — conferir guia)',8605]])if(!next.expenses.some(x=>x.category===category&&x.due.slice(0,7)===month)){next.expenses.push({id:uid(),description,category,amount,due:month+'-20',paidOn:'',contractId:'',freelancerId:''});n++;}
    if(!n){message('Custos fixos deste mês já cadastrados.');return;}if(confirm('Criar '+n+' despesas pendentes? Confira os valores e vencimentos, especialmente o DAS.'))await save(next);
   }else if(action==='csv')csv();
   else if(action==='backup')download('hax-gestao-backup-'+today()+'.json',JSON.stringify(d,null,2),'application/json');
   else if(action==='print')window.print();
  }catch(err){message(err.message,true);}
 };
 panel.innerHTML='<p>Carregando gestão…</p>';
 try{await load();if(alive())render();}catch(err){if(alive())panel.textContent=err.message;}
}

import {randomUUID,randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {signR2,headR2,readR2} from '../lib/r2.mjs';
import {authenticated,sameOrigin,json,env} from '../lib/security.mjs';
import {faceAvailable,faceTicket} from '../lib/sports-face.mjs';
import {directPreviewsEnabled,isPreviewKey,previewLink} from '../lib/fotos-previews.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const err=(message,status=400)=>Object.assign(new Error(message),{status});
const required=(key)=>{const v=env(key);if(!v)throw err('Configuração pendente: '+key,503);return v;};
function dbBase(){return required('SUPABASE_URL').replace(/\/$/,'')+'/rest/v1/';}
async function db(table,{method='GET',query='',body,headers={}}={}){
 const key=env('SUPABASE_SECRET_KEY')||env('SUPABASE_SERVICE_ROLE_KEY')||required('SUPABASE_SECRET_KEY');
 const r=await fetch(dbBase()+table+query,{method,headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json',Accept:'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
 if(!r.ok){console.error('HAX DB',r.status,(await r.text()).slice(0,700));throw err('Erro ao consultar os dados da loja.',502);}
 const txt=await r.text();return txt?JSON.parse(txt):null;
}
const q=(v)=>encodeURIComponent(v);
const list=(t,query)=>db(t,{query});
const single=async(t,query)=>{const a=await list(t,query+'&limit=1');return a?.[0]||null;};
const change=(t,where,body)=>db(t,{method:'PATCH',query:where,body,headers:{Prefer:'return=representation'}});
function okAdmin(req){if(!authenticated(req))throw err('Entre no painel.',401);if(!['GET','HEAD'].includes(req.method)&&!sameOrigin(req))throw err('Origem não autorizada.',403);}
function checkOrigin(req){if(!sameOrigin(req))throw err('Origem não autorizada.',403);}
const uuid=x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x||'');
const noCache={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const secureEqual=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y);};
function access(req){return req.headers.get('x-hax-order-token')||new URL(req.url).searchParams.get('chave')||'';}
// Token de recuperação independente: o hash original nunca é revelado ou substituído.
function recoveryToken(order){
 const secret=env('ADMIN_SESSION_SECRET');
 if(secret.length<32)return '';
 return 'r1.'+createHmac('sha256',secret).update('hax-sports-recovery:'+order.id+':'+order.access_hash).digest('base64url');
}
async function authorizedOrder(req,id){
 if(!uuid(id))throw err('Pedido inválido.',400);
 const order=await single('hax_orders','?id=eq.'+q(id)+'&select=*');
 if(!order)throw err('Pedido não encontrado.',404);
 const token=access(req);
 if(token.length<32||(!secureEqual(hash(token),order.access_hash)&&!(order.status==='approved'&&recoveryToken(order)&&secureEqual(token,recoveryToken(order)))))throw err('Acesso ao pedido não autorizado.',403);
 return order;
}
function safeName(s,max=120){return String(s||'').replace(/[<>\r\n]/g,'').trim().slice(0,max);}
const sportsSchema=()=>env('HAX_SPORTS_SCHEMA')==='1';
const cardEnabled=()=>sportsSchema()&&env('HAX_SPORTS_CARD')==='1'&&env('CONTEXT')==='production';
function publicEvent(e){return {face_enabled:sportsSchema()&&faceAvailable(e),card_enabled:cardEnabled(),promotion_enabled:sportsSchema()&&e.promotion_enabled===true,promotion_tiers:sportsSchema()&&e.promotion_enabled?e.promotion_tiers||[]:[],id:e.id,title:e.title,slug:e.slug,description:e.description,event_date:e.event_date,price_cents:e.price_cents,cover_photo_id:e.cover_photo_id};}
function publicPhoto(p,published=false,now=Date.now()){
 const fallback='/api/fotos/preview/'+p.id;
 const signed=published?previewLink(p.preview_key,now):null;
 return {id:p.id,event_id:p.event_id,filename:p.filename,preview:signed?.url||fallback,preview_fallback:fallback,preview_expires_at:signed?.expires_at||null};
}
async function galleryPhotos(id){
 // PostgREST may cap a single result at 1000. Walk deterministic pages so
 // old saved carts and lightbox navigation work for every photo, not just page one.
 const photos=[];let offset=0;
 for(;;){
  const page=await list('hax_photos','?event_id=eq.'+q(id)+'&status=eq.ready&select=id,event_id,filename,preview_key&order=created_at.asc,id.asc&limit=500&offset='+offset);
  photos.push(...page);
  if(page.length<500)return photos;
  offset+=page.length;
 }
}
async function getEvent(id){return single('hax_events','?id=eq.'+q(id)+'&select=*');}
function paymentNotificationUrl(){
 const context=env('CONTEXT');
 const origin=context==='deploy-preview'?env('DEPLOY_PRIME_URL'):required('PUBLIC_SITE_URL');
 if(!origin||!/^https:\/\/[a-z0-9.-]+(?::443)?\/?$/i.test(origin))
  throw err('Configure o endereço HTTPS público do Webhook para este ambiente.',503);
 return origin.replace(/\/$/,'')+'/api/fotos/webhook';
}
async function getPayment(id){
 const resp=await fetch('https://api.mercadopago.com/v1/payments/'+encodeURIComponent(id),{headers:{Authorization:'Bearer '+required('MP_ACCESS_TOKEN')}});
 if(!resp.ok)throw err('Não foi possível confirmar o pagamento no Mercado Pago.',502);
 return resp.json();
}
async function syncPayment(order,payment){
 if(String(payment.id)!==String(order.payment_id)||String(payment.external_reference)!==order.id||(order.payment_method==='card'?payment.payment_type_id!=='credit_card':payment.payment_method_id!=='pix'))
   throw err('Pagamento não corresponde ao pedido.',409);
 if(Number(payment.transaction_amount)!==order.total_cents/100)throw err('Valor do pagamento inconsistente.',409);
 if(payment.live_mode!==true)throw err('Pagamento não é de produção.',409);
 const statuses={approved:'approved',rejected:'rejected',cancelled:'cancelled',refunded:'refunded',charged_back:'charged_back'};
 const next=statuses[payment.status]||'pending';
 if(order.status==='approved'&&next==='pending')return order;
 if(order.status===next&&order.payment_status===payment.status)return order;
 const rows=await change('hax_orders','?id=eq.'+q(order.id),{status:next,payment_status:payment.status,...(next==='approved'?{paid_at:order.paid_at||new Date().toISOString()}: {})});
 if(next==='approved'){const customer=await single('hax_customers','?id=eq.'+q(order.customer_id)+'&select=id');if(customer)await change('hax_customers','?id=eq.'+q(customer.id),{last_purchase_at:new Date().toISOString()});}
 return rows[0]||order;
}
function verifyWebhook(req,dataId){
 const header=req.headers.get('x-signature')||'',reqid=req.headers.get('x-request-id')||'';
 const parts=Object.fromEntries(header.split(',').map(s=>s.trim().split('=')));
 if(!parts.v1||!parts.ts||!reqid||!/^[0-9]+$/.test(parts.ts))return false;
 const time=Number(parts.ts),stamp=time<1e11?time*1000:time;
 if(Math.abs(Date.now()-stamp)>10*60*1000)return false;
 const manifest='id:'+String(dataId).toLowerCase()+';request-id:'+reqid+';ts:'+parts.ts+';';
 const expected=createHmac('sha256',required('MP_WEBHOOK_SECRET')).update(manifest).digest('hex');
 return secureEqual(parts.v1,expected);
}
async function attachCardPayment(order,payment){
 if(order.payment_method!=='card'||!order.preference_id||order.status!=='pending'||order.payment_id||payment.live_mode!==true||payment.status!=='approved'||payment.payment_type_id!=='credit_card'||payment.external_reference!==order.id||Number(payment.transaction_amount)!==order.total_cents/100||payment.currency_id!=='BRL'||!/^\d+$/.test(String(payment.id)))return order;
 const rows=await change('hax_orders','?id=eq.'+q(order.id)+'&payment_id=is.null&status=eq.pending',{payment_id:String(payment.id)});
 if(rows?.[0])return syncPayment(rows[0],payment);
 return await single('hax_orders','?id=eq.'+q(order.id)+'&select=*')||order;
}
async function checkOrderPayment(order){
 if(!order.payment_id&&order.payment_method==='card'&&order.preference_id&&order.status==='pending'){
  try{
   const res=await fetch('https://api.mercadopago.com/v1/payments/search?external_reference='+q(order.id)+'&status=approved&limit=10',{headers:{Authorization:'Bearer '+required('MP_ACCESS_TOKEN')}});
   if(res.ok)for(const p of (await res.json()).results||[]){const next=await attachCardPayment(order,p);if(next.payment_id)return next;}
  }catch(e){console.error('Card reconcile',e.message);}
  return order;
 }
 if(!order.payment_id)return order;
 try{return await syncPayment(order,await getPayment(order.payment_id));}catch(e){console.error('Payment reconcile',e.message);return order;}
}
async function serveR2(key,type,name,download=false,privatePreview=false){
 const obj=await readR2(key);
 const stream=obj.body;
 if(!stream)throw err('Arquivo não disponível.',404);
 const h={...noCache,'Content-Type':type||'application/octet-stream'};
 if(download)h['Content-Disposition']='attachment; filename*=UTF-8\'\''+encodeURIComponent(name||'foto.jpg');
 else if(!privatePreview)h['Cache-Control']='public,max-age=120,s-maxage=120';
 if(privatePreview)h['Vary']='Cookie';
 return new Response(stream,{status:200,headers:h});
}
function originalDisposition(name,inline){
 const filename=String(name||'foto.jpg').replace(/[\r\n\x00-\x1f\x7f]/g,'_');
 const ascii=filename.replace(/[^a-zA-Z0-9._ -]/g,'_')||'foto.jpg';
 const encoded=encodeURIComponent(filename).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
 return (inline?'inline':'attachment')+'; filename="'+ascii+'"; filename*=UTF-8'+"''"+encoded;
}
function filesForOrder(orderId){return list('hax_order_items','?order_id=eq.'+q(orderId)+'&select=photo_id,filename_snapshot,unit_price_cents&order=filename_snapshot.asc');}
async function handler(req){
 const u=new URL(req.url),path=u.pathname.split('/').filter(Boolean),kind=path[2]||'',id=path[3]||'';
 if(kind==='webhook'){
  if(req.method!=='POST')throw err('Método não permitido.',405);
  const body=await req.json(); const paymentId=String(u.searchParams.get('data.id')||body?.data?.id||'');
  if((u.searchParams.get('type')||body?.type)!=='payment'||!/^\d+$/.test(paymentId))return json({ok:true});
  if(!verifyWebhook(req,paymentId))throw err('Assinatura inválida.',401);
  const order=await single('hax_orders','?payment_id=eq.'+q(paymentId)+'&select=*');
  if(order)await syncPayment(order,await getPayment(paymentId));
  else if(sportsSchema()){
   const payment=await getPayment(paymentId);
   if(uuid(payment.external_reference)&&payment.payment_type_id==='credit_card'&&payment.status==='approved'){
    const candidate=await single('hax_orders','?id=eq.'+q(payment.external_reference)+'&select=*');
    if(candidate)await attachCardPayment(candidate,payment);
   }
  }
  return json({ok:true});
 }
 if(kind==='events'&&req.method==='GET'){
  const events=await list('hax_events','?published=eq.true&select=id,title,slug,description,event_date,price_cents,cover_photo_id&order=event_date.desc.nullslast');
  // Batch covers: one small metadata read per 100 events, no image transfer.
  const covers=events.filter(e=>uuid(e.cover_photo_id)).map(e=>e.cover_photo_id),byId=new Map();
  if(directPreviewsEnabled())for(let i=0;i<covers.length;i+=100){
   const page=await list('hax_photos','?id=in.('+covers.slice(i,i+100).map(q).join(',')+')&status=eq.ready&select=id,event_id,status,preview_key');
   for(const photo of page)if(photo.status==='ready')byId.set(photo.id,photo);
  }
  const now=Date.now();
  return json({events:events.map(e=>{
   const cover=byId.get(e.cover_photo_id);
   const preview=cover?.event_id===e.id?publicPhoto(cover,true,now):null;
   return {...publicEvent(e),cover_preview:preview?.preview||null,cover_preview_expires_at:preview?.preview_expires_at||null};
  })});
 }
 if(kind==='event'&&req.method==='GET'){
  if(!uuid(id))throw err('Evento inválido.');
  const event=await getEvent(id);if(!event||(event.published!==true&&!authenticated(req)))throw err('Evento não encontrado.',404);
  const photos=await galleryPhotos(id),now=Date.now();
  return json({event:{...publicEvent(event),preview_only:!event.published},photos:photos.map(p=>publicPhoto(p,event.published===true,now))});
 }
 if(kind==='preview'&&req.method==='GET'){
  if(!uuid(id))throw err('Imagem inválida.',404);
  const admin=authenticated(req);
  const photo=await single('hax_photos','?id=eq.'+q(id)+(admin?'&status=in.(ready,hidden)':'&status=eq.ready')+'&select=id,event_id,status,preview_key');
  if(!photo)throw err('Imagem não encontrada.',404);
  const event=await getEvent(photo.event_id);if(!event||(!admin&&(!event.published||photo.status==='hidden')))throw err('Imagem indisponível.',404);
  if(!isPreviewKey(photo.preview_key))throw err('Imagem indisponível.',404);
  // Old URLs still work. They recheck visibility before issuing a direct link.
  // Drafts stay same-origin and private; the bucket is never public.
  const isPublic=event.published===true&&photo.status!=='hidden';
  const signed=isPublic?previewLink(photo.preview_key):null;
  if(signed)return new Response(null,{status:302,headers:{Location:signed.url,...noCache,'Referrer-Policy':'no-referrer'}});
  return serveR2(photo.preview_key,'image/webp','preview.webp',false,!isPublic);
 }
 if(kind==='face-ticket'&&req.method==='POST'){
  checkOrigin(req);if(!sportsSchema())throw err('Busca indisponível.',503);
  const b=await req.json();if(b.consent!==true||!uuid(b.eventId))throw err('Autorização ou evento inválido.');
  const event=await getEvent(b.eventId);if(!faceAvailable(event))throw err('Busca indisponível ou limite atingido. Confira a galeria completa.',403);
  return json({worker:env('HAX_FACE_WORKER_URL'),ticket:faceTicket('search',event.id)});
 }
 if(kind==='checkout'&&req.method==='POST'){
  checkOrigin(req);required('MP_ACCESS_TOKEN');required('MP_WEBHOOK_SECRET');
  if(!required('MP_ACCESS_TOKEN').startsWith('APP_USR-'))throw err('Configure uma credencial de produção do Mercado Pago.',503);
  const body=await req.json();const eventId=body.eventId,ids=body.photoIds;const method=body.method==='card'?'card':'pix';if(method==='card'&&!cardEnabled())throw err('Cartão ainda não habilitado neste ambiente.',503);
  if(!uuid(eventId)||!Array.isArray(ids)||ids.length<1||ids.length>100||new Set(ids).size!==ids.length||!ids.every(uuid))throw err('Seleção de fotos inválida.');
  const name=safeName(body.name,100),whatsapp=String(body.whatsapp||'').replace(/\D/g,'');
  const email=String(body.email||'').trim().toLowerCase();
  if(name.length<3||whatsapp.length<10||whatsapp.length>13||email.length>160||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw err('Informe nome, WhatsApp com DDD e e-mail válidos.');
  const notificationUrl=paymentNotificationUrl(); // Validar o endereço antes de criar o pedido.
  const token=randomBytes(32).toString('base64url');
  const created=await db(method==='card'?'rpc/hax_create_sports_card_order':sportsSchema()?'rpc/hax_create_sports_order':'rpc/hax_create_order',{method:'POST',body:{p_event_id:eventId,p_photo_ids:ids,p_name:name,p_whatsapp:whatsapp,p_email:email,p_access_hash:hash(token)}});
  const orderId=created.id;
  if(sportsSchema()&&uuid(body.trafficSession)&&['instagram','facebook','google','whatsapp','direto','outros','tiktok','youtube','bing'].includes(body.trafficSource))await change('hax_orders','?id=eq.'+q(orderId),{traffic_session:body.trafficSession,traffic_source:body.trafficSource});
  if(method==='card'){
   const returnUrl=required('PUBLIC_SITE_URL').replace(/\/$/,'')+'/fotos/?cartao='+orderId;
   const types=['ticket','bank_transfer','atm','debit_card','prepaid_card','account_money','digital_currency','voucher','consumer_credits'];
   const pr=await fetch('https://api.mercadopago.com/checkout/preferences',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+required('MP_ACCESS_TOKEN'),'X-Idempotency-Key':orderId},body:JSON.stringify({items:[{id:orderId,title:'HAX Sports - '+ids.length+' foto(s)',quantity:1,currency_id:'BRL',unit_price:created.total_cents/100}],payer:{email},external_reference:orderId,notification_url:notificationUrl+'?source_news=webhooks',back_urls:{success:returnUrl,pending:returnUrl,failure:returnUrl},auto_return:'approved',payment_methods:{excluded_payment_types:types.map(id=>({id}))},expires:true,expiration_date_from:new Date().toISOString(),expiration_date_to:new Date(Date.now()+60*60*1000).toISOString()})});
   const pref=await pr.json().catch(()=>({}));
   let url;try{url=new URL(pref.init_point);}catch{}
   if(!pr.ok||!pref.id||!url||url.protocol!=='https:'||!['www.mercadopago.com.br','mercadopago.com.br','www.mercadopago.com','mercadopago.com'].includes(url.hostname)){
    await change('hax_orders','?id=eq.'+q(orderId),{status:'cancelled',payment_status:'card_preference_error'});
    throw err('Não foi possível abrir o pagamento por cartão.',502);
   }
   await change('hax_orders','?id=eq.'+q(orderId),{preference_id:String(pref.id),payment_status:'pending'});
   return json({orderId,token,total_cents:created.total_cents,checkout_url:url.href,method:'card'});
  }
  const mpr=await fetch('https://api.mercadopago.com/v1/payments',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+required('MP_ACCESS_TOKEN'),'X-Idempotency-Key':orderId},body:JSON.stringify({transaction_amount:created.total_cents/100,description:'HAX Sports - Pedido '+orderId.slice(0,8),payment_method_id:'pix',external_reference:orderId,payer:{email,first_name:name},notification_url:notificationUrl})});
  const payment=await mpr.json().catch(()=>({}));
  if(!mpr.ok||!payment?.id){
   const code=payment?.cause?.[0]?.code;
   // 13253: o recebedor ainda não tem chave Pix habilitada para gerar o QR Code.
   const missingPixKey=Number(code)===13253||/collector user without key enabled for QR/i.test(String(payment?.message||''));
   // Não registrar dados pessoais ou credenciais na saída do servidor.
   console.error('MP create failed',mpr.status,'code',Number.isFinite(Number(code))?Number(code):'unknown');
   if(missingPixKey){
    // A API recusou a criação do Pix: o pedido não pode permanecer "aguardando pagamento".
    try{
     await change('hax_orders','?id=eq.'+q(orderId),{status:'cancelled',payment_status:'pix_key_unavailable'});
    }catch(error){console.error('Não foi possível cancelar pedido sem Pix:',error.message);}
    throw err('Pix indisponível: a conta recebedora precisa ter uma chave Pix ativa no Mercado Pago. Abra o aplicativo > Área Pix > Gerenciar chaves. Código MP 13253. Nenhuma cobrança foi gerada.',503);
   }
   throw err('O Pix não pôde ser gerado pelo Mercado Pago. Nenhuma foto foi liberada; verifique a conta recebedora e tente novamente.',502);
  }
  const qr=payment.point_of_interaction?.transaction_data||{};
  await change('hax_orders','?id=eq.'+q(orderId),{payment_id:String(payment.id),payment_status:payment.status||'pending',pix_code:qr.qr_code||null,pix_qr_base64:qr.qr_code_base64||null,expires_at:payment.date_of_expiration||null});
  return json({orderId,token,total_cents:created.total_cents,pix_code:qr.qr_code||null,pix_qr_base64:qr.qr_code_base64||null,expires_at:payment.date_of_expiration||null});
 }
 if(kind==='order'&&req.method==='GET'){
  let order=await authorizedOrder(req,id);
  if(order.status==='pending')order=await checkOrderPayment(order);
  if(req.headers.get('x-hax-status-only')==='1'&&order.status!=='approved')return json({id:order.id,status:order.status,payment_method:order.payment_method||'pix',expires_at:order.expires_at});
  const items=await filesForOrder(order.id);
   return json({id:order.id,event_id:order.event_id,status:order.status,payment_method:order.payment_method||'pix',total_cents:order.total_cents,created_at:order.created_at,paid_at:order.paid_at,pix_code:order.pix_code,pix_qr_base64:order.pix_qr_base64,expires_at:order.expires_at,items:items.map(i=>{
    const download=order.status==='approved'?'/api/fotos/download/'+i.photo_id+'?pedido='+order.id+'&chave='+encodeURIComponent(access(req)):null;
    return {id:i.photo_id,name:i.filename_snapshot,download,original:download?download+'&modo=visualizar':null};
   })});
 }
 if(kind==='download'&&req.method==='GET'){
  if(!uuid(id))throw err('Foto inválida.',400);
  const orderId=u.searchParams.get('pedido');const admin=authenticated(req);
  if(!admin&&!uuid(orderId))throw err('Pedido necessário.',400);
  let items,filename,key;
  if(admin&&!orderId){const p=await single('hax_photos','?id=eq.'+q(id)+'&select=original_key,filename');if(!p)throw err('Foto não encontrada.',404);key=p.original_key;filename=p.filename;}
  else{
   let order=admin?await single('hax_orders','?id=eq.'+q(orderId)+'&select=*'):await authorizedOrder(req,orderId);
   if(!admin&&order?.status==='pending')order=await checkOrderPayment(order);
   if(!order||(!admin&&order.status!=='approved'))throw err('O arquivo será liberado após a confirmação do Pix.',403);
   items=await single('hax_order_items','?order_id=eq.'+q(orderId)+'&photo_id=eq.'+q(id)+'&select=original_key_snapshot,filename_snapshot');
   if(!items)throw err('Foto não pertence a este pedido.',403);key=items.original_key_snapshot;filename=items.filename_snapshot;
  }
  // URL assinada por prazo curto: download direto do R2 preserva arquivos grandes em resolução original.
  const inline=u.searchParams.get('modo')==='visualizar';
   return new Response(null,{status:302,headers:{Location:signR2('GET',key,600,{disposition:originalDisposition(filename,inline),cacheControl:'private, no-store'}),'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
 }
 if(kind==='admin'){
  okAdmin(req);
  if(id==='face-batch'&&req.method==='POST'){
   if(!sportsSchema())throw err('Migração pendente.',503);
   const b=await req.json();if(!uuid(b.id))throw err('Evento inválido.');
   const event=await getEvent(b.id);if(!event||!event.face_enabled||!faceAvailable({...event,published:true}))throw err('Reconhecimento desativado ou prazo vencido.',403);
   const photos=await galleryPhotos(event.id),indexed=[];
   for(let offset=0;;offset+=500){const page=await list('hax_face_index','?event_id=eq.'+q(event.id)+'&select=photo_id&limit=500&offset='+offset+'&order=photo_id');indexed.push(...page.map(p=>p.photo_id));if(page.length<500)break;}
   const done=new Set(indexed),pending=photos.filter(p=>!done.has(p.id)),items=[];
   for(const p of pending.slice(0,10)){const original=await single('hax_photos','?id=eq.'+q(p.id)+'&event_id=eq.'+q(event.id)+'&status=eq.ready&select=original_key');if(original)items.push({id:p.id,filename:p.filename,url:signR2('GET',original.original_key,600),ticket:faceTicket('index',event.id,p.id)});}
   return json({items,remaining:pending.length,done:indexed.length,worker:env('HAX_FACE_WORKER_URL')});
  }
  if(id==='face-purge'&&req.method==='POST'){
   if(!sportsSchema())throw err('Migração pendente.',503);
   const b=await req.json();if(!uuid(b.id)||!await getEvent(b.id))throw err('Evento inválido.');
   await change('hax_events','?id=eq.'+q(b.id),{face_enabled:false});
   return json({ticket:faceTicket('purge',b.id),worker:env('HAX_FACE_WORKER_URL')});
  }
  if(id==='insights'&&req.method==='GET'){
   if(!sportsSchema())return json({enabled:false});
   const days=Number(u.searchParams.get('days')||30);if(![7,30,90].includes(days))throw err('Período inválido.');
   const report=await db('rpc/hax_traffic_report',{method:'POST',body:{p_days:days}});
   return json({enabled:true,report});
  }
  if(id==='diagnostics'&&req.method==='GET'){
   // Somente o admin autenticado. Nunca retornar segredos ou chaves.
   const status={deployContext:env('CONTEXT')||'não informado',database:{ok:false},r2:{ok:false},watermark:{publicPath:'/fotos/marca-dagua.png',note:'Verificar publicação do arquivo na branch'}};
   try {
    if(!env('SUPABASE_URL')||!(env('SUPABASE_SECRET_KEY')||env('SUPABASE_SERVICE_ROLE_KEY')))throw Error('Variáveis SUPABASE_URL e/ou SUPABASE_SECRET_KEY ausentes');
    await list('hax_events','?select=id&limit=1');
    status.database={ok:true,message:'Conexão e tabela hax_events disponíveis'};
   }catch(error){status.database={ok:false,message:String(error.message||error).slice(0,180)};}
   try {
    if(!env('R2_ACCESS_KEY_ID')||!env('R2_SECRET_ACCESS_KEY'))throw Error('Credenciais secretas de acesso ao R2 ausentes');
    const ping=await fetch(signR2('GET','__hax_diagnostico_nao_existe__.txt',60),{method:'GET',cache:'no-store'});
    const body=(await ping.text()).slice(0,1200);
    const missingKey=ping.status===404&&/<Code>\s*NoSuchKey\s*<\/Code>/.test(body);
    const ok=missingKey;
    status.r2={ok,message:ok?'Credenciais e bucket aceitos (NoSuchKey esperado)':'Verifique R2_ACCOUNT_ID, R2_BUCKET e permissões: HTTP '+ping.status};
   }catch(error){status.r2={ok:false,message:String(error.message||error).slice(0,180)};}
   status.mercadoPago={configured:!!env('MP_ACCESS_TOKEN')&&!!env('MP_WEBHOOK_SECRET'),message:'Exige MP_ACCESS_TOKEN e MP_WEBHOOK_SECRET. O comprador informa e-mail no checkout; pagamento real ainda não verificado.'};
   status.notes='A configuração CORS só é comprovada com upload no navegador. O Netlify não pode ser verificado apenas pelo status do GitHub.';
   return json(status);
  }
  if(id==='data'&&req.method==='GET'){
   const sets={
    events:['hax_events','id,title,slug,description,event_date,price_cents,published,cover_photo_id,created_at,updated_at','id.asc'],
    photos:['hax_photos','id,event_id,filename,status,created_at','id.asc'],
    orders:['hax_orders','id,customer_id,buyer_name,buyer_whatsapp,buyer_email,event_id,total_cents,status,payment_status,payment_id,paid_at,created_at,expires_at','id.asc'],
    customers:['hax_customers','id,name,whatsapp,email,created_at,last_purchase_at','id.asc'],
    items:['hax_order_items','order_id,photo_id,filename_snapshot,unit_price_cents','order_id.asc,photo_id.asc']
   };
   const table=u.searchParams.get('table'),set=sets[table];const offset=Number(u.searchParams.get('offset')||0),eventId=u.searchParams.get('event');
   if(!Array.isArray(set)||!Number.isSafeInteger(offset)||offset<0)throw err('Consulta inválida.');
   if(eventId&&(table!=='photos'||!uuid(eventId)))throw err('Evento inválido.');
   const scoped=table==='photos'&&eventId;
   const extra=sportsSchema()?(table==='events'?',promotion_enabled,promotion_tiers,face_enabled,face_expires_at,face_search_count,face_search_limit':table==='orders'?',payment_method,traffic_source,traffic_session':''):'';
   const rows=await list(set[0],'?select='+set[1]+extra+(scoped?',preview_key':'')+(scoped?'&event_id=eq.'+q(eventId):'')+'&order='+set[2]+'&limit=200&offset='+offset);
   if(scoped){
    const event=await getEvent(eventId),now=Date.now();
    return json({rows:rows.map(({preview_key,...row})=>{const preview=publicPhoto({...row,preview_key},event?.published===true&&row.event_id===eventId&&row.status==='ready',now);return {...row,preview:preview.preview,preview_fallback:preview.preview_fallback,preview_expires_at:preview.preview_expires_at};}),next:rows.length===200?offset+200:null});
   }
   return json({rows,next:rows.length===200?offset+200:null});
  }
  if(id==='customer'&&req.method==='POST'){
   checkOrigin(req);const b=await req.json(),name=safeName(b.name,100),email=String(b.email||'').trim().toLowerCase();
   const digits=String(b.whatsapp||'').replace(/\D/g,'');const phone=(digits.length===10||digits.length===11)?'55'+digits:digits;
   if(name.length<3||!/^55\d{10,11}$/.test(phone)||!email||email.length>160||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw err('Informe nome, WhatsApp brasileiro com DDD e e-mail válidos.');
   const existing=await list('hax_customers','?whatsapp=in.('+q(phone)+','+q(phone.slice(2))+')&select=id&limit=1');
   if(existing.length)throw err('Já existe um cliente com este WhatsApp.',409);
   const rows=await db('hax_customers',{method:'POST',body:{name,whatsapp:phone,email},headers:{Prefer:'return=representation'}});
   return json({customer:rows[0]});
  }
  if(id==='dashboard'&&req.method==='GET'){
   const [events,photos,orders,customers,items]=await Promise.all([
    list('hax_events','?select=*&order=created_at.desc&limit=100'),
    list('hax_photos','?select=id,event_id,filename,status,created_at&order=created_at.desc&limit=2000'),
    list('hax_orders','?select=*&order=created_at.desc&limit=500'),
    list('hax_customers','?select=*&order=created_at.desc&limit=500'),
    list('hax_order_items','?select=*&limit=2000')
   ]);
   return json({events,photos,orders:orders.map(o=>({...o,access_hash:undefined,pix_qr_base64:undefined,pix_code:undefined})),customers,items});
  }
  if(id==='event'&&req.method==='POST'){
   checkOrigin(req);const b=await req.json();const title=safeName(b.title,160);const price=Math.round(Number(b.price)*100);
   if(title.length<3||!Number.isSafeInteger(price)||price<100||price>10000000)throw err('Informe título e preço válido (mínimo R$ 1).');
   const row={title,slug:'evento-'+randomUUID().slice(0,8),description:safeName(b.description||'',1000),event_date:b.event_date||null,price_cents:price,published:false};
   const added=await db('hax_events',{method:'POST',body:row,headers:{Prefer:'return=representation'}});
   return json({event:added[0]});
  }
  if(id==='event'&&req.method==='PATCH'){
   checkOrigin(req);const b=await req.json();if(!uuid(b.id))throw err('Evento inválido.');
   const patch={};if(typeof b.title==='string'&&safeName(b.title).length>=3)patch.title=safeName(b.title);
   if(typeof b.published==='boolean'){
    if(b.published){
     const ready=await list('hax_photos','?event_id=eq.'+q(b.id)+'&status=eq.ready&select=id&order=created_at.asc&limit=1');
     if(!ready?.length)throw err('Envie pelo menos uma fotografia antes de publicar o evento.');
     const current=await getEvent(b.id);
     if(!current?.cover_photo_id)patch.cover_photo_id=ready[0].id;
    }
    patch.published=b.published;
   }
   if(typeof b.description==='string')patch.description=safeName(b.description,1000);
   if(b.price!==undefined){const cents=Math.round(Number(b.price)*100);if(!Number.isSafeInteger(cents)||cents<100||cents>10000000)throw err('Preço inválido.');patch.price_cents=cents;}
   if(b.promotion_enabled!==undefined||b.promotion_tiers!==undefined){
    if(!sportsSchema())throw err('Aplique a migração HAX Sports e habilite a configuração antes de ativar promoções.',503);
    if(typeof b.promotion_enabled!=='boolean'||!Array.isArray(b.promotion_tiers)||b.promotion_tiers.length>10)throw err('Promoção inválida.');
    const current=await getEvent(b.id);if(!current)throw err('Evento inexistente.',404);
    let last=1,price=patch.price_cents||current.price_cents;
    const tiers=b.promotion_tiers.map(t=>({min:Number(t.min),price_cents:Number(t.price_cents)})).sort((a,b)=>a.min-b.min);
    for(const t of tiers){if(!Number.isInteger(t.min)||t.min<=last||t.min>100||!Number.isInteger(t.price_cents)||t.price_cents<100||t.price_cents>=price)throw err('Faixas devem ter quantidades crescentes e preços decrescentes (mínimo R$ 1).');last=t.min;price=t.price_cents;}
    if(b.promotion_enabled&&!tiers.length)throw err('Adicione pelo menos uma faixa.');
    patch.promotion_enabled=b.promotion_enabled;patch.promotion_tiers=tiers;
   }else if(patch.price_cents&&sportsSchema()){
    const current=await getEvent(b.id);if(current?.promotion_enabled&&current.promotion_tiers?.some(t=>t.price_cents>=patch.price_cents))throw err('Desative ou ajuste a promoção antes de reduzir o preço base.');
   }
   if(b.face_enabled!==undefined){
    if(!sportsSchema())throw err('Aplique a migração antes de configurar reconhecimento.',503);
    if(typeof b.face_enabled!=='boolean')throw err('Configuração inválida.');
    patch.face_enabled=b.face_enabled;
    if(b.face_enabled){
     if(!env('HAX_FACE_WORKER_URL')||env('HAX_FACE_SHARED_SECRET').length<32)throw err('Configure o Worker antes de ativar.',503);
     if(b.consentConfirmed!==true)throw err('Confirme a base legal e autorizações das pessoas fotografadas.',400);
     const expires=Date.parse(b.face_expires_at),limit=Number(b.face_search_limit);
     if(!Number.isFinite(expires)||expires<=Date.now()||expires>Date.now()+31*86400000||!Number.isInteger(limit)||limit<1||limit>10000)throw err('Escolha prazo de até 30 dias e limite válido.');
     patch.face_expires_at=new Date(expires).toISOString();patch.face_search_limit=limit;
    }
   }
   if(b.cover_photo_id!==undefined){
    if(b.cover_photo_id!==null){
     if(!uuid(b.cover_photo_id))throw err('Capa inválida.');
     const cover=await single('hax_photos','?id=eq.'+q(b.cover_photo_id)+'&event_id=eq.'+q(b.id)+'&status=eq.ready&select=id');
     if(!cover)throw err('A capa precisa ser uma foto disponível deste evento.');
    }
    patch.cover_photo_id=b.cover_photo_id;
   }
   patch.updated_at=new Date().toISOString();
   const rows=await change('hax_events','?id=eq.'+q(b.id),patch);
   return json({event:rows[0]});
  }
  if(id==='sign-upload'&&req.method==='POST'){
   checkOrigin(req);const b=await req.json(),event=await getEvent(b.eventId);
   if(!event)throw err('Evento não encontrado.',404);
   const filename=safeName(b.filename,180),size=Number(b.size),type=String(b.type||'');
   if(!/\.(jpe?g|png|webp)$/i.test(filename)||!['image/jpeg','image/png','image/webp'].includes(type)||!Number.isFinite(size)||size<100||size>70*1024*1024)throw err('Use fotos JPG/PNG/WebP de até 70 MB.');
   const photoId=randomUUID(),original='originais/'+event.id+'/'+photoId+'/'+filename.replace(/[^a-zA-Z0-9._-]/g,'_'),preview='previas/'+event.id+'/'+photoId+'.webp';
   const originalUrl=signR2('PUT',original,900),previewUrl=signR2('PUT',preview,900);
   await db('hax_photos',{method:'POST',body:{id:photoId,event_id:event.id,original_key:original,preview_key:preview,filename,mime_type:type,size_bytes:size},headers:{Prefer:'return=minimal'}});
   return json({photoId,originalUrl,previewUrl});
  }
  if(id==='finish-upload'&&req.method==='POST'){
   checkOrigin(req);const b=await req.json();const p=await single('hax_photos','?id=eq.'+q(b.photoId)+'&select=*');
   if(!p)throw err('Foto inexistente.',404);
   const [orig,prev]=await Promise.all([headR2(p.original_key),headR2(p.preview_key)]);
   if(Number(orig.length)!==Number(p.size_bytes)||!Number(prev.length))throw err('Envio incompleto: tente novamente.');
   await change('hax_photos','?id=eq.'+q(p.id),{status:'ready'});
   // A primeira fotografia recebida vira capa se o evento ainda não tiver uma.
   await change('hax_events','?id=eq.'+q(p.event_id)+'&cover_photo_id=is.null',{cover_photo_id:p.id});
   return json({ok:true,id:p.id});
  }
  if(id==='hide-photo'&&req.method==='POST'){
   checkOrigin(req);const b=await req.json();if(!uuid(b.id))throw err('Foto inválida.');
   await change('hax_photos','?id=eq.'+q(b.id),{status:b.hidden?'hidden':'ready'});return json({ok:true});
  }
  if(id==='recovery-link'&&req.method==='POST'){
   checkOrigin(req);const b=await req.json();if(!uuid(b.id))throw err('Pedido inválido.');
   const order=await single('hax_orders','?id=eq.'+q(b.id)+'&select=*');
   if(!order||order.status!=='approved')throw err('Somente pedidos aprovados podem ser recuperados.',403);
   const verified=await checkOrderPayment(order);
   if(verified.status!=='approved')throw err('Pagamento não está aprovado.',409);
   const token=recoveryToken(verified);if(!token)throw err('Configuração de segurança pendente.',503);
   return json({link:u.origin+'/fotos/?pedido='+verified.id+'&chave='+q(token)});
  }
  if(id==='order-status'&&req.method==='POST'){
   checkOrigin(req);const b=await req.json();const order=await single('hax_orders','?id=eq.'+q(b.id)+'&select=*');
   if(!order)throw err('Pedido inexistente.',404);
   const next=await checkOrderPayment(order);return json({status:next.status});
  }
  throw err('Ação não encontrada.',404);
 }
 throw err('Rota não encontrada.',404);
}
export default async (req)=>{try{return await handler(req);}catch(e){console.error('Fotos API',e.message);return json({error:e.status?e.message:'Não foi possível concluir esta operação. Tente novamente.'},e.status||500);}};
export const config={path:['/api/fotos/events','/api/fotos/event/:id','/api/fotos/preview/:id','/api/fotos/order/:id','/api/fotos/download/:id','/api/fotos/admin/:action','/api/fotos/webhook']};

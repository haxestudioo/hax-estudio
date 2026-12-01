const track=(...args)=>globalThis.HaxTraffic?.track(...args),trafficContext=()=>globalThis.HaxTraffic?.trafficContext()||{},startTraffic=(...args)=>globalThis.HaxTraffic?.startTraffic(...args);
const $=s=>document.querySelector(s),fmt=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
let allPhotos=[];let events=[],event=null,photos=[],selected=new Set(),lightId=null,lightIndex=-1,order=null,poll=null,orderStatus=null;
const PAGE_SIZE=48;let visiblePhotos=PAGE_SIZE,renderedPhotos=0,eventRequest=0,pollGeneration=0,pollStartedAt=0,orderFlight=null;
let contactLoaded=false,contactFlight=null;
const savedCartKey=id=>'hax-cart-'+id;
function escapeHTML(x){return String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function api(path,options={}){const r=await fetch('/api/fotos/'+path,{...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})},cache:'no-store'});const b=await r.json();if(!r.ok)throw Error(b.error||'Falha na operação.');return b;}
function notify(s){$('#checkout-message').textContent=s||'';}
function previewSource(url,fallback,expires){return url&&(!expires||Date.parse(expires)>Date.now()+5000)?url:fallback;}
function photoSource(p){return previewSource(p.preview,p.preview_fallback||'/api/fotos/preview/'+p.id,p.preview_expires_at);}
function previewAttributes(url,fallback,expires){return 'src="'+escapeHTML(previewSource(url,fallback,expires))+'" data-preview-fallback="'+escapeHTML(fallback)+'" referrerpolicy="no-referrer" decoding="async"';}
// A signed preview may expire while a customer is browsing. The old route rechecks visibility and redirects; retry only once.
document.addEventListener('error',e=>{const img=e.target;if(img?.tagName!=='IMG'||!img.dataset.previewFallback)return;const fallback=img.dataset.previewFallback;if(img.getAttribute('src')===fallback||img.dataset.previewRetried==='1')return;img.dataset.previewRetried='1';img.src=fallback;},true);
function renderEvents(){
 const term=($('#event-search')?.value||'').trim().toLocaleLowerCase('pt-BR');
 const matching=events.filter(x=>[x.title,x.description,x.event_date].some(v=>String(v||'').toLocaleLowerCase('pt-BR').includes(term)));
 $('#events').innerHTML=matching.length?matching.map(e=>'<button class="event" data-event="'+e.id+'"><div class="event-image">'+(e.cover_photo_id?'<img loading="lazy" '+previewAttributes(e.cover_preview,'/api/fotos/preview/'+e.cover_photo_id,e.cover_preview_expires_at)+' alt="">':'HAX')+'</div><div class="event-body"><small>'+escapeHTML(e.event_date?new Date(e.event_date+'T12:00:00').toLocaleDateString('pt-BR'):'GALERIA DISPONÍVEL')+'</small><h3>'+escapeHTML(e.title)+'</h3><span>VER FOTOGRAFIAS</span></div></button>').join(''):'<p class="muted">'+(term?'Nenhum evento encontrado. Tente outro nome.':'Novos eventos em breve.')+'</p>';
}
async function loadEvents(){try{({events}=await api('events'));renderEvents();}catch(e){$('#events').textContent=e.message;}}
function persistCart(){if(event)localStorage.setItem(savedCartKey(event.id),JSON.stringify([...selected]));}
function promoPrice(count){const tiers=event?.promotion_enabled?event.promotion_tiers||[]:[];return tiers.reduce((price,t)=>count>=t.min?Math.min(t.price_cents,price):price,event?.price_cents||0);}
function drawPromotion(count){
 const el=$('#promotion-progress');const tiers=event?.promotion_enabled?event.promotion_tiers||[]:[];
 el.classList.toggle('hidden',!tiers.length);if(!tiers.length)return;
 const next=tiers.find(t=>t.min>count),price=promoPrice(count),target=next?.min||tiers.at(-1).min;
 el.innerHTML='<strong>'+(next?'Faltam '+(next.min-count)+' foto(s) para desbloquear '+fmt(next.price_cents)+' por foto!':'✓ Melhor preço desbloqueado!')+'</strong><div class="promo-tiers">'+[{min:1,price_cents:event.price_cents},...tiers].map(t=>'<span class="promo-tier '+(count>=t.min?'unlocked':'')+'">'+t.min+'+ fotos · '+fmt(t.price_cents)+'/foto</span>').join('')+'</div><progress max="'+target+'" value="'+Math.min(count,target)+'"></progress><small>'+count+' selecionadas · '+fmt(price)+' por foto · economia de '+fmt(count*(event.price_cents-price))+'</small>';
}
function updateCart(){const count=selected.size;$('#count').textContent=count;$('#sticky-count').textContent=count+' foto'+(count===1?'':'s');$('#sticky-total').textContent=event?fmt(count*promoPrice(count)):'';$('#sticky-cart').classList.toggle('hidden',!count||!!event?.preview_only);$('#checkout-button').disabled=!count||!!event?.preview_only;drawPromotion(count);}
function tile(p){
 return '<article class="tile '+(selected.has(p.id)?'selected':'')+'"><button class="preview" data-preview="'+p.id+'" aria-label="Ampliar '+escapeHTML(p.filename)+'"><img loading="lazy" '+previewAttributes(p.preview,p.preview_fallback||'/api/fotos/preview/'+p.id,p.preview_expires_at)+' alt="'+escapeHTML(p.filename)+'" draggable="false"></button><div class="tile-details"><span title="'+escapeHTML(p.filename)+'">'+escapeHTML(p.filename)+'</span><button data-select="'+p.id+'">'+(selected.has(p.id)?'✓ ESCOLHIDA':'+ ESCOLHER')+'</button></div></article>';
}
function tiles(reset=false){
 const grid=$('#photos');
 if(reset){grid.replaceChildren();renderedPhotos=0;}
 if(!photos.length){grid.innerHTML='<p class="muted">Nenhuma fotografia disponível neste evento.</p>';}
 else if(renderedPhotos<Math.min(visiblePhotos,photos.length)){
  const end=Math.min(visiblePhotos,photos.length);
  grid.insertAdjacentHTML('beforeend',photos.slice(renderedPhotos,end).map(tile).join(''));renderedPhotos=end;
 }
 // Do not recreate images on selection/deselection. Their loaded resource and scroll stay intact.
 grid.querySelectorAll('[data-select]').forEach(b=>{const chosen=selected.has(b.dataset.select);b.closest('.tile').classList.toggle('selected',chosen);b.textContent=chosen?'✓ ESCOLHIDA':'+ ESCOLHER';});
 $('#gallery-more').classList.toggle('hidden',photos.length<=PAGE_SIZE);
 $('#gallery-progress').textContent='Exibindo '+Math.min(visiblePhotos,photos.length)+' de '+photos.length+' fotos';
 $('#load-more').classList.toggle('hidden',visiblePhotos>=photos.length);
}
function select(id){if(!selected.has(id)&&selected.size>=100){alert('Selecione até 100 fotos por pedido. Você pode fazer outro pedido depois.');return;}selected.has(id)?selected.delete(id):selected.add(id);persistCart();tiles();updateCart();if(event&&!event.preview_only)track('cart',{event_id:event.id,selected_count:selected.size});}
async function openEvent(id){const request=++eventRequest;try{const data=await api('event/'+id);if(request!==eventRequest)return;event=data.event;photos=data.photos;allPhotos=photos;$('#face-search').classList.toggle('hidden',!event.face_enabled||event.preview_only);$('#face-status').textContent='';$('#face-consent').checked=false;$('#face-file').value='';$('#face-clear').classList.add('hidden');if(!event.preview_only)track('event',{event_id:event.id});visiblePhotos=PAGE_SIZE;const all=new Set(photos.map(p=>p.id));try{selected=new Set(JSON.parse(localStorage.getItem(savedCartKey(id))||'[]').filter(i=>all.has(i)));}catch{selected=new Set();}$('#event-title').textContent=event.title;$('#event-description').textContent=event.description||'';$('#draft-preview').classList.toggle('hidden',!event.preview_only);$('#photo-total').textContent=photos.length+' fotografias';$('#unit-price').textContent=fmt(event.price_cents)+' por foto';$('#gallery').classList.remove('hidden');$('#events').closest('section').classList.add('hidden');tiles(true);updateCart();history.replaceState({},'',location.pathname+'#evento='+id);$('#gallery').scrollIntoView({behavior:'smooth'});}catch(e){if(request===eventRequest)alert(e.message);}}
function cartOpen(){if(event?.preview_only){alert('Este evento está em rascunho. Publique no painel para habilitar compras.');return;}if(!selected.size){alert('Selecione uma ou mais fotos primeiro.');return;}stopPolling();order=null;orderStatus=null;loadContact();$('#pay-card').classList.toggle('hidden',!event?.card_enabled);$('#pix-fields').classList.remove('hidden');$('#checkout').classList.remove('is-approved');$('#card-option').classList.remove('hidden');$('#checkout-items').classList.remove('hidden');$('#checkout-title').textContent='Finalizar pedido';$('#buyer').classList.remove('hidden');$('#payment').classList.add('hidden');$('#approved').classList.add('hidden');const list=allPhotos.filter(p=>selected.has(p.id));$('#checkout-items').innerHTML='<div><strong>'+list.length+' fotografia(s)</strong><strong>'+fmt(list.length*promoPrice(list.length))+'</strong></div><p class="sub">'+list.map(p=>escapeHTML(p.filename)).join(' · ')+'</p>';notify('');$('#checkout').showModal();}
function orderLink(){return location.origin+'/fotos/?pedido='+order.id+'&chave='+encodeURIComponent(order.token);}
async function copyLink(){if(!order)return;const link=orderLink();try{await navigator.clipboard.writeText(link);notify('Link do pedido copiado. Guarde para acessar depois.');}catch{window.prompt('Copie e guarde o link do seu pedido:',link);}}
function saveOrder(o){stopPolling();order=o;orderStatus=null;try{localStorage.setItem('hax-last-order',JSON.stringify(o));}catch{}history.replaceState({},'',location.pathname+'?pedido='+o.id+'&chave='+encodeURIComponent(o.token));}
async function buyerSubmit(e){e.preventDefault();const button=e.submitter||$('#pay');$('#pay').disabled=true;$('#pay-card').disabled=true;notify('Gerando pagamento...');const form=new FormData(e.currentTarget);try{const data=await api('checkout',{method:'POST',body:JSON.stringify({eventId:event.id,photoIds:[...selected],...trafficContext(),method:button.value==='card'?'card':'pix',name:String(form.get('name')).trim(),whatsapp:String(form.get('whatsapp')),email:String(form.get('email')).trim().toLowerCase()})});track('checkout',{event_id:event.id});saveOrder({id:data.orderId,token:data.token});if(data.checkout_url){location.assign(data.checkout_url);return;}$('#buyer').classList.add('hidden');$('#payment').classList.remove('hidden');notify('');renderPix(data);await refreshOrder();startPolling();}catch(e){notify(e.message);}finally{$('#pay').disabled=false;$('#pay-card').disabled=false;}}
function renderPix(data){$('#pix-code').value=data.pix_code||'';$('#qr').classList.toggle('hidden',!data.pix_qr_base64);if(data.pix_qr_base64)$('#qr').src='data:image/png;base64,'+data.pix_qr_base64;$('#payment-status').textContent='Pix gerado. Pague pelo aplicativo do seu banco. A confirmação acontece automaticamente.';}
function renderPurchased(items){
 const list=$('#download-list');list.replaceChildren();
 if(!items.length){list.textContent='Não encontramos os arquivos deste pedido. Fale com a HAX Estúdio; não é necessário pagar novamente.';return;}
 items.forEach(item=>{
  if(!item.download)return;
  const card=document.createElement('article');card.className='purchased-photo';
  const original=item.original||item.download+'&modo=visualizar';
  const imageLink=document.createElement('a');imageLink.className='purchased-image';imageLink.href=original;imageLink.target='_blank';imageLink.rel='noopener noreferrer';imageLink.setAttribute('aria-label','Abrir foto original '+item.name);
  const image=document.createElement('img');image.alt=item.name;image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer';
  const imageError=document.createElement('span');imageError.className='purchased-image-error hidden';imageError.textContent='Não foi possível carregar a foto. Toque aqui para abrir o original.';
  image.addEventListener('error',()=>{image.classList.add('hidden');imageError.classList.remove('hidden');});
  image.src=original;imageLink.append(image,imageError);
  const details=document.createElement('div');details.className='purchased-details';
  const name=document.createElement('span');name.className='purchased-name';name.textContent=item.name;
  const download=document.createElement('a');download.className='primary purchased-download';download.href=item.download;download.rel='noreferrer';download.textContent='↓ BAIXAR FOTO';
  const alternatives=document.createElement('div');alternatives.className='purchased-alternatives';
  const direct=document.createElement('a');direct.href=item.download;direct.rel='noreferrer';direct.textContent='Download direto';
  const open=document.createElement('a');open.href=original;open.target='_blank';open.rel='noopener noreferrer';open.textContent='Abrir foto original';
  const message=document.createElement('p');message.className='purchased-message';message.setAttribute('role','status');
  download.addEventListener('click',async e=>{
   if(typeof URL.createObjectURL!=='function')return;
   e.preventDefault();if(download.getAttribute('aria-busy')==='true')return;
   download.setAttribute('aria-busy','true');download.textContent='PREPARANDO FOTO…';message.textContent='';
   try{
    const response=await fetch(original,{cache:'no-store',referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error('Arquivo indisponível');
    const blob=await response.blob();if(!blob.size||(!blob.type.startsWith('image/')&&blob.type!=='application/octet-stream'&&blob.type!==''))throw Error('Arquivo inválido');
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=url;link.download=item.name||'foto.jpg';document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    message.textContent='Se o arquivo não aparecer nos downloads, use Download direto ou Abrir foto original.';
   }catch{message.textContent='Não foi possível baixar automaticamente. Tente Download direto ou abra a foto original e salve pelo navegador.';}
   finally{download.removeAttribute('aria-busy');download.textContent='↓ BAIXAR FOTO';}
  });
  alternatives.append(direct,open);details.append(name,download,alternatives,message);card.append(imageLink,details);list.append(card);
 });
}
function refreshOrder(){
 if(!order)return Promise.resolve();const active=order;
 if(orderFlight?.active===active)return orderFlight.promise;
 const promise=refreshOrderOnce(active).finally(()=>{if(orderFlight?.promise===promise)orderFlight=null;});orderFlight={active,promise};return promise;
}
async function refreshOrderOnce(active){
 const d=await api('order/'+active.id,{headers:{'x-hax-order-token':active.token,...(orderStatus==='pending'?{'x-hax-status-only':'1'}:{})}});
 if(order!==active)return;
 const previous=orderStatus;orderStatus=d.status;
 if(d.status==='approved'){
  stopPolling();
  $('#buyer').classList.add('hidden');$('#payment').classList.add('hidden');$('#approved').classList.remove('hidden');$('#checkout').classList.add('is-approved');$('#card-option').classList.add('hidden');$('#checkout-items').classList.add('hidden');
  $('#checkout-title').textContent='Fotos liberadas!';
  updateSupportLink(active.id);
  if(previous!=='approved'){
   renderPurchased(d.items||[]);notify('');$('#checkout').scrollTop=0;
   const purchased=new Set((d.items||[]).map(i=>i.id));
   if(d.event_id){
    try{const key=savedCartKey(d.event_id);const remaining=JSON.parse(localStorage.getItem(key)||'[]').filter(id=>!purchased.has(id));if(remaining.length)localStorage.setItem(key,JSON.stringify(remaining));else localStorage.removeItem(key);}catch{}
    if(event?.id===d.event_id){selected=new Set([...selected].filter(id=>!purchased.has(id)));tiles();updateCart();}
   }
  }
 }else{
  $('#approved').classList.add('hidden');$('#checkout').classList.remove('is-approved');$('#card-option').classList.remove('hidden');$('#payment').classList.remove('hidden');
  $('#pix-fields').classList.toggle('hidden',d.payment_method==='card');
  if(d.pix_code&&($('#pix-code').value!==d.pix_code||previous===null))renderPix(d);
  if(d.status!=='pending')stopPolling();
  $('#payment-status').textContent=d.status==='pending'?(d.payment_method==='card'?'Aguardando confirmação do cartão pelo Mercado Pago.':'Aguardando confirmação do Pix. Seus arquivos estão reservados no pedido.'):'Pagamento: '+d.status+'. Em caso de dúvida, fale com a HAX Estúdio.';
 }
 return d;
}
function stopPolling(){if(poll)clearTimeout(poll);poll=null;pollGeneration++;}
function startPolling(){stopPolling();if(!order||!$('#checkout').open||(orderStatus&&orderStatus!=='pending'))return;const generation=pollGeneration,active=order;pollStartedAt=Date.now();
 const schedule=()=>{if(generation!==pollGeneration||order!==active||!$('#checkout').open||(orderStatus&&orderStatus!=='pending'))return;const elapsed=Date.now()-pollStartedAt,delay=elapsed<60000?9000:elapsed<300000?15000:30000;poll=setTimeout(async()=>{poll=null;if(generation!==pollGeneration||order!==active)return;if(document.visibilityState==='visible')await refreshOrder().catch(()=>{});schedule();},delay);};schedule();
}
async function resume(id,token){if(!id||!token)return;saveOrder({id,token});loadContact();$('#pix-code').value='';$('#qr').removeAttribute('src');$('#qr').classList.add('hidden');$('#checkout').classList.remove('is-approved');$('#card-option').classList.remove('hidden');$('#checkout-items').classList.add('hidden');$('#download-list').replaceChildren();if(!$('#checkout').open)$('#checkout').showModal();$('#checkout-title').textContent='Seu pedido';$('#buyer').classList.add('hidden');$('#payment').classList.remove('hidden');$('#approved').classList.add('hidden');notify('Consultando seu pedido...');try{await refreshOrder();startPolling();}catch(e){notify(e.message);}}
function recover(){let last;try{last=JSON.parse(localStorage.getItem('hax-last-order')||'null');}catch{}if(last?.id&&last?.token){resume(last.id,last.token);return;}const url=prompt('Cole aqui o link do seu pedido salvo ou recuperado:');if(!url)return;try{const u=new URL(url);if(u.origin!==location.origin)throw Error('Link inválido.');resume(u.searchParams.get('pedido'),u.searchParams.get('chave'));}catch{alert('Link inválido. Contate a HAX Estúdio e informe seu nome e WhatsApp.');}}
let viewerZoom=1,viewerPanX=0,viewerPanY=0,viewerTouch=null,lastTapAt=0;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
function renderZoom(){
 const stage=$('#viewer-stage'),img=$('#large-photo');
 const limX=stage.clientWidth*(viewerZoom-1)/2;
 const limY=stage.clientHeight*(viewerZoom-1)/2;
 viewerPanX=clamp(viewerPanX,-limX,limX);
 viewerPanY=clamp(viewerPanY,-limY,limY);
 img.style.setProperty('--photo-zoom',String(viewerZoom));
 img.style.setProperty('--pan-x',viewerPanX+'px');
 img.style.setProperty('--pan-y',viewerPanY+'px');
 $('#zoom-reset').textContent=Math.round(viewerZoom*100)+'%';
 $('#zoom-out').disabled=viewerZoom<=1;
 $('#zoom-in').disabled=viewerZoom>=3;
 stage.classList.toggle('is-zoomed',viewerZoom>1);
}
function changeZoom(value){
 viewerZoom=clamp(Math.round(value*20)/20,1,3);
 if(viewerZoom===1){viewerPanX=0;viewerPanY=0;}
 renderZoom();
}
function selectionLabel(){
 const chosen=selected.has(lightId),btn=$('#light-select');
 btn.textContent=chosen?'REMOVER FOTO':'SELECIONAR FOTO';
 btn.classList.toggle('is-selected',chosen);
 btn.setAttribute('aria-label',chosen?'Remover foto da seleção':'Selecionar foto para compra');
}
function updateViewer(){
 const p=photos[lightIndex];if(!p)return;
 lightId=p.id;
 viewerZoom=1;viewerPanX=0;viewerPanY=0;viewerTouch=null;renderZoom();
 const image=$('#large-photo');
 image.onload=()=>{$('#lightbox').classList.toggle('is-portrait',image.naturalHeight>image.naturalWidth);if(!event?.preview_only)$('#viewer-blur').style.backgroundImage='url("'+image.src.replace(/["\\]/g,'')+'")';};
 $('#lightbox').classList.remove('is-portrait');
 image.dataset.previewFallback=p.preview_fallback||'/api/fotos/preview/'+p.id;delete image.dataset.previewRetried;image.referrerPolicy='no-referrer';image.src=photoSource(p);
 if(image.complete&&image.naturalWidth)$('#lightbox').classList.toggle('is-portrait',image.naturalHeight>image.naturalWidth);
 image.alt='Foto '+(lightIndex+1)+' de '+photos.length+': '+p.filename;
 if(image.complete&&image.naturalWidth&&!event?.preview_only)$('#viewer-blur').style.backgroundImage='url("'+image.src.replace(/["\\]/g,'')+'")';else $('#viewer-blur').style.backgroundImage='none';
 $('#light-title').textContent=p.filename;
 $('#light-position').textContent=(lightIndex+1)+' / '+photos.length;
 selectionLabel();
 $('#light-prev').disabled=lightIndex===0;
 $('#light-next').disabled=lightIndex===photos.length-1;
}
function openViewer(id){
 const index=photos.findIndex(x=>x.id===id);
 if(index===-1)return;
 lightIndex=index;updateViewer();$('#lightbox').showModal();
}
function navigateViewer(delta){
 if(!$('#lightbox').open)return;
 const next=lightIndex+delta;
 if(next>=0&&next<photos.length){lightIndex=next;updateViewer();if(next>=visiblePhotos){visiblePhotos=Math.ceil((next+1)/PAGE_SIZE)*PAGE_SIZE;tiles();}}
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-event],[data-select],[data-preview],[data-close]');
 if(!b)return;
 if(b.hasAttribute('data-event'))openEvent(b.dataset.event);if(b.hasAttribute('data-preview')&&event&&!event.preview_only)track('photo',{event_id:event.id,photo_id:b.dataset.preview});
 if(b.hasAttribute('data-select')){select(b.dataset.select);if($('#lightbox').open&&lightId===b.dataset.select)selectionLabel();}
 if(b.hasAttribute('data-preview'))openViewer(b.dataset.preview);
 if(b.hasAttribute('data-close'))b.closest('dialog')?.close();
});
$('#light-select').onclick=()=>{if(lightId){select(lightId);selectionLabel();}};
$('#light-prev').onclick=()=>navigateViewer(-1);
$('#light-next').onclick=()=>navigateViewer(1);
$('#zoom-in').onclick=()=>changeZoom(viewerZoom+.5);
$('#zoom-out').onclick=()=>changeZoom(viewerZoom-.5);
$('#zoom-reset').onclick=()=>changeZoom(1);
const stage=$('#viewer-stage');
const touchDistance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
stage.addEventListener('touchstart',e=>{
 if(e.target.closest('button'))return;
 if(e.touches.length>=2){
  viewerTouch={mode:'pinch',initialDistance:touchDistance(e.touches[0],e.touches[1]),initialZoom:viewerZoom};
 }else if(e.touches.length===1){
  const t=e.touches[0];
  viewerTouch={mode:viewerZoom>1?'pan':'swipe',x:t.clientX,y:t.clientY,lastX:t.clientX,lastY:t.clientY};
 }
},{passive:true});
stage.addEventListener('touchmove',e=>{
 if(!viewerTouch)return;
 if(e.touches.length>=2){
  if(viewerTouch.mode!=='pinch')viewerTouch={mode:'pinch',initialDistance:touchDistance(e.touches[0],e.touches[1]),initialZoom:viewerZoom};
  const ratio=touchDistance(e.touches[0],e.touches[1])/Math.max(1,viewerTouch.initialDistance);
  changeZoom(viewerTouch.initialZoom*ratio);
  e.preventDefault();
 }else if(e.touches.length===1&&viewerTouch.mode==='pan'&&viewerZoom>1){
  const t=e.touches[0];
  viewerPanX+=t.clientX-viewerTouch.lastX;
  viewerPanY+=t.clientY-viewerTouch.lastY;
  viewerTouch.lastX=t.clientX;viewerTouch.lastY=t.clientY;
  renderZoom();e.preventDefault();
 }
},{passive:false});
stage.addEventListener('touchend',e=>{
 if(!viewerTouch)return;
 const mode=viewerTouch.mode,gesture=viewerTouch;
 viewerTouch=null;
 if(mode==='pinch')return;
 if(!e.changedTouches.length)return;
 const dx=e.changedTouches[0].clientX-gesture.x;
 const dy=e.changedTouches[0].clientY-gesture.y;
 if(mode==='swipe'&&viewerZoom===1){
  if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.25){lastTapAt=0;navigateViewer(dx<0?1:-1);}
  else if(Math.abs(dx)<18&&Math.abs(dy)<18){
   const now=Date.now();
   if(now-lastTapAt<320){changeZoom(2);lastTapAt=0;}
   else lastTapAt=now;
  }
 }else if(mode==='pan'&&Math.abs(dx)<18&&Math.abs(dy)<18){
  const now=Date.now();
  if(now-lastTapAt<320){changeZoom(1);lastTapAt=0;}
  else lastTapAt=now;
 }
},{passive:true});
stage.addEventListener('touchcancel',()=>{viewerTouch=null;},{passive:true});
$('#lightbox').addEventListener('close',()=>{viewerTouch=null;lastTapAt=0;});
document.addEventListener('keydown',e=>{
 if(!$('#lightbox').open)return;
 if(e.key==='ArrowLeft'){e.preventDefault();navigateViewer(-1);}
 if(e.key==='ArrowRight'){e.preventDefault();navigateViewer(1);}
});
$('#load-more').onclick=()=>{visiblePhotos+=PAGE_SIZE;tiles();};
$('#check-payment').onclick=async()=>{const b=$('#check-payment');b.disabled=true;try{await refreshOrder();}catch(e){notify(e.message);}finally{b.disabled=false;}};
$('#open-cart').onclick=cartOpen;$('#checkout-button').onclick=cartOpen;$('#event-search').oninput=renderEvents;
$('#buyer').onsubmit=buyerSubmit;$('#recover').onclick=recover;$('#copy-link').onclick=copyLink;$('#download-again').onclick=copyLink;
$('#copy').onclick=()=>navigator.clipboard.writeText($('#pix-code').value).then(()=>notify('Código Pix copiado!'),()=>notify('Selecione o código e copie manualmente.'));
$('#back').onclick=()=>{eventRequest++;event=null;photos=[];allPhotos=[];renderedPhotos=0;$('#photos').replaceChildren();selected.clear();$('#gallery').classList.add('hidden');$('#events').closest('section').classList.remove('hidden');updateCart();history.replaceState({},'',location.pathname+'#eventos');$('#events').scrollIntoView();};
$('#checkout').addEventListener('close',stopPolling);window.addEventListener('focus',()=>{if(order&&$('#checkout').open&&orderStatus!=='approved')refreshOrder().catch(()=>{});});


// Contato manual, sem API do WhatsApp. Nunca incluir o token secreto do pedido na mensagem.
let shopPhone='5544991855451';
function updateSupportLink(orderId){
 const message='Olá! Meu pagamento na HAX Sports foi confirmado, mas preciso de ajuda para baixar minhas fotos.'+(orderId?' Pedido: '+orderId+'.':'');
 $('#download-support-whatsapp').href='https://wa.me/'+shopPhone+'?text='+encodeURIComponent(message);
}
function loadContact(){
 if(contactLoaded)return Promise.resolve();if(contactFlight)return contactFlight;
 contactFlight=fetch('/api/content',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{
  const n=String(d?.content?.site?.whatsapp||'').replace(/\D/g,'');if(/^55\d{10,11}$/.test(n))shopPhone=n;
  $('#card-option a').href='https://wa.me/'+shopPhone+'?text='+encodeURIComponent('Olá! Gostaria de pagar minhas fotos com cartão.');
  if(orderStatus==='approved'&&order)updateSupportLink(order.id);
  contactLoaded=true;
 }).catch(()=>{}).finally(()=>{contactFlight=null;});return contactFlight;
}
const params=new URLSearchParams(location.search);if(params.get('cartao')){loadEvents();let saved;try{saved=JSON.parse(localStorage.getItem('hax-last-order')||'null');}catch{}if(saved?.id===params.get('cartao')&&saved.token)resume(saved.id,saved.token);else alert('Abra Meus pedidos ou solicite o link à HAX Sports para recuperar sua compra.');}else if(params.get('pedido')&&params.get('chave')){loadEvents();resume(params.get('pedido'),params.get('chave'));}else{const id=location.hash.match(/evento=([0-9a-f-]+)/)?.[1];loadEvents();if(id)openEvent(id);}

startTraffic('sports');

$('#face-submit').onclick=async()=>{
 const active=event,button=$('#face-submit'),out=$('#face-status'),file=$('#face-file').files[0];
 if(!active?.face_enabled||!$('#face-consent').checked||!file){out.textContent='Selecione uma selfie sua e confirme a autorização.';return;}
 button.disabled=true;out.textContent='Buscando possíveis correspondências…';
 try{
  const {faceJpeg,sendFace}=await import('../face-client.js'),jpeg=await faceJpeg(file);
  const ticket=await api('face-ticket',{method:'POST',body:JSON.stringify({eventId:active.id,consent:true})});
  const result=await sendFace(ticket.worker,'search',ticket.ticket,jpeg);if(event!==active)return;
  const ids=new Set(result.photoIds||[]);photos=allPhotos.filter(p=>ids.has(p.id));visiblePhotos=PAGE_SIZE;tiles(true);$('#face-clear').classList.remove('hidden');
  out.textContent=photos.length+' possível(is) correspondência(s). Podem existir outras fotos suas, especialmente de costas. Confira também a galeria completa.';
 }catch(e){if(event===active)out.textContent=e.message;}finally{button.disabled=false;$('#face-file').value='';}
};
$('#face-clear').onclick=()=>{photos=allPhotos;visiblePhotos=PAGE_SIZE;tiles(true);$('#face-clear').classList.add('hidden');$('#face-status').textContent='Mostrando todas as fotos do evento.';};

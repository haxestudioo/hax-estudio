// Métricas próprias e opcionais: não coletamos nome, IP, URL completa, selfie ou fingerprint.
let area,visitor,session,source,enabled=false,queue=new Map(),timer;
const classify=()=>{let s='';try{s=new URLSearchParams(location.search).get('utm_source')||new URL(document.referrer).hostname;}catch{}s=s.toLowerCase();if(!s)return 'direto';for(const [k,pattern] of [['instagram',/instagram|^ig$/],['facebook',/facebook|^fb$/],['google',/google/],['whatsapp',/whatsapp|wa\.me/],['tiktok',/tiktok/],['youtube',/youtube|youtu\.be/],['bing',/bing/]])if(pattern.test(s))return k;return 'outros';};
function init(){
 try{
  visitor=localStorage.getItem('hax-traffic-visitor')||crypto.randomUUID();localStorage.setItem('hax-traffic-visitor',visitor);
  const now=Date.now();let v=JSON.parse(localStorage.getItem('hax-traffic-session')||'null');
  if(!v||now-v.at>1800000)v={id:crypto.randomUUID(),source:classify(),at:now};v.at=now;localStorage.setItem('hax-traffic-session',JSON.stringify(v));session=v.id;source=v.source;enabled=true;
 }catch{enabled=false;}
}
function flush(){if(!enabled||!queue.size)return;const rows=[...queue.values()].slice(0,25);for(const r of rows)queue.delete(r.key);const body=JSON.stringify(rows.map(({key,...r})=>r));fetch('/api/traffic',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});if(queue.size)timer=setTimeout(flush,3000);}
export function track(action,extra={}){
 if(!enabled||!area)return;
 const key=[action,extra.event_id||'',extra.photo_id||''].join(':');
 if(action==='photo'&&queue.size>=25)return;
 queue.set(key,{key,area,visitor_id:visitor,session_id:session,source,action,...extra});
 clearTimeout(timer);timer=setTimeout(flush,2500);
}
export function trafficContext(){return enabled?{trafficSession:session,trafficSource:source}:{};}
export function startTraffic(page){
 area=page;
 let consent;try{consent=localStorage.getItem('hax-traffic-consent');}catch{return;}
 const control=document.createElement('div');control.style.cssText='position:fixed;bottom:12px;left:12px;z-index:60;max-width:min(320px,90vw);padding:12px;background:#202426;color:#fff;border-radius:8px;font:13px system-ui;box-shadow:0 2px 8px #0004';
 const label=document.createElement('span'),yes=document.createElement('button'),no=document.createElement('button');
 yes.type=no.type='button';yes.style.cssText=no.style.cssText='margin:6px 6px 0 0;padding:7px;border-radius:4px;border:0;cursor:pointer';
 const draw=()=>{if(consent==='yes'){label.textContent='Métricas de navegação ativadas.';yes.hidden=true;no.textContent='Desativar';}else{label.textContent=consent==='no'?'Métricas opcionais desativadas.':'Autoriza métricas opcionais de navegação (visitas e interesse em fotos) para melhorar o site?';yes.hidden=false;yes.textContent='Aceitar';no.textContent=consent==='no'?'Fechar':'Recusar';}control.hidden=!!consent;};
 const settings=document.createElement('button');settings.type='button';settings.textContent='Privacidade das métricas';settings.style.cssText='display:block;margin:10px auto;background:none;border:0;color:inherit;text-decoration:underline;font-size:12px;cursor:pointer';
 (document.querySelector('footer')||document.body).append(settings);settings.onclick=()=>{control.hidden=!control.hidden;};
 yes.onclick=()=>{consent='yes';try{localStorage.setItem('hax-traffic-consent',consent);}catch{return;}init();track('visit');draw();};
 no.onclick=()=>{consent='no';enabled=false;queue.clear();clearTimeout(timer);try{localStorage.setItem('hax-traffic-consent',consent);localStorage.removeItem('hax-traffic-visitor');localStorage.removeItem('hax-traffic-session');}catch{}draw();};
 control.append(label,document.createElement('br'),yes,no);document.body.append(control);draw();if(consent==='yes'){init();track('visit');}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});window.addEventListener('pagehide',flush);
}

if(typeof window!=='undefined')window.HaxTraffic={track,trafficContext,startTraffic};

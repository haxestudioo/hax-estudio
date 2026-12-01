// Worker separado: imagens passam diretamente do navegador para este serviço, nunca pelo Netlify.
// Não armazena selfie, nem retorna vetores, FaceIds ou nomes.
const enc=new TextEncoder(),dec=new TextDecoder();
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
async function hmac(key,message){const k=await crypto.subtle.importKey('raw',typeof key==='string'?enc.encode(key):key,{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(message)));}
function b64(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);}
function un64(s){s=s.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
const error=(message,status=400)=>Object.assign(Error(message),{status});
async function ticket(req,env,action){
 const [body,sig,...rest]=(req.headers.get('Authorization')||'').replace(/^Bearer /,'').split('.');
 if(!body||!sig||rest.length||body.length>2000||env.HAX_FACE_SHARED_SECRET?.length<32)throw error('Acesso inválido.',403);
 try{
  const expected=await hmac(env.HAX_FACE_SHARED_SECRET,body),actual=un64(sig);if(actual.length!==expected.length)throw Error();
  let delta=0;for(let i=0;i<actual.length;i++)delta|=actual[i]^expected[i];if(delta)throw Error();
  const t=JSON.parse(dec.decode(un64(body)));
  if(t.action!==action||!uuid(t.eventId)||!uuid(t.nonce)||!Number.isFinite(t.exp)||t.exp<Date.now()||t.exp>Date.now()+600000||(action==='index'&&!uuid(t.photoId)))throw Error();
  return t;
 }catch{throw error('Autorização inválida ou expirada.',403);}
}
async function db(env,path,method='GET',body){
 const key=env.SUPABASE_SECRET_KEY;if(!key||!env.SUPABASE_URL)throw error('Serviço indisponível.',503);
 const r=await fetch(env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/'+path,{method,headers:{apikey:key,...(key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body)});
 if(!r.ok)throw error('Banco de dados indisponível.',502);const t=await r.text();return t?JSON.parse(t):null;
}
async function aws(env,op,data){
 const region=env.AWS_REGION||'us-east-1',host='rekognition.'+region+'.amazonaws.com',target='RekognitionService.'+op,contentType='application/x-amz-json-1.1';
 if(!/^[a-z]{2}-[a-z]+-\d+$/.test(region)||!env.AWS_ACCESS_KEY_ID||!env.AWS_SECRET_ACCESS_KEY)throw error('AWS não configurada.',503);
 const body=JSON.stringify(data),stamp=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),day=stamp.slice(0,8),scope=day+'/'+region+'/rekognition/aws4_request';
 const headers={'content-type':contentType,host,'x-amz-date':stamp,'x-amz-target':target,...(env.AWS_SESSION_TOKEN?{'x-amz-security-token':env.AWS_SESSION_TOKEN}:{})};
 const keys=Object.keys(headers).sort(),signed=keys.join(';'),canonical=keys.map(k=>k+':'+headers[k].trim()+'\n').join('');
 const request=['POST','/','',canonical,signed,await sha(body)].join('\n');
 const signing=await hmac(await hmac(await hmac(await hmac('AWS4'+env.AWS_SECRET_ACCESS_KEY,day),region),'rekognition'),'aws4_request');
 const signature=hex(await hmac(signing,['AWS4-HMAC-SHA256',stamp,scope,await sha(request)].join('\n')));
 const r=await fetch('https://'+host+'/',{method:'POST',headers:{...headers,Authorization:'AWS4-HMAC-SHA256 Credential='+env.AWS_ACCESS_KEY_ID+'/'+scope+', SignedHeaders='+signed+', Signature='+signature},body});
 const d=await r.json().catch(()=>({}));if(!r.ok){const code=String(d.__type||'').split('#').pop();throw Object.assign(error('Reconhecimento indisponível. Tente novamente ou veja a galeria.',502),{awsCode:code});}return d;
}
const collection=(env,id)=>{const prefix=env.HAX_COLLECTION_PREFIX||'hax-sports-test';if(!/^[a-zA-Z0-9_-]{1,40}$/.test(prefix))throw error('Prefixo inválido.',503);return prefix+'-'+id;};
async function image(req){
 const declared=Number(req.headers.get('content-length')||0);
 if(declared>4*1024*1024||req.headers.get('Content-Type')!=='image/jpeg'||!req.body)throw error('Envie JPEG de até 4 MB.',413);
 const reader=req.body.getReader(),chunks=[];let length=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>4*1024*1024){await reader.cancel();throw error('Imagem muito grande.',413);}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
 if(length<32||bytes[0]!==255||bytes[1]!==216)throw error('JPEG inválido.');return {Bytes:b64(bytes)};
}
async function purge(env,id){
 const collectionId=collection(env,id);
 try{await aws(env,'DeleteCollection',{CollectionId:collectionId});}catch(e){if(e.awsCode!=='ResourceNotFoundException')throw e;}
 await db(env,'hax_face_index?event_id=eq.'+id,'DELETE');
 await db(env,'hax_face_tickets?event_id=eq.'+id,'DELETE');
 await db(env,'hax_events?id=eq.'+id,'PATCH',{face_enabled:false,face_expires_at:null});
}
export default {
 async fetch(req,env){
  const origin=req.headers.get('Origin'),allowed=(env.HAX_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean);
  const headers={'Cache-Control':'no-store','Content-Type':'application/json','Vary':'Origin',...(allowed.includes(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization,content-type'}:{})};
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
  if(!allowed.includes(origin))return reply({error:'Origem inválida.'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'Método inválido.'},405);
  const action=new URL(req.url).pathname.slice(1);if(!['search','index','purge'].includes(action))return reply({error:'Rota inválida.'},404);
  try{
   const t=await ticket(req,env,action),id=t.eventId,collectionId=collection(env,id);
   const [event]=await db(env,'hax_events?id=eq.'+id+'&select=id,published,face_enabled,face_expires_at');
   if(!event)throw error('Evento indisponível.',404);
   if(action==='purge'){if(event.face_enabled)throw error('Desative o evento primeiro.',403);await purge(env,id);return reply({ok:true});}
   if(!event.face_enabled||Date.parse(event.face_expires_at)<=Date.now()||!event.face_expires_at||(action==='search'&&!event.published))throw error('Busca indisponível.',403);
   if(action==='index'){
    const [p]=await db(env,'hax_photos?id=eq.'+t.photoId+'&event_id=eq.'+id+'&status=eq.ready&select=id');
    if(!p)throw error('Foto inválida.',404);
    const [existing]=await db(env,'hax_face_index?photo_id=eq.'+p.id+'&select=photo_id');
    if(existing)return reply({ok:true,alreadyIndexed:true});
    const Image=await image(req);
    try{await aws(env,'CreateCollection',{CollectionId:collectionId});}catch(e){if(e.awsCode!=='ResourceAlreadyExistsException')throw e;}
    const data=await aws(env,'IndexFaces',{CollectionId:collectionId,Image,ExternalImageId:p.id,MaxFaces:100,QualityFilter:'AUTO',DetectionAttributes:[]});
    await db(env,'hax_face_index','POST',{photo_id:p.id,event_id:id,faces:data.FaceRecords?.length||0});
    return reply({ok:true});
   }
   const Image=await image(req);
   const reserved=await db(env,'rpc/hax_reserve_face_search','POST',{p_event:id,p_nonce:t.nonce});if(reserved!==true)throw error('Limite de buscas atingido ou autorização já utilizada.',429);
   let d;
   try{d=await aws(env,'SearchFacesByImage',{CollectionId:collectionId,Image,FaceMatchThreshold:95,MaxFaces:1000,QualityFilter:'AUTO'});}catch(e){if(e.awsCode==='InvalidParameterException'||e.awsCode==='ResourceNotFoundException')return reply({photoIds:[]});throw e;}
   const ids=[...new Set((d.FaceMatches||[]).map(m=>m.Face?.ExternalImageId).filter(uuid))],valid=[];
   // Evita mostrar fotos ocultadas, removidas ou pertencentes a outro evento.
   for(let i=0;i<ids.length;i+=100){
    const rows=await db(env,'hax_photos?event_id=eq.'+id+'&status=eq.ready&id=in.('+ids.slice(i,i+100).join(',')+')&select=id');
    valid.push(...rows.map(p=>p.id));
   }
   return reply({photoIds:valid});
  }catch(e){return reply({error:e.status?e.message:'Não foi possível concluir a operação.'},e.status||500);}
 },
 async scheduled(_controller,env,ctx){
  ctx.waitUntil((async()=>{
   const rows=await db(env,'hax_events?face_expires_at=lt.'+encodeURIComponent(new Date().toISOString())+'&select=id&limit=10&order=face_expires_at.asc');
   for(const row of rows){await db(env,'hax_events?id=eq.'+row.id,'PATCH',{face_enabled:false});try{await purge(env,row.id);}catch{/* nova tentativa no próximo cron */}}
  })());
 }
};

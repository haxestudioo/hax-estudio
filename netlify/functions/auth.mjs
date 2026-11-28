import {configured,authenticated,verifyPassword,sessionToken,sameOrigin,cookie,env,json,totpCounter} from '../lib/security.mjs';
import {store} from '../lib/storage.mjs';
export default async(req,context)=>{
 const secret=env('ADMIN_TOTP_SECRET');
 if(req.method==='GET')return json({configured:configured(),authenticated:authenticated(req),totpRequired:!!secret});
 if(!sameOrigin(req))return json({error:'Origem não autorizada.'},403);
 if(req.method==='DELETE')return json({ok:true},200,{'Set-Cookie':cookie('',0)});
 if(req.method!=='POST')return json({error:'Método não permitido.'},405);
 if(!configured())return json({error:'Configure a senha e a chave de sessão no Netlify conforme o guia.'},503);
 try{
  const raw=await req.text();if(raw.length>4096)return json({error:'Solicitação inválida.'},400);
  const {password,totp}=JSON.parse(raw);
  if(typeof password!=='string'||password.length>512||!verifyPassword(password,env('ADMIN_PASSWORD_HASH')))return json({error:'Credenciais incorretas.'},401);
  if(secret){
   const counter=totpCounter(totp,secret);if(counter===null)return json({error:'Código do autenticador inválido.'},401);
   const storage=store(context),key='admin-totp-last',prev=await storage.getWithMetadata(key,{type:'json'});
   if(prev?.data?.counter>=counter)return json({error:'Código já usado. Aguarde o próximo código.'},401);
   const r=await storage.setJSON(key,{counter},prev?.etag?{onlyIfMatch:prev.etag}:{onlyIfNew:true});
   if(!r.modified)return json({error:'Código já usado. Aguarde o próximo código.'},401);
  }
  return json({ok:true},200,{'Set-Cookie':cookie(sessionToken(env('ADMIN_SESSION_SECRET'),Date.now(),!!secret))});
 }catch{return json({error:'Não foi possível entrar. Confira a configuração ou tente novamente.'},400);}
};
export const config={path:'/api/auth',rateLimit:{windowLimit:10,windowSize:60,aggregateBy:'ip',action:'rate_limit'}};

import {store} from '../lib/storage.mjs';
import {authenticated,sameOrigin,json,encrypt,decrypt} from '../lib/security.mjs';
import {blank,validateManagement} from '../../public/admin/management-model.js';
export const managementKey='private-management-v1';
export async function readManagement(storage){
 const saved=await storage.getWithMetadata(managementKey,{type:'json'});
 return {data:saved?.data?validateManagement(decrypt(saved.data)):blank(),revision:saved?.etag||'initial'};
}
export default async(req,context)=>{
 if(!authenticated(req))return json({error:'Entre no painel.'},401);
 try{
  const storage=store(context);
  if(req.method==='GET')return json(await readManagement(storage));
  if(req.method!=='PUT')return json({error:'Método não permitido.'},405);
  if(!sameOrigin(req))return json({error:'Origem não autorizada.'},403);
  const raw=await req.text();if(raw.length>3000000)return json({error:'Base muito grande. Exporte e contate o suporte.'},413);
  const {data,revision}=JSON.parse(raw);validateManagement(data);
  if(typeof revision!=='string'||!revision)return json({error:'Recarregue os dados.'},409);
  const saved=await storage.setJSON(managementKey,encrypt(data),revision==='initial'?{onlyIfNew:true}:{onlyIfMatch:revision});
  if(!saved.modified)return json({error:'Outro acesso alterou os dados. Recarregue antes de tentar novamente.'},409);
  return json({revision:saved.etag});
 }catch(e){return json({error:e.message||'Falha na gestão.'},400);}
};
export const config={path:'/api/management'};

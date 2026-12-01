import {createHmac,randomUUID} from 'node:crypto';
import {env} from './security.mjs';
export function faceAvailable(e){return !!(e?.published&&e.face_enabled&&Date.parse(e.face_expires_at)>Date.now()&&Number(e.face_search_count)<Number(e.face_search_limit)&&env('HAX_FACE_WORKER_URL')&&env('HAX_FACE_SHARED_SECRET').length>=32);}
export function faceTicket(action,eventId,photoId=null){
 const key=env('HAX_FACE_SHARED_SECRET');if(key.length<32)throw Error('Worker não configurado.');
 const body=Buffer.from(JSON.stringify({action,eventId,photoId,nonce:randomUUID(),exp:Date.now()+600000})).toString('base64url');
 return body+'.'+createHmac('sha256',key).update(body).digest('base64url');
}

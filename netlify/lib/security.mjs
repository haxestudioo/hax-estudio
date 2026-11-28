import {createHmac,randomBytes,scryptSync,timingSafeEqual,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
export const env=name=>globalThis.Netlify?.env?.get(name)||process.env[name]||'';
export function passwordHash(password,salt=randomBytes(16).toString('hex')){return 'scrypt$'+salt+'$'+scryptSync(password,salt,64).toString('hex');}
export function verifyPassword(password,stored){try{const [scheme,salt,key]=stored.split('$');if(scheme!=='scrypt'||!/^[a-f0-9]{32}$/.test(salt)||!/^[a-f0-9]{128}$/.test(key))return false;const actual=scryptSync(password,salt,64),expected=Buffer.from(key,'hex');return timingSafeEqual(actual,expected);}catch{return false;}}
export const configured=()=>!!env('ADMIN_PASSWORD_HASH')&&env('ADMIN_SESSION_SECRET').length>=32;
export function sessionToken(secret=env('ADMIN_SESSION_SECRET'),now=Date.now(),mfa=false){const body=Buffer.from(JSON.stringify({exp:now+8*3600e3,nonce:randomBytes(16).toString('hex'),mfa})).toString('base64url');return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');}
export function validToken(token,secret=env('ADMIN_SESSION_SECRET'),now=Date.now()){try{if(secret.length<32)return false;const [body,sig,...rest]=token.split('.');if(rest.length)return false;const expected=createHmac('sha256',secret).update(body).digest();const actual=Buffer.from(sig,'base64url');if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return false;const p=JSON.parse(Buffer.from(body,'base64url').toString());return (!env('ADMIN_TOTP_SECRET')||p.mfa===true)&&Number.isFinite(p.exp)&&p.exp>now&&p.exp<=now+8*3600e3;}catch{return false;}}
export function authenticated(req){if(!configured())return false;const cookie=(req.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('hax_session='));return !!cookie&&validToken(cookie.slice(12));}
export function sameOrigin(req){const origin=req.headers.get('origin');return origin===new URL(req.url).origin;}
export function cookie(value,maxAge=28800){return `hax_session=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;}
export const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
export function encrypt(value,secret=env('ADMIN_SESSION_SECRET')){if(secret.length<32)throw Error('Credenciais de administração não configuradas.');const key=createHash('sha256').update(secret).digest(),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};}
export function decrypt(value,secret=env('ADMIN_SESSION_SECRET')){const key=createHash('sha256').update(secret).digest(),decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(value.iv,'base64'));decipher.setAuthTag(Buffer.from(value.tag,'base64'));return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data,'base64')),decipher.final()]).toString());}

export function totpCounter(code,secret,now=Date.now()){
 if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',s=String(secret||'').toUpperCase().replace(/[\s=]/g,'');
 if(!/^[A-Z2-7]{32,128}$/.test(s))throw Error('Segredo TOTP inválido.');
 let bits=0,n=0;const out=[];for(const c of s){n=(n<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){bits-=8;out.push((n>>bits)&255);}}
 const key=Buffer.from(out),counter=Math.floor(now/30000);
 for(const delta of [0,-1,1]){const c=counter+delta;if(c<0)continue;const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(c));const h=createHmac('sha1',key).update(b).digest(),offset=h[h.length-1]&15;
 const expected=String((h.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
 if(timingSafeEqual(Buffer.from(expected),Buffer.from(code)))return c;
 }return null;
}

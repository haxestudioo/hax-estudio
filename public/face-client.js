export async function faceJpeg(file){
 if(!file||file.size>70*1024*1024)throw Error('Imagem inválida ou muito grande.');
 let bitmap;try{bitmap=await createImageBitmap(file);const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d');if(!ctx)throw Error('Navegador incompatível.');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);return await new Promise((resolve,reject)=>canvas.toBlob(b=>b&&b.size<=4*1024*1024?resolve(b):reject(Error('Imagem incompatível.')),'image/jpeg',.82));}finally{bitmap?.close();}
}
export async function sendFace(worker,action,ticket,blob){
 const u=new URL(worker);if(u.protocol!=='https:'||!u.hostname.endsWith('.workers.dev'))throw Error('Serviço facial não configurado.');
 const r=await fetch(u.origin+'/'+action,{method:'POST',headers:{Authorization:'Bearer '+ticket,'Content-Type':'image/jpeg'},body:blob||null});
 const d=await r.json();if(!r.ok)throw Error(d.error||'Serviço facial indisponível.');return d;
}

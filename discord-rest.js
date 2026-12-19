'use strict';
function createDiscord({token,fetcher=globalThis.fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now}){
 let pausedUntil=0;
 const pending=new Map(),cache=new Map();
 async function request(path,opts={}){
  const method=opts.method||'GET';
  const {cacheMs=0,...rest}=opts;
  const key=path;
  if(method==='GET'&&cacheMs){
   const cached=cache.get(key);if(cached&&cached.until>now())return cached.value;
   if(pending.has(key))return pending.get(key);
  }
  const execute=async()=>{
   for(let attempt=0;attempt<3;attempt++){
    const gap=pausedUntil-now();if(gap>0){if(gap>10000)throw failure(429);await sleep(gap);}
    const res=await fetcher('https://discord.com/api/v10'+path,{...rest,headers:{Authorization:'Bot '+token,...rest.headers}});
    if(res.ok){const value=res.status===204?null:await res.json();if(method==='GET'&&cacheMs){if(cache.size>2000)cache.clear();cache.set(key,{value,until:now()+cacheMs});}else if(method!=='GET'){cache.clear();}return value;}
    const detail=await res.json().catch(()=>({}));
    if(res.status===429){
     const seconds=Number(detail.retry_after??res.headers?.get('retry-after')??1);
     const delay=Math.ceil((Number.isFinite(seconds)&&seconds>=0?seconds:1)*1000)+100;
     if(detail.global)pausedUntil=Math.max(pausedUntil,now()+delay);
     if(attempt<2&&delay<=10000){await sleep(delay);continue;}
     throw failure(429);
    }
    console.error('Discord API',method,res.status,detail.code);
    throw failure(res.status);
   }
  };
  if(method==='GET'&&cacheMs){const p=execute().finally(()=>pending.delete(key));pending.set(key,p);return p;}
  return execute();
 }
 return request;
}
function failure(status){const message=status===429?'Discord is temporarily rate-limiting requests. Please wait a moment and try again.':status===403?'Discord denied the action. Check bot permissions and role hierarchy.':'Discord request failed ('+status+').';return Object.assign(new Error(message),{status:status===404?404:status===429?429:503,publicMessage:message});}
module.exports={createDiscord};

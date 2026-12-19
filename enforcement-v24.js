'use strict';
const controls=require('./operator-controls');
// Shared enforcement service. Identical module is used by the portal and Central bot.
const ROLE=Object.freeze({lead:'1581484191495880814',admin:'1581484195157377166',staff:'1581484196470194286',command:'1581484199591022712',deptia:'1581528740834578592',fto:'1581528920283414638',restricted:'1581816611763916800'});
const RESTRICT_CATEGORY='1581484237385900204';
const protectedIds=Object.values(ROLE).filter(x=>x!==ROLE.restricted);
const error=(status,message)=>Object.assign(new Error(message),{status,publicMessage:message});
const isAdmin=ids=>ids.includes(ROLE.lead)||ids.includes(ROLE.admin);
function authorize(kind,ids){
 if(ids.includes(ROLE.restricted))throw error(403,'Restricted personnel cannot perform community enforcement.');
 if(['ban','unban'].includes(kind)?!ids.includes(ROLE.lead):!ids.some(x=>[ROLE.lead,ROLE.admin,ROLE.staff].includes(x)))throw error(403,['ban','unban'].includes(kind)?'Community bans and unbans require Leadership.':'Restrictions require Server Staff, Administration or Leadership.');
}
const body=(method,data)=>({method,headers:{'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});
const plain=s=>String(s??'').replace(/[@]/g,'＠').replace(/[\r\n]+/g,' ').trim();
const clip=(s,n)=>plain(s).slice(0,n);
function panel({id,p,reason,actor,removed,origin}){
 const description='Your access to East Coast Reality has been temporarily restricted while Staff reviews a matter. You may explain your side of the situation in this private channel. Please remain respectful, stay on topic, and **do not ping staff or administration**. A staff member will respond when available.';
 return {embeds:[{color:0x46688b,author:{name:'East Coast Reality • Community Operations'},title:'Restricted Access',description,fields:[{name:'Personnel',value:clip(p.name,100)+' · CID '+p.id,inline:true},{name:'Reference',value:'RST-'+id,inline:true},{name:'Status',value:'Awaiting staff review',inline:true},{name:'Restriction reason',value:clip(reason||'Pending staff review',950)}],footer:{text:'ECR Central | Restricted personnel support'},timestamp:new Date().toISOString()}],components:[{type:1,components:[{type:2,style:3,label:'Unmute / Release',custom_id:'ecr-v24-release:'+id},{type:2,style:5,label:'Open HQ profile',url:origin+'/?profile='+encodeURIComponent(p.id)}]}],allowed_mentions:{parse:[],replied_user:false}};
}
const bits={VIEW:1024n,SEND:2048n,HISTORY:65536n,EMBED:16384n,MANAGE:16n,MANAGE_ROLES:268435456n,MENTION:131072n,ADMIN:8n,BAN:4n};
const mask=(...a)=>a.reduce((x,y)=>x|y,0n).toString();
const readWrite=mask(bits.VIEW,bits.SEND,bits.HISTORY,bits.EMBED);
function overwrites({guild,subject,actor,bot,refer=false}){
 return [{id:guild,type:0,deny:mask(bits.VIEW,bits.SEND),allow:'0'},{id:subject,type:1,allow:readWrite,deny:mask(bits.MENTION)},{id:bot,type:1,allow:mask(bits.VIEW,bits.SEND,bits.HISTORY,bits.EMBED,bits.MANAGE,bits.MANAGE_ROLES),deny:'0'},...(!refer?[{id:actor,type:1,allow:readWrite,deny:'0'}]:[]),{id:ROLE.admin,type:0,allow:readWrite,deny:'0'},{id:ROLE.lead,type:0,allow:readWrite,deny:'0'}];
}
function possible(role,botHighest){return !!role&&!role.managed&&role.position<botHighest.position;}
function rankValue(ids,byId){return ids.map(x=>byId.get(x)).filter(Boolean).sort((a,b)=>b.position-a.position)[0]||{id:'',position:0};}
function checkTarget({m,roles,botRoles,owner,target,botId,actor,kind,extraProtected=[]}){
 const byId=new Map(roles.map(x=>[x.id,x]));
 const highest=rankValue(botRoles,byId);
 if(target===actor||target===owner||target===botId||m?.user?.bot)throw error(403,'This account is protected from routine enforcement.');
 if(m?.roles.some(x=>protectedIds.includes(x)||extraProtected.includes(x)))throw error(403,'Protected personnel require separate Leadership handling.');
 if(m?.roles.some(x=>!byId.has(x)))throw error(409,'Discord role data changed. Refresh and retry.');
 if(m?.roles.some(x=>(BigInt(byId.get(x).permissions||'0')&bits.ADMIN)!==0n))throw error(403,'This member holds Administrator privileges and cannot be routinely moderated.');
 if(m&&rankValue(m.roles,byId).position>=highest.position)throw error(403,'Bot role hierarchy prevents this action. Move the bot role above the target roles in Discord.');
 if(kind==='restriction'){
  const restriction=byId.get(ROLE.restricted);
  if(!possible(restriction,highest))throw error(403,'Restricted role is missing, managed or above the bot. Fix Discord role order.');
  const removed=m.roles.filter(x=>x!==ROLE.restricted&&!byId.get(x)?.managed); 
  if(removed.some(x=>!possible(byId.get(x),highest)))throw error(403,'One or more member roles are above the bot. Fix role hierarchy first.');
  return {removed,retained:m.roles.filter(x=>byId.get(x)?.managed),byId,highest};
 }
 return {byId,highest};
}
async function init(db){await controls.init(db);await db.query(`CREATE TABLE IF NOT EXISTS portal_limits(actor text NOT NULL,bucket text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()); ALTER TABLE disciplinary_actions ADD COLUMN IF NOT EXISTS scope text DEFAULT 'community'; CREATE INDEX IF NOT EXISTS portal_limits_actor_bucket_time ON portal_limits(actor,bucket,created_at DESC);`);}
function createService({db,discord,guild,env=process.env}){
 const origin=new URL(env.PUBLIC_URL||'https://eastcoasthq.com').origin,category=env.RESTRICTION_CATEGORY_ID||RESTRICT_CATEGORY;
 const path=id=>'/guilds/'+guild+'/members/'+id;
 const call=(url,method,data)=>discord(url,body(method,data));
 const log=(c,category,message)=>c.query('INSERT INTO ecr_log_outbox(category,message) VALUES($1,$2)',[category,message]);
 const actorMember=async id=>discord(path(id));
 const getTarget=async id=>{try{return await discord(path(id))}catch(e){if(e.status===404)return null;throw e}};
 // All mutations affecting the same moderation subject share a session lock.
 async function locked(target,fn){const c=await db.connect();let acquired=false;try{
  const a=await c.query('SELECT pg_try_advisory_lock(hashtextextended($1,240024)) AS locked',['enforcement:'+target]);acquired=a.rows[0]?.locked===true;
  if(!acquired)throw error(409,'Another enforcement action is in progress for this member. Retry shortly.');
  return await fn(c);
 }finally{let unlockError;try{if(acquired)await c.query('SELECT pg_advisory_unlock(hashtextextended($1,240024))',['enforcement:'+target]);}catch(e){unlockError=e;}finally{c.release(unlockError)}}}
 async function roleContext(target,actor,kind){const [m,all,server,bot]=await Promise.all([getTarget(target),discord('/guilds/'+guild+'/roles'),discord('/guilds/'+guild),discord('/users/@me')]);const bm=await discord(path(bot.id));
  return {m,botId:bot.id,...checkTarget({m,roles:all,botRoles:bm.roles,owner:server.owner_id,target,botId:bot.id,actor,kind,extraProtected:env.FTA_ROLE_ID?[env.FTA_ROLE_ID]:[]})};
 }
 const detail=(kind,id,p,actor,reason,source)=>[kind+' · '+(kind.includes('Restriction')?'RST-':kind==='Community ban'?'BAN-':kind==='Community unban'?'UNBAN-':'ACT-')+id,'Personnel: '+clip(p.name,100)+' · CID '+p.id,'Discord: '+p.discord_id,'Operator: '+actor+' · '+source,'Reason: '+clip(reason,1400)].join('\n');
 async function create({kind,cid,confirmDiscordId,actor,reason,source='Portal'}){
  if(!['restriction','ban','unban'].includes(kind))throw error(400,'Invalid enforcement action.');
  const why=String(reason||'').trim();if(!why||why.length>4000)throw error(400,'A reason of 1–4000 characters is required.');
  const p=(await db.query('SELECT * FROM personnel WHERE id::text=$1',[String(cid)])).rows[0];if(!p)throw error(404,'Personnel record not found.');
  if(['ban','unban'].includes(kind)&&String(confirmDiscordId)!==p.discord_id)throw error(400,'Confirm the matching Discord account.');
  return locked(p.discord_id,async c=>{
   const actorLive=await actorMember(actor);authorize(kind,actorLive.roles);
   const fresh=(await c.query('SELECT * FROM personnel WHERE id::text=$1',[String(cid)])).rows[0];if(!fresh||fresh.discord_id!==p.discord_id)throw error(409,'Personnel identity changed. Search again.');
   if(kind==='ban'&&fresh.status==='banned')throw error(409,'Membership already banned.');
   if(kind==='unban'&&fresh.status!=='banned')throw error(409,'No recorded current community ban. Verify the record with Leadership.');
   const context=await roleContext(p.discord_id,actor,kind);
   if(kind==='restriction'&&!context.m)throw error(409,'Member must be in the Discord server.');
   const conflict=(await c.query("SELECT id FROM ecr_actions WHERE discord_id=$1 AND (status IN ('pending','repair','releasing') OR (kind='restriction' AND status IN ('active','referred'))) LIMIT 1",[p.discord_id])).rows[0];
   if(conflict)throw error(409,'An active or incomplete action already exists. Resolve record '+conflict.id+' first.');
   if(kind==='restriction'&&context.m.roles.includes(ROLE.restricted))throw error(409,'Member already has the Restricted role. Review the existing restriction first.');
   if(kind==='restriction'){
    const ch=await discord('/channels/'+category);if(ch.type!==4||ch.guild_id!==guild)throw error(503,'Restriction category is missing or invalid. Configure RESTRICTION_CATEGORY_ID.');
   }
   const snap={personnel:fresh,roles:context.m?.roles||[],removed_roles:context.removed||[],source};
   let a;await controls.reserve(db,{actor,roles:actorLive.roles,kind,subject:p.id,source});
   await c.query('BEGIN');try{
    a=(await c.query('INSERT INTO ecr_actions(discord_id,kind,actor,reason,snapshot) VALUES($1,$2,$3,$4,$5) RETURNING id',[p.discord_id,kind,actor,why,JSON.stringify(snap)])).rows[0];
    await c.query('COMMIT');
   }catch(e){await c.query('ROLLBACK');throw e;}
   try{
    if(kind==='restriction'){
     // Establish the support channel and persist it before changing roles; if role change fails the record is repairable.
     const ch=await call('/guilds/'+guild+'/channels','POST',{name:'restriction-'+p.id,type:0,parent_id:category,permission_overwrites:overwrites({guild,subject:p.discord_id,actor,bot:context.botId})});
     await c.query('UPDATE ecr_actions SET snapshot=snapshot||$2::jsonb WHERE id=$1',[a.id,JSON.stringify({channel:ch.id})]);
     await call(path(p.discord_id),'PATCH',{roles:[...new Set([...context.retained,ROLE.restricted])]});
     const message=await call('/channels/'+ch.id+'/messages','POST',panel({id:a.id,p,reason:why,actor,removed:context.removed,origin}));
     await c.query("UPDATE ecr_actions SET status='active',snapshot=snapshot||$2::jsonb WHERE id=$1",[a.id,JSON.stringify({message:message.id})]);
     await log(c,'enforcement',detail('Restriction applied',a.id,p,actor,why,source)+'\nChannel: '+ch.id);
     return {id:a.id,status:'active',channel:ch.id};
    }
    if(kind==='ban'){
     await call('/guilds/'+guild+'/bans/'+p.discord_id,'PUT',{delete_message_seconds:0});
     await c.query("UPDATE personnel SET status='banned' WHERE discord_id=$1",[p.discord_id]);
     await c.query('UPDATE ecr_recruit_clock SET ended_at=now() WHERE discord_id=$1 AND ended_at IS NULL',[p.discord_id]);
    }else{
     await call('/guilds/'+guild+'/bans/'+p.discord_id,'DELETE');
     await c.query("UPDATE personnel SET status='former' WHERE discord_id=$1",[p.discord_id]);
     await c.query("UPDATE ecr_actions SET status='released' WHERE discord_id=$1 AND kind='ban' AND status IN ('active','completed')",[p.discord_id]);
    }
    await c.query("UPDATE ecr_actions SET status='completed' WHERE id=$1",[a.id]);
    await log(c,'security',detail(kind==='ban'?'Community ban':'Community unban',a.id,p,actor,why,source));await controls.notify(c,{kind,id:a.id,discordId:p.discord_id,title:kind==='ban'?'Community ban recorded':'Community ban lifted',summary:'CID '+p.id+' · Retain this record reference. An unban does not restore membership.'});
    return {id:a.id,status:'completed'};
   }catch(e){await c.query("UPDATE ecr_actions SET status='repair' WHERE id=$1",[a.id]);await log(c,'security',detail('Enforcement needs repair',a.id,p,actor,'Check Discord action state before retrying; '+(e.publicMessage||'operation failed'),source));throw error(e.status||503,(e.publicMessage||'Discord rejected an action. Check role hierarchy and bot permissions.')+' Record '+a.id+' requires repair.');}
  });
 }
 async function resolve({id,actor,action='release',reason,coaching=false,source='Portal'}){
  if(!['release','refer'].includes(action))throw error(400,'Choose release or refer.');
  const why=String(reason||'').trim();if(!why||why.length>4000)throw error(400,'A resolution reason is required.');
  const a=(await db.query("SELECT * FROM ecr_actions WHERE id::text=$1 AND kind='restriction'",[String(id)])).rows[0];if(!a)throw error(404,'Restriction not found.');
  return locked(a.discord_id,async c=>{
   const live=await actorMember(actor);authorize('restriction',live.roles);
   const x=(await c.query("SELECT * FROM ecr_actions WHERE id::text=$1 AND kind='restriction'",[String(id)])).rows[0];
   if(!x||!['active','referred'].includes(x.status))throw error(409,'Restriction is no longer active or requires repair.');
   if((x.actor!==actor||x.status==='referred')&&!isAdmin(live.roles))throw error(403,'Only the original issuer, Administration or Leadership can release this restriction.');
   const p=x.snapshot.personnel,ch=x.snapshot.channel;
   if(!ch)throw error(409,'Restriction channel data is missing. Contact Leadership for repair.');
   const context=await roleContext(x.discord_id,actor,'release');
   if(!context.m)throw error(409,'Member is not in the server. Contact Leadership to resolve the record.');
   if(action==='refer'){
    if(x.status!=='active')throw error(409,'Already referred.');
    await controls.reserve(db,{actor,roles:live.roles,kind:'restriction_referral',subject:p.id,source});await call('/channels/'+ch,'PATCH',{permission_overwrites:overwrites({guild,subject:x.discord_id,actor,bot:context.botId,refer:true})});
    await c.query("UPDATE ecr_actions SET status='referred' WHERE id=$1",[id]);await log(c,'enforcement',detail('Restriction referred',id,p,actor,why,source));return{ok:true,status:'referred'};
   }
   const oldRoles=x.snapshot.removed_roles||x.snapshot.roles||[];
   // Never silently restore deleted, privileged or unmanageable roles. A missing role requires manual review.
   const desired=oldRoles.filter(r=>!context.byId.get(r)?.managed&&r!==guild&&r!==ROLE.restricted&&!protectedIds.includes(r)&&r!==env.FTA_ROLE_ID);
   const skipped=desired.filter(r=>!possible(context.byId.get(r),context.highest)||(BigInt(context.byId.get(r)?.permissions||'0')&bits.ADMIN)!==0n);
   if(skipped.length)throw error(409,'Original roles changed or are no longer manageable. Leadership must review before release.');
   await controls.reserve(db,{actor,roles:live.roles,kind:'restriction_release',subject:p.id,source});
   await c.query("UPDATE ecr_actions SET status='releasing' WHERE id=$1",[id]);
   try{
    await call(path(x.discord_id),'PATCH',{roles:[...new Set([...context.m.roles.filter(r=>r!==ROLE.restricted),...desired])]});
    if(coaching){const da=(await c.query("INSERT INTO disciplinary_actions(discord_id,action_type,reason,issued_by,status,scope) VALUES($1,'Verbal Coaching',$2,$3,'active','community') RETURNING id",[x.discord_id,why,actor])).rows[0];if(da)await controls.notify(c,{kind:'da',id:da.id,discordId:x.discord_id,title:'Verbal coaching recorded',summary:'CID '+p.id+' · Retain this reference.'});}
    await c.query("UPDATE ecr_actions SET status='released',snapshot=snapshot||$2::jsonb WHERE id=$1",[id,JSON.stringify({released_by:actor,release_reason:why,released_at:new Date().toISOString()})]);
    await log(c,'enforcement',detail('Restriction released',id,p,actor,why,source));
   }catch(e){await c.query("UPDATE ecr_actions SET status='repair' WHERE id=$1",[id]);await log(c,'security',detail('Restriction release needs repair',id,p,actor,'Verify restored roles before retrying.',source));throw error(e.status||503,(e.publicMessage||'Release failed. Verify Discord role permissions.')+' Record '+id+' requires repair.');}
   // Preserve the outcome even if channel cleanup fails; disable button and archive from view where possible.
   try{if(x.snapshot.message)await call('/channels/'+ch+'/messages/'+x.snapshot.message,'PATCH',{components:[]});await call('/channels/'+ch,'DELETE');}catch(e){await log(c,'enforcement','Restriction '+id+' released; channel cleanup pending. Remove channel '+ch+' after review.');}
   return {ok:true,status:'released'};
  });
 }
 return {create,resolve};
}
module.exports={ROLE,authorize,panel,overwrites,checkTarget,createService,init,error};

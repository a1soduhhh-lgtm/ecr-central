'use strict';
const {EmbedBuilder,ModalBuilder,ActionRowBuilder,TextInputBuilder,TextInputStyle,MessageFlags,PermissionFlagsBits}=require('discord.js');
const {ROLE,authorize,createService,init,error}=require('./enforcement-v24');
module.exports=async(bot,db,C)=>{
 await init(db);
 const channel=process.env.STAFF_COMMAND_CHANNEL_ID||'1581813010090172589';
 const discord=async(path,opts={})=>{
  const res=await fetch('https://discord.com/api/v10'+path,{...opts,headers:{Authorization:'Bot '+process.env.DISCORD_TOKEN,...opts.headers}});
  if(!res.ok){const d=await res.json().catch(()=>({}));console.error('Enforcement Discord API',opts.method||'GET',res.status,d.code);throw error(res.status===404?404:503,'Discord rejected the operation ('+res.status+'). Check bot permissions and role hierarchy.');}
  return res.status===204?null:res.json();
 };
 const service=createService({db,discord,guild:C.guild,env:{...process.env,PUBLIC_URL:process.env.PUBLIC_URL||'https://eastcoasthq.com'}});
 const payload=(title,text,success=false)=>({embeds:[new EmbedBuilder().setColor(success?0x397d66:0x45698e).setAuthor({name:'East Coast Reality · Community Operations',iconURL:bot.user.displayAvatarURL()}).setTitle(title).setDescription(String(text).slice(0,3900)).setTimestamp().setFooter({text:'ECR Central | Enforcement'})],allowedMentions:{parse:[],repliedUser:false}});
 const fresh=async(g,id)=>g.members.fetch({user:id,force:true});
 const roleIds=m=>[...m.roles.cache.keys()];
 const ensure=async(g,id,kind)=>authorize(kind,roleIds(await fresh(g,id)));
 const lookup=async raw=>{const q=raw.replace(/^<@!?(\d+)>$/,'$1');if(!/^\d{1,20}$/.test(q))throw error(400,'Use a permanent CID or a Discord ID / member mention.');const person=(await db.query(/^\d{17,20}$/.test(q)?'SELECT * FROM personnel WHERE discord_id=$1':'SELECT * FROM personnel WHERE id::text=$1',[q])).rows[0];if(!person)throw error(404,'No registered personnel record matched.');return person;};
 const active=async(id,ch)=>{const r=(await db.query("SELECT * FROM ecr_actions WHERE id::text=$1 AND kind='restriction' AND status IN ('active','referred')",[String(id)])).rows[0];if(!r||r.snapshot.channel!==ch)throw error(409,'This restriction is no longer active in this channel.');return r;};
 function safeChannel(m){if(m.channelId!==channel||m.channel.permissionsFor(m.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel))return false;const allowed=[ROLE.lead,ROLE.admin,ROLE.staff];return !m.channel.permissionOverwrites.cache.some(o=>o.type===1&&o.id!==bot.user.id&&o.allow.has(PermissionFlagsBits.ViewChannel))&&m.guild.roles.cache.every(r=>r.id===m.guild.id||!m.channel.permissionsFor(r)?.has(PermissionFlagsBits.ViewChannel)||allowed.includes(r.id)||r.permissions.has(PermissionFlagsBits.Administrator));}
 const message=e=>e.publicMessage||'Unable to finish this action. Check the portal action history before retrying.';
 bot.on('messageCreate',async m=>{
  if(m.guildId!==C.guild||m.author.bot)return;
  const match=m.content.trim().match(/^\.(restrict|mute|ban|unban|unmute)(?:\s|$)(.*)$/is);if(!match)return;
  const cmd=match[1].toLowerCase(),kind=({mute:'restriction',restrict:'restriction',unmute:'restriction',ban:'ban',unban:'unban'})[cmd];
  try{
   await ensure(m.guild,m.author.id,kind);
   if(!safeChannel(m))return m.reply(payload('Use the private staff command channel','Run moderation commands in the designated private staff channel. Check its permissions with Leadership.'));
   const [target,...words]=match[2].trim().split(/\s+/),why=words.join(' ').trim();if(!target||!why)return m.reply(payload('Command format','`.'+cmd+' <CID or @member> <reason>`'));
   const p=await lookup(target);
   if(cmd==='unmute'){const a=(await db.query("SELECT id FROM ecr_actions WHERE discord_id=$1 AND kind='restriction' AND status IN ('active','referred') ORDER BY id DESC LIMIT 1",[p.discord_id])).rows[0];if(!a)throw error(404,'No active restriction found.');await service.resolve({id:a.id,actor:m.author.id,reason:why,source:'Discord'});return m.reply(payload('Restriction released','CID '+p.id+' · RST-'+a.id+'\nEligible roles restored. Recorded in HQ.',true));}
   const a=await service.create({kind,cid:p.id,confirmDiscordId:p.discord_id,actor:m.author.id,reason:why,source:'Discord'});
   await m.reply(payload(({restriction:'Restriction applied',ban:'Community ban recorded',unban:'Community unban recorded'})[kind],'CID '+p.id+' · Record '+a.id+'\n'+(a.channel?'Private review channel: <#'+a.channel+'>\n':'')+'Recorded in HQ and queued for audit logging.',true));
  }catch(e){if(!e.publicMessage)console.error('ECR enforcement',e.code||e.message);await m.reply(payload('Action not completed',message(e))).catch(()=>{});}
 });
 bot.on('interactionCreate',async i=>{
  if(i.guildId!==C.guild)return;
  const match=i.customId?.match(/^ecr-v24-(release|resolution):(\d+)$/);if(!match)return;
  try{
   await ensure(i.guild,i.user.id,'restriction');
   const a=await active(match[2],i.channelId);
   const m=await fresh(i.guild,i.user.id);if((a.actor!==i.user.id||a.status==='referred')&&!m.roles.cache.has(ROLE.admin)&&!m.roles.cache.has(ROLE.lead))throw error(403,'Only the issuer, Administration or Leadership can release this restriction.');
   if(i.isButton()&&match[1]==='release'){
    const input=new TextInputBuilder().setCustomId('reason').setLabel('Resolution / reason').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000);
    return i.showModal(new ModalBuilder().setCustomId('ecr-v24-resolution:'+a.id).setTitle('Release restricted access').addComponents(new ActionRowBuilder().addComponents(input)));
   }
   if(i.isModalSubmit()&&match[1]==='resolution'){
    await i.deferReply({flags:MessageFlags.Ephemeral});
    await service.resolve({id:a.id,actor:i.user.id,reason:i.fields.getTextInputValue('reason'),source:'Discord button'});
    await i.editReply(payload('Restriction released','Roles restored; resolution recorded in ECR HQ.',true)).catch(()=>{});
   }
  }catch(e){if(!e.publicMessage)console.error('ECR release',e.code||e.message);const p=payload('Unable to release',message(e));if(i.deferred||i.replied)await i.editReply(p).catch(()=>{});else await i.reply({...p,flags:MessageFlags.Ephemeral}).catch(()=>{});}
 });
 // Native Discord changes are audited as untracked, not assumed to have an identified actor.
 for(const [event,kind] of [['guildBanAdd','ban'],['guildBanRemove','unban']])bot.on(event,async b=>{
  if(b.guild.id!==C.guild)return;try{
   const known=(await db.query("SELECT id FROM ecr_actions WHERE discord_id=$1 AND kind=$2 AND created_at>now()-interval '2 minutes' AND status IN ('pending','completed','repair') ORDER BY id DESC LIMIT 1",[b.user.id,kind])).rows[0];if(known)return;
   const p=(await db.query('SELECT id,name FROM personnel WHERE discord_id=$1',[b.user.id])).rows[0];
   await db.query('INSERT INTO ecr_log_outbox(category,message) VALUES($1,$2)',['security',(kind==='ban'?'Native Discord ban':'Native Discord unban')+'\nPersonnel: '+(p?'CID '+p.id:'Unregistered')+'\nDiscord: '+b.user.id+'\nOperator: Not verified\nReason: Native action outside ECR workflow; verify in Discord audit log and reconcile HQ.']);
  }catch(e){console.error('Native enforcement audit',e.code||e.message);}
 });
 console.log('ECR shared enforcement ready');
};

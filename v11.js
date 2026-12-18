const {ChannelType,PermissionFlagsBits:P,EmbedBuilder}=require('discord.js');
module.exports=async(bot,db,C)=>{
 await db.query(require('fs').readFileSync(__dirname+'/v11.sql','utf8'));
 const guild=await bot.guilds.fetch(C.guild),channels=new Map();
 const category='1581495785365839974',lead='1581484191495880814',admin='1581484195157377166';
 const keys=['personnel','disciplinary','enforcement','internal-affairs','security'];
 const authorizedFor=key=>['security','internal-affairs'].includes(key)?[lead]:[lead,admin];
 let setupBusy=false,busy=false;
 async function setup(){
 if(setupBusy)return ['Setup already running'];setupBusy=true;const results=[];
 try{
 const parent=await guild.channels.fetch(category);if(parent?.type!==ChannelType.GuildCategory)throw Error('Logging category not found');
 const me=await guild.members.fetchMe();const perms=parent.permissionsFor(me);
 for(const [name,bit] of [['View Channel',P.ViewChannel],['Manage Channels',P.ManageChannels],['Manage Roles',P.ManageRoles],['Send Messages',P.SendMessages],['Embed Links',P.EmbedLinks]])if(!perms?.has(bit))throw Error('Missing category permission: '+name);
 const all=await guild.channels.fetch();
 for(const key of keys){try{
 const roles=authorizedFor(key);for(const id of roles)if(!await guild.roles.fetch(id))throw Error('Missing authorized role '+id);
 const overwrites=[{id:guild.id,deny:[P.ViewChannel]},{id:bot.user.id,allow:[P.ViewChannel,P.SendMessages,P.EmbedLinks,P.ReadMessageHistory,P.ManageChannels,P.ManageRoles]},...roles.map(id=>({id,allow:[P.ViewChannel,P.ReadMessageHistory]}))];
 let ch=all.find(x=>x?.parentId===category&&x.name===key+'-logs'&&x.type===ChannelType.GuildText);
 if(!ch)ch=await guild.channels.create({name:key+'-logs',type:ChannelType.GuildText,parent:category,permissionOverwrites:overwrites,reason:'ECR private audit logging'});
 else await ch.permissionOverwrites.set(overwrites,'ECR private audit logging');
 channels.set(key,ch);results.push(key+': ready');
 }catch(e){channels.delete(key);results.push(key+': '+e.message);console.error('Log setup',key,e.code,e.message);}}
 }catch(e){channels.clear();results.push(e.message);console.error('Log setup',e.code,e.message);}finally{setupBusy=false;}return results;
 }
 bot.on('messageCreate',async m=>{if(m.guildId!==C.guild||m.author.bot||m.content.trim().toLowerCase()!=='.setuplogs')return;try{const actor=await guild.members.fetch({user:m.author.id,force:true});if(!actor.roles.cache.has(lead))return m.reply('Leadership only.');const result=await setup();await m.reply({content:result.join('\n'),allowedMentions:{parse:[]}});await tick();}catch(e){console.error('Manual log setup',e.message);}});
 const log=(k,m)=>db.query('INSERT INTO ecr_log_outbox(category,message) VALUES($1,$2)',[k,m]);
 bot.on('guildMemberUpdate',async(old,m)=>{if(m.guild.id!==C.guild)return;try{if(old.roles.cache.has('1581816611763916800')||m.roles.cache.has('1581816611763916800'))return;if(!old.roles.cache.has(C.recruit)&&m.roles.cache.has(C.recruit))await db.query('INSERT INTO ecr_recruit_clock(discord_id) VALUES($1) ON CONFLICT(discord_id) DO UPDATE SET started_at=now(),ended_at=NULL,flagged=false WHERE ecr_recruit_clock.ended_at IS NOT NULL',[m.id]);if(old.roles.cache.has(C.recruit)&&!m.roles.cache.has(C.recruit))await db.query('UPDATE ecr_recruit_clock SET ended_at=now() WHERE discord_id=$1 AND ended_at IS NULL',[m.id]);}catch(e){console.error('Recruit clock',e.message);}});
 async function tick(){if(busy||setupBusy)return;busy=true;let conn;try{conn=await db.connect();const lock=(await conn.query('SELECT pg_try_advisory_lock(1581495785) AS locked')).rows[0].locked;if(!lock)return;
 await conn.query('BEGIN');try{const expired=(await conn.query("UPDATE ecr_recruit_clock SET flagged=true WHERE ended_at IS NULL AND NOT flagged AND started_at<=now()-interval '10 days' RETURNING discord_id")).rows;for(const x of expired)await conn.query('INSERT INTO ecr_log_outbox(category,message) VALUES($1,$2)',['personnel','Inactive Recruit · Discord ID '+x.discord_id]);await conn.query('COMMIT');}catch(e){await conn.query('ROLLBACK');throw e;}
 const rows=(await conn.query('SELECT * FROM ecr_log_outbox WHERE sent_at IS NULL ORDER BY id LIMIT 200')).rows;
 for(const x of rows){const key=({registration:'personnel',administrative:'personnel',system:'security',ia:'internal-affairs',blacklist:'internal-affairs'})[x.category]||x.category;const ch=channels.get(key);if(!ch)continue;try{const current=await guild.channels.fetch(ch.id,{force:true});if(!current||current.parentId!==category)throw Error('Log channel moved or missing');const allowed=new Set([guild.id,bot.user.id,...authorizedFor(key)]);if(current.permissionOverwrites.cache.some(o=>!allowed.has(o.id)&&o.allow.has(P.ViewChannel))||!current.permissionOverwrites.cache.get(guild.id)?.deny.has(P.ViewChannel))throw Error('Unsafe log visibility; run .setuplogs');const logo=guild.iconURL()||bot.user.displayAvatarURL();const raw=String(x.message),lines=raw.split('\n'),structured=lines.length>2&&lines.slice(1).every(l=>l.includes(': '));const title=structured?lines[0].slice(0,256):key.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase())+' Record';const embed=new EmbedBuilder().setColor(key==='security'?0xb95356:key==='enforcement'?0x487ba5:0x355778).setAuthor({name:'East Coast Reality · Central Audit',iconURL:logo}).setTitle(title).setTimestamp(new Date(x.created_at)).setFooter({text:'ECR HQ · Audit #'+x.id,iconURL:logo});if(structured){for(const line of lines.slice(1,8)){const i=line.indexOf(': ');embed.addFields({name:line.slice(0,i).slice(0,256),value:line.slice(i+2).slice(0,1024)||'Not recorded'});}}else embed.setDescription(raw.slice(0,3900)||'Audit event');await current.send({embeds:[embed],allowedMentions:{parse:[],repliedUser:false}});await conn.query('UPDATE ecr_log_outbox SET sent_at=now() WHERE id=$1',[x.id]);}catch(e){console.error('Log delivery',key,x.id,e.code,e.message);}}
 }catch(e){console.error('Audit worker',e.message);}finally{if(conn){try{await conn.query('SELECT pg_advisory_unlock(1581495785)');}catch(e){console.error(e.message);}conn.release();}busy=false;}}
 console.log('ECR log setup:',(await setup()).join('; '));setInterval(tick,30000);await tick();
};

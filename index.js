require('dotenv').config();
const {Client,GatewayIntentBits,EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,ModalBuilder,TextInputBuilder,TextInputStyle,SlashCommandBuilder,PermissionFlagsBits,MessageFlags,AttachmentBuilder}=require('discord.js');
const {Pool}=require('pg');
const C={guild:'1562664993759957013',join:'1581484242314199163',logs:'1581495864839512245',recruit:'1581492025671294976',onboarding:'1581492027009278124',guest:'1581484217957879839',SASP:'1581484208218447974',MPD:'1581484209585922251',CIV:'1581484210974363680'};
const names={SASP:'San Andreas State Police',MPD:'Municipal Police',CIV:'San Andreas Civilians'};
if(!process.env.DISCORD_TOKEN||!process.env.DATABASE_URL) throw Error('Set DISCORD_TOKEN and DATABASE_URL');
const db=new Pool({connectionString:process.env.DATABASE_URL});
const bot=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildModeration,GatewayIntentBits.GuildMembers,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent]});
const staffRoles=['1581484196470194286','1581484195157377166','1581484191495880814'];
const embed=(title,description,section='')=>{const e=new EmbedBuilder().setColor(0x008cff).setFooter({text:'East Coast Reality | Powered by ECR Development',iconURL:bot.user.displayAvatarURL()});if(section)e.setAuthor({name:section});if(title)e.setTitle(title);if(description)e.setDescription(description);return e;};
const safe=v=>String(v??'Not assigned').replace(/[\r\n`]/g,' ').slice(0,200);
const notice=(title,description)=>({embeds:[embed(title,description,'')],allowedMentions:{parse:[]}});
const adminRoles=['1581484195157377166','1581484191495880814'];
const isAdmin=m=>adminRoles.some(id=>m?.roles?.cache?.has(id));
async function lookup(r,guild){
 const member=await guild.members.fetch({user:r.discord_id,force:true}).catch(()=>null);
 const user=member?.user||await bot.users.fetch(r.discord_id).catch(()=>null);
 const has=id=>member?.roles.cache.has(id);
 const positions=[[staffRoles[2],'COMMUNITY LEADERSHIP'],[staffRoles[1],'SERVER ADMINISTRATION'],[staffRoles[0],'SERVER STAFF']];
 const position=positions.find(([id])=>has(id));
 const departments=Object.keys(names).filter(d=>has(C[d]));
 const labels=[...(position?[position[1]]:[]),...(has(C.recruit)?['RECRUIT']:[]),...departments.map(d=>names[d].toUpperCase())];
 if(!labels.length)labels.push(!member?'NOT IN SERVER':has(C.guest)?'ECR GUEST':'REGISTERED');
 const role=member?.roles.cache.get(position?.[0]|| (has(C.recruit)?C.recruit:departments.length?C[departments[0]]:C.guest));
 const e=embed(null,`<@${r.discord_id}>\n**${labels.join(' · ')}**\n\n**Identifiers**\n• **Registered name:** \`${safe(r.name)}\`\n• **Current nickname:** \`${safe(member?.displayName||user?.username||'Unavailable')}\`\n• **CID:** \`${r.id}\`\n• **Discord:** \`${r.discord_id}\``,'LOOKUP').setThumbnail(user?.displayAvatarURL()||bot.user.displayAvatarURL());
 const icon=role?.iconURL();if(icon)e.setAuthor({name:'LOOKUP',iconURL:icon});return e;
}
async function findRecords(q,guild,sensitive=false,viewer=null){q=q.trim().replace(/^<@!?(\d+)>$/,'$1');const rs=(await db.query(/^\d{17,20}$/.test(q)?'SELECT * FROM personnel WHERE discord_id=$1':/^\d+$/.test(q)?'SELECT * FROM personnel WHERE id::text=$1':'SELECT * FROM personnel WHERE lower(name)=lower($1) ORDER BY id LIMIT 5',[q])).rows;const embeds=[];for(const r of rs){const e=await lookup(r,guild);if(viewer&&(viewer.id===r.discord_id||staff(viewer))){try{const result=await db.query("SELECT status FROM security_flags WHERE discord_id=$1 AND status NOT IN ('resolved','dismissed','historical') LIMIT 1",[r.discord_id]);if(result.rows.length){e.setColor(0xed4245).addFields({name:'Account Standing',value:staff(viewer)?'🚩 **Active Security Flag**\nContact Internal Affairs immediately.':'🚩 **Active Security Flag**\nPlease contact Internal Affairs or Administration.'});}else e.addFields({name:'Account Standing',value:'✅ Good Standing'});}catch(err){console.error('Standing query failed',err.code);e.addFields({name:'Account Standing',value:'Unavailable — please try again.'});}}const m=await guild.members.fetch(r.discord_id).catch(()=>null);if(m?.roles.cache.has(C.recruit)){const t=(await db.query('SELECT * FROM ecr_recruit_clock WHERE discord_id=$1 AND ended_at IS NULL',[r.discord_id])).rows[0];const left=t?Math.max(0,Math.ceil((new Date(t.started_at).getTime()+864000000-Date.now())/86400000)):null;e.addFields({name:'Recruit onboarding',value:left===null?'Assignment date unknown':left===0?'Inactive Recruit — deadline expired':left+' days remaining'});}if(sensitive){const d=(await db.query("SELECT id,action_type,reason FROM disciplinary_actions WHERE discord_id=$1 AND status<>'voided' ORDER BY id DESC LIMIT 3",[r.discord_id])).rows;e.addFields({name:'Disciplinary records',value:d.map(x=>'DA-'+x.id+' '+x.action_type+': '+safe(x.reason)).join('\n').slice(0,1024)||'None'});}embeds.push(e);}return {embeds,components:embeds.some(e=>e.data.fields?.some(f=>f.name==='Recruit onboarding'))?[new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Management Portal').setStyle(ButtonStyle.Link).setURL('https://eastcoasthq.com'))]:[],allowedMentions:{parse:[],repliedUser:false}};}
const staffChannel='1581813010090172589',botChannel='1581484266049503335';const commandAllowed=(m,ch)=>isAdmin(m)||ch===botChannel||(ch===staffChannel&&staff(m));

async function administrativeRecords(i){
 await i.deferReply({flags:MessageFlags.Ephemeral});
 const member=await i.guild.members.fetch({user:i.user.id,force:true}).catch(()=>null);
 if(!isAdmin(member))return i.editReply(notice('Administrative Records','Only Server Administration and above can access this information.'));
 const [, ,id,section='flags',rawPage='0']=i.customId.split(':');
 if(!/^\d{17,20}$/.test(id))return i.editReply(notice('Administrative Records','Invalid personnel record.'));
 const r=await get(id);if(!r)return i.editReply(notice('Administrative Records','Personnel record not found.'));
 const tables={flags:'security_flags',da:'disciplinary_actions',notes:'administrative_notes',history:'membership_history'};
 if(!Object.hasOwn(tables,section))return i.editReply(notice('Administrative Records','Invalid section.'));
 const counts=await Promise.all(Object.values(tables).map(t=>db.query(`SELECT count(*)::int AS n FROM ${t} WHERE discord_id=$1`,[id])));
 const totals=counts.map(x=>x.rows[0].n),total=totals[Object.keys(tables).indexOf(section)];
 const page=Math.max(0,Math.min(Math.ceil(total/5)-1,Number(rawPage)||0));
 const records=(await db.query(`SELECT * FROM ${tables[section]} WHERE discord_id=$1 ORDER BY id DESC LIMIT 5 OFFSET $2`,[id,page*5])).rows;
 await db.query('INSERT INTO personnel_access_audit(actor_id,discord_id,action) VALUES($1,$2,$3)',[i.user.id,id,'view_'+section]);
 const e=embed(null,`**${safe(r.name)} | CID ${r.id}**\nSecurity Flags: ${totals[0]} · DA: ${totals[1]} · Notes: ${totals[2]} · Membership Events: ${totals[3]}`, 'ADMINISTRATIVE RECORDS');
 for(const x of records)e.addFields({name:section==='flags'?`FLAG-${x.id} · ${safe(x.flag_type)}`:section==='da'?`DA-${x.id} · ${safe(x.action_type)}`:section==='history'?safe(x.event):`Note ${x.id}`,value:[x.status&&`Status: ${safe(x.status)}`,safe(x.reason||x.note||x.details||'Membership event'),x.issued_by&&`Issued by: ${safe(x.issued_by)}`,x.created_at&&new Date(x.created_at).toISOString()].filter(Boolean).join('\n').slice(0,1024)});
 if(!records.length)e.addFields({name:'Records',value:'No records on file.'});
 e.addFields({name:'Page',value:`${page+1} / ${Math.max(1,Math.ceil(total/5))}`});
 const nav=(sec,p)=>`ecr:records:${id}:${sec}:${p}`;
 return i.editReply({embeds:[e],components:[row(...Object.entries({flags:'Security Flags',da:'DA History',notes:'Notes',history:'Membership History'}).map(([k,v])=>button(nav(k,0),v,ButtonStyle.Secondary))),row(button(nav(section,Math.max(0,page-1)),'Previous',ButtonStyle.Secondary).setDisabled(page===0),button(nav(section,page+1),'Next',ButtonStyle.Secondary).setDisabled((page+1)*5>=total))],allowedMentions:{parse:[]}});
}
const button=(id,label,style=ButtonStyle.Primary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row=(...buttons)=>new ActionRowBuilder().addComponents(...buttons);
const start=row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Begin Recruitment').setURL('https://eastcoasthq.com/register/?mode=recruit'),new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Verify Existing Membership').setURL('https://eastcoasthq.com/register/?mode=verify'),new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Eligibility & FAQ').setURL(`https://discord.com/channels/${C.guild}/1581516670978228384`));
const privateReply=(i,p)=>i.reply({...p,flags:MessageFlags.Ephemeral});
const get=async id=>(await db.query('SELECT * FROM personnel WHERE discord_id=$1',[id])).rows[0];
const staff=m=>staffRoles.some(r=>m?.roles?.cache?.has(r));
const record=r=>embed('Registration Complete',`**Registered Name:** ${r.name}\n**Community ID:** ${r.id}\n**Department:** ${names[r.department]||'Not selected'}\n**Status:** ${r.status==='recruit'?'Awaiting Interview':'Registered'}`).setThumbnail(bot.user.displayAvatarURL());
function formatName(first,last){first=first.trim();last=last.trim().replace(/\.$/,'');if(!/^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/.test(first)||first.length>29||!/^[A-Za-z]$/.test(last))throw Error('Use First Name and Last Initial (example: Michael A.).');return first[0].toUpperCase()+first.slice(1)+' '+last.toUpperCase()+'.';}
function modal(r,request){
 const field=(id,label,placeholder,max)=>new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setMaxLength(max).setStyle(TextInputStyle.Short).setRequired(true);
 const initial=field('first','First Name','Michael',29), last=field('last','Last Initial','A',2), cid=field('cid',request?'Staff-assigned Community ID':'Community ID (300 or higher)','305',10);
 if(r){const match=r.name.match(/^(.+) ([A-Za-z])\.$/);if(match){initial.setValue(match[1]);last.setValue(match[2]);}if(r.id>=300&&r.id<100001)cid.setValue(String(r.id));}if(request)cid.setValue(String(request.assigned_id));
 const inputs=[initial,last,cid].map(f=>{const {label,...component}=f.toJSON();return {type:18,label,component};});
 const dept={type:18,label:'Department',component:{type:3,custom_id:'dept',placeholder:'Select your department',min_values:1,max_values:1,required:true,options:Object.entries(names).map(([value,label])=>({label,value,...(r?.department===value?{default:true}:{})}))}};
 return {custom_id:'ecr:single-v2',title:'East Coast Reality | Registration',components:[...inputs,dept]};
}
async function begin(i){return privateReply(i,{content:'Complete Discord authentication at https://eastcoasthq.com/register'});}
async function legacyBegin(i){const r=await get(i.user.id);if(r)return privateReply(i,{embeds:[record(r)]});const req=(await db.query('SELECT assigned_id FROM registration_requests WHERE discord_id=$1',[i.user.id])).rows[0];return i.showModal(modal(r,req));}
async function requestRegistration(guild,u,assigned,actor){
 if(u.bot)throw Error('Bots cannot register.');
 if(!Number.isInteger(assigned)||assigned<1||assigned>299)throw Error('Choose a reserved ID from 1 to 299.');
 const member=await guild.members.fetch(u.id);
 const match=member.displayName.trim().match(/^(.+) ([A-Za-z])\.?$/);if(!match)throw Error('Set the member nickname to First Name Last Initial (Michael A.) before registering.');const name=formatName(match[1],match[2]);
 const departments=Object.keys(names).filter(d=>member.roles.cache.has(C[d]));
 const dept=departments.length===1?departments[0]:null;
 const c=await db.connect();let r;
 try{
  await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(1492025)');
  const existing=(await c.query('SELECT * FROM personnel WHERE discord_id=$1 OR id=$2',[u.id,assigned])).rows;
  if(existing.some(x=>x.discord_id!==u.id))throw Error('That Community ID is already taken.');
  const old=existing.find(x=>x.discord_id===u.id);
  if(old&&old.id!==assigned)throw Error('Member already has a Community ID. Existing IDs cannot be overwritten.');
  const reserved=(await c.query('SELECT * FROM registration_requests WHERE assigned_id=$1',[assigned])).rows[0];
  if(reserved&&reserved.discord_id!==u.id)throw Error('That ID is reserved for another member.');
  r=(await c.query("INSERT INTO personnel(id,discord_id,name,department,status) VALUES($1,$2,$3,$4,'registered') ON CONFLICT(discord_id) DO UPDATE SET name=EXCLUDED.name,department=COALESCE(personnel.department,EXCLUDED.department),status=CASE WHEN personnel.status='pending' THEN 'registered' ELSE personnel.status END,updated_at=now() RETURNING *",[assigned,u.id,name,dept])).rows[0];
  await c.query('DELETE FROM registration_requests WHERE discord_id=$1',[u.id]);
  await c.query('INSERT INTO recruitment_audit(discord_id,event) VALUES($1,$2)',[u.id,JSON.stringify({action:'staff_registration',staff_id:actor,community_id:assigned})]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');if(e.code==='23505')throw Error('That Community ID is already taken.');throw e;}finally{c.release();}
 const confirmation=embed('Personnel Registration',`**Registered Name:** ${r.name}\n**Community ID:** ${r.id}\n\nYour community account has been registered by ECR staff. No further action is required.`).setThumbnail(bot.user.displayAvatarURL());
 let dm=true,logged=true;
 try{await u.send({embeds:[confirmation]});}catch(e){dm=false;console.warn('Registration DM failed',e.code);}
 try{const logs=await guild.channels.fetch(C.logs);await logs.send({embeds:[embed('Staff Registration',`**Member:** <@${u.id}>\n**Registered Name:** ${r.name}\n**Community ID:** ${r.id}\n**Registered By:** <@${actor}>`)],allowedMentions:{parse:[]}});}catch(e){logged=false;console.error('Registration log failed',e);}
 const details=`<@${u.id}> has been successfully registered.\n\n**Name:** \`${safe(r.name)}\`\n**CID:** \`${r.id}\`\n**Registered by:** <@${actor}>`+(dm?'':'\n\n*DM unavailable.*')+(logged?'':'\n*Discord log unavailable; database audit saved.*');
 return {embeds:[embed(null,details,'REGISTRATION')],allowedMentions:{parse:[]}};
}
let managePanel=async (key,p)=>p;
async function setup(){await db.query(`CREATE TABLE IF NOT EXISTS personnel(id integer GENERATED ALWAYS AS IDENTITY (START WITH 100001) PRIMARY KEY,discord_id text UNIQUE NOT NULL,name text NOT NULL,department text CHECK(department IN ('SASP','MPD','CIV')),status text NOT NULL DEFAULT 'pending',created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now()); ALTER TABLE personnel ALTER COLUMN id DROP IDENTITY IF EXISTS; CREATE TABLE IF NOT EXISTS registration_requests(discord_id text PRIMARY KEY, assigned_id integer UNIQUE NOT NULL, staff_id text NOT NULL); CREATE TABLE IF NOT EXISTS settings(key text PRIMARY KEY,value text NOT NULL); CREATE TABLE IF NOT EXISTS recruitment_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,discord_id text NOT NULL,event text NOT NULL,created_at timestamptz DEFAULT now());`);
await db.query(`BEGIN; ALTER TABLE personnel DROP CONSTRAINT IF EXISTS personnel_department_check; ALTER TABLE personnel ADD CONSTRAINT personnel_department_check CHECK(department IN ('SASP','MPD','CIV')); COMMIT;`);
await db.query(`CREATE TABLE IF NOT EXISTS disciplinary_actions(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,discord_id text NOT NULL REFERENCES personnel(discord_id),action_type text NOT NULL,reason text NOT NULL,issued_by text NOT NULL,status text NOT NULL DEFAULT 'active',created_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS security_flags(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,discord_id text NOT NULL REFERENCES personnel(discord_id),flag_type text NOT NULL,reason text NOT NULL,issued_by text NOT NULL,status text NOT NULL DEFAULT 'pending_review',evidence text,created_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS administrative_notes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,discord_id text NOT NULL REFERENCES personnel(discord_id),note text NOT NULL,issued_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS personnel_access_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor_id text NOT NULL,discord_id text NOT NULL,action text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS blacklisted_communities(guild_id text PRIMARY KEY,name text NOT NULL,reason text NOT NULL,issued_by text NOT NULL,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now());`);
await db.query(`CREATE TABLE IF NOT EXISTS membership_history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,discord_id text NOT NULL REFERENCES personnel(discord_id),event text NOT NULL,details text,created_at timestamptz NOT NULL DEFAULT now());
CREATE OR REPLACE FUNCTION ecr_protect_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Personnel records are permanent'; END IF; IF NEW.id IS DISTINCT FROM OLD.id OR NEW.discord_id IS DISTINCT FROM OLD.discord_id THEN RAISE EXCEPTION 'Personnel identity is immutable'; END IF; RETURN NEW; END $$;
DROP TRIGGER IF EXISTS ecr_protect_identity ON personnel; CREATE TRIGGER ecr_protect_identity BEFORE UPDATE OR DELETE ON personnel FOR EACH ROW EXECUTE FUNCTION ecr_protect_identity();
CREATE INDEX IF NOT EXISTS ecr_flags_person ON security_flags(discord_id,id); CREATE INDEX IF NOT EXISTS ecr_history_person ON membership_history(discord_id,id);`);
managePanel=await require("./panel-editor")(bot,db,C);bot.managePanel=managePanel;
const guild=await bot.guilds.fetch(C.guild);await guild.commands.set([new SlashCommandBuilder().setName('reg').setDescription('Register your community account'),new SlashCommandBuilder().setName('reguser').setDescription('Directly register a member').addUserOption(o=>o.setName('user').setDescription('Recipient').setRequired(true)).addIntegerOption(o=>o.setName('id').setDescription('Reserved community ID (1–299)').setMinValue(1).setMaxValue(299).setRequired(true)),new SlashCommandBuilder().setName('l').setDescription('Look up a personnel record').addStringOption(o=>o.setName('query').setDescription('Community ID, Discord ID or exact registered name').setRequired(true))].map(x=>x.toJSON()).concat([{name:"Edit Panel",type:3}]));
try {const channel=await guild.channels.fetch(C.join);const old=(await db.query("SELECT value FROM settings WHERE key='recruitment_message'")).rows[0];let payload={flags:32768,components:[{type:17,accent_color:0x008cff,components:[{type:12,items:[{media:{url:'attachment://join-us.png'},description:'East Coast Reality — Join Us'}]},{type:10,content:'## Recruitment & Intake\nWelcome to East Coast Reality. Recruitment is open to individuals who meet our community standards.'},{type:14,divider:true,spacing:1},{type:10,content:'### Available Departments\n**SASP** — San Andreas State Police\n**MPD** — Municipal Police Department\n**CIV** — San Andreas Civilians'},{type:14,divider:true,spacing:1},{type:10,content:'### Membership Registration\n**01 — Begin Recruitment**\nRegister your community account and proceed to the interview process.\n\n**02 — Verify Membership**\nExisting personnel must verify using their original Community ID.'},{type:14,divider:true,spacing:1},{type:10,content:'### Eligibility Requirements\n16+ years of age • Working microphone • GTA V (PC)\nUse the name format **First Name Last Initial** (Michael A.). Review the FAQ before registering.'},{type:14,divider:true,spacing:1},start.toJSON(),{type:10,content:'-# ECR Central | Recruitment & Personnel Services'}]}],files:[new AttachmentBuilder(require('node:path').join(__dirname,'assets','join-us.png'),{name:'join-us.png'})],allowedMentions:{parse:[]}};
payload=await managePanel("recruitment_message",payload);let message;if(old){try{message=await channel.messages.fetch(old.value);}catch(e){if(e.code!==10008)throw e;}}if(message)await message.edit({...payload,content:null,embeds:[],attachments:[]});else{message=await channel.send(payload);await db.query("INSERT INTO settings VALUES ('recruitment_message',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",[message.id]);}} catch(e){console.error('Recruitment embed setup failed; check channel permissions:',e);} await require('./v11')(bot,db,C);try{await require('./interviews')(bot,db,C);}catch(e){console.error('Interview setup failed:',e);}for(let n=0;n<faqSections.length;n++){const [title,description]=faqSections[n];const logo=guild.iconURL({size:256})||bot.user.displayAvatarURL();const e=new EmbedBuilder().setColor(0x245b91).setTitle(title).setDescription(description).setFooter({text:'East Coast Reality | Official Community FAQ',iconURL:logo});if(n===0)e.setAuthor({name:'East Coast Reality',iconURL:logo}).setThumbnail(logo);await managePanel('faq_message_'+n,{embeds:[e],allowedMentions:{parse:[]}});}console.log('ECR Central ready');}
bot.once('clientReady',()=>setup().catch(e=>{console.error(e);process.exit(1);}));
bot.on('messageCreate',async m=>{if(m.guildId!==C.guild||m.author.bot||!/^\.(reguser|l)(?:\s|$)/i.test(m.content))return;try{if(!commandAllowed(m.member,m.channelId))return m.reply(notice('Command channel','Please utilize <#'+botChannel+'>.'));if(!/^\.l(?:\s|$)/i.test(m.content)&&!staff(m.member))return await m.reply(notice('Access Restricted','You do not have permission to use this command.'));const args=m.content.trim().split(/\s+/);if(args[0].toLowerCase()==='.l'){const q=args.slice(1).join(' ');if(!q)return await m.reply(notice('Personnel Lookup','Usage: `.l @member` or `.l 105`'));const records=await findRecords(q,m.guild,false,m.member);if(!records.embeds.length)return await m.reply(notice('No Record Found','No matching personnel record.'));const privateStaffChannel=m.channelId===staffChannel&&staff(m.member)&&!m.channel.permissionsFor(m.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)&&m.guild.roles.cache.every(role=>role.id===m.guild.id||!m.channel.permissionsFor(role)?.has(PermissionFlagsBits.ViewChannel)||staffRoles.includes(role.id)||role.permissions.has(PermissionFlagsBits.Administrator))&&!m.channel.permissionOverwrites.cache.some(o=>o.type===1&&o.allow.has(PermissionFlagsBits.ViewChannel));if(!privateStaffChannel){for(const embed of records.embeds){const fields=embed.data.fields||[];if(fields.some(f=>f.name==='Account Standing'&&f.value.includes('Active Security Flag'))){embed.setColor(0x3498db).setFields(fields.filter(f=>f.name!=='Account Standing'));}}}if(!privateStaffChannel){for(const e of records.embeds){e.setColor(0x008cff);e.setFields((e.data.fields||[]).filter(f=>f.name!=='Account Standing'));e.addFields({name:'Account Standing',value:'Use `/l` to review your own standing privately. Authorized staff may review personnel standing.'});}}return await m.reply(records);}const u=m.mentions.users.first();if(!u||args.length!==3)return await m.reply(notice('Command Usage','`.reguser @member 105`'));return await m.reply(await requestRegistration(m.guild,u,Number(args[2]),m.author.id));}catch(e){console.error(e);await m.reply(notice('Registration Notice',e.code?'Check permissions or ID availability.':e.message)).catch(console.error);}});
bot.on('interactionCreate',async i=>{try{if(i.guildId!==C.guild)return;if(i.isChatInputCommand()){const member=await i.guild.members.fetch(i.user.id);if(!commandAllowed(member,i.channelId))return privateReply(i,{content:'Please utilize <#'+botChannel+'>.'});if(i.commandName==='reg')return await begin(i);if(i.commandName!=='l'&&!staff(member))return privateReply(i,notice('Access Restricted','You do not have permission.'));if(i.commandName==='reguser'){await i.deferReply({flags:MessageFlags.Ephemeral});return await i.editReply(await requestRegistration(i.guild,i.options.getUser('user',true),i.options.getInteger('id',true),i.user.id));}if(i.commandName==='l'){await i.deferReply({flags:MessageFlags.Ephemeral});const records=await findRecords(i.options.getString('query',true),i.guild,false,member);return await i.editReply(records.embeds.length?records:notice('No Record Found','No matching personnel record.'));}}
if(i.isButton()&&i.customId.startsWith('ecr:records:'))return privateReply(i,{content:'Use the authorized management portal.'});
if(i.isButton()&&['ecr:start','ecr:retry','ecr:edit'].includes(i.customId))return await begin(i);
if(i.isButton()&&i.customId.startsWith('ecr:'))return i.update({embeds:[embed('Registration Updated','Please reopen the new registration form.')],components:[row(button('ecr:retry','Open Registration'))]});
if(!i.isModalSubmit()||i.customId!=='ecr:single-v2')return;return privateReply(i,{content:'Registration moved to https://eastcoasthq.com/register'});

await i.deferReply({flags:MessageFlags.Ephemeral});
const first=i.fields.getTextInputValue('first').trim(),last=i.fields.getTextInputValue('last').trim(),raw=i.fields.getTextInputValue('cid').trim(),cid=Number(raw),dept=i.fields.getStringSelectValues('dept')[0];
if(!/^\d+$/.test(raw)||!Number.isInteger(cid)||cid<1||cid>2147483647)throw Error('Enter a valid Community ID.');if(!Object.hasOwn(names,dept))throw Error('Select a valid department.');const name=formatName(first,last);const c=await db.connect();let r;try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(1492025)');const old=(await c.query('SELECT * FROM personnel WHERE discord_id=$1 FOR UPDATE',[i.user.id])).rows[0];if(old){await c.query('COMMIT');return i.editReply({embeds:[record(old)],components:[]});}const req=(await c.query('SELECT * FROM registration_requests WHERE discord_id=$1 OR assigned_id=$2',[i.user.id,cid])).rows;if(req.some(x=>x.discord_id!==i.user.id))throw Error('That ID is reserved.');const assigned=req.find(x=>x.discord_id===i.user.id);if((assigned&&assigned.assigned_id!==cid)||(!assigned&&cid<300))throw Error('Use your staff-assigned ID or choose an available ID of 300 or higher.');const member=await i.guild.members.fetch(i.user.id);const existingStaff=staff(member)||i.guild.ownerId===member.id;const status=existingStaff?'registered':'recruit';r=(await c.query('INSERT INTO personnel(id,discord_id,name,department,status) VALUES($1,$2,$3,$4,$5) ON CONFLICT(discord_id) DO UPDATE SET name=EXCLUDED.name,department=EXCLUDED.department,status=EXCLUDED.status,updated_at=now() RETURNING *',[cid,i.user.id,name,dept,status])).rows[0];if(!existingStaff){if(!member.manageable)throw Error('Bot role hierarchy prevents recruitment. Contact staff.');const me=await i.guild.members.fetchMe();if(!me.permissions.has(PermissionFlagsBits.ManageRoles)||!me.permissions.has(PermissionFlagsBits.ManageNicknames))throw Error('Bot needs Manage Roles and Manage Nicknames.');for(const id of [C.recruit,C.onboarding,C[dept],C.guest,...Object.keys(names).filter(d=>d!==dept).map(d=>C[d])]){const role=await i.guild.roles.fetch(id);if(!role?.editable)throw Error('Bot cannot manage recruitment role '+id);}await member.roles.add([C.recruit,C.onboarding,C[dept]],'ECR recruitment');await member.setNickname(name,'ECR registration');await member.roles.remove([...Object.keys(names).filter(d=>d!==dept).map(d=>C[d]),C.guest],'ECR recruitment');}await c.query('DELETE FROM registration_requests WHERE discord_id=$1',[i.user.id]);await c.query("INSERT INTO recruitment_audit(discord_id,event) VALUES($1,'registration_completed')",[i.user.id]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');if(e.code==='23505')throw Error('That Community ID is already taken.');throw e;}finally{c.release();}const result=record(r);if(r.status==='recruit')result.addFields({name:'Next Steps',value:'Join Awaiting Interview and wait for an internal ECR staff member.'});try{await i.user.send({embeds:[result]});}catch(e){console.warn('DM failed',e.code);}try{const logs=await i.guild.channels.fetch(C.logs);await logs.send({embeds:[record(r).addFields({name:'Discord ID',value:i.user.id})]});}catch(e){console.error('Log failed',e);}await i.editReply({embeds:[result],components:[]});
}catch(e){console.error(e);const msg=e.code?'Unable to complete registration. Contact staff or retry.':e.message;const p={embeds:[embed('Registration Notice',msg)],components:i.isModalSubmit()?[row(button('ecr:retry','Try Again'))]:[]};try{if(i.deferred||i.replied)await i.editReply(p);else await privateReply(i,p);}catch(err){console.error(err);}}});
async function membershipEvent(member,event){
 if(member.guild.id!==C.guild||member.user.bot)return;
 const r=await get(member.id);if(!r)return;
 await db.query('INSERT INTO membership_history(discord_id,event,details) VALUES($1,$2,$3)',[member.id,event,member.displayName]);
 if(event==='rejoined'){
 const flags=(await db.query('SELECT flag_type,status FROM security_flags WHERE discord_id=$1 ORDER BY id DESC',[member.id])).rows;
 if(flags.length&&process.env.SECURITY_LOG_CHANNEL_ID){
 const channel=await member.guild.channels.fetch(process.env.SECURITY_LOG_CHANNEL_ID);
 if(!channel?.isTextBased()||channel.guild.id!==C.guild)throw Error('Invalid security log channel');
 // Fail closed: every role with effective channel visibility must be administrative.
 const viewers=await member.guild.members.fetch();
 if(channel.permissionsFor(member.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)||viewers.some(m=>!m.user.bot&&!isAdmin(m)&&channel.permissionsFor(m)?.has(PermissionFlagsBits.ViewChannel)))throw Error('Security log channel is not admin-only');
 await channel.send({embeds:[embed('Returning Personnel',`CID ${r.id} · ${safe(r.name)}\n${flags.length} recorded security flag(s). Open Administrative Records to review all flags.`)],allowedMentions:{parse:[]}});
 }
 }
}
bot.on('guildMemberAdd',m=>membershipEvent(m,'rejoined').catch(console.error));
bot.on('guildMemberRemove',m=>membershipEvent(m,'departed').catch(console.error));
bot.on('guildBanAdd',async ban=>{try{if(ban.guild.id!==C.guild||!await get(ban.user.id))return;await db.query("INSERT INTO security_flags(discord_id,flag_type,reason,issued_by,status) VALUES($1,'Community Ban',$2,'system','historical')",[ban.user.id,ban.reason||'Discord ban recorded']);}catch(e){console.error(e);}});
const FAQ_CHANNEL='1581516670978228384';
const faqSections=[
['Frequently Asked Questions','Welcome to East Coast Reality. This channel provides official information for prospective, current and returning members. Please review the information below before beginning recruitment.'],
['Community Eligibility Requirements','Before beginning recruitment, please ensure you meet our minimum membership standards.\n\n• Be 16 years of age or older.\n• Demonstrate maturity, professionalism and respect.\n• Have a functional microphone and headset.\n• Communicate effectively in English.\n• Own a legitimate PC copy of Grand Theft Auto V.\n• Acknowledge and comply with community policies.\n• Complete all required recruitment and onboarding procedures.\n\nApplicants who do not meet these requirements may be denied membership.'],
['Available Departments','East Coast Reality currently operates the following departments:\n\n**San Andreas State Police (SASP)**\nStatewide law enforcement, highway enforcement and public safety operations.\n\n**Municipal Police Department (MPD)**\nMunicipal law enforcement, local patrol operations and community policing.\n\n**San Andreas Civilians**\nCivilian Operations, character development and community roleplay.\n\nProspective members must select their primary department during registration.'],
['Getting Started',`Navigate to <#${C.join}> and complete your registration through ECR Central. Upon registration, you will receive the appropriate recruit roles. Department personnel will assist you with your interview and remaining onboarding requirements.`],
['Community Identification (CID)','Every registered individual receives a unique, permanent Community ID associated with their personnel profile across East Coast Reality assets. Your CID remains assigned to you even if you leave the community. Returning members must retain their original CID.'],
['Returning to the Community','Former members wishing to return must reapply through recruitment. Individuals who resigned in good standing may be considered for reinstatement based on their previous membership and current department requirements.\n\nIndividuals who were terminated or departed without proper notice may be subject to additional administrative review or denied reentry. All returning members must retain their original CID.'],
['Disciplinary Action Appeals','Members may appeal any disciplinary action, including documented coaching, by completing an **Internal Affairs Appeal Form**. Following review, Community Internal Affairs may uphold, amend or overturn the action. Disciplinary actions remain in effect unless otherwise directed by Community Internal Affairs.'],
['Community Ban Appeals','Individuals wishing to appeal a community ban must complete an **Internal Affairs Appeal Form**. All community bans are reviewed by Community Internal Affairs. Appeals are considered individually and submission does not guarantee reinstatement.'],
['Community Assistance','For recruitment assistance, general inquiries or technical issues, please utilize the appropriate community support channels. Department-related matters should follow the established chain of command. Please allow personnel sufficient time to respond.']
];
let faqBusy=false;
async function publishFAQ(guild){
 if(faqBusy)throw Error('FAQ update already in progress.');
 faqBusy=true;
 try{
 const channel=await guild.channels.fetch(FAQ_CHANNEL);
 if(!channel||channel.guild.id!==C.guild||!channel.isTextBased()||!channel.messages)throw Error('FAQ channel unavailable.');
 const logo=guild.iconURL({size:256})||bot.user.displayAvatarURL();
 for(let n=0;n<faqSections.length;n++){
 const [title,description]=faqSections[n];
 const e=new EmbedBuilder().setColor(0x245b91).setTitle(title).setDescription(description).setFooter({text:'East Coast Reality | Official Community FAQ',iconURL:logo});
 if(n===0)e.setAuthor({name:'East Coast Reality',iconURL:logo}).setThumbnail(logo);
 const key='faq_message_'+n;
 const old=(await db.query('SELECT value FROM settings WHERE key=$1',[key])).rows[0];
 let msg;
 if(old){try{msg=await channel.messages.fetch(old.value);}catch(err){if(err.code!==10008)throw err;}}
 const payload=await managePanel(key,{embeds:[e],allowedMentions:{parse:[]}});
 if(msg){if(msg.author.id!==bot.user.id)throw Error('Stored FAQ message is not owned by bot.');await msg.edit(payload);}
 else {msg=await channel.send(payload);await db.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);}
 }
 }finally{faqBusy=false;}
}
bot.on('messageCreate',async m=>{
 if(m.guildId!==C.guild||m.author.bot||m.content.trim().toLowerCase()!=='.faq')return;
 try{const member=await m.guild.members.fetch({user:m.author.id,force:true});if(!member.roles.cache.has(staffRoles[2]))return await m.reply(notice('FAQ','This command is available to Leadership only.'));await publishFAQ(m.guild);await m.reply(notice('FAQ Updated',`Published all FAQ sections in <#${FAQ_CHANNEL}>.`));}catch(err){console.error('FAQ update failed',err);await m.reply(notice('FAQ','Unable to finish publishing. Check bot permissions and retry.')).catch(console.error);}
});

bot.on('messageCreate',async m=>{if(m.guildId!==C.guild||m.author.bot||m.content.trim().toLowerCase()!=='.verify')return;await m.reply(notice('Membership Verification','Verify your existing membership at https://eastcoasthq.com/register/?mode=verify . Your existing roles and CID will remain unchanged.')).catch(console.error);});
bot.login(process.env.DISCORD_TOKEN);

'use strict';
// One queued notice per record. Claim before sending so a restart does not spam DMs.
module.exports=(bot,db)=>{
 let busy=false;async function tick(){
  if(busy)return;busy=true;
  try{
   const items=(await db.query("WITH pending AS (SELECT id FROM ecr_notice_outbox WHERE attempted_at IS NULL ORDER BY id LIMIT 8 FOR UPDATE SKIP LOCKED) UPDATE ecr_notice_outbox n SET attempted_at=now() FROM pending WHERE n.id=pending.id RETURNING n.*")).rows;
   for(const n of items){try{
    const user=await bot.users.fetch(n.discord_id);await user.send({embeds:[{color:0x46688b,author:{name:'East Coast Reality · Personnel Services',icon_url:bot.user.displayAvatarURL()},title:String(n.title).slice(0,256),description:String(n.summary).slice(0,1000),fields:[{name:'Official record',value:n.reference,inline:true},{name:'Appeals',value:'[Community Appeals](https://docs.google.com/forms/d/e/1FAIpQLSfAIbTW3-b1IfKB1ch98vItZYMi2c7dQgGZWNMVaTlH7IuCCA/viewform)'}],footer:{text:'ECR HQ · Keep this reference'},timestamp:new Date(n.created_at).toISOString()}],allowedMentions:{parse:[],repliedUser:false}});await db.query('UPDATE ecr_notice_outbox SET delivered_at=now() WHERE id=$1',[n.id]);
   }catch(e){console.warn('Record notice not delivered',n.reference,e.code||'DM unavailable');}}
  }catch(e){console.error('Notice worker',e.code||e.message);}finally{busy=false;}
 }
 setInterval(tick,30000);void tick();
};

'use strict';
const LEAD='1581484191495880814';
const denied=()=>Object.assign(Error('This operation requires Leadership review.'),{status:403,publicMessage:'This operation requires Leadership review. Contact Community Leadership.'});
async function init(db){await db.query(`CREATE TABLE IF NOT EXISTS portal_limits(actor text NOT NULL,bucket text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS portal_limits_actor_bucket_time ON portal_limits(actor,bucket,created_at DESC);
CREATE TABLE IF NOT EXISTS ecr_operator_holds(actor text PRIMARY KEY,created_at timestamptz NOT NULL DEFAULT now(),kind text NOT NULL,subject text,source text NOT NULL,released_at timestamptz,released_by text,release_reason text);
CREATE TABLE IF NOT EXISTS ecr_notice_outbox(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,notice_key text UNIQUE NOT NULL,discord_id text NOT NULL,reference text NOT NULL,title text NOT NULL,summary text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),attempted_at timestamptz,delivered_at timestamptz);
`);}
async function reserve(db,{actor,roles,kind,subject,source='Portal'}){
 if(roles.includes(LEAD))return;
 const c=await db.connect();let blocked=false;
 try{
  await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[actor+':ecr-operator-v25']);
  const active=(await c.query('SELECT actor FROM ecr_operator_holds WHERE actor=$1 AND released_at IS NULL',[actor])).rows[0];
  if(active)blocked=true;
  else{
   const n=(await c.query("SELECT count(*)::int n FROM portal_limits WHERE actor=$1 AND bucket IN ('enforcement-v24','termination','roles') AND created_at>now()-interval '1 hour'",[actor])).rows[0].n;
   if(n>=3){
    await c.query("INSERT INTO ecr_operator_holds(actor,kind,subject,source) VALUES($1,$2,$3,$4) ON CONFLICT(actor) DO UPDATE SET created_at=now(),kind=EXCLUDED.kind,subject=EXCLUDED.subject,source=EXCLUDED.source,released_at=NULL,released_by=NULL,release_reason=NULL",[actor,kind,String(subject||''),source]);
    await c.query('INSERT INTO ecr_log_outbox(category,message) VALUES($1,$2)',['security','Operator enforcement hold\nOperator: '+actor+'\nAttempted operation: '+kind+'\nSubject: '+String(subject||'')+'\nSource: '+source+'\nReview: Leadership required']);
    blocked=true;
   }else await c.query("INSERT INTO portal_limits(actor,bucket) VALUES($1,'enforcement-v24')",[actor]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 if(blocked)throw denied();
}
async function release(db,actor,reviewer,reason){
 const c=await db.connect();
 try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[actor+':ecr-operator-v25']);
 const r=await c.query('UPDATE ecr_operator_holds SET released_at=now(),released_by=$2,release_reason=$3 WHERE actor=$1 AND released_at IS NULL RETURNING actor',[actor,reviewer,reason]);if(!r.rows.length){await c.query('ROLLBACK');return false;}
 // Preserve historic activity. A release does not reset the rolling quota.
 await c.query('INSERT INTO ecr_log_outbox(category,message) VALUES($1,$2)',['security','Operator enforcement hold released\nOperator: '+actor+'\nReviewed by: '+reviewer+'\nReason: '+reason]);await c.query('COMMIT');return true;
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const prefixes={termination:'TERM',resignation:'RES',reinstatement:'REIN',restriction:'RST',ban:'BAN',unban:'UNBAN',whitelist_restriction:'WL',whitelist_release:'WLR',da:'DA',appeal:'APL',referral:'REF',role_update:'ROLE'};
const reference=(kind,id)=>(prefixes[kind]||'ACT')+'-'+String(id);
async function notify(db,{kind,id,discordId,title,summary}){
 const ref=reference(kind,id);
 await db.query('INSERT INTO ecr_notice_outbox(notice_key,discord_id,reference,title,summary) VALUES($1,$2,$3,$4,$5) ON CONFLICT(notice_key) DO NOTHING',[kind+':'+id,discordId,ref,title,summary]);
 return ref;
}
module.exports={init,reserve,release,reference,notify};

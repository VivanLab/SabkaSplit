import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.js';
import { readAppSource, readStyleSource } from './source-bundle.js';
function makeEnv(){const db=new DatabaseSync(':memory:');
 for(const f of ['0001_init.sql','0002_google_login.sql','0003_friends.sql','0004_list_icon_color.sql','0005_offline_client_uuid.sql','0006_password_reset_tokens.sql','0008_entry_photos.sql','0009_last_active.sql','0010_mobile_number.sql','0011_list_chat.sql','0012_friend_dm.sql', '0013_safe_chat_phase1.sql', '0014_safe_chat_phase2.sql', '0015_web_push.sql','0016_safe_chat_pin.sql','0017_cashbook.sql','0018_invite_expiry.sql','0019_email_verification.sql','0020_csv_import.sql','0021_push_preferences.sql','0022_settlement_objections.sql','0023_cashbook_csv_import.sql','0024_import_opening_balance.sql','0025_import_complete.sql','0026_full_app_lock.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 const wrap=(sql,params=[])=>({bind:(...p)=>wrap(sql,p),first:async()=>db.prepare(sql).get(...params)??null,all:async()=>({results:db.prepare(sql).all(...params)}),run:async()=>{const r=db.prepare(sql).run(...params);return{success:true,meta:{changes:Number(r.changes)}}},_exec:()=>db.prepare(sql).run(...params)});
 return{db,DB:{prepare:(sql)=>wrap(sql),batch:async(s)=>{for(const x of s)x._exec();return[]}}};}
let env,A,B,C,idA,idB,idC;
async function call(path,{method='GET',body,cookie}={}){const res=await worker.fetch(new Request('http://localhost'+path,{method,headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:body?JSON.stringify(body):undefined}),env);const data=await res.json().catch(()=>({}));return{status:res.status,data,cookie:(res.headers.get('set-cookie')||'').split(';')[0]||cookie};}
before(async()=>{env=makeEnv();
 A=await call('/api/signup',{method:'POST',body:{name:'A DM',email:'dm-a@test.in',password:'password123'}});
 B=await call('/api/signup',{method:'POST',body:{name:'B DM',email:'dm-b@test.in',password:'password123'}});
 C=await call('/api/signup',{method:'POST',body:{name:'C DM',email:'dm-c@test.in',password:'password123'}});
 idA=A.data.user.id;idB=B.data.user.id;idC=C.data.user.id;
 await call('/api/friends/request',{method:'POST',cookie:A.cookie,body:{user_id:idB}});
 await call(`/api/friends/${idA}/accept`,{method:'POST',cookie:B.cookie,body:{}});
});
test('DM accepted friends only, unread, notifications, dedupe, delete own only',async()=>{
 assert.equal((await call(`/api/friends/${idA}/messages`,{cookie:C.cookie})).status,403);
 assert.equal((await call(`/api/friends/${idA}/messages`,{method:'POST',cookie:C.cookie,body:{body:'hi'}})).status,403);
 const sent=await call(`/api/friends/${idA}/messages`,{method:'POST',cookie:B.cookie,body:{body:'Hello DM',client_uuid:'dm-client-uuid-1'}});
 assert.equal(sent.status,201,JSON.stringify(sent.data));
 const dup=await call(`/api/friends/${idA}/messages`,{method:'POST',cookie:B.cookie,body:{body:'Hello DM',client_uuid:'dm-client-uuid-1'}});
 assert.equal(dup.data.deduped,true);
 const friends=await call('/api/friends',{cookie:A.cookie});
 assert.equal(friends.data.friends[0].dm_unread_count,1);
 assert.equal(friends.data.friends[0].dm_last_message.body,'Hello DM');
 const notes=await call('/api/chat/notifications?after=0',{cookie:A.cookie});
 assert.equal(notes.data.dm_total_unread,1);assert.equal(notes.data.new_dm_messages[0].friend_id,idB);
 assert.equal((await call(`/api/friends/${idB}/messages/${sent.data.message.id}`,{method:'DELETE',cookie:A.cookie})).status,403);
 const read=await call(`/api/friends/${idB}/messages/read`,{method:'POST',cookie:A.cookie,body:{message_id:sent.data.message.id}});
 assert.equal(read.data.dm.unread_count,0);
 assert.equal((await call(`/api/friends/${idA}/messages/${sent.data.message.id}`,{method:'DELETE',cookie:B.cookie})).status,200);
});
test('DM validation and rate limit',async()=>{
 assert.equal((await call(`/api/friends/${idB}/messages`,{method:'POST',cookie:A.cookie,body:{body:'x'.repeat(1001)}})).status,400);
 let last;for(let i=0;i<31;i++)last=await call(`/api/friends/${idB}/messages`,{method:'POST',cookie:A.cookie,body:{body:'m'+i}});
 assert.equal(last.status,429);
});
test('remove friend deletes DM; block stops request and DM',async()=>{
 assert.equal((await call(`/api/friends/${idB}`,{method:'DELETE',cookie:A.cookie})).status,200);
 assert.equal(env.db.prepare('SELECT COUNT(*) c FROM dm_messages').get().c,0);
 assert.equal((await call(`/api/friends/${idB}/messages`,{cookie:A.cookie})).status,403);
 await call('/api/friends/request',{method:'POST',cookie:A.cookie,body:{user_id:idB}});
 await call(`/api/friends/${idA}/accept`,{method:'POST',cookie:B.cookie,body:{}});
 await call(`/api/friends/${idB}/messages`,{method:'POST',cookie:A.cookie,body:{body:'before block'}});
 assert.equal((await call(`/api/friends/${idB}/block`,{method:'POST',cookie:A.cookie,body:{}})).status,200);
 assert.equal(env.db.prepare('SELECT COUNT(*) c FROM dm_messages').get().c,0);
 assert.equal((await call(`/api/friends/${idA}/messages`,{method:'POST',cookie:B.cookie,body:{body:'hi'}})).status,403);
 assert.equal((await call('/api/friends/request',{method:'POST',cookie:B.cookie,body:{user_id:idA}})).status,403);
 const search=await call('/api/friends/search?username='+encodeURIComponent(A.data.user.username),{cookie:B.cookie});
 assert.equal(search.data.relation,'blocked');
});
test('DM UI markers English',()=>{
 const app=readAppSource();
 for(const m of ['data-friend-dm','openDm','viewDm','dmUnreadTotal','Block and remove friend','data-friend-block','dm_friend_id','Messages are visible only to you two.'])assert.ok(app.includes(m),m);
});
test('seen cursor: DM friend read and UI ticks/keyboard/footer Safe Chat', async () => {
  const app = readAppSource();
  const css = readStyleSource();
  for (const m of ['chat-tick seen','✓✓','◷','syncChatViewport','chat-keyboard',"navItem('friends', 'Safe Chat'"]) assert.ok(app.includes(m), m);
  assert.ok(css.includes('body.chat-keyboard .bottombar'));
  assert.ok(css.includes('.chat-tick.seen'));
});

test('DM/list chat header names wrap full without ellipsis',()=>{const app=readAppSource();const css=readStyleSource();for(const m of ['chat-title dm-title','dm-name','dm-username','chat-title list-chat-title','chat-list-name'])assert.ok(app.includes(m),m);assert.ok(css.includes('.chat-title{flex:1;min-width:0;display:flex;flex-direction:column'));assert.ok(css.includes('overflow-wrap:anywhere;word-break:break-word'));assert.ok(!css.slice(css.indexOf('chat header no-cut')).includes('text-overflow:ellipsis'));});

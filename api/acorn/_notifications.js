'use strict';
const crypto = require('crypto');
const SITE = 'https://ryuseoha-signature.vercel.app';
const uuid = v => typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const idOK = v => typeof v==='string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const hash = v => crypto.createHash('sha256').update(v).digest('hex');
const targets = new Set(['/board.html','/playground.html#community-pred','/playground.html#acorn-gift','/chat.html']);
const notifTitles = {
  comment:'내 게시글에 댓글이 달렸어요',
  prediction:'승부예측 새 알림',
  gift:'도토리 선물이 도착했어요',
  chat_mention:'채팅에서 나를 태그했어요'
};
const eq = (a,b) => typeof a==='string' && typeof b==='string' &&
  crypto.timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(hash(b),'hex'));
function getSession(req) {
  try {
    const s = process.env.SOOP_CLIENT_SECRET;
    if (!s) return null;
    const raw = (req.headers.cookie || '').match(/(?:^|;\s*)__Host-acorn_session=([^;]+)/)?.[1];
    if (!raw || raw.length>2048) return null;
    const parts=raw.split('.');
    if (parts.length!==2) return null;
    const [payload,sig]=parts;
    const expected=crypto.createHmac('sha256',s).update('acorn-session-v1:'+payload).digest('base64url');
    if (!eq(sig,expected)) return null;
    const data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
    if (!idOK(data.user_id) || !Number.isSafeInteger(data.exp) || data.exp<=Date.now()/1000) return null;
    return {user:data.user_id,hash:hash(raw),expires:new Date(data.exp*1000).toISOString()};
  } catch { return null; }
}
function safeEndpoint(value) {
  if (typeof value!=='string' || value.length>2048 || /[\s\x00-\x1f\x7f]/.test(value)) return false;
  try {
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)return false;
    const h=u.hostname.toLowerCase();
    if(h==='fcm.googleapis.com')return /^\/fcm\/send\/.+/.test(u.pathname);
    if(h==='updates.push.services.mozilla.com')return /^\/wpush\/(v1|v2)\/.+/.test(u.pathname);
    if(h==='web.push.apple.com')return u.pathname.length>1;
    if(h==='wns.windows.com'||h.endsWith('.notify.windows.com'))return u.pathname.length>1;
    return false;
  }catch{return false;}
}
function validKey(s,length){
  if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s)||s.length>100)return false;
  const b=Buffer.from(s,'base64url');
  return b.length===length && b.toString('base64url')===s;
}
function validSubscription(s){
  return !!s && safeEndpoint(s.endpoint) && validKey(s.keys?.p256dh,65)
    && Buffer.from(s.keys.p256dh,'base64url')[0]===4 && validKey(s.keys?.auth,16);
}
function validStored(s){
  return validSubscription({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth}});
}
const dbOpts=(method,body,headers={})=>({
  method, ...(body===undefined?{}:{body:JSON.stringify(body)}),
  headers, signal:AbortSignal.timeout(8500)
});
async function getConfig(db,initialize=false){
  const path='acorn_push_config_v1?id=eq.1&select=dispatch_token,public_key,private_key';
  let c=(await db(path,{signal:AbortSignal.timeout(8500)}))?.[0];
  if(!c)throw Error('missing push configuration');
  if(initialize && !c.public_key){
    const p=require('web-push').generateVAPIDKeys();
    const updated=await db('acorn_push_config_v1?id=eq.1&public_key=is.null',
      dbOpts('PATCH',{public_key:p.publicKey,private_key:p.privateKey},{Prefer:'return=representation'}));
    c=updated?.[0] || (await db(path,{signal:AbortSignal.timeout(8500)}))?.[0];
  }
  return c;
}
async function patchDelivery(db,row,status){
  await db('acorn_push_deliveries_v1?id=eq.'+row.id+'&attempts=eq.'+row.attempts+'&status=eq.sending',
    dbOpts('PATCH',{status},{Prefer:'return=minimal'}));
}
async function dispatch(req,res,db,body){
  const supplied=String(req.headers.authorization||'').match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!supplied || !uuid(body.notification_id))return res.status(403).json({success:false});
  const c=await getConfig(db);
  if(!eq(supplied,c.dispatch_token))return res.status(403).json({success:false});
  if(!c.public_key||!c.private_key)return res.status(503).json({success:false});
  const rows=await db('rpc/acorn_push_claim_v1',dbOpts('POST',{p_id:body.notification_id}));
  if(!Array.isArray(rows))throw Error('push queue format');
  const webpush=require('web-push');
  async function send(row){
    // The claim verifies the recipient and expiration; recheck ownership before actual send.
    const path='acorn_push_subscriptions_v1?endpoint_hash=eq.'+encodeURIComponent(row.endpoint_hash)
      +'&user_id=eq.'+encodeURIComponent(row.user_id)+'&session_hash=eq.'+encodeURIComponent(row.session_hash)
      +'&expires_at=gt.'+encodeURIComponent(new Date().toISOString())+'&select=endpoint,p256dh,auth';
    const owned=(await db(path,{signal:AbortSignal.timeout(8500)}))?.[0];
    if(!owned || !validStored(owned) || !targets.has(row.target) || !notifTitles[row.kind]){
      await patchDelivery(db,row,'skipped');return;
    }
    try{
      await webpush.sendNotification(
        {endpoint:owned.endpoint,keys:{p256dh:owned.p256dh,auth:owned.auth}},
        JSON.stringify({id:row.notification_id,title:notifTitles[row.kind],
          body:'류서하 공식 홈페이지에서 확인해 주세요.',url:row.target,audience:hash(row.user_id)}),
        {vapidDetails:{subject:SITE,publicKey:c.public_key,privateKey:c.private_key},
          TTL:86400,urgency:'normal',timeout:6500,topic:row.notification_id.replace(/-/g,'')}
      );
    }catch(e){
      if(e.statusCode===404||e.statusCode===410){
        await db('acorn_push_subscriptions_v1?endpoint_hash=eq.'+encodeURIComponent(row.endpoint_hash)
          +'&session_hash=eq.'+encodeURIComponent(row.session_hash),
          dbOpts('DELETE',undefined,{Prefer:'return=minimal'}));
        await patchDelivery(db,row,'skipped');
      }else{
        await patchDelivery(db,row,row.attempts>=4?'failed':'pending');
      }
      return;
    }
    await patchDelivery(db,row,'sent');
  }
  // Failures in one device are isolated; stale claims are retried by the DB job.
  const jobs=await Promise.allSettled(rows.map(send));
  return res.status(200).json({success:jobs.every(j=>j.status==='fulfilled')});
}
async function handle(req,res,db,mode){
  res.setHeader('Cache-Control','no-store');
  const fail=(n,error)=>res.status(n).json({success:false,error});
  if(!['GET','POST'].includes(req.method))return fail(405,'지원하지 않는 요청');
  let b={};
  if(req.method==='POST'){
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return fail(415,'JSON 요청 필요');
    try{
      b=typeof req.body==='string'?JSON.parse(req.body):req.body;
      if(!b||typeof b!=='object'||Array.isArray(b))throw Error();
    }catch{return fail(400,'요청 형식 오류');}
  }
  try{
    if(mode==='push-dispatch'){
      if(req.method!=='POST')return fail(405,'지원하지 않는 요청');
      return await dispatch(req,res,db,b);
    }
    if(req.method==='POST'&&req.headers.origin!==SITE)return fail(403,'접근 거부');
    const session=getSession(req);
    if(!session)return fail(401,'로그인이 필요합니다.');
    const u=encodeURIComponent(session.user);
    const member=await db('acorn_users?user_id=eq.'+u+'&select=user_id&limit=1',{signal:AbortSignal.timeout(8500)});
    if(!Array.isArray(member)||!member.length)return fail(401,'회원 정보 확인 필요');
    if(req.method==='GET'){
      const q=req.query?.offset??new URL(req.url||'/',SITE).searchParams.get('offset');
      const offset=/^\d{1,5}$/.test(String(q))?Math.min(Number(q),10000):0;
      const result=await db('rpc/acorn_notification_list_v1',dbOpts('POST',{p_user:session.user,p_offset:offset}));
      if(!Array.isArray(result?.items))throw Error('notification list format');
      const items=result.items.slice(0,50);
      return res.status(200).json({success:true,unread:result.unread,items,hasMore:result.items.length>50});
    }
    if(b.action==='read'||b.action==='read_all'){
      const single=b.action==='read';
      if(single&&!uuid(b.id))return fail(400,'알림 ID 확인');
      await db('acorn_notifications_v1?recipient=eq.'+u+'&read_at=is.null'+(single?'&id=eq.'+b.id:''),
        dbOpts('PATCH',{read_at:new Date().toISOString()},{Prefer:'return=minimal'}));
      return res.status(200).json({success:true});
    }
    if(b.action==='settings'){
      const c=await getConfig(db,true);
      return res.status(200).json({success:true,publicKey:c.public_key});
    }
    if(b.action==='subscribe'){
      if(!validSubscription(b.subscription))return fail(400,'지원되는 알림 구독 주소가 아닙니다.');
      const s=b.subscription,eh=hash(s.endpoint);
      const c=await getConfig(db,true);
      if(!c.public_key)return fail(503,'푸시 설정 확인 필요');
      await db('acorn_push_subscriptions_v1?on_conflict=endpoint_hash',
        dbOpts('POST',{endpoint_hash:eh,user_id:session.user,session_hash:session.hash,expires_at:session.expires,
          endpoint:s.endpoint,p256dh:s.keys.p256dh,auth:s.keys.auth,updated_at:new Date().toISOString()},
          {Prefer:'resolution=merge-duplicates,return=minimal'}));
      return res.status(200).json({success:true,enabled:true});
    }
    if(b.action==='device_status'||b.action==='unsubscribe'){
      if(!safeEndpoint(b.endpoint))return fail(400,'알림 구독 주소 확인 필요');
      const p='acorn_push_subscriptions_v1?endpoint_hash=eq.'+hash(b.endpoint)+'&user_id=eq.'+u;
      if(b.action==='unsubscribe'){
        await db(p,dbOpts('DELETE',undefined,{Prefer:'return=minimal'}));
        return res.status(200).json({success:true,enabled:false});
      }
      const rows=await db(p+'&select=endpoint_hash,session_hash,expires_at',{signal:AbortSignal.timeout(8500)});
      if(!rows?.length)return res.status(200).json({success:true,enabled:false});
      // An existing opt-in for this same account may be renewed when its login session changes.
      if(rows[0].session_hash!==session.hash){
        await db(p,dbOpts('PATCH',{session_hash:session.hash,expires_at:session.expires,updated_at:new Date().toISOString()},
          {Prefer:'return=minimal'}));
      }
      return res.status(200).json({success:true,enabled:true});
    }
    return fail(400,'알림 작업 확인 필요');
  }catch(e){
    // Do not log push endpoints, subscription secrets, signed cookies, or private keys.
    return fail(503,'알림 서버 연결을 확인해 주세요.');
  }
}
async function revokeSession(req){
  try{
    const session=getSession(req);
    const url=process.env.SUPABASE_URL;
    const key=process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY;
    if(!session||!url||!key)return;
    await fetch(url.replace(/\/$/,'')+'/rest/v1/acorn_push_subscriptions_v1?session_hash=eq.'+session.hash,{
      method:'DELETE',headers:{apikey:key,Authorization:'Bearer '+key,Prefer:'return=minimal'},
      signal:AbortSignal.timeout(2500)
    });
  }catch{} // A DB/network failure must not stop logout; the subscription will expire.
}
module.exports={handle,revokeSession,safeEndpoint,validSubscription,getSession};

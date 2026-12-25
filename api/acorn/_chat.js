'use strict';
const crypto = require('crypto');
const SITE = 'https://ryuseoha-signature.vercel.app';
const ID = /^[A-Za-z0-9_-]{1,64}$/;
module.exports = async (req,res) => {
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  const fail=(status,error)=>res.status(status).json({success:false,error});
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return fail(405,'지원하지 않는 요청입니다.');}
  const secret=process.env.SOOP_CLIENT_SECRET, url=process.env.SUPABASE_URL,
    key=process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY;
  if(!secret||!url||!key)return fail(503,'채팅 서버 설정이 필요합니다.');
  let user;
  try{
    const cookie=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-acorn_session=([^;]+)/)?.[1];
    if(!cookie||cookie.length>2048)throw Error();
    const parts=cookie.split('.');
    if(parts.length!==2)throw Error();
    const [payload,sig]=parts;
    const expected=crypto.createHmac('sha256',secret).update('acorn-session-v1:'+payload).digest('base64url');
    const a=Buffer.from(sig), b=Buffer.from(expected);
    if(a.length!==b.length||!crypto.timingSafeEqual(a,b))throw Error();
    const session=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
    if(typeof session.user_id!=='string'||!ID.test(session.user_id)||!Number.isSafeInteger(session.exp)||session.exp<=Date.now()/1000)throw Error();
    user=session.user_id;
  }catch{return fail(401,'로그인 및 회원가입 후 이용해주세요.');}
  let action=req.method==='GET'&&req.query?.view==='status'?'status':'list',body=null,id=null;
  if(req.method==='POST'){
    if(req.headers.origin!==SITE)return fail(403,'허용되지 않은 접근입니다.');
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return fail(415,'JSON 요청이 필요합니다.');
    try{
      const data=typeof req.body==='string'?JSON.parse(req.body):req.body;
      if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
      if(data.action==='send'){
        action='send';
        if(typeof data.body!=='string')throw Error();
        body=data.body.trim();
        if(!body||Array.from(body).length>300||/[\u0000-\u001f\u007f-\u009f]/.test(body))throw Error();
      }else if(data.action==='mentions'){
        if(typeof data.enabled!=='boolean')throw Error();
        action='mentions';body=data.enabled?'on':'off';
      }else if(data.action==='delete'){
        action='delete';id=data.id;
        if(typeof id!=='string'||!/^[1-9][0-9]{0,18}$/.test(id)||BigInt(id)>9223372036854775807n)throw Error();
      }else throw Error();
    }catch{return fail(400,'입력 내용을 확인해주세요.');}
  }
  try{
    const response=await fetch(url.replace(/\/$/,'')+'/rest/v1/rpc/acorn_live_chat_rpc_v1',{
      method:'POST',
      headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({p_user:user,p_action:action,p_body:body,p_id:id}),
      signal:AbortSignal.timeout(8000)
    });
    const data=await response.json();
    if(response.ok&&data?.success===true)return res.status(200).json(data);
    const errors={
      CHAT_MEMBER:[401,'가입된 회원만 이용할 수 있습니다.'],
      CHAT_RATE:[429,'2초 후 다시 메시지를 보내주세요.'],
      CHAT_INPUT:[400,'메시지는 1~300자로 작성해주세요.'],
      CHAT_FORBIDDEN:[403,'관리자만 삭제할 수 있습니다.']
    };
    const err=errors[data?.message];if(err)return fail(...err);
    return fail(503,'채팅 연결을 확인해주세요.');
  }catch{return fail(503,'채팅 서버에 연결하지 못했습니다.');}
};

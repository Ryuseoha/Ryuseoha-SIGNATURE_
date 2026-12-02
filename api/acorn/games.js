const crypto = require('crypto');

module.exports = async (req,res) => {

 res.setHeader('Cache-Control','no-store');

 const secret=process.env.SOOP_CLIENT_SECRET;
 const url=process.env.SUPABASE_URL;
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY
  || process.env.SUPABASE_SECRET_KEY;

 const fail=(status,error,code)=>
  res.status(status).json({
   success:false,error,code
  });

 if(!secret||!url||!key)
  return fail(503,'서버 설정 필요');

 if(!['GET','POST'].includes(req.method))
  return res.status(405).end();

 let user;

 try{

  const cookie=(req.headers.cookie||'').match(
   /(?:^|;\s*)__Host-acorn_session=([^;]+)/
  )?.[1];

  const parts=cookie?.split('.')||[];

  if(parts.length!==2) throw Error();

  const [payload,signature]=parts;

  const expected=crypto
   .createHmac('sha256',secret)
   .update('acorn-session-v1:'+payload)
   .digest('base64url');

  const a=Buffer.from(signature);
  const b=Buffer.from(expected);

  if(a.length!==b.length||
     !crypto.timingSafeEqual(a,b))
   throw Error();

  const s=JSON.parse(
   Buffer.from(payload,'base64url')
   .toString('utf8')
  );

  if(!Number.isSafeInteger(s.exp)||
     s.exp<=Date.now()/1000||
     typeof s.user_id!=='string'||
     !/^[A-Za-z0-9_-]{1,64}$/.test(s.user_id))
   throw Error();

  user=s.user_id;

 }catch{
  return fail(401,'로그인이 필요합니다.');
 }

 let action='state',data={};

 if(req.method==='POST'){

  if(req.headers.origin!==
   'https://ryuseoha-signature.vercel.app')
   return fail(403,'허용되지 않는 요청');

  if(!/^application\/json(?:\s*;|$)/i.test(
   String(req.headers['content-type']||'')
  )) return fail(415,'요청 형식 오류');

  try{

   data=typeof req.body==='string'
    ? JSON.parse(req.body):req.body;

   if(!data||typeof data!=='object'||
      Array.isArray(data)) throw Error();

  }catch{
   return fail(400,'요청 형식 오류');
  }

  action=data.action;

  const id=typeof data.id==='string'&&
   /^[1-9][0-9]{0,18}$/.test(data.id)&&
   BigInt(data.id)<=9223372036854775807n;

  const uuid=v=>typeof v==='string'&&
   /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

  const text=(v,max)=>
   typeof v==='string'&&
   v.trim().length>0&&
   v.trim().length<=max;

  let valid=false;

  if(action==='odd'){

   valid=['odd','even'].includes(data.choice)&&
    uuid(data.request_id)&&
    typeof data.day==='string'&&
    /^\d{4}-\d{2}-\d{2}$/.test(data.day)&&
    [0,50].includes(data.cost)&&
    data.user_id===user;

  }else if(action==='create'){

   valid=text(data.title,100)&&
    text(data.a,40)&&text(data.b,40)&&
    uuid(data.request_id);

  }else if(action==='vote'){

   valid=id&&['A','B'].includes(data.choice)&&
    Number.isSafeInteger(data.amount)&&
    data.amount>=100&&data.amount<=100000&&
    typeof data.anonymous==='boolean';

  }else if(action==='settle'){

   valid=id&&['A','B'].includes(data.choice);

  }else if(['close','cancel'].includes(action)){

   valid=id;
  }

  if(!valid)
   return fail(400,'입력 정보를 확인해주세요.');
 }

 try{

  const r=await fetch(
   url.replace(/\/$/,'')+
   '/rest/v1/rpc/acorn_community_v1',{
    method:'POST',
    headers:{
     apikey:key,
     Authorization:'Bearer '+key,
     'Content-Type':'application/json'
    },
    body:JSON.stringify({
     p_user:user,
     p_action:action,
     p_data:data
    })
   }
  );

  const d=await r.json();

  if(r.ok) return res.json(d);

  const messages={
   QUOTE_CHANGED:'참여 조건이 변경되었습니다.',
   REQUEST_MISMATCH:'이전 참여 요청과 정보가 다릅니다.',
   MEMBER_REQUIRED:'회원 정보가 없습니다.',
   DISABLED:'현재 운영 준비 중입니다.',
   INVALID_INPUT:'입력 정보를 확인해주세요.',
   POST_LIMIT:'게시물 또는 참여 한도에 도달했습니다.',
   POST_MISSING:'게시물을 찾을 수 없습니다.',
   ALREADY_VOTED:'이미 참여한 게시물입니다.',
   NOT_OPEN:'참여가 마감되었습니다.',
   AUTHOR_CANNOT_VOTE:'작성자는 참여할 수 없습니다.',
   INSUFFICIENT:'도토리 잔액이 부족합니다.',
   FORBIDDEN:'관리 권한이 없습니다.'
  };

  if(Object.hasOwn(messages,d.message))
   return fail(409,messages[d.message],d.message);

  return fail(502,'DB 처리 결과를 확인할 수 없습니다.');

 }catch{

  return fail(502,'서버 응답 오류. 내역을 먼저 확인해주세요.');

 }

};

;(() => {
 const old = module.exports;
 const crypto = require('crypto');
 const actions = ['gift_state','gift_lookup','gift_send'];

 module.exports = async (req,res) => {

  let b;
  try{
   b = typeof req.body==='string'
    ? JSON.parse(req.body) : req.body;
  }catch{}

  if(req.method!=='POST' ||
     !actions.includes(b?.action))
   return old(req,res);

  res.setHeader('Cache-Control','no-store');

  const fail=(n,error,code)=>
   res.status(n).json({success:false,error,code});

  if(req.headers.origin!==
   'https://ryuseoha-signature.vercel.app')
   return fail(403,'접근 거부');

  if(!/^application\/json(?:\s*;|$)/i.test(
   req.headers['content-type']||''
  )) return fail(415,'JSON 요청 필요');

  const secret=process.env.SOOP_CLIENT_SECRET;
  const url=process.env.SUPABASE_URL;
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY
   ||process.env.SUPABASE_SECRET_KEY;

  if(!secret||!url||!key)
   return fail(503,'서버 설정 필요');

  const validId=v=>typeof v==='string'&&
   /^[A-Za-z0-9_-]{1,64}$/.test(v);

  let user;

  try{
   const cookie=(req.headers.cookie||'').match(
    /(?:^|;\s*)__Host-acorn_session=([^;]+)/
   )?.[1];

   const parts=cookie?.split('.')||[];

   if(parts.length!==2) throw Error();

   const [payload,sig]=parts;

   const expected=crypto
    .createHmac('sha256',secret)
    .update('acorn-session-v1:'+payload)
    .digest('base64url');

   const a=Buffer.from(sig);
   const c=Buffer.from(expected);

   if(a.length!==c.length||
      !crypto.timingSafeEqual(a,c))
    throw Error();

   const s=JSON.parse(
    Buffer.from(payload,'base64url')
    .toString('utf8')
   );

   if(!validId(s.user_id)||
      !Number.isSafeInteger(s.exp)||
      s.exp<=Date.now()/1000)
    throw Error();

   user=s.user_id;

  }catch{
   return fail(401,'로그인이 필요합니다.');
  }

  if(b.action!=='gift_state'&&
     (!validId(b.recipient)||b.recipient===user))
   return fail(400,'받는 회원 ID 확인');

  if(b.action==='gift_send'){

   if(b.sender!==user||
      !Number.isSafeInteger(b.amount)||
      b.amount<1||b.amount>100000000||
      typeof b.request_id!=='string'||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.request_id))
    return fail(400,'선물 정보 확인 필요');

  }

  const errors={
   GIFT_MEMBER:'등록된 회원이 아닙니다.',
   GIFT_TARGET:'받는 회원을 확인해주세요.',
   GIFT_INPUT:'선물 정보를 확인해주세요.',
   GIFT_BALANCE:'도토리가 부족합니다.',
   GIFT_MISMATCH:'이전 선물 요청과 정보가 다릅니다.'
  };

  try{

   const r=await fetch(
    url.replace(/\/$/,'')+
    '/rest/v1/rpc/acorn_gift_v1',{
     method:'POST',
     headers:{
      apikey:key,
      Authorization:'Bearer '+key,
      'Content-Type':'application/json'
     },
     body:JSON.stringify({
      p_user:user,
      p_action:b.action,
      p_data:b
     })
    }
   );

   const d=await r.json();

   if(r.ok)return res.json(d);
;(() => {
 const old = module.exports;

 module.exports = async (req,res) => {
  const mode = req.query?.mode;

  if(mode==='board' || mode==='board-upload'){

   if(req.method==='POST' &&
      req.headers.origin!==
      'https://ryuseoha-signature.vercel.app'){
    return res.status(403).json({
     error:'접근 거부'
    });
   }

   if(mode==='board')
    return require('./_board.js')(req,res);

   return require('./_board-upload.js')(req,res);
  }

  return old(req,res);
 };
})();
   if(Object.hasOwn(errors,d.message))
    return fail(409,errors[d.message],d.message);

   return fail(502,'선물 처리 결과 확인 필요');

  }catch{
   return fail(502,'서버 연결 실패. 이전 요청을 확인해주세요.');
  }

 };
})();

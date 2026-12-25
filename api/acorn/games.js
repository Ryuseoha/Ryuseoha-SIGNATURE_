const crypto = require('crypto');

const SITE = 'https://ryuseoha-signature.vercel.app';

module.exports = async (req,res) => {
if (req.query?.chat === '1') return require('./_chat')(req,res);
 res.setHeader('Cache-Control','no-store');

 const secret = process.env.SOOP_CLIENT_SECRET;
 const url = process.env.SUPABASE_URL;
 const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  || process.env.SUPABASE_SECRET_KEY;

 const fail = (n,error,code) =>
  res.status(n).json({
   success:false,error,code
  });

 if(!secret || !url || !key)
  return fail(503,'서버 설정 필요');

 if(!['GET','POST'].includes(req.method))
  return fail(405,'지원하지 않는 요청');

 const validId = v =>
  typeof v==='string' &&
  /^[A-Za-z0-9_-]{1,64}$/.test(v);

 const uuid = v =>
  typeof v==='string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

 const txt = (v,max) =>
  typeof v==='string' &&
  v.trim().length>0 &&
  v.trim().length<=max;

 let user;

 try{

  const cookie = (req.headers.cookie||'')
   .match(/(?:^|;\s*)__Host-acorn_session=([^;]+)/)?.[1];

  const parts = cookie?.split('.')||[];

  if(parts.length!==2) throw Error();

  const [payload,sig] = parts;

  const expected = crypto
   .createHmac('sha256',secret)
   .update('acorn-session-v1:'+payload)
   .digest('base64url');

  const a = Buffer.from(sig);
  const c = Buffer.from(expected);

  if(a.length!==c.length ||
     !crypto.timingSafeEqual(a,c))
   throw Error();

  const s = JSON.parse(
   Buffer.from(payload,'base64url')
   .toString('utf8')
  );

  if(!validId(s.user_id) ||
     !Number.isSafeInteger(s.exp) ||
     s.exp<=Date.now()/1000)
   throw Error();

  user = s.user_id;

 }catch{
  return fail(401,'로그인이 필요합니다.');
 }

 let b = {};

 if(req.method==='POST'){

  if(req.headers.origin!==SITE)
   return fail(403,'접근 거부');

  if(!/^application\/json(?:\s*;|$)/i.test(
   req.headers['content-type']||''
  )) return fail(415,'JSON 요청 필요');

  try{

   b = typeof req.body==='string'
    ? JSON.parse(req.body) : req.body;

   if(!b || typeof b!=='object' ||
      Array.isArray(b)) throw Error();

  }catch{
   return fail(400,'요청 형식 오류');
  }
 }

 async function rpc(name,action,data){

  const r = await fetch(
   url.replace(/\/$/,'')+
   '/rest/v1/rpc/'+name,
   {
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

  const d = await r.json();

  if(r.ok) return res.json(d);

  const messages = {
   QUOTE_CHANGED:'참여 조건이 변경되었습니다.',
   REQUEST_MISMATCH:'이전 요청 정보가 다릅니다.',
   MEMBER_REQUIRED:'회원 정보가 없습니다.',
   DISABLED:'현재 운영 준비 중입니다.',
   INVALID_INPUT:'입력 정보를 확인해주세요.',
   POST_LIMIT:'참여 한도에 도달했습니다.',
   POST_MISSING:'게시물을 찾을 수 없습니다.',
   ALREADY_VOTED:'이미 참여한 게시물입니다.',
   NOT_OPEN:'참여가 마감되었습니다.',
   AUTHOR_CANNOT_VOTE:'작성자는 참여할 수 없습니다.',
   AUTHOR_BONUS_INSUFFICIENT:'게시물 작성자의 도토리가 부족해 5% 보너스를 확보할 수 없어요. 참여 도토리는 차감되지 않았습니다.',
   BONUS_ACK_REQUIRED:'새 작성자 5% 보너스 이용 안내를 확인해주세요. 홈페이지를 새로고침해주세요.',
   BONUS_ACCOUNTING_ERROR:'보너스 정산 내역 확인이 필요합니다. 운영자에게 문의해주세요.', 
   INSUFFICIENT:'도토리가 부족합니다.',
   FORBIDDEN:'관리 권한이 없습니다.',
   GIFT_MEMBER:'등록된 회원이 아닙니다.',
   GIFT_TARGET:'받는 회원을 확인해주세요.',
   GIFT_INPUT:'선물 정보를 확인해주세요.',
   GIFT_BALANCE:'도토리가 부족합니다.',
   GIFT_MISMATCH:'이전 선물 정보가 다릅니다.',
   BOARD_MEMBER:'회원 등록 후 이용해주세요.',
   BOARD_INPUT:'게시글 입력 내용을 확인해주세요.',
   BOARD_MISSING:'게시글을 찾을 수 없습니다.',
   BOARD_FORBIDDEN:'삭제 권한이 없습니다.'
  };

  if(Object.hasOwn(messages,d.message))
   return fail(409,messages[d.message],d.message);

  console.error(
   'RPC_ERROR',name,action,d.code,d.message
  );

  return fail(
   502,
   'DB 처리 실패 ('+(d.code||'UNKNOWN')+')'
  );
 }

 try{

  const queryMode = req.query?.mode ||
   new URL(req.url||'/',SITE)
   .searchParams.get('mode');

  const mode = b.board_mode || queryMode;

  // 무료 1:1 오목·윷놀이. 기존 룰과 도토리 기능에는 영향 없음.
  if(mode==='multiplayer'){
   return await require('./_multiplayer.js')({req,res,user,url,key,b,fail});
  }

  // 시청자 게시판 사진 업로드

  if(mode==='board-upload'){

   if(req.method!=='POST')
    return fail(405,'POST 요청 필요');

   if(typeof b.data_url!=='string' ||
      b.data_url.length>4200000)
    return fail(400,'사진은 3MB 이하만 가능합니다.');

   return await require('./_board-upload.js')(req,res);
  }

  // 시청자 게시판

  if(mode==='board'){

   const actions = {
    list:'board_list',
    create:'board_create',
    comment:'board_comment',
    delete_post:'board_delete',
    delete_comment:'board_comment_delete'
   };

   const action = req.method==='GET'
    ? 'list' : b.action;

   if(!Object.hasOwn(actions,action))
    return fail(400,'게시판 작업 확인 필요');

   if(action==='list')
    return await rpc(
     'acorn_board_v1','board_list',{}
    );

   if(!uuid(b.id))
    return fail(400,'게시글 ID 확인 필요');

   if(action==='create'){

    if(!txt(b.title,80) ||
       !txt(b.content,1000))
     return fail(400,'제목과 내용을 확인해주세요.');

    if(b.soop_url){

     let u;

     try{
      u = new URL(b.soop_url);
     }catch{
      return fail(400,'SOOP 주소 확인 필요');
     }

     const host = u.hostname.toLowerCase();

     if(u.protocol!=='https:' ||
        u.username || u.password || u.port ||
        !(
         host==='sooplive.com' ||
         host.endsWith('.sooplive.com') ||
         host==='sooplive.co.kr' ||
         host.endsWith('.sooplive.co.kr')
        ))
      return fail(400,'SOOP 영상 주소만 가능합니다.');
    }

    if(b.image_url){

     const prefix = url.replace(/\/$/,'')+
      '/storage/v1/object/public/board-images/'+
      user+'/';

     if(typeof b.image_url!=='string' ||
        !b.image_url.startsWith(prefix))
      return fail(400,'사진 저장 주소 확인 필요');
    }
   }

   if(action==='comment' &&
      (!uuid(b.post_id) || !txt(b.content,300)))
    return fail(400,'댓글 내용을 확인해주세요.');

   return await rpc(
    'acorn_board_v1',
    actions[action],
    b
   );
  }

  // 도토리 선물하기

  if([
   'gift_state',
   'gift_lookup',
   'gift_send'
  ].includes(b.action)){

   if(b.action!=='gift_state' &&
      (!validId(b.recipient) ||
       b.recipient===user))
    return fail(400,'받는 회원 ID 확인');

   if(b.action==='gift_send'){

    if(b.sender!==user ||
       !uuid(b.request_id) ||
       !Number.isSafeInteger(b.amount) ||
       b.amount<1 ||
       b.amount>100000000)
     return fail(400,'선물 정보 확인 필요');
   }

   return await rpc(
    'acorn_gift_v1',
    b.action,
    b
   );
  }

  // 홀짝 및 승부예측 조회

  if(req.method==='GET')
   return await rpc(
    'acorn_community_v1','state',{}
   );

  // 홀짝 및 승부예측 참여

  const action = b.action;

  const id = typeof b.id==='string' &&
   /^[1-9][0-9]{0,18}$/.test(b.id) &&
   BigInt(b.id)<=9223372036854775807n;

  let valid = false;

  if(action==='odd'){

   valid =
    ['odd','even'].includes(b.choice) &&
    uuid(b.request_id) &&
    typeof b.day==='string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(b.day) &&
    [0,50].includes(b.cost) &&
    b.user_id===user;

  }else if(action==='create'){

   valid =
    txt(b.title,100) &&
    txt(b.a,40) &&
    txt(b.b,40) &&
    uuid(b.request_id);

  }else if(action==='vote'){

   valid =
    id &&
    ['A','B'].includes(b.choice) &&
    Number.isSafeInteger(b.amount) &&
    b.amount>=100 &&
    b.amount<=100000 &&
    typeof b.anonymous==='boolean';

  }else if(action==='settle'){

   valid =
    id && ['A','B'].includes(b.choice);

  }else if(['close','cancel'].includes(action)){

   valid = id;
  }

  if(!valid)
   return fail(400,'게임 입력 정보를 확인해주세요.');

  return await rpc(
   'acorn_community_v1',
   action,
   b
  );

 }catch(e){

  console.error('ACORN_API_ERROR',e.message);

  return fail(
   502,
   '서버 처리 실패. 내역을 확인해주세요.'
  );
 }

};

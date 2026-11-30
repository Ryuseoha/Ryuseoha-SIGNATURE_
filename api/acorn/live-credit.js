const crypto = require('crypto');

const SITE = 'https://ryuseoha-signature.vercel.app';
const OWNER = 'smkim82372';
const ALLOWED_MANAGERS = new Set(['spar5800']);
const AGE = 8 * 60 * 60;

function equal(a,b){
  const hash = value => crypto
    .createHash('sha256')
    .update(String(value))
    .digest();

  return crypto.timingSafeEqual(hash(a),hash(b));
}

function sign(secret,payload){
  return crypto
    .createHmac('sha256',secret)
    .update('acorn-live-credit-v1:' + payload)
    .digest('base64url');
}

function verify(token,secret){
  try{
    if(!token || token.length > 2048) return false;

    const parts = token.split('.');
    if(parts.length !== 2) return false;

    const [payload,signature] = parts;

    if(!equal(signature,sign(secret,payload))){
      return false;
    }

    const d = JSON.parse(
      Buffer.from(payload,'base64url').toString('utf8')
    );

    return (
      d.scope === 'live-credit' &&
      d.owner === OWNER &&
      Number.isSafeInteger(d.exp) &&
      d.exp > Date.now()/1000
    );
  }catch{
    return false;
  }
}

module.exports = async (req,res) => {

  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');

  if(req.method !== 'POST'){
    res.setHeader('Allow','POST');
    return res.status(405).json({
      error:'POST only'
    });
  }

  if(req.headers.origin !== SITE){
    return res.status(403).json({
      error:'접근 거부'
    });
  }

  if(!/^application\/json(?:\s*;|$)/i.test(
    req.headers['content-type'] || ''
  )){
    return res.status(415).json({
      error:'JSON 요청 필요'
    });
  }

  const url = process.env.SUPABASE_URL;

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY;

  const secret = process.env.SOOP_CLIENT_SECRET;
  const password = process.env.ACORN_ADMIN_PASSWORD;

  if(
    !url || !key || !secret ||
    !password || password.length < 24
  ){
    return res.status(503).json({
      error:'서버 환경변수 확인 필요'
    });
  }

  try{

    const b = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body;

    if(!b || typeof b !== 'object' ||
       Array.isArray(b)){
      return res.status(400).json({
        error:'입력 오류'
      });
    }

    const supplied = String(
      req.headers.authorization || ''
    ).replace(/^Bearer /,'');

    if(b.action === 'authorize'){

      if(
        supplied.length > 1024 ||
        !equal(password,supplied)
      ){
        return res.status(401).json({
          error:'관리자 인증 실패'
        });
      }

      const payload = Buffer.from(
        JSON.stringify({
          scope:'live-credit',
          owner:OWNER,
          nonce:crypto.randomBytes(16)
            .toString('hex'),
          exp:Math.floor(Date.now()/1000)+AGE
        })
      ).toString('base64url');

      return res.json({
        success:true,
        token:payload+'.'+sign(secret,payload),
        expiresIn:AGE
      });
    }

    if(!verify(supplied,secret)){
      return res.status(401).json({
        error:'자동 적립 관리자 인증 필요'
      });
    }

    if(b.action !== 'credit'){
      return res.status(400).json({
        error:'지원하지 않는 요청'
      });
    }

    if(
      typeof b.event_id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(b.event_id) ||
      typeof b.user_id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(b.user_id) ||
      !['chat','balloon'].includes(b.type)
    ){
      return res.status(400).json({
        error:'이벤트 데이터 확인 필요'
      });
    }

    if(b.type === 'chat'){

      const s = b.userStatus;

      const allowedManager =
        ALLOWED_MANAGERS.has(b.user_id) &&
        s?.isManager === true;

      if(
        b.user_id === OWNER ||
        !s ||
        (s.isManager !== false && !allowedManager) ||
        s.isBJ !== false ||
        s.isGuest !== false
      ){
        return res.json({
          success:true,
          status:'excluded',
          reward:0
        });
      }

      if(b.count !== 1){
        return res.status(400).json({
          error:'채팅 횟수 오류'
        });
      }
    }

    if(b.type === 'balloon'){

      if(
        b.bjId !== OWNER ||
        b.fromVod !== false ||
        b.relaysBroad !== false
      ){
        return res.json({
          success:true,
          status:'excluded',
          reward:0
        });
      }

      if(
        !Number.isSafeInteger(b.count) ||
        b.count < 1 ||
        b.count > 1000000
      ){
        return res.status(400).json({
          error:'별풍선 개수 오류'
        });
      }
    }

    const response = await fetch(
      url.replace(/\/$/,'')+
      '/rest/v1/rpc/acorn_live_credit',
      {
        method:'POST',
        headers:{
          apikey:key,
          Authorization:'Bearer '+key,
          'Content-Type':'application/json'
        },
        body:JSON.stringify({
          p_event_id:b.event_id,
          p_user:b.user_id,
          p_type:b.type,
          p_count:b.count
        }),
        signal:AbortSignal.timeout(10000)
      }
    );

    if(!response.ok){

      console.error(
        'ACORN_LIVE_CREDIT_ERROR',
        response.status
      );

      return res.status(502).json({
        error:'자동 적립 DB 처리 실패'
      });
    }

    const result = await response.json();

    return res.json({
      success:true,
      status:result.status,
      reward:result.reward
    });

  }catch{

    return res.status(500).json({
      error:'자동 적립 서버 처리 실패'
    });

  }

};

const crypto = require('crypto');

const SITE = 'https://ryuseoha-signature.vercel.app';

const hash = value => crypto
  .createHash('sha256')
  .update(String(value))
  .digest();

function equal(a,b){
  return crypto.timingSafeEqual(
    hash(a),hash(b)
  );
}

function stateSign(secret,random){
  return crypto
    .createHmac('sha256',secret)
    .update('chat-test-state:' + random)
    .digest('hex')
    .slice(0,32);
}

function isChatTest(state,secret){

  if(
    typeof state !== 'string' ||
    !/^[a-f0-9]{64}$/.test(state)
  ) return false;

  const random = state.slice(0,32);

  return equal(
    state.slice(32),
    stateSign(secret,random)
  );
}

function encryptionKey(secret){
  return crypto
    .createHmac('sha256',secret)
    .update('chat-test-token-v1')
    .digest();
}

function seal(token,secret){

  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    encryptionKey(secret),
    iv
  );

  const data = Buffer.concat([
    cipher.update(JSON.stringify({
      token:token,
      exp:Date.now()+120000
    }),'utf8'),
    cipher.final()
  ]);

  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    data.toString('base64url')
  ].join('.');
}

function unseal(value,secret){

  const parts = value.split('.');

  if(parts.length !== 3){
    throw new Error('invalid');
  }

  const [iv,tag,data] = parts.map(
    p => Buffer.from(p,'base64url')
  );

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey(secret),
    iv
  );

  decipher.setAuthTag(tag);

  const decoded = JSON.parse(
    Buffer.concat([
      decipher.update(data),
      decipher.final()
    ]).toString('utf8')
  );

  if(
    decoded.exp <= Date.now() ||
    typeof decoded.token !== 'string'
  ){
    throw new Error('expired');
  }

  return decoded.token;
}

function finish(res,token,secret,clearState){

  const encrypted = seal(token,secret);

  if(encrypted.length > 3700){
    return res.status(500).json({
      error:'방송 연결 토큰 크기 확인 필요'
    });
  }

  res.setHeader('Set-Cookie',[
    ...clearState,
    `__Host-soop_collector=${encrypted}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=120`
  ]);

  return res.redirect(
    302,'/chat-test.html?connected=1'
  );
}

module.exports = async function handler(req,res){

  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');

  if(req.method !== 'POST'){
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

  const clientId = process.env.SOOP_CLIENT_ID;
  const secret = process.env.SOOP_CLIENT_SECRET;
  const password = process.env.ACORN_ADMIN_PASSWORD;

  if(!clientId || !secret || !password ||
     password.length < 24){

    return res.status(503).json({
      error:'서버 환경변수 확인 필요'
    });
  }

  try{

    const body = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body || {};

    if(body.action === 'start'){

      const supplied = String(
        req.headers.authorization || ''
      ).replace(/^Bearer /,'');

      if(!equal(password,supplied)){

        return res.status(401).json({
          error:'관리자 인증 실패'
        });

      }

      const random = crypto
        .randomBytes(16)
        .toString('hex');

      const state = random +
        stateSign(secret,random);

      res.setHeader(
        'Set-Cookie',
        `__Host-soop_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`
      );

      const url = new URL(
        'https://openapi.sooplive.com/auth/code'
      );

      url.searchParams.set(
        'client_id',clientId
      );

      url.searchParams.set(
        'scope','broad_access_chatinfo'
      );

      url.searchParams.set(
        'state',state
      );

      return res.json({
        success:true,
        url:url.toString()
      });
    }

    if(body.action === 'token'){

      const saved = (
        req.headers.cookie || ''
      ).match(
        /(?:^|;\s*)__Host-soop_collector=([^;]+)/
      )?.[1];

      res.setHeader(
        'Set-Cookie',
        '__Host-soop_collector=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'
      );

      if(!saved || saved.length > 3800){

        return res.status(401).json({
          error:'방송인 인증을 다시 진행해주세요.'
        });

      }

      let token;

      try{
        token = unseal(saved,secret);
      }catch{
        return res.status(401).json({
          error:'방송 연결 인증이 만료되었습니다.'
        });
      }

      return res.json({
        success:true,
        clientId:clientId,
        accessToken:token
      });
    }

    return res.status(400).json({
      error:'지원하지 않는 요청'
    });

  }catch{

    return res.status(500).json({
      error:'방송 연결 처리 실패'
    });

  }

};

module.exports.isChatTest = isChatTest;
module.exports.finish = finish;

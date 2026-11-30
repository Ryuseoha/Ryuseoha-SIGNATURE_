const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const SITE = 'https://ryuseoha-signature.vercel.app';
const AGE = 30 * 24 * 60 * 60;

const options = {
  N:65536,
  r:8,
  p:1,
  maxmem:128*1024*1024
};

const digest = s => crypto
  .createHash('sha256')
  .update(s)
  .digest('hex');

const validId = s =>
  typeof s === 'string' &&
  /^[A-Za-z0-9_-]{1,64}$/.test(s);

const validPassword = s =>
  typeof s === 'string' &&
  s.length >= 12 &&
  s.length <= 128 &&
  Buffer.byteLength(s,'utf8') <= 512 &&
  !/[\x00-\x1f\x7f]/.test(s);

const hashRE =
  /^scrypt-v1:([0-9a-f]{32}):([0-9a-f]{128})$/;

const sign = (secret,payload) => crypto
  .createHmac('sha256',secret)
  .update('acorn-session-v1:'+payload)
  .digest('base64url');

const sessionUser = (req,secret) => {

  try {

    const raw = (req.headers.cookie || '')
      .match(/(?:^|;\s*)__Host-acorn_session=([^;]+)/)?.[1];

    if(!raw || raw.length > 2048) return null;

    const parts = raw.split('.');

    if(parts.length !== 2) return null;

    const [p,s] = parts;

    const a = Buffer.from(s);
    const b = Buffer.from(sign(secret,p));

    if(
      a.length !== b.length ||
      !crypto.timingSafeEqual(a,b)
    ) return null;

    const data = JSON.parse(
      Buffer.from(p,'base64url').toString('utf8')
    );

    return validId(data.user_id) &&
      Number.isSafeInteger(data.exp) &&
      data.exp > Date.now()/1000
      ? data.user_id : null;

  } catch {
    return null;
  }
};

const setSession = (res,secret,user) => {

  const p = Buffer.from(JSON.stringify({
    user_id:user,
    exp:Math.floor(Date.now()/1000)+AGE
  })).toString('base64url');

  res.setHeader(
    'Set-Cookie',
    `__Host-acorn_session=${p}.${sign(secret,p)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${AGE}`
  );
};

const hashPassword = async password => {

  const salt = crypto.randomBytes(16);

  const key = await scrypt(
    password,salt,64,options
  );

  return `scrypt-v1:${salt.toString('hex')}:${key.toString('hex')}`;
};

const verify = async (password,stored) => {

  const m = typeof stored === 'string'
    ? stored.match(hashRE) : null;

  const salt = Buffer.from(
    m ? m[1] : '00'.repeat(16),'hex'
  );

  const expected = Buffer.from(
    m ? m[2] : '00'.repeat(64),'hex'
  );

  const key = await scrypt(
    password,salt,64,options
  );

  return crypto.timingSafeEqual(
    key,expected
  ) && !!m;
};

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

  if(!url || !key || !secret){
    return res.status(503).json({
      error:'서버 설정 확인 필요'
    });
  }

  let b;

  try{
    b = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body;
  }catch{
    return res.status(400).json({
      error:'입력 오류'
    });
  }

  if(!b || typeof b !== 'object' || Array.isArray(b)){
    return res.status(400).json({
      error:'입력 오류'
    });
  }

  const db = async (path,init={}) => {

    const r = await fetch(
      url.replace(/\/$/,'')+'/rest/v1/'+path,
      {
        ...init,
        headers:{
          apikey:key,
          Authorization:'Bearer '+key,
          'Content-Type':'application/json'
        },
        signal:AbortSignal.timeout(10000)
      }
    );

    if(!r.ok){
      throw new Error('DB '+r.status);
    }

    const raw = await r.text();

    return raw ? JSON.parse(raw) : null;
  };

  const rpc = (name,args) =>
    db('rpc/'+name,{
      method:'POST',
      body:JSON.stringify(args)
    });

  const getPassword = async user => {

    const q = new URLSearchParams({
      user_id:'eq.'+user,
      select:'password_hash',
      limit:'1'
    });

    const rows = await db(
      'acorn_passwords?'+q
    );

    return rows[0]?.password_hash || null;
  };

  try{

    const action = b.action;
    const session = sessionUser(req,secret);

    if(action === 'status'){

      if(!session){
        return res.status(401).json({
          error:'로그인이 필요합니다.'
        });
      }

      return res.json({
        success:true,
        configured:!!(await getPassword(session))
      });
    }

    if(!['setup','login','recover'].includes(action)){
      return res.status(400).json({
        error:'지원하지 않는 요청'
      });
    }

    if(action === 'setup' && !session){
      return res.status(401).json({
        error:'로그인이 필요합니다.'
      });
    }

    const user = action === 'setup'
      ? session
      : (typeof b.user_id === 'string'
        ? b.user_id.trim() : '');

    if(!validId(user) || !validPassword(b.password)){
      return res.status(400).json({
        error:'SOOP 아이디 및 12~128자의 놀이터 전용 비밀번호를 확인해주세요.'
      });
    }

    if(
      action === 'recover' &&
      (
        typeof b.token !== 'string' ||
        !/^[0-9a-f]{64}$/.test(b.token)
      )
    ){
      return res.status(400).json({
        error:'새 초대 링크를 확인해주세요.'
      });
    }

    const allowed = await rpc(
      'acorn_pw_gate',{
        p_bucket:digest(
          'password:'+user.toLowerCase()
        )
      }
    );

    if(allowed !== true){
      return res.status(429).json({
        error:'요청이 너무 많습니다. 잠시 후 다시 시도해주세요.'
      });
    }

    if(action === 'login'){

      const stored = await getPassword(user);

      if(!await verify(b.password,stored)){
        return res.status(401).json({
          error:'아이디 또는 비밀번호가 올바르지 않습니다.'
        });
      }

    }else if(action === 'setup'){

      const ok = await rpc(
        'acorn_pw_setup',{
          p_user:user,
          p_hash:await hashPassword(b.password)
        }
      );

      if(ok !== true){
        return res.status(409).json({
          error:'이미 비밀번호가 설정되어 있습니다. 재설정하려면 새 초대 링크를 요청해주세요.'
        });
      }

    }else{

      const ok = await rpc(
        'acorn_pw_recover',{
          p_user:user,
          p_token_hash:digest(b.token),
          p_hash:await hashPassword(b.password)
        }
      );

      if(ok !== true){
        return res.status(410).json({
          error:'아이디가 일치하는 새 초대 링크가 필요합니다. 사용 또는 만료된 링크는 사용할 수 없습니다.'
        });
      }
    }

    setSession(res,secret,user);

    return res.json({
      success:true
    });

  }catch(e){

    console.error(
      'ACORN_PASSWORD_ERROR',
      e instanceof Error &&
      /^DB \d+$/.test(e.message)
        ? e.message : 'request failed'
    );

    return res.status(500).json({
      error:'서버 처리 실패. 관리자에게 문의해주세요.'
    });
  }
};

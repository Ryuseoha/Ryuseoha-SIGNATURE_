const crypto = require('crypto');
const SITE = 'https://ryuseoha-signature.vercel.app';
const SESSION_AGE = 7 * 24 * 60 * 60;

const digest = s => crypto
  .createHash('sha256')
  .update(s)
  .digest('hex');

const safeEqual = (a,b) =>
  crypto.timingSafeEqual(
    Buffer.from(digest(a),'hex'),
    Buffer.from(digest(b),'hex')
  );

const validId = s =>
  typeof s === 'string' &&
  /^[A-Za-z0-9_-]{1,64}$/.test(s);

const cookie = (value,age) =>
  `__Host-acorn_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;

module.exports = async (req,res) => {

  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');

  if (req.method !== 'POST') {
    res.setHeader('Allow','POST');
    return res.status(405).json({
      error:'POST only'
    });
  }

  if (req.headers.origin !== SITE) {
    return res.status(403).json({
      error:'접근 거부'
    });
  }

  if (!/^application\/json(?:\s*;|$)/i.test(
    req.headers['content-type'] || ''
  )) {
    return res.status(415).json({
      error:'JSON 요청 필요'
    });
  }

  let b;

  try {
    b = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body;
  } catch {
    return res.status(400).json({
      error:'입력 오류'
    });
  }

  if (!b || typeof b !== 'object' || Array.isArray(b)) {
    return res.status(400).json({
      error:'입력 오류'
    });
  }

  if (b.action === 'logout') {
    res.setHeader('Set-Cookie',cookie('',0));
    return res.json({success:true});
  }

  const url = process.env.SUPABASE_URL;

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY;

  const secret = process.env.SOOP_CLIENT_SECRET;

  if (!url || !key || !secret) {
    return res.status(503).json({
      error:'서버 환경변수 확인 필요'
    });
  }

  const rpc = async (name,args) => {

    const r = await fetch(
      url.replace(/\/$/,'') + '/rest/v1/rpc/' + name,
      {
        method:'POST',
        headers:{
          apikey:key,
          Authorization:'Bearer ' + key,
          'Content-Type':'application/json'
        },
        body:JSON.stringify(args),
        signal:AbortSignal.timeout(10000)
      }
    );

    if (!r.ok) {
      throw new Error('DB RPC failed ' + r.status);
    }

    const raw = await r.text();
    return raw ? JSON.parse(raw) : null;
  };

  try {

    if (b.action === 'issue') {

      const password = process.env.ACORN_ADMIN_PASSWORD;

      const supplied = String(
        req.headers.authorization || ''
      ).replace(/^Bearer /,'');

      if (
        !password ||
        password.length < 24 ||
        supplied.length > 1024 ||
        !safeEqual(password,supplied)
      ) {
        return res.status(401).json({
          error:'관리자 인증 실패'
        });
      }

      const user = typeof b.user_id === 'string'
        ? b.user_id.trim() : '';

      const nickname = typeof b.nickname === 'string'
        ? b.nickname.trim() || 'SOOP 회원'
        : 'SOOP 회원';

      if (
        !validId(user) ||
        nickname.length > 100 ||
        /[\x00-\x1f\x7f]/.test(nickname)
      ) {
        return res.status(400).json({
          error:'SOOP 아이디 또는 닉네임 확인'
        });
      }

      const token = crypto
        .randomBytes(32)
        .toString('hex');

      await rpc('acorn_invite_issue',{
        p_hash:digest(token),
        p_user:user,
        p_nickname:nickname
      });

      return res.json({
        success:true,
        link:SITE + '/invite-login.html#token=' + token,
        expiresInHours:24
      });
    }

    if (b.action === 'redeem') {

      if (
        typeof b.token !== 'string' ||
        !/^[0-9a-f]{64}$/.test(b.token)
      ) {
        return res.status(400).json({
          error:'올바른 초대 링크가 아닙니다.'
        });
      }

      const user = await rpc(
        'acorn_invite_redeem',
        {p_hash:digest(b.token)}
      );

      if (!validId(user)) {
        return res.status(410).json({
          error:'이미 사용했거나 만료된 링크입니다. 관리자에게 다시 요청해주세요.'
        });
      }

      const payload = Buffer.from(
        JSON.stringify({
          user_id:user,
          exp:Math.floor(Date.now()/1000) + SESSION_AGE
        })
      ).toString('base64url');

      const signature = crypto
        .createHmac('sha256',secret)
        .update('acorn-session-v1:' + payload)
        .digest('base64url');

      res.setHeader(
        'Set-Cookie',
        cookie(payload + '.' + signature,SESSION_AGE)
      );

      return res.json({success:true});
    }

    return res.status(400).json({
      error:'지원하지 않는 요청'
    });

  } catch(e) {

    console.error(
      'ACORN_INVITE_ERROR',
      e instanceof Error &&
      /^DB RPC failed \d+$/.test(e.message)
        ? e.message : 'request failed'
    );

    return res.status(500).json({
      error:'서버 처리 실패. 관리자에게 문의해주세요.'
    });
  }
};

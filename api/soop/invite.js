
const crypto = require('crypto');
const SITE = 'https://ryuseoha-signature.vercel.app';
const POST_ID = 214068663;
const POST_URL = 'https://www.sooplive.com/station/smkim82372/post/' + POST_ID;
const COMMENTS_API = 'https://api-channel.sooplive.com/v1.1/channel/smkim82372/post/' + POST_ID + '/comment';
const SESSION_AGE = 7 * 24 * 60 * 60;
const CHALLENGE_AGE = 300;

const digest = s => crypto.createHash('sha256').update(s).digest('hex');

const safeEqual = (a,b) => crypto.timingSafeEqual(
  Buffer.from(digest(a),'hex'),
  Buffer.from(digest(b),'hex')
);

const validId = s =>
  typeof s === 'string' &&
  /^[A-Za-z0-9_-]{1,64}$/.test(s);

const cookie = (value,age) =>
  `__Host-acorn_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;

const challengeCookie = (value,age) =>
  `__Host-acorn_comment=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;

function sessionCookie(user,secret) {

  const payload = Buffer.from(JSON.stringify({
    user_id:user,
    exp:Math.floor(Date.now()/1000)+SESSION_AGE
  })).toString('base64url');

  const signature = crypto.createHmac('sha256',secret)
    .update('acorn-session-v1:'+payload)
    .digest('base64url');

  return cookie(payload+'.'+signature,SESSION_AGE);
}

function getChallenge(req) {
  return (req.headers.cookie || '').match(
    /(?:^|;\s*)__Host-acorn_comment=([0-9a-f]{64})(?:;|$)/
  )?.[1];
}

function parseKstDate(value) {

  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
  ) return NaN;

  return Date.parse(value.replace(' ','T') + '+09:00');
}

async function findVerifiedComment(challenge) {

  const from = Date.parse(challenge.created_at);
  const until = Date.parse(challenge.expires_at);

  if (
    !Number.isFinite(from) ||
    !Number.isFinite(until) ||
    !validId(challenge.user_id) ||
    !/^RYU-[0-9A-F]{12}$/.test(challenge.code)
  ) {
    throw new Error('challenge response invalid');
  }

  const signal = AbortSignal.timeout(10000);

  for (let page = 1; page <= 5; page++) {

    const target = new URL(COMMENTS_API);

    target.search = new URLSearchParams({
      page:String(page),
      orderBy:'reg_date',
      perPage:'30'
    }).toString();

    const response = await fetch(target,{
      headers:{
        Accept:'application/json',
        'Cache-Control':'no-cache'
      },
      redirect:'error',
      cache:'no-store',
      signal
    });

    if (!response.ok) {
      throw new Error('SOOP comments unavailable '+response.status);
    }

    const result = await response.json();

    if (!Array.isArray(result?.data)) {
      throw new Error('SOOP comments format changed');
    }

    for (const row of result.data) {

      const when = parseKstDate(row?.regDate);

      if (
        Number(row?.titleNo) === POST_ID &&
        typeof row?.pCommentNo === 'number' &&
        row?.userId === challenge.user_id &&
        typeof row?.comment === 'string' &&
        row.comment.trim() === challenge.code &&
        Number.isFinite(when) &&
        when >= from - 2000 &&
        when <= until &&
        when <= Date.now() + 5000
      ) {

        const nickname =
          typeof row.userNick === 'string'
            ? row.userNick.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,100)
            : 'SOOP 회원';

        return {
          user_id:row.userId,
          nickname:nickname || 'SOOP 회원'
        };
      }
    }

    if (
      !result.data.length ||
      page >= Number(result.meta?.lastPage || 1)
    ) break;

  }

  return null;
}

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
    res.setHeader('Set-Cookie',[
      cookie('',0),
      challengeCookie('',0)
    ]);

    return res.json({
      success:true
    });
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
      url.replace(/\/$/,'') +
      '/rest/v1/rpc/' + name,
      {
        method:'POST',
        headers:{
          apikey:key,
          Authorization:'Bearer '+key,
          'Content-Type':'application/json'
        },
        body:JSON.stringify(args),
        signal:AbortSignal.timeout(10000)
      }
    );

    if (!r.ok) {
      throw new Error('DB RPC failed '+r.status);
    }

    const raw = await r.text();

    return raw ? JSON.parse(raw) : null;
  };

  try {

    if (b.action === 'comment_issue') {

      const user = typeof b.user_id === 'string'
        ? b.user_id.trim()
        : '';

      if (!validId(user)) {
        return res.status(400).json({
          error:'SOOP 아이디를 정확히 입력해주세요.'
        });
      }

      const token = crypto.randomBytes(32)
        .toString('hex');

      const code = 'RYU-' + crypto.randomBytes(6)
        .toString('hex')
        .toUpperCase();

      const ip = String(
        req.headers['x-vercel-forwarded-for'] ||
        req.socket?.remoteAddress ||
        'unknown'
      ).split(',')[0].trim();

      const source = crypto.createHmac('sha256',secret)
        .update('acorn-comment-source:'+ip)
        .digest('hex');

      const issued = await rpc('acorn_comment_issue',{
        p_hash:digest(token),
        p_code:code,
        p_user:user,
        p_source:source
      });

      if (issued?.status === 'rate') {
        return res.status(429).json({
          error:'인증번호 요청이 너무 많아요. 5분 후 다시 시도해주세요.'
        });
      }

      if (issued?.status !== 'ok') {
        throw new Error('issue failed');
      }

      res.setHeader(
        'Set-Cookie',
        challengeCookie(token,CHALLENGE_AGE)
      );

      return res.json({
        success:true,
        code,
        postUrl:POST_URL,
        expiresIn:CHALLENGE_AGE
      });
    }

    if (b.action === 'comment_verify') {

      const token = getChallenge(req);

      if (!token) {
        return res.status(410).json({
          error:'인증번호를 먼저 발급받거나 다시 발급해주세요.'
        });
      }

      const hash = digest(token);

      const check = await rpc(
        'acorn_comment_begin_check',
        {p_hash:hash}
      );

      if (check?.status === 'wait') {
        return res.status(429).json({
          error:'5초 후 다시 확인해주세요.'
        });
      }

      if (check?.status !== 'ok') {

        res.setHeader(
          'Set-Cookie',
          challengeCookie('',0)
        );

        return res.status(410).json({
          error:'인증번호가 만료되었어요. 새로 발급해주세요.'
        });
      }

      let member;

      try {
        member = await findVerifiedComment(check);
      } catch(e) {

        console.warn(
          'SOOP_COMMENT_CHECK_FAILED',
          e?.name || 'Error'
        );

        return res.status(502).json({
          error:'SOOP 댓글 조회에 실패했어요. 잠시 후 다시 확인해주세요.'
        });
      }

      if (!member) {
        return res.status(404).json({
          error:'아직 인증 댓글이 확인되지 않았어요. 입력한 SOOP 아이디로 인증번호만 댓글에 작성한 뒤 다시 확인해주세요.'
        });
      }

      const result = await rpc(
        'acorn_comment_finish',
        {
          p_hash:hash,
          p_user:member.user_id,
          p_nickname:member.nickname
        }
      );

      if (result?.status !== 'ok') {

        res.setHeader(
          'Set-Cookie',
          challengeCookie('',0)
        );

        return res.status(410).json({
          error:'이미 사용했거나 만료된 인증번호입니다.'
        });
      }

      res.setHeader('Set-Cookie',[
        sessionCookie(member.user_id,secret),
        challengeCookie('',0)
      ]);

      return res.json({
        success:true
      });
    }

    // 기존 관리자 초대 로그인 유지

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
        ? b.user_id.trim()
        : '';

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

      const token = crypto.randomBytes(32)
        .toString('hex');

      await rpc('acorn_invite_issue',{
        p_hash:digest(token),
        p_user:user,
        p_nickname:nickname
      });

      return res.json({
        success:true,
        link:SITE+'/invite-login.html#token='+token,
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
        {
          p_hash:digest(b.token)
        }
      );

      if (!validId(user)) {
        return res.status(410).json({
          error:'이미 사용했거나 만료된 링크입니다. 관리자에게 다시 요청해주세요.'
        });
      }

      res.setHeader(
        'Set-Cookie',
        sessionCookie(user,secret)
      );

      return res.json({
        success:true
      });
    }

    return res.status(400).json({
      error:'지원하지 않는 요청'
    });

  } catch(e) {

    console.error(
      'ACORN_INVITE_ERROR',
      e instanceof Error &&
      /^DB RPC failed \d+$/.test(e.message)
        ? e.message
        : 'request failed'
    );

    return res.status(500).json({
      error:'서버 처리 실패. 잠시 후 다시 시도해주세요.'
    });
  }
};

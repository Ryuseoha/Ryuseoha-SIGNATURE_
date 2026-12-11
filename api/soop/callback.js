const crypto = require('crypto');
const safeReturnUrl = require('./_return-url');
const chatTest = require('./chat-test');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method !== 'GET') {
    return res.status(405).end();
  }

  const clientId = process.env.SOOP_CLIENT_ID;
  const secret = process.env.SOOP_CLIENT_SECRET;
  const dbUrl = process.env.SUPABASE_URL;
  const dbKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SECRET_KEY;

  if (!clientId || !secret) {
    return res.status(503).json({
      error: 'SOOP 환경변수 설정 필요'
    });
  }

  const { code, state } = req.query || {};
  const cookies = req.headers.cookie || '';

  const savedState = cookies.match(
    /(?:^|;\s*)__Host-soop_state=([a-f0-9]{64})(?:;|$)/
  )?.[1];

  if (
    typeof code !== 'string' ||
    !code || code.length > 4096 ||
    typeof state !== 'string' ||
    !savedState || state !== savedState
  ) {
    return res.status(400).json({
      error: '로그인 인증 실패. 다시 로그인해주세요.'
    });
  }

  const savedReturn = cookies.match(
    /(?:^|;\s*)__Host-soop_return=([^;]+)/
  )?.[1];

  let returnUrl = '/playground.html';

  try {
    returnUrl = safeReturnUrl(
      decodeURIComponent(savedReturn || '')
    );
  } catch {}

  const clearState = [
    '__Host-soop_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
    '__Host-soop_return=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'
  ];

  res.setHeader('Set-Cookie', clearState);

  let stage = 'TOKEN';

  try {
    const tokenResponse = await fetch(
      'https://openapi.sooplive.com/auth/token',
      {
        method: 'POST',
        headers: {
          'Content-Type':
            'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: secret,
          code
        })
      }
    );

    const token = await tokenResponse.json();

    if (
      !tokenResponse.ok ||
      typeof token.access_token !== 'string' ||
      !token.access_token
    ) {
      console.warn('SOOP_TOKEN_FAILED', {
        status: tokenResponse.status
      });

      return res.status(401).json({
        error: 'SOOP 토큰 발급 실패'
      });
    }

    stage = 'CHAT_TEST';

    if (chatTest.isChatTest(state, secret)) {
      return chatTest.finish(
        res,
        token.access_token,
        secret,
        clearState
      );
    }

    stage = 'MEMBER_CHECK';

    if (!dbUrl || !dbKey) {
      return res.status(503).json({
        error: 'Supabase 환경변수 설정 필요'
      });
    }

    const userResponse = await fetch(
      'https://openapi.sooplive.com/validate/live/status',
      {
        method: 'POST',
        headers: {
          'Content-Type':
            'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          access_token: token.access_token
        })
      }
    );

    const user = await userResponse.json();

    console.info('SOOP_LOGIN_CHECK', {
      status: userResponse.status,
      success: user?.result === 1 ||
        user?.result === '1',
      rootKeys: Object.keys(user || {}),
      dataKeys: Object.keys(user?.data || {}),
      dataIsArray: Array.isArray(user?.data)
    });

    const userId = user?.data?.user_id;

    if (
      !userResponse.ok ||
      (user?.result !== 1 && user?.result !== '1') ||
      typeof userId !== 'string' ||
      !userId.trim() ||
      userId.length > 128
    ) {
      return res.status(401).json({
        error: 'SOOP 회원 정보 확인 실패'
      });
    }

    stage = 'MEMBER_REGISTER';

    const dbResponse = await fetch(
      dbUrl.replace(/\/$/, '') +
      '/rest/v1/acorn_users?on_conflict=user_id',
      {
        method: 'POST',
        headers: {
          apikey: dbKey,
          Authorization: 'Bearer ' + dbKey,
          'Content-Type': 'application/json',
          Prefer:
            'resolution=ignore-duplicates,return=minimal'
        },
        body: JSON.stringify({
          user_id: userId,
          nickname: 'SOOP 회원',
          acorns: 0
        })
      }
    );

    if (!dbResponse.ok) {
      console.warn('ACORN_REGISTER_FAILED', {
        status: dbResponse.status
      });

      return res.status(500).json({
        error: '도토리 회원 등록 실패'
      });
    }

    stage = 'SESSION';

    const payload = Buffer.from(
      JSON.stringify({
        user_id: userId,
        exp: Math.floor(Date.now() / 1000) + 28800
      })
    ).toString('base64url');

    const signature = crypto
      .createHmac('sha256', secret)
      .update('acorn-session-v1:' + payload)
      .digest('base64url');

    res.setHeader('Set-Cookie', [
      ...clearState,
      `__Host-acorn_session=${payload}.${signature}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800`
    ]);

    const target = new URL(
      safeReturnUrl(returnUrl),
      'https://local.invalid'
    );

    target.searchParams.set('soop', 'success');

    return res.redirect(
      302,
      target.pathname + target.search + target.hash
    );

  } catch (error) {
    console.error('SOOP_CALLBACK_FAILED', {
      stage,
      type: error?.name || 'Error'
    });

    return res.status(500).json({
      error: 'SOOP 로그인 처리 실패',
      stage
    });
  }
};

const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');

if (req.method === 'GET') {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(`
      <!DOCTYPE html>
      <html lang="ko">
      <meta charset="UTF-8">
      <meta name="viewport"
        content="width=device-width, initial-scale=1">
      <title>류플단 채팅 인증 테스트</title>
      <h2>류플단 방송인 인증 테스트</h2>
      <form method="POST">
        <input type="password" name="password"
          placeholder="도토리 관리자 비밀번호"
          required>
        <button type="submit">
          SOOP 방송인 연결
        </button>
      </form>
      </html>
    `);
  }

  if (req.method !== 'POST') {
    return res.status(405).end();
  }

  if (req.headers.origin !==
      'https://ryuseoha-signature.vercel.app') {
    return res.status(403).end();
  }

  const password = process.env.ACORN_ADMIN_PASSWORD;
  const clientId = process.env.SOOP_CLIENT_ID;

  if (!password || password.length < 24 || !clientId) {
    return res.status(503).send('서버 설정 확인 필요');
  }

  const body = typeof req.body === 'string'
    ? Object.fromEntries(new URLSearchParams(req.body))
    : req.body || {};

  const hash = value => crypto
    .createHash('sha256')
    .update(String(value))
    .digest();

  if (!crypto.timingSafeEqual(
    hash(password), hash(body.password || '')
  )) {
    return res.status(401).send('관리자 인증 실패');
  }

  const state = crypto.randomBytes(32).toString('hex');
  const options = 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600';

  res.setHeader('Set-Cookie', [
    `__Host-soop_state=${state}; ${options}`,
    `__Host-soop_chat_test=${state}; ${options}`
  ]);

  const url = new URL(
    'https://openapi.sooplive.com/auth/code'
  );

  url.searchParams.set('client_id', clientId);
  url.searchParams.set('state', state);

  return res.redirect(303, url.toString());
};

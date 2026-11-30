const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    return res.status(405).end();
  }

  const secret = process.env.SOOP_CLIENT_SECRET;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SECRET_KEY;

  if (!secret || !url || !key) {
    return res.status(503).json({
      error: '서버 설정 필요'
    });
  }

  try {
    const cookie = (req.headers.cookie || '').match(
      /(?:^|;\s*)__Host-acorn_session=([^;]+)/
    )?.[1];

    if (!cookie) {
      return res.status(401).json({
        loggedIn: false
      });
    }

    const parts = cookie.split('.');

    if (parts.length !== 2) {
      return res.status(401).json({
        loggedIn: false
      });
    }

    const [payload, signature] = parts;

    const expected = crypto
      .createHmac('sha256', secret)
      .update('acorn-session-v1:' + payload)
      .digest('base64url');

    const a = Buffer.from(signature);
    const b = Buffer.from(expected);

    if (
      a.length !== b.length ||
      !crypto.timingSafeEqual(a, b)
    ) {
      return res.status(401).json({
        loggedIn: false
      });
    }

    const session = JSON.parse(
      Buffer.from(payload, 'base64url')
        .toString('utf8')
    );

    if (
      !Number.isSafeInteger(session.exp) ||
      session.exp <= Date.now() / 1000 ||
      typeof session.user_id !== 'string' ||
      !session.user_id
    ) {
      return res.status(401).json({
        loggedIn: false
      });
    }

    const query = new URLSearchParams({
      user_id: 'eq.' + session.user_id,
      select: 'user_id,nickname,acorns',
      limit: '1'
    });

    const response = await fetch(
      url.replace(/\/$/, '') +
      '/rest/v1/acorn_users?' + query,
      {
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key
        }
      }
    );

    if (!response.ok) {
      throw new Error('DB error');
    }

    const users = await response.json();

    if (!users.length) {
      return res.status(401).json({
        loggedIn: false
      });
    }

    return res.json({
      loggedIn: true,
      ...users[0]
    });

  } catch (e) {
    return res.status(500).json({
      error: '회원 정보 조회 실패'
    });
  }
};

const crypto = require('crypto');

function getSession(req, secret) {
  try {
    const cookie = (req.headers.cookie || '').match(
      /(?:^|;\s*)__Host-acorn_session=([^;]+)/
    )?.[1];

    if (!cookie) return null;

    const parts = cookie.split('.');
    if (parts.length !== 2) return null;

    const [payload, signature] = parts;

    const expected = crypto
      .createHmac('sha256', secret)
      .update('acorn-session-v1:' + payload)
      .digest('base64url');

    const a = Buffer.from(signature);
    const b = Buffer.from(expected);

    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const session = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    );

    if (
      !Number.isSafeInteger(session.exp) ||
      session.exp <= Date.now() / 1000 ||
      typeof session.user_id !== 'string' ||
      !session.user_id
    ) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'POST only' });
  }

  const url = process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY;
  const secret = process.env.SOOP_CLIENT_SECRET;

  if (!url || !key || !secret) {
    return res.status(503).json({ error: '서버 설정 필요' });
  }

  const session = getSession(req, secret);

  if (!session) {
    return res.status(401).json({ error: '로그인이 필요합니다.' });
  }

  try {
    const b =
      typeof req.body === 'string'
        ? JSON.parse(req.body)
        : (req.body || {});

    const mime = String(b.mime || '');
    const dataUrl = String(b.data_url || '');

    const allowed = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif'
    };

    if (!allowed[mime]) {
      return res.status(400).json({ error: '지원하지 않는 이미지 형식' });
    }

    const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);

    if (!m || m[1] !== mime) {
      return res.status(400).json({ error: '이미지 데이터 확인 필요' });
    }

    const buffer = Buffer.from(m[2], 'base64');

    if (!buffer.length || buffer.length > 4 * 1024 * 1024) {
      return res.status(400).json({ error: '이미지는 4MB 이하만 가능' });
    }

    const filePath =
      session.user_id +
      '/' +
      Date.now() +
      '-' +
      crypto.randomBytes(8).toString('hex') +
      '.' +
      allowed[mime];

    const objectPath = filePath
      .split('/')
      .map(encodeURIComponent)
      .join('/');

    const upload = await fetch(
      url.replace(/\/$/, '') +
      '/storage/v1/object/board-images/' +
      objectPath,
      {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': mime,
          'x-upsert': 'false'
        },
        body: buffer
      }
    );

    if (!upload.ok) {
      const t = await upload.text();
      throw new Error(t);
    }

    const publicUrl =
      url.replace(/\/$/, '') +
      '/storage/v1/object/public/board-images/' +
      objectPath;

    return res.json({
      success: true,
      url: publicUrl
    });
  } catch {
    return res.status(500).json({
      error: '이미지 업로드 실패'
    });
  }
};

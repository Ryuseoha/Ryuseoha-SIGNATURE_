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

function mapError(raw) {
  const text = String(raw || '');
  if (text.includes('BOARD_MEMBER')) return '회원 등록 후 이용해주세요.';
  if (text.includes('BOARD_INPUT')) return '입력 내용을 확인해주세요.';
  if (text.includes('BOARD_MISSING')) return '게시글을 찾을 수 없어요.';
  if (text.includes('BOARD_FORBIDDEN')) return '삭제 권한이 없어요.';
  return '게시판 처리 실패';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'GET/POST only' });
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

  const rpc = async (payload) => {
    const r = await fetch(
      url.replace(/\/$/, '') + '/rest/v1/rpc/acorn_board_v1',
      {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      }
    );

    const text = await r.text();

    if (!r.ok) {
      throw new Error(text);
    }

    return text ? JSON.parse(text) : {};
  };

  try {
    if (req.method === 'GET') {
      const result = await rpc({
        p_user: session.user_id,
        p_action: 'board_list',
        p_data: {}
      });

      return res.json(result);
    }

    const b =
      typeof req.body === 'string'
        ? JSON.parse(req.body)
        : (req.body || {});

    const actionMap = {
      create: 'board_create',
      comment: 'board_comment',
      delete_post: 'board_delete',
      delete_comment: 'board_comment_delete'
    };

    const action = actionMap[b.action];

    if (!action) {
      return res.status(400).json({ error: '지원하지 않는 작업' });
    }

    const payload = {
      id: b.id || crypto.randomUUID(),
      post_id: b.post_id || null,
      title: typeof b.title === 'string' ? b.title : '',
      content: typeof b.content === 'string' ? b.content : '',
      image_url: typeof b.image_url === 'string' ? b.image_url : '',
      soop_url: typeof b.soop_url === 'string' ? b.soop_url : ''
    };

    const result = await rpc({
      p_user: session.user_id,
      p_action: action,
      p_data: payload
    });

    return res.json(result);
  } catch (e) {
    return res.status(500).json({
      error: mapError(e.message)
    });
  }
};

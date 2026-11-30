const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const secret = process.env.SOOP_CLIENT_SECRET;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SECRET_KEY;

  if (!secret || !url || !key) {
    return res.status(503).json({
      error: '서버 설정 필요'
    });
  }

  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).end();
  }

  function getSession() {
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

      if (
        a.length !== b.length ||
        !crypto.timingSafeEqual(a, b)
      ) {
        return null;
      }

      const session = JSON.parse(
        Buffer.from(payload, 'base64url')
          .toString('utf8')
      );

      if (
        !Number.isSafeInteger(session.exp) ||
        session.exp <= Date.now() / 1000 ||
        typeof session.user_id !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(session.user_id)
      ) {
        return null;
      }

      return session;

    } catch {
      return null;
    }
  }

  async function db(path, opts = {}) {
    const response = await fetch(
      url.replace(/\/$/, '') +
      '/rest/v1/' + path,
      {
        ...opts,
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json'
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      const error = new Error('DB 요청 실패');

      error.dbMessage = data.message;
      throw error;
    }

    return data;
  }

  try {

    const session = getSession();

    if (!session) {
      return res.status(401).json({
        success: false,
        error: '로그인이 필요합니다.'
      });
    }

    const user = session.user_id;

    // 본인 구매 내역 조회

    if (req.method === 'GET') {

      const query = new URLSearchParams({
        user_id: 'eq.' + user,
        select: 'id,product_id,price,status,created_at',
        order: 'id.desc',
        limit: '100'
      });

      const orders = await db(
        'acorn_orders?' + query.toString()
      );

      return res.json({
        success: true,
        orders
      });
    }

    // 외부 사이트 구매 요청 차단

    if (
      req.headers.origin !==
      'https://ryuseoha-signature.vercel.app'
    ) {
      return res.status(403).json({
        success: false,
        error: '허용되지 않는 요청입니다.'
      });
    }

    if (
      !/^application\/json(?:\s*;|$)/i.test(
        String(req.headers['content-type'] || '')
      )
    ) {
      return res.status(415).json({
        success: false,
        error: '요청 형식 오류'
      });
    }

    let body;

    try {
      body = typeof req.body === 'string'
        ? JSON.parse(req.body)
        : req.body || {};
    } catch {
      return res.status(400).json({
        success: false,
        error: '요청 형식 오류'
      });
    }

    if (!body || body.action !== 'purchase') {
      return res.status(400).json({
        success: false,
        error: '지원하지 않는 작업입니다.'
      });
    }

    const product = body.product_id;
    const requestId = body.request_id;

    if (
      !Number.isSafeInteger(product) ||
      product < 1 ||
      typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
    ) {
      return res.status(400).json({
        success: false,
        error: '상품 구매 정보 오류'
      });
    }

    // 실제 도토리 상품 구매

    const order = await db(
      'rpc/acorn_shop_purchase',
      {
        method: 'POST',
        body: JSON.stringify({
          p_user: user,
          p_product: product,
          p_request: requestId
        })
      }
    );

    return res.json({
      success: true,
      order_id: order,
      message: '상품 구매가 완료되었습니다.'
    });

  } catch (error) {

    const message = String(error.dbMessage || '');

    if (message.includes('교환 불가능한 상품')) {
      return res.status(409).json({
        success: false,
        error: '품절되었거나 판매 종료된 상품입니다.'
      });
    }

    if (message.includes('도토리 잔액 부족')) {
      return res.status(409).json({
        success: false,
        error: '도토리가 부족하거나 회원 정보가 없습니다.'
      });
    }

    if (message.includes('구매 요청 정보 불일치')) {
      return res.status(409).json({
        success: false,
        error: '기존 구매 요청과 정보가 다릅니다.'
      });
    }

    return res.status(500).json({
      success: false,
      error: '구매 처리 결과를 확인할 수 없습니다. 같은 요청 번호로 다시 시도해주세요.'
    });

  }
};

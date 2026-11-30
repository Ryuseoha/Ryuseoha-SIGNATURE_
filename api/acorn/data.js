const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SECRET_KEY;

  if (!url || !key) {
    return res.status(503).json({
      error: 'DB 설정 필요'
    });
  }

  const db = async (path, opts = {}) => {
    const r = await fetch(
      url.replace(/\/$/, '') + '/rest/v1/' + path,
      {
        ...opts,
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          ...(opts.headers || {})
        }
      }
    );

    if (!r.ok) throw Error('DB 요청 실패');

    return r.status === 204 ? null : r.json();
  };

  try {

    if (req.method === 'GET') {

      const [top, rank, products] =
        await Promise.all([

          db(
            'acorn_users?select=nickname,acorns&order=acorns.desc,user_id.asc&limit=50'
          ),

          db(
            'acorn_rankings?select=period,category,rank,nickname,score&order=period.asc,category.asc,rank.asc'
          ),

          db(
            'acorn_products?select=id,name,description,price,stock&active=eq.true&order=id'
          )

        ]);

      const rankings = rank.map(r => ({
        nickname: r.nickname,
        period: r.period,
        category: r.category,
        rank: r.rank,
        score: r.score,

        starballoons:
          r.category === 'support' ? r.score : null,

        chat_count:
          r.category === 'chat' ? r.score : null,

        starballoon_rank:
          r.category === 'support' ? r.rank : null,

        chat_rank:
          r.category === 'chat' ? r.rank : null
      }));

      return res.json({
        top,
        rank: rankings,
        products
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).end();
    }

    const secret = process.env.ACORN_ADMIN_PASSWORD;

    const supplied = String(
      req.headers.authorization || ''
    ).replace(/^Bearer /, '');

    if (
      !secret ||
      secret.length < 24 ||
      !crypto.timingSafeEqual(
        crypto.createHash('sha256').update(secret).digest(),
        crypto.createHash('sha256').update(supplied).digest()
      )
    ) {
      return res.status(401).json({
        error: '관리자 인증 실패'
      });
    }

    const b = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body || {};

    if (b.action === 'users') {
      return res.json(await db(
        'acorn_users?select=user_id,nickname,acorns&order=acorns.desc&limit=100'
      ));
    }

    if (b.action === 'adjust') {

      if (
        typeof b.user_id !== 'string' ||
        !Number.isSafeInteger(b.amount) ||
        !b.amount ||
        Math.abs(b.amount) > 100000000 ||
        typeof b.reason !== 'string' ||
        !b.reason.trim()
      ) {
        return res.status(400).json({
          error: '입력 확인'
        });
      }

      return res.json(await db(
        'rpc/acorn_admin_adjust',
        {
          method: 'POST',
          body: JSON.stringify({
            p_user: b.user_id,
            p_amount: b.amount,
            p_reason: b.reason.slice(0, 200)
          })
        }
      ));
    }

    if (b.action === 'product') {

      if (
        typeof b.name !== 'string' ||
        !b.name.trim() ||
        !Number.isSafeInteger(b.price) ||
        b.price < 1 ||
        !Number.isSafeInteger(b.stock) ||
        b.stock < 0
      ) {
        return res.status(400).json({
          error: '상품 입력 확인'
        });
      }

      return res.json(await db(
        'acorn_products',
        {
          method: 'POST',
          headers: {
            Prefer: 'return=representation'
          },
          body: JSON.stringify({
            name: b.name.slice(0, 100),
            description: String(
              b.description || ''
            ).slice(0, 500),
            price: b.price,
            stock: b.stock,
            active: true
          })
        }
      ));
    }

    return res.status(400).json({
      error: '지원하지 않는 작업'
    });

  } catch (e) {

    return res.status(500).json({
      error: '데이터베이스 요청 실패. 설정 및 SQL 확인 필요'
    });

  }
};

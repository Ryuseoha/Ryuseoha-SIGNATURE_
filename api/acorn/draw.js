const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const secret = process.env.SOOP_CLIENT_SECRET;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SECRET_KEY;

  const codes = [
    'photo_simple',
    'photo_normal',
    'nyam_3',
    'nyam_5',
    'nyam_10'
  ];

  if (!secret || !url || !key) {
    return res.status(503).json({
      success: false,
      error: '서버 설정 필요'
    });
  }

  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).end();
  }

  function session() {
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
      ) return null;

      const s = JSON.parse(
        Buffer.from(payload, 'base64url')
          .toString('utf8')
      );

      if (
        !Number.isSafeInteger(s.exp) ||
        s.exp <= Date.now() / 1000 ||
        typeof s.user_id !== 'string' ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(s.user_id)
      ) return null;

      return s;

    } catch {
      return null;
    }
  }

  async function db(path, body) {
    const r = await fetch(
      url.replace(/\/$/, '') + '/rest/v1/' + path,
      {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json'
        },
        ...(body === undefined ? {} : {
          body: JSON.stringify(body)
        })
      }
    );

    const d = await r.json();

    if (!r.ok) {
      const e = Error('DB_ERROR');
      e.dbMessage = d.message;
      throw e;
    }

    return d;
  }

  try {
    if (req.method === 'POST') {

      let adminBody;

      try {
        adminBody = typeof req.body === 'string'
          ? JSON.parse(req.body)
          : req.body || {};
      } catch {
        return res.status(400).json({
          success: false,
          error: '요청 형식 오류'
        });
      }

      if (adminBody?.action === 'admin_draw') {

        const adminSecret =
          process.env.ACORN_ADMIN_PASSWORD;

        const supplied = String(
          req.headers.authorization || ''
        ).replace(/^Bearer /, '');

        if (
          !adminSecret ||
          adminSecret.length < 24 ||
          !crypto.timingSafeEqual(
            crypto.createHash('sha256')
              .update(adminSecret).digest(),
            crypto.createHash('sha256')
              .update(supplied).digest()
          )
        ) {
          return res.status(401).json({
            success: false,
            error: '관리자 인증 실패'
          });
        }

        if (
          req.headers.origin !==
          'https://ryuseoha-signature.vercel.app'
        ) {
          return res.status(403).json({
            success: false,
            error: '허용되지 않는 요청'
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

        const requestedOp = adminBody.operation;

        const op = ['photo_toggle', 'nyam_toggle']
          .includes(requestedOp)
          ? 'toggle' : requestedOp;

        const category =
          requestedOp === 'photo_toggle' ? 'photo'
          : requestedOp === 'nyam_toggle' ? 'nyam'
          : adminBody.category;

        if (
          !['list', 'toggle', 'complete'].includes(op)
        ) {
          return res.status(400).json({
            success: false,
            error: '지원하지 않는 작업'
          });
        }

        if (
          op === 'toggle' &&
          (
            typeof adminBody.enabled !== 'boolean' ||
            !['photo', 'nyam'].includes(category)
          )
        ) {
          return res.status(400).json({
            success: false,
            error: '설정 정보 오류'
          });
        }

        if (
          op === 'complete' &&
          (
            typeof adminBody.id !== 'string' ||
            !/^[1-9][0-9]{0,18}$/.test(adminBody.id) ||
            BigInt(adminBody.id) > 9223372036854775807n
          )
        ) {
          return res.status(400).json({
            success: false,
            error: '당첨 번호 오류'
          });
        }

        const result = await db(
          'rpc/acorn_admin_paid_draw',
          {
            p_action: op,
            p_id: op === 'complete'
              ? adminBody.id : null,
            p_category: op === 'toggle'
              ? category : null,
            p_enabled: op === 'toggle'
              ? adminBody.enabled : null
          }
        );

        return res.json(result);
      }
    }

    const s = session();

    if (!s) {
      return res.status(401).json({
        success: false,
        error: '로그인이 필요합니다.'
      });
    }

    const user = encodeURIComponent(s.user_id);

    const members = await db(
      'acorn_users?select=user_id,acorns&user_id=eq.'
      + user + '&limit=1'
    );

    if (!members.length) {
      return res.status(401).json({
        success: false,
        error: '회원 정보가 없습니다.'
      });
    }

    // 도토리 뽑기 목록 및 개인 내역 조회

    if (req.method === 'GET') {

      const [config, history] = await Promise.all([

        db(
          'acorn_draw_config?select=code,category,name,cost,win_rate,enabled&order=cost.asc'
        ),

        db(
          'acorn_paid_draws?select=id,request_id,draw_code,prize_name,cost,win_rate,won,status,created_at&user_id=eq.'
          + user + '&order=id.desc&limit=50'
        )

      ]);

      const draws = config.filter(
        d => codes.includes(d.code)
      );

      return res.json({
        success: true,
        mode: 'paid',
        balance: members[0].acorns,
        draws,
        history
      });
    }

    // 외부 사이트 요청 차단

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

    if (
      !body ||
      !['paid_draw','paid_draw_batch'].includes(body.action) ||
      !codes.includes(body.code) ||
      typeof body.request_id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.request_id)
    ) {
      return res.status(400).json({
        success: false,
        error: '뽑기 정보를 확인해주세요.'
      });
    }

    // 일괄 뽑기는 서버에서 검증하고 하나의 DB 트랜잭션으로 처리합니다.
    if (body.action === 'paid_draw_batch') {
      if (![5,10].includes(body.count) ||
          !Number.isSafeInteger(body.expected_cost) ||
          body.expected_cost < 1 || body.expected_cost > 900719925474099 ||
          !Number.isInteger(body.expected_rate) ||
          body.expected_rate < 0 || body.expected_rate > 100) {
        return res.status(400).json({
          success:false,error:'뽑기 정보를 확인해주세요.'
        });
      }
      const result = await db('rpc/acorn_paid_draw_batch_v1', {
        p_user:s.user_id,
        p_code:body.code,
        p_request:body.request_id,
        p_count:body.count,
        p_expected_cost:body.expected_cost,
        p_expected_rate:body.expected_rate
      });
      return res.json(result);
    }

    // 도토리 차감 및 당첨 판정

    const result = await db(
      'rpc/acorn_paid_draw',
      {
        p_user: s.user_id,
        p_code: body.code,
        p_request: body.request_id
      }
    );

    return res.json(result);

  } catch (e) {

    const errors = {
      DRAW_DISABLED: '현재 뽑기 운영 시간이 아닙니다.',
      PHOTO_DISABLED: '방셀 뽑기가 비활성화 상태입니다.',
      NYAM_DISABLED: '냠냠 뽑기가 비활성화 상태입니다.',
      DRAW_USER_NOT_FOUND: '회원 정보가 없습니다.',
      DRAW_INVALID: '잘못된 응모 요청입니다.',
      DRAW_CONFIG_ERROR: '뽑기 설정을 확인해주세요.',
      DRAW_INSUFFICIENT: '도토리 잔액이 부족합니다.',
      DRAW_BATCH_QUOTE_CHANGED: '뽑기 설정이 변경되었습니다. 새로 확인해주세요.',
      DRAW_REQUEST_MISMATCH: '이미 사용된 요청 번호입니다.',
      DRAW_INPUT_INVALID: '관리자 설정 정보를 확인해주세요.',
      DRAW_NOT_FOUND: '뽑기 내역이 없습니다.',
      DRAW_NOT_WINNER: '당첨 내역만 지급 완료할 수 있습니다.',
      DRAW_INVALID_STATUS: '지급 상태를 확인해주세요.'
    };

    if (Object.hasOwn(errors, e.dbMessage)) {
      return res.status(409).json({
        success: false,
        code: e.dbMessage,
        error: errors[e.dbMessage]
      });
    }

    return res.status(500).json({
      success: false,
      error: '뽑기 처리 결과를 확인할 수 없습니다. 내역을 확인한 후 다시 시도해주세요.'
    });

  }
};

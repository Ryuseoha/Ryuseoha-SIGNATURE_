const crypto = require('crypto');

// Public live-status lookup. No credentials, no raw stream URLs.
const LIVE_STATION='smkim82372';
const LIVE_URL='https://chapi.sooplive.com/api/'+LIVE_STATION+'/station';
let liveCache=null, livePending=null;
function parseLiveResponse(d,ok){
  // SOOP's explicit channel restriction response lacks station/broad fields.
  // Do not disclose the reason or imply that an unavailable channel is offline.
  if(d && String(d.code)==='9100')return {status:'unavailable'};
  if(!ok || !d || d.station?.user_id!==LIVE_STATION || !Object.hasOwn(d,'broad'))
    throw Error('SOOP status unavailable');
  if(d.broad===null)return {status:'offline'};
  const b=d.broad;
  if(!b || typeof b!=='object'||Array.isArray(b)||!Object.keys(b).length)
    throw Error('SOOP broadcast response changed');
  if(b.user_id && b.user_id!==LIVE_STATION)throw Error('SOOP station mismatch');
  const number=String(b.broad_no??b.broadNo??'');
  const title=b.broad_title??b.broadTitle;
  const restricted=b.is_password===true || b.is_password===1 || b.is_password==='1' ||
    b.subscription_only===true || Number(b.subscription_only)>0 || Number(b.broad_grade)>0;
  return {status:'live',broad_no:/^[1-9][0-9]{0,19}$/.test(number)?number:'',
    title:typeof title==='string'?title.slice(0,200):'',restricted};
}
async function lookupLive(){
  if(liveCache && Date.now()-liveCache.at<12000)return liveCache.result;
  if(livePending)return livePending;
  livePending=(async()=>{
    const r=await fetch(LIVE_URL,{
      headers:{Accept:'application/json'},
      redirect:'error',
      cache:'no-store',
      signal:AbortSignal.timeout(7500)
    });
    const d=await r.json();
    const result=parseLiveResponse(d,r.ok);
    liveCache={at:Date.now(),result};
    return result;
  })();
  try{return await livePending}
  finally{livePending=null}
}


module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  // Keep the new read-only mode separate from existing ranking/admin operations.
  if(req.method==='GET' && (req.query?.mode==='live' ||
      (!req.query && new URL(req.url||'/', 'https://ryuseoha-signature.vercel.app').searchParams.get('mode')==='live'))){
    try{
      const result=await lookupLive();
      res.setHeader('Cache-Control','public, max-age=0, s-maxage=12');
      return res.status(200).json(result);
    }catch{
      return res.status(503).json({status:'unknown'});
    }
  }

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

    if (!r.ok) {
      let detail;
      try {
        detail = await r.json();
      } catch {}

      const error = new Error('DB 요청 실패');
      error.dbMessage = detail?.message;
      // Log only the table/RPC name, HTTP status and sanitized database code.
      // Do not log query strings, bodies, cookies, subscription keys or tokens.
      if (mode === 'notifications' || mode === 'push-dispatch') {
        const code = typeof detail?.code === 'string' && /^[A-Z0-9_]{1,20}$/.test(detail.code)
          ? detail.code : 'unknown';
        console.error('[notification-db]', path.split('?')[0], r.status, code);
      }
      throw error;
    }

    // PostgREST may return 201 Created with an empty body for a successful
    // INSERT/UPSERT with Prefer: return=minimal (not only 204 No Content).
    if (r.status === 204 || r.status === 205) return null;
    const responseText = await r.text();
    return responseText.trim() ? JSON.parse(responseText) : null;
  };

  // Authenticated fan-community presence; does not use the admin password.
  const mode = req.query?.mode ??
    new URL(req.url || '/', 'https://ryuseoha-signature.vercel.app').searchParams.get('mode');
  if (mode === 'notifications' || mode === 'push-dispatch') {
    return await require('./_notifications.js').handle(req, res, db, mode);
  }
  if (mode === 'presence') {
    const fail = (n, error) => res.status(n).json({ success: false, error });
    if (req.method !== 'POST') return fail(405, '지원하지 않는 요청');
    if (req.headers.origin !== 'https://ryuseoha-signature.vercel.app')
      return fail(403, '접근 거부');
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
      return fail(415, 'JSON 요청 필요');
    const secret = process.env.SOOP_CLIENT_SECRET;
    if (!secret) return fail(503, '서버 설정 필요');
    let user;
    try {
      const cookie = (req.headers.cookie || '')
        .match(/(?:^|;\s*)__Host-acorn_session=([^;]+)/)?.[1];
      const parts = cookie?.split('.') || [];
      if (parts.length !== 2) throw Error();
      const [payload, signature] = parts;
      const expected = crypto.createHmac('sha256', secret)
        .update('acorn-session-v1:' + payload).digest('base64url');
      const a = Buffer.from(signature), b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw Error();
      const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (typeof session.user_id !== 'string' ||
          !/^[A-Za-z0-9_-]{1,64}$/.test(session.user_id) ||
          !Number.isSafeInteger(session.exp) || session.exp <= Date.now()/1000)
        throw Error();
      user = session.user_id;
    } catch {
      return fail(401, '로그인이 필요합니다.');
    }
    try {
      const result = await db('rpc/acorn_touch_presence_v1', {
        method: 'POST',
        body: JSON.stringify({ p_user: user })
      });
      if (!result?.success) return fail(401, '회원 정보 확인 필요');
      return res.status(200).json(result);
    } catch {
      return fail(503, '접속 정보 조회 실패');
    }
  }

  const validId = x =>
    typeof x === 'string' &&
    /^[1-9][0-9]{0,18}$/.test(x) &&
    BigInt(x) <= 9223372036854775807n;

  try {

    if (req.method === 'GET') {
      const [top, rank, products] =
        await Promise.all([
          db('acorn_users?select=nickname,acorns&order=acorns.desc,user_id.asc&limit=50'),
          db('acorn_rankings?select=period,category,rank,nickname,score&order=period.asc,category.asc,rank.asc'),
          db('acorn_products?select=id,name,description,price,stock&active=eq.true&order=id')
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

    let b;

    try {
      b = typeof req.body === 'string'
        ? JSON.parse(req.body)
        : req.body || {};
    } catch {
      return res.status(400).json({
        error: '요청 형식 오류'
      });
    }

    if (!b || typeof b !== 'object') {
      return res.status(400).json({
        error: '요청 형식 오류'
      });
    }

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

    if (
      b.action === 'orders' ||
      b.action === 'order_action'
    ) {

      if (
        req.headers.origin !==
        'https://ryuseoha-signature.vercel.app'
      ) {
        return res.status(403).json({
          error: '허용되지 않는 요청'
        });
      }

      if (
        !/^application\/json(?:\s*;|$)/i.test(
          String(req.headers['content-type'] || '')
        )
      ) {
        return res.status(415).json({
          error: '요청 형식 오류'
        });
      }

      if (b.action === 'orders') {

        if (
          !['all', 'pending', 'completed', 'cancelled']
            .includes(b.status) ||
          (b.before != null && !validId(b.before))
        ) {
          return res.status(400).json({
            error: '조회 조건 오류'
          });
        }

        const rows = await db(
          'rpc/acorn_admin_orders',
          {
            method: 'POST',
            body: JSON.stringify({
              p_status: b.status,
              p_before: b.before ?? null
            })
          }
        );

        return res.json({
          success: true,
          orders: rows.slice(0, 50),
          next: rows.length > 50
            ? rows[49].id
            : null
        });
      }

      if (
        !validId(b.order_id) ||
        !['complete', 'cancel'].includes(b.operation)
      ) {
        return res.status(400).json({
          error: '주문 정보 오류'
        });
      }

      const result = await db(
        'rpc/acorn_admin_order_action',
        {
          method: 'POST',
          body: JSON.stringify({
            p_order: b.order_id,
            p_action: b.operation
          })
        }
      );

      return res.json({
        success: true,
        ...result
      });
    }

    return res.status(400).json({
      error: '지원하지 않는 작업'
    });

  } catch (e) {

    const messages = {
      ORDER_NOT_FOUND:
        '주문이 없습니다.',
      ORDER_NOT_PENDING:
        '이미 처리된 주문입니다. 목록을 다시 조회해주세요.',
      ORDER_INVALID_PRICE:
        '주문 가격을 확인해주세요.',
      ORDER_PRODUCT_MISSING:
        '상품 정보가 없어 환불할 수 없습니다.',
      ORDER_USER_MISSING:
        '회원 정보가 없어 환불할 수 없습니다.',
      ORDER_INPUT_INVALID:
        '주문 정보 오류'
    };
const originalAcornHandler = module.exports;

module.exports = async (req,res) => {

  let b;

  try {
    b = typeof req.body === 'string'
      ? JSON.parse(req.body)
      : req.body;
  } catch {}

  if (
    req.method !== 'POST' ||
    b?.action !== 'member_lookup'
  ) {
    return originalAcornHandler(req,res);
  }

  res.setHeader('Cache-Control','no-store');

  const password = process.env.ACORN_ADMIN_PASSWORD;
  const supplied = String(
    req.headers.authorization || ''
  ).replace(/^Bearer /,'');

  const hash = v => require('crypto')
    .createHash('sha256')
    .update(String(v))
    .digest();

  if (
    !password ||
    password.length < 24 ||
    !require('crypto').timingSafeEqual(
      hash(password),hash(supplied)
    )
  ) {
    return res.status(401).json({
      error:'관리자 인증 실패'
    });
  }

  if (
    req.headers.origin !==
    'https://ryuseoha-signature.vercel.app'
  ) {
    return res.status(403).json({
      error:'접근 거부'
    });
  }

  const id = String(b.user_id || '').trim();

  if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)){
    return res.status(400).json({
      error:'회원 ID 확인 필요'
    });
  }

  const url = process.env.SUPABASE_URL;

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY;

  if(!url || !key){
    return res.status(503).json({
      error:'DB 설정 필요'
    });
  }

  try {

    const r = await fetch(
      url.replace(/\/$/,'') +
      '/rest/v1/acorn_users' +
      '?select=user_id,nickname,acorns' +
      '&user_id=eq.' + encodeURIComponent(id) +
      '&limit=1',
      {
        headers:{
          apikey:key,
          Authorization:'Bearer '+key
        }
      }
    );

    if(!r.ok) throw Error('DB 오류');

    const users = await r.json();

    return res.json({
      success:true,
      users
    });

  } catch {

    return res.status(500).json({
      error:'회원 조회 실패'
    });

  }

};
    if (Object.hasOwn(messages, e.dbMessage)) {
      return res.status(409).json({
        error: messages[e.dbMessage]
      });
    }

    return res.status(500).json({
      error: '데이터베이스 요청 실패. 처리 결과를 목록에서 확인한 후 다시 시도해주세요.'
    });
  }
};
;(() => {
  const previousHandler = module.exports;
  const crypto = require('crypto');

  module.exports = async (req, res) => {
    let body;

    try {
      body = typeof req.body === 'string'
        ? JSON.parse(req.body)
        : req.body;
    } catch {}

    if (
      req.method !== 'POST' ||
      body?.action !== 'member_lookup'
    ) {
      return previousHandler(req, res);
    }

    res.setHeader('Cache-Control', 'no-store');

    const pw = process.env.ACORN_ADMIN_PASSWORD;
    const supplied = String(
      req.headers.authorization || ''
    ).replace(/^Bearer /, '');

    const hash = v => crypto
      .createHash('sha256')
      .update(String(v))
      .digest();

    if (
      !pw || pw.length < 24 ||
      !crypto.timingSafeEqual(
        hash(pw), hash(supplied)
      )
    ) {
      return res.status(401).json({
        error: '관리자 인증 실패'
      });
    }

    if (
      req.headers.origin !==
      'https://ryuseoha-signature.vercel.app'
    ) {
      return res.status(403).json({
        error: '접근 거부'
      });
    }

    if (
      !/^application\/json(?:\s*;|$)/i.test(
        req.headers['content-type'] || ''
      )
    ) {
      return res.status(415).json({
        error: 'JSON 요청 필요'
      });
    }

    const id = String(body.user_id || '').trim();

    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      return res.status(400).json({
        error: '회원 ID 확인'
      });
    }

    const url = process.env.SUPABASE_URL;
    const key =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY;

    if (!url || !key) {
      return res.status(503).json({
        error: 'DB 설정 필요'
      });
    }

    try {
      const r = await fetch(
        url.replace(/\/$/, '') +
        '/rest/v1/acorn_users' +
        '?select=user_id,nickname,acorns' +
        '&user_id=eq.' + encodeURIComponent(id) +
        '&limit=1',
        {
          headers: {
            apikey: key,
            Authorization: 'Bearer ' + key
          }
        }
      );

      if (!r.ok) throw Error('DB 오류');

      return res.json({
        success: true,
        users: await r.json()
      });

    } catch {
      return res.status(500).json({
        error: '회원 검색 실패'
      });
    }
  };
})();

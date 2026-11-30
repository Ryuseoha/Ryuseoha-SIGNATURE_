const crypto = require('crypto');
const safeReturnUrl = require('./_return-url');

module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    return res.status(405).end();
  }

  const clientId = process.env.SOOP_CLIENT_ID;

  if (!clientId || !process.env.SOOP_CLIENT_SECRET) {
    return res.status(503).json({
      error: 'SOOP 인증키 설정 필요'
    });
  }

  const state = crypto.randomBytes(32).toString('hex');
  const returnUrl = safeReturnUrl(req.query?.returnUrl);

  res.setHeader('Set-Cookie', [
    `__Host-soop_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    `__Host-soop_return=${encodeURIComponent(returnUrl)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`
  ]);

  const url = new URL(
    'https://openapi.sooplive.com/auth/code'
  );

  url.searchParams.set('client_id', clientId);
  url.searchParams.set('scope', 'validate_live_status');
  url.searchParams.set('state', state);

  return res.redirect(302, url.toString());
};

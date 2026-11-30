module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  // POST만 허용: 링크/이미지로 강제 로그아웃시키는 것 방지
  if (req.method !== 'POST') {
    return res.status(405).end();
  }

  res.setHeader(
    'Set-Cookie',
    '__Host-acorn_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'
  );

  return res.json({ loggedIn: false });
};

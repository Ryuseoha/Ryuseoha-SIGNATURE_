// 로그인 후 돌아갈 주소 검증: 같은 사이트 내부 경로만 허용 (오픈 리다이렉트 방지)
module.exports = function safeReturnUrl(value, fallback = '/playground.html') {
  if (typeof value !== 'string') return fallback;
  if (value.length > 512) return fallback;
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  if (/[\\\s\x00-\x1f]/.test(value)) return fallback;
  if (value.startsWith('/api/') || value.startsWith('/auth')) return fallback;
  return value;
};

module.exports = function safeReturnUrl(
  value,
  fallback = '/playground.html'
) {
  if (typeof value !== 'string') return fallback;
  if (value.length > 512) return fallback;
  if (!value.startsWith('/')) return fallback;
  if (value.startsWith('//')) return fallback;
  if (/[\\\s\x00-\x1f]/.test(value)) return fallback;

  try {
    const base = 'https://local.invalid';
    const target = new URL(value, base);

    if (target.origin !== base) return fallback;

    const path = decodeURIComponent(target.pathname);

    if (
      path.startsWith('//') ||
      /[\\\s\x00-\x1f]/.test(path) ||
      /^\/(?:api|auth)(?:\/|$)/i.test(path)
    ) {
      return fallback;
    }

    return target.pathname +
      target.search +
      target.hash;

  } catch {
    return fallback;
  }
};

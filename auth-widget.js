// 모든 페이지 우측 상단에 로그인 / 회원 버튼을 띄우는 공용 스크립트
// 사용: <script src="/auth-widget.js" defer></script>
(function () {
  if (window.__authWidget) return;
  window.__authWidget = true;

  const style = document.createElement('style');
  style.textContent =
    '#authWidget{position:fixed;top:12px;right:12px;z-index:9999;display:inline-flex;align-items:center;gap:6px;' +
    'padding:8px 14px;border-radius:999px;background:#e8cd96;color:#302419;font:700 14px system-ui,sans-serif;' +
    'text-decoration:none;box-shadow:0 2px 10px #0006;max-width:60vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#authWidget:hover{background:#f2dcae}';
  document.head.appendChild(style);

  const here = location.pathname + location.search;
  const a = document.createElement('a');
  a.id = 'authWidget';
  a.href = '/auth.html?returnUrl=' + encodeURIComponent(here);
  a.textContent = '로그인';
  document.body.appendChild(a);

  // 로그인 직후 붙는 ?soop=success 정리
  const params = new URLSearchParams(location.search);
  if (params.has('soop')) {
    params.delete('soop');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  fetch('/api/soop/me', { cache: 'no-store', credentials: 'same-origin' })
    .then(r => r.ok ? r.json() : null)
    .then(me => {
      if (!me || !me.loggedIn) return;
      const acorns = Number(me.acorns || 0).toLocaleString();
      a.textContent = '🌰 ' + (me.nickname || me.user_id) + ' · ' + acorns;
      a.title = '내 계정';

      // 놀이터의 "나의 도토리" 카드 갱신
      const wallet = document.querySelector('.wallet p');
      if (wallet) wallet.textContent = acorns + '개';
    })
    .catch(() => {});
})();

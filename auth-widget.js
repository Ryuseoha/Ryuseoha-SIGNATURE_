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

// 류플단 접속 상태: 인증 쿠키로만 집계하며, 공개 닉네임만 표시합니다.
(function () {
  if (window.__ryuPresence) return;
  window.__ryuPresence = true;
  if (/^\/(?:admin-|auth(?:\.html|\/|$)|invite-login|chat-test)/i.test(location.pathname)) return;
  const portal = document.getElementById('portal-auth');
  const header = portal?.closest('header');
  let panel = null, title = null, names = null, plus = null, note = null;
  let expanded = false, list = [], pending = false, loggedOut = false;
  const style = document.createElement('style');
  style.textContent = `
    .ryu-presence-row{box-sizing:border-box;display:flex;justify-content:flex-end;padding:7px clamp(12px,4.5vw,70px) 7px;position:relative;z-index:1;background:transparent}
    .ryu-presence{box-sizing:border-box;max-width:min(100%,480px);width:max-content;background:#fff;border:1px solid #dbe3ea;border-radius:12px;padding:8px 12px;box-shadow:0 3px 12px #22334409;color:#223344;font:500 12px/1.4 system-ui,sans-serif;text-align:left}
    .ryu-presence-head{display:flex;align-items:center;gap:6px;justify-content:flex-end;font-size:12px;font-weight:750;white-space:nowrap}
    .ryu-presence-dot{display:inline-block;width:7px;height:7px;flex-shrink:0;border-radius:50%;background:#98a6b1}
    .ryu-presence[data-state="ready"] .ryu-presence-dot{background:#3ab37e;box-shadow:0 0 0 3px #3ab37e1c}
    .ryu-presence-names{list-style:none;margin:5px 0 0;padding:0;display:flex;justify-content:flex-end;flex-wrap:wrap;gap:4px 6px;max-width:100%}
    .ryu-presence-names li{max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#eff4f6;border-radius:6px;padding:3px 6px;color:#4c6274;font-size:11px}
    .ryu-presence[data-expanded="true"] .ryu-presence-names{max-height:min(40vh,260px);overflow-y:auto;overscroll-behavior:contain;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));justify-content:start;min-width:min(320px,72vw)}
    .ryu-presence[data-expanded="true"] .ryu-presence-names li{max-width:none;white-space:normal;overflow-wrap:anywhere}
    .ryu-presence-toggle{box-sizing:border-box;min-width:28px;height:28px;display:grid;place-items:center;padding:0 6px;background:#eef3f7;color:#344e63;border:1px solid #d7e1e8;border-radius:7px;font:750 15px/1 system-ui,sans-serif;cursor:pointer}
    .ryu-presence-toggle[hidden],.ryu-presence-names[hidden],.ryu-presence-note[hidden]{display:none!important}
    .ryu-presence-toggle:focus-visible{outline:2px solid #526b88;outline-offset:2px}
    .ryu-presence-note{margin:4px 0 0;color:#697e8d;font-size:11px;text-align:right}
    @media(max-width:720px){.ryu-presence-row{padding:6px 12px}.ryu-presence{padding:6px 9px}.ryu-presence-names li{max-width:90px}.ryu-presence[data-expanded="true"] .ryu-presence-names{grid-template-columns:repeat(2,minmax(0,1fr))}}
  `;
  // 신형 포털 페이지에서는 헤더 바로 아래 오른쪽에 표시합니다.
  if (header) {
    document.head.appendChild(style);
    const row = document.createElement('div');
    row.className = 'ryu-presence-row';
    panel = document.createElement('section');
    panel.className = 'ryu-presence';
    panel.setAttribute('aria-label','홈페이지 현재 접속자');
    panel.dataset.state = 'loading';
    const head = document.createElement('div');
    head.className = 'ryu-presence-head';
    const dot = document.createElement('span');
    dot.className = 'ryu-presence-dot';
    dot.setAttribute('aria-hidden','true');
    title = document.createElement('span');
    title.textContent = '현재 접속 확인 중';
    title.setAttribute('aria-live','polite');
    plus = document.createElement('button');
    plus.className = 'ryu-presence-toggle';
    plus.type = 'button';
    plus.hidden = true;
    plus.setAttribute('aria-controls','ryuPresenceNames');
    plus.addEventListener('click', () => { expanded = !expanded; renderList(); });
    head.append(dot,title,plus);
    names = document.createElement('ul');
    names.className = 'ryu-presence-names';
    names.id = 'ryuPresenceNames';
    names.hidden = true;
    note = document.createElement('p');
    note.className = 'ryu-presence-note';
    note.hidden = true;
    panel.append(head,names,note);
    row.append(panel);
    // 모바일 메뉴가 헤더 밖에 있다면 메뉴 아래, 아니면 헤더 바로 아래.
    const next = header.nextElementSibling;
    const anchor = next?.classList.contains('mobile-nav') ? next : header;
    anchor.insertAdjacentElement('afterend', row);
  }

  function renderList() {
    if (!panel) return;
    const visible = expanded ? list : list.slice(0,5);
    names.replaceChildren(...visible.map(n => {
      const li = document.createElement('li');
      li.textContent = n;
      li.title = n;
      return li;
    }));
    names.hidden = visible.length === 0;
    plus.hidden = list.length <= 5;
    plus.textContent = expanded ? '−' : '+' + Math.max(0,list.length - 5);
    plus.setAttribute('aria-label', expanded ? '접속자 목록 접기' : '전체 접속자 보기');
    plus.setAttribute('aria-expanded',String(expanded && list.length > 5));
    panel.dataset.expanded = String(expanded && list.length > 5);
    note.hidden = true;
  }
  function message(text, detail) {
    if (!panel) return;
    panel.dataset.state = 'unavailable';
    title.textContent = text;
    list = [];
    expanded = false;
    renderList();
    if(detail){note.textContent=detail;note.hidden=false;}
  }
  async function heartbeat() {
    if (document.hidden || pending || loggedOut) return;
    pending = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),9000);
    try {
      const r = await fetch('/api/acorn/data?mode=presence',{
        method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'Content-Type':'application/json'},body:'{}',
        signal:controller.signal
      });
      if (r.status === 401) {
        loggedOut = true;
        message('현재 접속 중','로그인 후 접속자 확인');
        return;
      }
      if (!r.ok) throw Error();
      const d = await r.json();
      if (d.success !== true || !Array.isArray(d.names) ||
          d.names.some(n => typeof n !== 'string')) throw Error();
      list = d.names;
      if (list.length <= 5) expanded = false;
      if (panel) {
        panel.dataset.state = 'ready';
        title.textContent = '현재 접속 중 ' + list.length.toLocaleString('ko-KR') + '명';
        renderList();
      }
    } catch {
      message('접속 정보 확인 불가','잠시 후 다시 확인합니다.');
    } finally {
      clearTimeout(timeout);
      pending = false;
    }
  }
  heartbeat();
  setInterval(heartbeat,35000);
  document.addEventListener('visibilitychange',() => { if(!document.hidden) heartbeat(); });
  window.addEventListener('pageshow',event => { if(event.persisted){loggedOut=false;heartbeat();} });
})();

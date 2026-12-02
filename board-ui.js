(() => {
  'use strict';

  const panel = document.getElementById('viewer-board');
  if (!panel || document.getElementById('board-wrap')) return;

  let wrap = panel.querySelector('.poster-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'poster-wrap';
    panel.appendChild(wrap);
  }

  wrap.id = 'board-wrap';
  wrap.innerHTML = `
  <style>
    #board-wrap{color:#fff4e9}
    #board-wrap .board-box{
      background:rgba(47,31,43,.82);
      border:1px solid #c6a36b;
      border-radius:22px;
      padding:18px;
      margin-top:14px
    }
    #board-wrap h3{
      margin:0 0 12px;
      color:#f4ddb0;
      font-size:30px;
      text-align:center
    }
    #board-wrap .board-note{
      color:#ead5ba;
      line-height:1.7;
      margin:6px 0 14px;
      text-align:center
    }
    #board-wrap input,
    #board-wrap textarea,
    #board-wrap button{
      width:100%;
      box-sizing:border-box;
      margin:8px 0;
      border-radius:14px;
      font:inherit
    }
    #board-wrap input,
    #board-wrap textarea{
      border:1px solid #c6a36b;
      background:#241821;
      color:#fff4e9;
      padding:14px
    }
    #board-wrap textarea{
      min-height:110px;
      resize:vertical
    }
    #board-wrap button{
      border:0;
      background:#e8cb92;
      color:#2f2319;
      font-weight:700;
      padding:14px;
      cursor:pointer
    }
    #board-wrap button.sub{
      background:#8f7b66;
      color:#fff4e9
    }
    #board-wrap .mini{
      padding:10px 12px;
      font-size:14px;
      width:auto;
      display:inline-block
    }
    #board-wrap .post{
      border:1px solid #c6a36b;
      border-radius:18px;
      padding:16px;
      margin-top:14px;
      background:rgba(35,24,33,.76)
    }
    #board-wrap .post-title{
      font-size:24px;
      font-weight:800;
      color:#f4ddb0;
      margin-bottom:6px
    }
    #board-wrap .meta{
      color:#e0cab3;
      font-size:14px;
      margin-bottom:12px
    }
    #board-wrap .content{
      white-space:pre-wrap;
      line-height:1.7;
      margin-bottom:12px
    }
    #board-wrap .photo{
      width:100%;
      border-radius:16px;
      display:block;
      margin:10px 0;
      border:1px solid #c6a36b
    }
    #board-wrap .video-link{
      display:block;
      text-decoration:none;
      color:#2f2319;
      background:#e8cb92;
      padding:12px 14px;
      border-radius:14px;
      text-align:center;
      font-weight:700;
      margin:10px 0
    }
    #board-wrap .comments{
      margin-top:14px;
      padding-top:14px;
      border-top:1px solid rgba(198,163,107,.4)
    }
    #board-wrap .comment{
      padding:10px 0;
      border-bottom:1px solid rgba(198,163,107,.18)
    }
    #board-wrap .comment:last-child{
      border-bottom:0
    }
    #board-wrap .comment-meta{
      font-size:13px;
      color:#e0cab3;
      margin-bottom:4px
    }
    #board-wrap .comment-content{
      white-space:pre-wrap;
      line-height:1.6
    }
    #board-wrap .row{
      display:flex;
      gap:8px;
      flex-wrap:wrap
    }
    #board-wrap .row .mini{
      flex:1 1 auto
    }
    #board-wrap .status{
      color:#b7ffbe;
      text-align:center;
      margin-top:8px
    }
    #board-wrap .error{
      color:#ffb9b9;
      text-align:center;
      margin-top:8px
    }
    #board-wrap .helper{
      color:#d9c7b6;
      font-size:14px;
      line-height:1.7;
      margin-top:4px
    }
    #board-wrap .file-line{
      font-size:14px;
      color:#d9c7b6;
      margin-top:2px
    }
  </style>
  <div id="board-app"></div>
  `;

  const app = document.getElementById('board-app');

  let posts = [];
  let busy = false;
  let message = '';
  let msgType = 'status';

  const esc = s => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const fmt = d => {
    try {
      return new Date(d).toLocaleString('ko-KR');
    } catch {
      return '';
    }
  };

  function soopPreview(url) {
    const safe = esc(url || '');
    if (!safe) return '';
    return `
      <a class="video-link" href="${safe}" target="_blank" rel="noopener noreferrer">
        🎬 SOOP 영상 보기
      </a>
    `;
  }

  async function api(method, body) {
    const r = await fetch('/api/acorn/board', {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json'
      },
      body: method === 'POST' ? JSON.stringify(body) : undefined
    });

    const d = await r.json().catch(() => ({}));

    if (!r.ok || d.error) {
      throw new Error(d.error || '게시판 처리 실패');
    }

    return d;
  }

  async function uploadImage(file) {
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('이미지 읽기 실패'));
      fr.readAsDataURL(file);
    });

    const r = await fetch('/api/acorn/board-upload', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        mime: file.type,
        data_url: dataUrl
      })
    });

    const d = await r.json().catch(() => ({}));

    if (!r.ok || !d.success || !d.url) {
      throw new Error(d.error || '이미지 업로드 실패');
    }

    return d.url;
  }

  function render() {
    app.innerHTML = `
      <div class="board-box">
        <h3>📝 류플단 시청자 게시판</h3>
        <div class="board-note">
          자유롭게 글, 사진, SOOP 영상 링크를 올릴 수 있어요.<br>
          사진은 1장, SOOP 영상은 링크 1개까지 첨부 가능해요.
        </div>

        <form id="board-form">
          <input id="board-title" maxlength="80" placeholder="제목 (최대 80자)">
          <textarea id="board-content" maxlength="1000" placeholder="내용을 입력해주세요."></textarea>
          <input id="board-image" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
          <div class="helper">사진은 4MB 이하만 업로드 가능</div>
          <input id="board-soop" placeholder="SOOP 영상 링크 (선택)">
          <button id="board-submit" type="submit">
            ${busy ? '등록 중...' : '게시글 작성하기'}
          </button>
        </form>

        ${message ? `<div class="${msgType}">${esc(message)}</div>` : ''}
      </div>

      <div class="board-box">
        <button id="board-refresh" class="sub" type="button">새로고침</button>
      </div>

      ${(posts || []).length
        ? posts.map(post => `
          <div class="post">
            <div class="post-title">${esc(post.title)}</div>
            <div class="meta">${esc(post.nickname)} · ${esc(fmt(post.created_at))}</div>
            <div class="content">${esc(post.content)}</div>
            ${post.image_url ? `<img class="photo" src="${esc(post.image_url)}" alt="게시글 사진">` : ''}
            ${post.soop_url ? soopPreview(post.soop_url) : ''}

            <div class="row">
              ${post.can_delete ? `<button class="mini sub board-delete-post" data-id="${esc(post.id)}" type="button">게시글 삭제</button>` : ''}
            </div>

            <div class="comments">
              <div class="meta">댓글 ${Number(post.comment_count || 0)}개</div>

              ${(post.comments || []).length
                ? post.comments.map(c => `
                  <div class="comment">
                    <div class="comment-meta">${esc(c.nickname)} · ${esc(fmt(c.created_at))}</div>
                    <div class="comment-content">${esc(c.content)}</div>
                    ${c.can_delete ? `<button class="mini sub board-delete-comment" data-id="${esc(c.id)}" type="button">댓글 삭제</button>` : ''}
                  </div>
                `).join('')
                : `<div class="helper">아직 댓글이 없어요.</div>`
              }

              <form class="board-comment-form" data-post="${esc(post.id)}">
                <textarea maxlength="300" placeholder="댓글을 입력해주세요."></textarea>
                <button type="submit" class="mini">댓글 작성</button>
              </form>
            </div>
          </div>
        `).join('')
        : `
          <div class="board-box">
            <div class="board-note">아직 게시글이 없어요. 첫 글을 작성해보세요.</div>
          </div>
        `
      }
    `;

    bind();
  }

  function setMessage(text, type='status') {
    message = text || '';
    msgType = type;
    render();
  }

  async function refresh() {
    try {
      const d = await api('GET');
      posts = d.posts || [];
      message = '';
      render();
    } catch (e) {
      posts = [];
      setMessage(e.message || '게시판을 불러오지 못했어요.', 'error');
    }
  }

  function bind() {
    const form = document.getElementById('board-form');
    const refreshBtn = document.getElementById('board-refresh');

    if (refreshBtn) {
      refreshBtn.onclick = refresh;
    }

    if (form) {
      form.onsubmit = async e => {
        e.preventDefault();
        if (busy) return;

        const title = document.getElementById('board-title').value.trim();
        const content = document.getElementById('board-content').value.trim();
        const soop = document.getElementById('board-soop').value.trim();
        const file = document.getElementById('board-image').files[0];

        if (!title || !content) {
          setMessage('제목과 내용을 입력해주세요.', 'error');
          return;
        }

        busy = true;
        render();

        try {
          let imageUrl = '';

          if (file) {
            imageUrl = await uploadImage(file);
          }

          await api('POST', {
            action: 'create',
            id: crypto.randomUUID(),
            title,
            content,
            image_url: imageUrl,
            soop_url: soop
          });

          busy = false;
          await refresh();
          setMessage('게시글이 등록되었어요.', 'status');
        } catch (e2) {
          busy = false;
          setMessage(e2.message || '게시글 등록 실패', 'error');
        }
      };
    }

    document.querySelectorAll('.board-comment-form').forEach(form => {
      form.onsubmit = async e => {
        e.preventDefault();
        if (busy) return;

        const postId = form.dataset.post;
        const textarea = form.querySelector('textarea');
        const content = textarea.value.trim();

        if (!content) {
          setMessage('댓글 내용을 입력해주세요.', 'error');
          return;
        }

        busy = true;
        render();

        try {
          await api('POST', {
            action: 'comment',
            id: crypto.randomUUID(),
            post_id: postId,
            content
          });

          busy = false;
          await refresh();
          setMessage('댓글이 등록되었어요.', 'status');
        } catch (e2) {
          busy = false;
          setMessage(e2.message || '댓글 등록 실패', 'error');
        }
      };
    });

    document.querySelectorAll('.board-delete-post').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('게시글을 삭제할까요?')) return;
        try {
          await api('POST', {
            action: 'delete_post',
            id: btn.dataset.id
          });
          await refresh();
          setMessage('게시글이 삭제되었어요.', 'status');
        } catch (e) {
          setMessage(e.message || '게시글 삭제 실패', 'error');
        }
      };
    });

    document.querySelectorAll('.board-delete-comment').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('댓글을 삭제할까요?')) return;
        try {
          await api('POST', {
            action: 'delete_comment',
            id: btn.dataset.id
          });
          await refresh();
          setMessage('댓글이 삭제되었어요.', 'status');
        } catch (e) {
          setMessage(e.message || '댓글 삭제 실패', 'error');
        }
      };
    });
  }

  render();
  refresh();
  function fetch(path,options){
 if(path==='/api/acorn/board')
  path='/api/acorn/games?mode=board';

 if(path==='/api/acorn/board-upload')
  path='/api/acorn/games?mode=board-upload';

 return window.fetch(path,options);
  }
})();

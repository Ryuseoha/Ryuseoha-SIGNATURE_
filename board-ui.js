
(() => {
'use strict';

const panel = document.getElementById('viewer-board');

if(!panel || document.getElementById('board-wrap')) return;

let wrap = panel.querySelector('.poster-wrap');

if(!wrap){
 wrap = document.createElement('div');
 wrap.className = 'poster-wrap';
 panel.append(wrap);
}

wrap.id = 'board-wrap';

wrap.innerHTML = `
<style>
#board-wrap{color:#fff4e9}
#board-wrap .board-card{
 background:#38292ee8;
 border:1px solid #c6a36b;
 border-radius:18px;
 padding:16px;
 margin:12px 0;
 overflow-wrap:anywhere;
}
#board-wrap h2,#board-wrap h3{
 color:#f4ddb0;
}
#board-wrap input,
#board-wrap textarea,
#board-wrap button{
 width:100%;
 box-sizing:border-box;
 padding:13px;
 margin:7px 0;
 border-radius:12px;
 font:inherit;
}
#board-wrap input,
#board-wrap textarea{
 border:1px solid #c6a36b;
 background:#241821;
 color:#fff4e9;
}
#board-wrap textarea{
 min-height:100px;
 resize:vertical;
}
#board-wrap button{
 border:0;
 background:#e8cb92;
 color:#302419;
 font-weight:bold;
 cursor:pointer;
}
#board-wrap button:disabled{
 opacity:.5;
}
#board-wrap img{
 width:100%;
 border-radius:14px;
 margin:10px 0;
}
#board-wrap .board-text{
 white-space:pre-wrap;
 line-height:1.7;
}
#board-wrap .board-meta{
 font-size:13px;
 color:#d9c7b6;
}
#board-wrap .board-comment{
 border-top:1px solid #c6a36b55;
 padding:10px 0;
}
#board-wrap .board-video{
 display:block;
 background:#e8cb92;
 color:#302419;
 padding:13px;
 border-radius:12px;
 text-align:center;
 text-decoration:none;
 font-weight:bold;
}
#board-status{
 text-align:center;
 color:#f4ddb0;
}
</style>

<div class="board-card">

<h2>📝 류플단 시청자 게시판</h2>

<p>우리 류플단의 자유로운 소통 공간 ❤️</p>

<form id="board-form">

<input id="board-title"
 maxlength="80"
 placeholder="게시글 제목"
 required>

<textarea id="board-content"
 maxlength="1000"
 placeholder="내용을 입력해주세요."
 required></textarea>

<label>📷 사진 첨부</label>

<input id="board-image"
 type="file"
 accept="image/jpeg,image/png,image/webp,image/gif">

<small>사진 1장 · 최대 3MB · 공개 저장</small>

<input id="board-soop"
 maxlength="500"
 placeholder="SOOP 영상 링크 (선택)">

<button type="submit" id="board-submit">
게시글 작성하기
</button>

</form>

<p id="board-status" role="status"></p>

<button id="board-refresh" type="button">
게시판 새로고침
</button>

</div>

<div id="board-list"></div>
`;

const $ = id => document.getElementById(id);

let busy = false;
let pendingPost = null;

function status(text,error=false){
 $('board-status').textContent = text;
 $('board-status').style.color =
  error ? '#ffb9b9' : '#b7ffbe';
}

function lock(value){

 busy = value;

 wrap.querySelectorAll(
  'button,input,textarea'
 ).forEach(x => x.disabled = value);

 $('board-submit').textContent = value
  ? '처리 중...'
  : '게시글 작성하기';
}

function el(tag,text,cls){

 const n = document.createElement(tag);

 if(text != null) n.textContent = text;
 if(cls) n.className = cls;

 return n;
}

function button(text,fn){

 const b = el('button',text);
 b.type = 'button';
 b.onclick = fn;

 return b;
}

function date(value){

 return new Date(value).toLocaleString(
  'ko-KR',
  {timeZone:'Asia/Seoul'}
 );

}

function videoURL(value){

 try{

  const u = new URL(value);
  const host = u.hostname.toLowerCase();

  if(u.protocol !== 'https:' ||
     u.username || u.password || u.port)
   return '';

  if(
   host === 'sooplive.com' ||
   host.endsWith('.sooplive.com') ||
   host === 'sooplive.co.kr' ||
   host.endsWith('.sooplive.co.kr')
  ) return u.href;

 }catch{}

 return '';
}

function imageURL(value){

 try{

  const u = new URL(value);

  if(u.protocol === 'https:' &&
     !u.username && !u.password &&
     u.pathname.startsWith(
      '/storage/v1/object/public/board-images/'
     ))
   return u.href;

 }catch{}

 return '';
}

async function request(mode,body){

 const r = await window.fetch(
  '/api/acorn/games',{
   method:'POST',
   credentials:'same-origin',
   cache:'no-store',
   headers:{
    'Content-Type':'application/json'
   },
   body:JSON.stringify({
    ...body,
    board_mode:mode
   })
  }
 );

 const d = await r.json().catch(()=>({}));

 if(!r.ok || d.success !== true){

  throw Error(
   d.error || '게시판 서버 오류 ('+r.status+')'
  );

 }

 return d;
}

async function api(body){

 return request('board',body);

}

async function uploadImage(file){

 const types = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
 ];

 if(!types.includes(file.type))
  throw Error('JPG, PNG, WEBP, GIF 사진만 가능합니다.');

 if(file.size > 3*1024*1024)
  throw Error('사진은 3MB 이하만 가능합니다.');

 const dataURL = await new Promise(
  (resolve,reject)=>{

   const reader = new FileReader();

   reader.onload = ()=>resolve(reader.result);

   reader.onerror = ()=>reject(
    Error('사진 읽기 실패')
   );

   reader.readAsDataURL(file);

  }
 );

 const d = await request('board-upload',{
  mime:file.type,
  data_url:dataURL
 });

 if(!imageURL(d.url))
  throw Error('사진 저장 주소 확인 필요');

 return d.url;
}

function render(posts){

 const list = $('board-list');

 list.replaceChildren();

 if(!posts.length){

  list.append(el(
   'p','아직 게시글이 없어요. 첫 글을 작성해보세요!'
  ));

  return;
 }

 for(const p of posts){

  const card = el('div',null,'board-card');

  card.append(
   el('h3',p.title),
   el('p',
    p.nickname+' · '+date(p.created_at),
    'board-meta'
   ),
   el('p',p.content,'board-text')
  );

  const photo = imageURL(p.image_url);

  if(photo){

   const img = document.createElement('img');

   img.src = photo;
   img.alt = '게시글 첨부 사진';
   img.loading = 'lazy';
   img.referrerPolicy = 'no-referrer';

   card.append(img);

  }

  const video = videoURL(p.soop_url);

  if(video){

   const a = el(
    'a','🎬 SOOP 영상 보기','board-video'
   );

   a.href = video;
   a.target = '_blank';
   a.rel = 'noopener noreferrer';

   card.append(a);

  }

  if(p.can_delete){

   card.append(button('게시글 삭제',()=>{

    if(confirm('게시글을 삭제할까요?')){

     mutate({
      action:'delete_post',
      id:p.id
     },'게시글이 삭제되었어요.');

    }

   }));

  }

  const comments = Array.isArray(p.comments)
   ? p.comments : [];

  card.append(el(
   'h3','💬 댓글 '+Number(p.comment_count||0)+'개'
  ));

  for(const c of comments){

   const item = el(
    'div',null,'board-comment'
   );

   item.append(
    el('p',
     c.nickname+' · '+date(c.created_at),
     'board-meta'
    ),
    el('p',c.content,'board-text')
   );

   if(c.can_delete){

    item.append(button('댓글 삭제',()=>{

     if(confirm('댓글을 삭제할까요?')){

      mutate({
       action:'delete_comment',
       id:c.id
      },'댓글이 삭제되었어요.');

     }

    }));

   }

   card.append(item);
  }

  const input = document.createElement('textarea');

  input.maxLength = 300;
  input.placeholder = '댓글을 입력해주세요.';

  card.append(
   input,
   button('댓글 작성',()=>{

    const content = input.value.trim();

    if(!content){
     status('댓글 내용을 입력해주세요.',true);
     return;
    }

    mutate({
     action:'comment',
     id:crypto.randomUUID(),
     post_id:p.id,
     content
    },'댓글이 등록되었어요.');

   })
  );

  list.append(card);

 }
}

async function load(){

 const d = await api({action:'list'});

 if(!Array.isArray(d.posts) ||
    typeof d.user_id !== 'string'){

  throw Error(
   '게시판 API 연결 오류: games.js를 확인해주세요.'
  );

 }

 render(d.posts);

 return d.posts;
}

async function refresh(){

 if(busy) return;

 lock(true);

 status('게시판 불러오는 중...');

 try{

  await load();

  status('게시판 연결 완료 ❤️');

 }catch(e){

  status(e.message,true);

 }finally{

  lock(false);

 }
}

async function mutate(body,successText){

 if(busy) return;

 lock(true);

 try{

  await api(body);

  status(successText);

  try{
   await load();
  }catch{
   status(successText+' 목록을 새로고침해주세요.');
  }

 }catch(e){

  status(e.message,true);

 }finally{

  lock(false);

 }
}

$('board-form').onsubmit = async e=>{

 e.preventDefault();

 if(busy) return;

 const title = $('board-title').value.trim();

 const content = $('board-content').value.trim();

 const rawVideo = $('board-soop').value.trim();

 const file = $('board-image').files[0];

 const soop = rawVideo ? videoURL(rawVideo) : '';

 if(!title || !content){

  status('제목과 내용을 입력해주세요.',true);

  return;
 }

 if(rawVideo && !soop){

  status('올바른 SOOP 영상 링크를 입력해주세요.',true);

  return;
 }

 lock(true);

 status('게시글 등록 중...');

 try{

  if(!pendingPost){

   let image = '';

   if(file){

    status('📷 사진 업로드 중...');

    image = await uploadImage(file);

   }

   pendingPost = {
    action:'create',
    id:crypto.randomUUID(),
    title,
    content,
    image_url:image,
    soop_url:soop
   };

  }

  await api(pendingPost);

  pendingPost = null;

  $('board-form').reset();

  status('🎉 게시글이 등록되었어요!');

  try{

   await load();

  }catch{

   status('등록 완료! 게시판을 새로고침해주세요.');

  }

 }catch(e){

  if(pendingPost){

   try{

    const posts = await load();

    if(posts.some(p=>p.id===pendingPost.id)){

     pendingPost = null;

     $('board-form').reset();

     status('🎉 게시글 등록 완료!');

     return;

    }

   }catch{}

  }

  status(
   e.message+
   (pendingPost
    ? ' · 다시 누르면 이전 등록 요청을 확인합니다.'
    : ''),
   true
  );

 }finally{

  lock(false);

  if(pendingPost){

   ['board-title','board-content',
    'board-image','board-soop'].forEach(id=>{
     $(id).disabled = true;
    });

  }

 }

};

$('board-refresh').onclick = refresh;

panel.addEventListener('toggle',()=>{

 if(panel.open) refresh();

});

refresh();

})();
;(() => {

 const panel = document.getElementById('viewer-board');
 const form = document.getElementById('board-form');
 const list = document.getElementById('board-list');

 if(!panel || !form || !list ||
    document.getElementById('board-mission')) return;

 const box = document.createElement('div');
 box.id = 'board-mission';

 box.innerHTML = `
 <style>
 #board-mission{
  background:#241821;
  border:1px solid #c6a36b;
  border-radius:18px;
  padding:18px;
  margin:15px 0;
  text-align:center;
  color:#f5dfb0;
 }
 #mission-progress{
  height:10px;
  background:#55434e;
  border-radius:20px;
  overflow:hidden;
 }
 #mission-fill{
  width:0%;
  height:100%;
  background:linear-gradient(
   90deg,#b78b52,#f5dfb0
  );
  transition:width .3s;
 }
 #mission-checks{
  display:flex;
  justify-content:space-around;
  margin:20px 0;
  font-size:25px;
 }
 #mission-message{
  color:#b7ffbe;
  line-height:1.6;
 }
 </style>

 <h3>🎁 오늘의 게시판 미션</h3>

 <p>하루 게시글 3개 작성하면</p>

 <h2>🌰 100개 자동 지급</h2>

 <p id="mission-count">작성 횟수 확인 중</p>

 <div id="mission-progress">
  <div id="mission-fill"></div>
 </div>

 <div id="mission-checks">
  <span>○</span>
  <span>○</span>
  <span>○</span>
 </div>

 <p id="mission-message"></p>

 <small>
 매일 자정 초기화<br>
 하루 최대 100개 지급 · 댓글 제외
 </small>
 `;

 form.before(box);

 const $ = id => document.getElementById(id);

 let timer;
 let seq = 0;

 async function refreshMission(){

  if(!panel.open) return;

  const current = ++seq;

  try{

   const r = await window.fetch(
    '/api/acorn/games',{
     method:'POST',
     credentials:'same-origin',
     cache:'no-store',
     headers:{
      'Content-Type':'application/json'
     },
     body:JSON.stringify({
      board_mode:'board',
      action:'list'
     })
    }
   );

   const d = await r.json();

   if(current !== seq) return;

   if(!r.ok || !d.success || !d.mission)
    throw Error('미션 정보 확인 필요');

   const m = d.mission;
   const count = Number(m.count);

   if(!Number.isSafeInteger(count) || count<0)
    throw Error('작성 횟수 확인 필요');

   const completed = m.rewarded === true;

   const progress = completed
    ? 3 : Math.min(3,count);

   $('mission-count').textContent =
    '오늘의 미션: '+progress+' / 3회';

   $('mission-fill').style.width =
    (progress/3*100)+'%';

   $('mission-checks')
   .querySelectorAll('span')
   .forEach((x,i)=>{

    x.textContent = i<progress
     ? '✅' : '○';

   });

   $('mission-message').textContent =
    completed
    ? '🎉 오늘의 미션 완료! 도토리 100개 지급 완료'
    : count>=3
     ? '3회 작성 완료 · 보상 지급 확인 필요'
     : (3-progress)+'개만 더 작성하면 미션 완료!';

  }catch(e){

   if(current !== seq) return;

   $('mission-count').textContent =
    '작성 횟수 확인 필요';

   $('mission-fill').style.width = '0%';

   $('mission-checks')
   .querySelectorAll('span')
   .forEach(x=>x.textContent='○');

   $('mission-message').textContent =
    '게시판을 새로고침해주세요.';

  }

 }

 function schedule(){

  clearTimeout(timer);

  timer = setTimeout(refreshMission,200);

 }

 new MutationObserver(schedule)
 .observe(list,{childList:true});

 panel.addEventListener('toggle',schedule);

 document.addEventListener(
  'visibilitychange',()=>{
   if(!document.hidden) schedule();
  }
 );

 setInterval(schedule,60000);

 schedule();

})();

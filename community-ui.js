(() => {
'use strict';

const findPanel = name =>
 [...document.querySelectorAll('details')]
 .find(x => x.querySelector(':scope > summary')
 ?.textContent.includes(name));

const odd = findPanel('홀짝 게임');
const pred = findPanel('승부예측 게시판');

if(!odd || !pred){
 console.error('Community UI: menus missing');
 return;
}

if(document.getElementById('odd-content') ||
   document.getElementById('pred-list')) return;

odd.id = 'community-odd';
pred.id = 'community-pred';

const style = document.createElement('style');

style.textContent = `
.community-wrap button,
.community-wrap input,
.community-wrap select{
 box-sizing:border-box;
 width:100%;
 padding:11px 8px;
 margin:6px 0;
 border:1px solid #c9a577;
 border-radius:12px;
 font:700 14px 'Gowun Batang',serif
}
.community-wrap button{
 background:#e8cb92;
 color:#302431;
 cursor:pointer
}
.community-wrap button:disabled{
 opacity:.45;
 cursor:not-allowed
}
.community-wrap input,
.community-wrap select{
 background:#21191e;
 color:#fff4e9
}
.community-wrap .game-card{
 border:1px solid #c9a57788;
 background:#38292ee8;
 border-radius:14px;
 margin:12px 0;
 padding:14px;
 overflow-wrap:anywhere
}
.community-wrap h3{
 color:#f5d29a;
 margin:6px 0
}
.community-wrap .game-grid{
 display:grid;
 grid-template-columns:1fr 1fr;
 gap:8px
}
.community-wrap .game-note{
 color:#f5d29a;
 white-space:pre-line
}
.community-wrap summary{padding:10px}
.community-wrap [hidden]{
 display:none!important
}
`;

document.head.append(style);

const $ = id => document.getElementById(id);

const fmt = n =>
 Number(n).toLocaleString('ko-KR');

const el = (tag,text,cls) => {
 const n = document.createElement(tag);
 if(text != null) n.textContent = text;
 if(cls) n.className = cls;
 return n;
};

const button = (text,fn,disabled=false) => {
 const n = el('button',text);
 n.type = 'button';
 n.disabled = disabled;
 n.onclick = fn;
 return n;
};

const panelBody = p => {
 let n = p.querySelector(':scope > .poster-wrap');
 if(!n){
  n = document.createElement('div');
  n.className = 'poster-wrap';
  p.append(n);
 }
 return n;
};

const ow = panelBody(odd);
const pw = panelBody(pred);

ow.classList.add('community-wrap');
pw.classList.add('community-wrap');

ow.innerHTML = `
<p id="odd-note" class="game-note"
 role="status" aria-live="polite">
 게임 정보를 확인해주세요.
</p>
<div id="odd-content"></div>
<button id="odd-refresh" type="button">
 새로고침
</button>
`;

pw.innerHTML = `
<p id="pred-note" class="game-note"
 role="status" aria-live="polite">
 게시판 정보를 확인해주세요.
</p>
<button id="pred-refresh" type="button">
 게시판 새로고침
</button>

<details id="pred-new">
<summary>✎ 승부예측 게시물 작성</summary>

<form id="pred-form">
<input id="pred-title" maxlength="100"
 required placeholder="예측 제목">

<input id="pred-a" maxlength="40"
 required placeholder="A 선택지">

<input id="pred-b" maxlength="40"
 required placeholder="B 선택지">

<small>
작성자는 자신의 예측에 참여할 수 없어요.
</small>

<button id="pred-create" type="submit">
게시물 등록
</button>
</form>
</details>

<div id="pred-list"></div>
`;

let state = null;
let member = null;
let busy = false;
let createPending = null;

async function json(path,body){

 const r = await fetch(path,{
  cache:'no-store',
  credentials:'same-origin',
  ...(body ? {
   method:'POST',
   headers:{
    'Content-Type':'application/json'
   },
   body:JSON.stringify(body)
  } : {})
 });

 let d;

 try{
  d = await r.json();
 }catch{
  throw Error('서버 응답 확인 필요');
 }

 if(!r.ok || d.success === false){
  const err = Error(d.error || '요청 실패');
  err.status = r.status;
  err.code = d.code;
  throw err;
 }

 return d;
}

async function who(){

 const m = await json('/api/soop/me');

 if(!m.loggedIn || !m.user_id)
  throw Error('로그인이 필요합니다.');

 return m;
}

function notes(msg){
 $('odd-note').textContent = msg;
 $('pred-note').textContent = msg;
}

function render(){

 $('odd-refresh').disabled = busy;
 $('pred-refresh').disabled = busy;

 $('pred-create').disabled =
  busy || !state?.prediction_enabled;

 $('pred-new').hidden =
  !state?.prediction_enabled;

 const oc = $('odd-content');
 const pl = $('pred-list');

 oc.replaceChildren();
 pl.replaceChildren();

 if(!state) return;

 const balance =
  '보유 도토리 🌰 '+fmt(state.balance)+'개';

 $('odd-note').textContent = balance;
 $('pred-note').textContent = balance;

 oc.append(el('p',
  '매일 5회 무료 · 이후 1회 50도토리 · 정답 시 '+
  fmt(state.odd_reward)+'개 지급 · 홀/짝 각 50%'
 ));

 oc.append(el('p',
  '오늘 참여 '+fmt(state.odd_used)+'회 / '+
  '남은 무료 참여 '+fmt(state.odd_free_remaining)+'회'
 ));

 if(state.odd){

  const o = state.odd;

  oc.append(el('div',
   '최근 선택: '+(o.choice==='odd'?'홀':'짝')+
   ' / 결과: '+(o.result==='odd'?'홀':'짝')+
   ' / 차감: '+fmt(o.cost)+'개'+
   ' / 지급: '+fmt(o.reward)+'개',
   'game-card'
  ));
 }

 let pending = null;
 let storageOK = true;

 try{
  pending = readOddPending();
 }catch{
  storageOK = false;
 }

 if(!storageOK){

  oc.append(el('p',
   '브라우저 저장소를 사용할 수 없어 참여할 수 없습니다.'
  ));

 }else if(pending){

  oc.append(button(
   '이전 홀짝 요청 결과 확인',
   ()=>playOdd(null),
   busy
  ));

 }else if(!state.odd_enabled){

  oc.append(el('p',
   '현재 게임 운영 준비 중입니다.'
  ));

 }else{

  const fee = Number(state.odd_next_cost);

  oc.append(el('p',
   fee===0
   ? '다음 참여: 무료'
   : '다음 참여: 50개 차감 (오답 시 반환 없음)'
  ));

  const grid = el('div',null,'game-grid');

  grid.append(

   button(
    '홀 · '+(fee===0?'무료':'50개'),
    ()=>playOdd('odd'),
    busy || Number(state.balance)<fee
   ),

   button(
    '짝 · '+(fee===0?'무료':'50개'),
    ()=>playOdd('even'),
    busy || Number(state.balance)<fee
   )

  );

  oc.append(grid);
 }

 if(!state.prediction_enabled){

  pl.append(el('p',
   '현재 새 게시물 및 참여는 운영 준비 중입니다. 기존 게시물 관리만 가능합니다.'
  ));

 }

 if(!state.posts.length){

  pl.append(el('p',
   '아직 승부예측 게시물이 없어요.'
  ));

 }

 for(const p of state.posts){

  const c = el('div',null,'game-card');

  const labels = {
   open:'참여 중',
   closed:'마감',
   settled:'정산 완료',
   cancelled:'취소 / 환불 완료'
  };

  c.append(
   el('h3',p.title),
   el('small',p.author+' · '+(labels[p.status]||p.status)),
   el('p','A. '+p.a+' · 🌰 '+fmt(p.total_a)+'개'),
   el('p','B. '+p.b+' · 🌰 '+fmt(p.total_b)+'개')
  );

  if(p.winner){

   c.append(el('p',
    '결과: '+(p.winner==='A'?p.a:p.b)
   ));

  }

  if(p.mine){

   c.append(el('p',
    '내 참여: '+p.mine.choice+
    ' · '+fmt(p.mine.amount)+'개'+
    (['settled','cancelled'].includes(p.status)
    ? ' / 반환·보상 '+fmt(p.mine.payout)+'개'
    : '')
   ));

  }

  if(
   p.status==='open' &&
   state.prediction_enabled &&
   p.can_vote &&
   !p.mine
  ){

   const amount = el('input');

   amount.type = 'number';
   amount.min = '100';
   amount.max = '100000';
   amount.step = '1';
   amount.placeholder =
    '참여 도토리 (100~100,000개)';

   const privacy = el('select');

   for(const [v,t] of [
    ['true','익명 참여'],
    ['false','닉네임 공개']
   ]){

    const o = el('option',t);
    o.value = v;
    privacy.append(o);

   }

   const grid = el('div',null,'game-grid');

   for(const choice of ['A','B']){

    grid.append(button(

     choice+' 선택',

     ()=>{

      const n = Number(amount.value);

      if(
       !Number.isSafeInteger(n) ||
       n<100 || n>100000 ||
       n>Number(state.balance)
      ){

       alert('참여 금액과 잔액을 확인해주세요.');
       return;

      }

      if(confirm(
       choice+' 선택 · '+fmt(n)+'개 차감\n'+
       '미적중 시 반환되지 않으며 적중 시 전체 참여 도토리를 적중자끼리 비율대로 나눕니다. 참여할까요?'
      )){

       act({
        action:'vote',
        id:p.id,
        choice,
        amount:n,
        anonymous:privacy.value==='true'
       });

      }

     },busy

    ));

   }

   c.append(amount,privacy,grid);

  }

  if(p.can_manage){

   if(p.status==='open'){

    c.append(button(
     '참여 마감',
     ()=>{
      if(confirm('새 참여를 마감할까요?')){
       act({action:'close',id:p.id});
      }
     },busy
    ));

   }

   if(p.status==='closed'){

    for(const choice of ['A','B']){

     c.append(button(
      choice+' 결과 확정 및 정산',
      ()=>{
       if(confirm(
        choice+'를 최종 결과로 정산할까요? 되돌릴 수 없습니다.'
       )){
        act({
         action:'settle',
         id:p.id,
         choice
        });
       }
      },busy
     ));

    }

   }

   if(['open','closed'].includes(p.status)){

    c.append(button(
     '게시물 취소 및 전체 환불',
     ()=>{
      if(confirm('취소하고 참여 도토리를 전부 반환할까요?')){
       act({action:'cancel',id:p.id});
      }
     },busy
    ));

   }

  }

  if(
   Array.isArray(p.participants) &&
   p.participants.length
  ){

   const det = el('details');

   det.append(el('summary',
    '참여 내역 (최대 100명)'
   ));

   for(const x of p.participants){

    det.append(el('small',
     x.name+' · '+x.choice+' · '+
     fmt(x.amount)+'개'
    ));

   }

   c.append(det);
  }

  pl.append(c);
 }
}

async function load(){

 const m = await who();
 const s = await json('/api/acorn/games');

 if((await who()).user_id !== m.user_id)
  throw Error('로그인 계정이 변경되었습니다.');

 member = m;
 state = s;
}

async function refresh(){

 if(busy) return;

 busy = true;
 render();
 notes('불러오는 중…');

 try{

  await load();

 }catch(e){

  state = null;
  member = null;
  notes(e.message);

 }finally{

  busy = false;

  if(state){

   render();

  }else{

   $('odd-refresh').disabled = false;
   $('pred-refresh').disabled = false;

  }

 }
}

async function act(body){

 if(busy || !member) return;

 const user = member.user_id;

 busy = true;
 render();
 notes('처리 중…');

 let msg = '';

 try{

  if((await who()).user_id !== user)
   throw Error('로그인 계정이 변경되었습니다.');

  const r = await json('/api/acorn/games',body);

  if(r.success !== true)
   throw Error('처리 결과 확인 필요');

  msg = r.already
   ? '이전 요청이 이미 처리되었습니다.'
   : '처리 완료';

  if(body.action==='create'){

   createPending = null;
   $('pred-form').reset();
   $('pred-new').open = false;

  }

  await load();

 }catch(e){

  msg = e.message+' · 내역을 확인해주세요.';

  try{
   await load();
  }catch{
   state = null;
   member = null;
  }

 }finally{

  busy = false;
  render();

  notes(
   (state
   ? '보유 도토리 🌰 '+fmt(state.balance)+'개\n'
   : '')+msg
  );

  if(state){

   const wallet = document.querySelector('.wallet p');

   if(wallet)
    wallet.textContent = '🌰 '+fmt(state.balance)+'개';

   const shopBal = $('shop-balance');

   if(shopBal)
    shopBal.textContent =
     '나의 도토리 · 🌰 '+fmt(state.balance)+'개';

  }

 }
}

function oddKey(user){
 return 'ryupldan-odd-pending-v2:'+user;
}

function readOddPending(){

 if(!member) return null;

 const raw = localStorage.getItem(
  oddKey(member.user_id)
 );

 return raw ? JSON.parse(raw) : null;
}

async function playOdd(choice){

 if(busy || !member || !state) return;

 const user = member.user_id;
 const key = oddKey(user);

 let msg = '';

 if(!navigator.locks || !crypto.randomUUID){

  notes('최신 브라우저에서 참여해주세요.');
  return;

 }

 busy = true;
 render();

 try{

  await navigator.locks.request(

   'ryupldan-odd-v2:'+user,

   {ifAvailable:true},

   async lock=>{

    if(!lock)
     throw Error('다른 탭에서 참여 중입니다.');

    if((await who()).user_id !== user)
     throw Error('로그인 계정이 변경되었습니다.');

    let pending = readOddPending();

    if(!pending){

     if(!choice) return;

     await load();

     if(member.user_id !== user)
      throw Error('로그인 계정이 변경되었습니다.');

     if(!state.odd_enabled)
      throw Error('현재 운영 준비 중입니다.');

     const fee = Number(state.odd_next_cost);

     if(
      ![0,50].includes(fee) ||
      Number(state.balance)<fee
     )
      throw Error('참여 조건 및 잔액 확인 필요');

     if(fee>0 && !confirm(
      '도토리 50개 차감 · 정답 보상 '+
      fmt(state.odd_reward)+
      '개 · 오답 시 반환 없음 · 당첨 확률 50%. 참여할까요?'
     )) return;

     pending = {
      action:'odd',
      user_id:user,
      choice,
      request_id:crypto.randomUUID(),
      day:state.odd_day,
      cost:fee
     };

     localStorage.setItem(
      key,
      JSON.stringify(pending)
     );

    }

    let r;

    try{

     r = await json('/api/acorn/games',pending);

    }catch(e){

     if(e.status===409 && [
      'QUOTE_CHANGED',
      'INSUFFICIENT',
      'DISABLED',
      'MEMBER_REQUIRED',
      'INVALID_INPUT'
     ].includes(e.code)){

      localStorage.removeItem(key);
      throw e;

     }

     throw Error(
      e.message+
      ' · 이전 요청 결과 확인 버튼을 이용해주세요.'
     );

    }

    if(
     r.success !== true ||
     r.odd?.request_id !== pending.request_id
    )
     throw Error(
      '처리 결과 확인 필요 · 동일 요청으로 다시 확인해주세요.'
     );

    const o = r.odd;

    localStorage.removeItem(key);

    msg =
     (r.already?'이전 요청 확인: ':'')+
     (o.choice===o.result?'🎉 정답!':'오답')+
     ' · 차감 '+fmt(o.cost)+'개'+
     ' / 지급 '+fmt(o.reward)+'개';

   }

  );

 }catch(e){

  msg = e.message;

 }finally{

  try{

   await load();

  }catch{

   state = null;
   member = null;

  }

  busy = false;
  render();

  if(msg){

   notes(
    (state
    ? '보유 도토리 🌰 '+fmt(state.balance)+'개\n'
    : '')+msg
   );

  }

  if(state){

   const wallet = document.querySelector('.wallet p');

   if(wallet)
    wallet.textContent =
     '🌰 '+fmt(state.balance)+'개';

   const shopBal = $('shop-balance');

   if(shopBal)
    shopBal.textContent =
     '나의 도토리 · 🌰 '+fmt(state.balance)+'개';

  }

 }
}

$('pred-form').onsubmit = e => {

 e.preventDefault();

 if(
  busy ||
  !member ||
  !state?.prediction_enabled
 ) return;

 const title = $('pred-title').value.trim();
 const a = $('pred-a').value.trim();
 const b = $('pred-b').value.trim();

 if(!title || !a || !b || a===b){

  alert('제목과 서로 다른 두 선택지를 입력해주세요.');
  return;

 }

 const signature = JSON.stringify([
  member.user_id,title,a,b
 ]);

 if(
  !createPending ||
  createPending.signature !== signature
 ){

  createPending = {
   signature,
   id:crypto.randomUUID()
  };

 }

 act({
  action:'create',
  title,
  a,
  b,
  request_id:createPending.id
 });

};

$('odd-refresh').onclick = refresh;
$('pred-refresh').onclick = refresh;

for(const p of [odd,pred]){

 p.addEventListener('toggle',()=>{

  if(p.open) refresh();

 });

}

if(odd.open || pred.open) refresh();

})();
(() => {
'use strict';

const findPanel = name =>
 [...document.querySelectorAll('details')]
 .find(x => x.querySelector(':scope > summary')
 ?.textContent.includes(name));

const odd = findPanel('홀짝 게임');
const pred = findPanel('승부예측 게시판');

if(!odd || !pred){
 console.error('Community UI: menus missing');
 return;
}

if(document.getElementById('odd-content') ||
   document.getElementById('pred-list')) return;

odd.id = 'community-odd';
pred.id = 'community-pred';

const style = document.createElement('style');

style.textContent = `
.community-wrap button,
.community-wrap input,
.community-wrap select{
 box-sizing:border-box;
 width:100%;
 padding:11px 8px;
 margin:6px 0;
 border:1px solid #c9a577;
 border-radius:12px;
 font:700 14px 'Gowun Batang',serif
}
.community-wrap button{
 background:#e8cb92;
 color:#302431;
 cursor:pointer
}
.community-wrap button:disabled{
 opacity:.45;
 cursor:not-allowed
}
.community-wrap input,
.community-wrap select{
 background:#21191e;
 color:#fff4e9
}
.community-wrap .game-card{
 border:1px solid #c9a57788;
 background:#38292ee8;
 border-radius:14px;
 margin:12px 0;
 padding:14px;
 overflow-wrap:anywhere
}
.community-wrap h3{
 color:#f5d29a;
 margin:6px 0
}
.community-wrap .game-grid{
 display:grid;
 grid-template-columns:1fr 1fr;
 gap:8px
}
.community-wrap .game-note{
 color:#f5d29a;
 white-space:pre-line
}
.community-wrap summary{padding:10px}
.community-wrap [hidden]{
 display:none!important
}
`;

document.head.append(style);

const $ = id => document.getElementById(id);

const fmt = n =>
 Number(n).toLocaleString('ko-KR');

const el = (tag,text,cls) => {
 const n = document.createElement(tag);
 if(text != null) n.textContent = text;
 if(cls) n.className = cls;
 return n;
};

const button = (text,fn,disabled=false) => {
 const n = el('button',text);
 n.type = 'button';
 n.disabled = disabled;
 n.onclick = fn;
 return n;
};

const panelBody = p => {
 let n = p.querySelector(':scope > .poster-wrap');
 if(!n){
  n = document.createElement('div');
  n.className = 'poster-wrap';
  p.append(n);
 }
 return n;
};

const ow = panelBody(odd);
const pw = panelBody(pred);

ow.classList.add('community-wrap');
pw.classList.add('community-wrap');

ow.innerHTML = `
<p id="odd-note" class="game-note"
 role="status" aria-live="polite">
 게임 정보를 확인해주세요.
</p>
<div id="odd-content"></div>
<button id="odd-refresh" type="button">
 새로고침
</button>
`;

pw.innerHTML = `
<p id="pred-note" class="game-note"
 role="status" aria-live="polite">
 게시판 정보를 확인해주세요.
</p>
<button id="pred-refresh" type="button">
 게시판 새로고침
</button>

<details id="pred-new">
<summary>✎ 승부예측 게시물 작성</summary>

<form id="pred-form">
<input id="pred-title" maxlength="100"
 required placeholder="예측 제목">

<input id="pred-a" maxlength="40"
 required placeholder="A 선택지">

<input id="pred-b" maxlength="40"
 required placeholder="B 선택지">

<small>
작성자는 자신의 예측에 참여할 수 없어요.
</small>

<button id="pred-create" type="submit">
게시물 등록
</button>
</form>
</details>

<div id="pred-list"></div>
`;

let state = null;
let member = null;
let busy = false;
let createPending = null;

async function json(path,body){

 const r = await fetch(path,{
  cache:'no-store',
  credentials:'same-origin',
  ...(body ? {
   method:'POST',
   headers:{
    'Content-Type':'application/json'
   },
   body:JSON.stringify(body)
  } : {})
 });

 let d;

 try{
  d = await r.json();
 }catch{
  throw Error('서버 응답 확인 필요');
 }

 if(!r.ok || d.success === false){
  const err = Error(d.error || '요청 실패');
  err.status = r.status;
  err.code = d.code;
  throw err;
 }

 return d;
}

async function who(){

 const m = await json('/api/soop/me');

 if(!m.loggedIn || !m.user_id)
  throw Error('로그인이 필요합니다.');

 return m;
}

function notes(msg){
 $('odd-note').textContent = msg;
 $('pred-note').textContent = msg;
}

function render(){

 $('odd-refresh').disabled = busy;
 $('pred-refresh').disabled = busy;

 $('pred-create').disabled =
  busy || !state?.prediction_enabled;

 $('pred-new').hidden =
  !state?.prediction_enabled;

 const oc = $('odd-content');
 const pl = $('pred-list');

 oc.replaceChildren();
 pl.replaceChildren();

 if(!state) return;

 const balance =
  '보유 도토리 🌰 '+fmt(state.balance)+'개';

 $('odd-note').textContent = balance;
 $('pred-note').textContent = balance;

 oc.append(el('p',
  '매일 5회 무료 · 이후 1회 50도토리 · 정답 시 '+
  fmt(state.odd_reward)+'개 지급 · 홀/짝 각 50%'
 ));

 oc.append(el('p',
  '오늘 참여 '+fmt(state.odd_used)+'회 / '+
  '남은 무료 참여 '+fmt(state.odd_free_remaining)+'회'
 ));

 if(state.odd){

  const o = state.odd;

  oc.append(el('div',
   '최근 선택: '+(o.choice==='odd'?'홀':'짝')+
   ' / 결과: '+(o.result==='odd'?'홀':'짝')+
   ' / 차감: '+fmt(o.cost)+'개'+
   ' / 지급: '+fmt(o.reward)+'개',
   'game-card'
  ));
 }

 let pending = null;
 let storageOK = true;

 try{
  pending = readOddPending();
 }catch{
  storageOK = false;
 }

 if(!storageOK){

  oc.append(el('p',
   '브라우저 저장소를 사용할 수 없어 참여할 수 없습니다.'
  ));

 }else if(pending){

  oc.append(button(
   '이전 홀짝 요청 결과 확인',
   ()=>playOdd(null),
   busy
  ));

 }else if(!state.odd_enabled){

  oc.append(el('p',
   '현재 게임 운영 준비 중입니다.'
  ));

 }else{

  const fee = Number(state.odd_next_cost);

  oc.append(el('p',
   fee===0
   ? '다음 참여: 무료'
   : '다음 참여: 50개 차감 (오답 시 반환 없음)'
  ));

  const grid = el('div',null,'game-grid');

  grid.append(

   button(
    '홀 · '+(fee===0?'무료':'50개'),
    ()=>playOdd('odd'),
    busy || Number(state.balance)<fee
   ),

   button(
    '짝 · '+(fee===0?'무료':'50개'),
    ()=>playOdd('even'),
    busy || Number(state.balance)<fee
   )

  );

  oc.append(grid);
 }

 if(!state.prediction_enabled){

  pl.append(el('p',
   '현재 새 게시물 및 참여는 운영 준비 중입니다. 기존 게시물 관리만 가능합니다.'
  ));

 }

 if(!state.posts.length){

  pl.append(el('p',
   '아직 승부예측 게시물이 없어요.'
  ));

 }

 for(const p of state.posts){

  const c = el('div',null,'game-card');

  const labels = {
   open:'참여 중',
   closed:'마감',
   settled:'정산 완료',
   cancelled:'취소 / 환불 완료'
  };

  c.append(
   el('h3',p.title),
   el('small',p.author+' · '+(labels[p.status]||p.status)),
   el('p','A. '+p.a+' · 🌰 '+fmt(p.total_a)+'개'),
   el('p','B. '+p.b+' · 🌰 '+fmt(p.total_b)+'개')
  );

  if(p.winner){

   c.append(el('p',
    '결과: '+(p.winner==='A'?p.a:p.b)
   ));

  }

  if(p.mine){

   c.append(el('p',
    '내 참여: '+p.mine.choice+
    ' · '+fmt(p.mine.amount)+'개'+
    (['settled','cancelled'].includes(p.status)
    ? ' / 반환·보상 '+fmt(p.mine.payout)+'개'
    : '')
   ));

  }

  if(
   p.status==='open' &&
   state.prediction_enabled &&
   p.can_vote &&
   !p.mine
  ){

   const amount = el('input');

   amount.type = 'number';
   amount.min = '100';
   amount.max = '100000';
   amount.step = '1';
   amount.placeholder =
    '참여 도토리 (100~100,000개)';

   const privacy = el('select');

   for(const [v,t] of [
    ['true','익명 참여'],
    ['false','닉네임 공개']
   ]){

    const o = el('option',t);
    o.value = v;
    privacy.append(o);

   }

   const grid = el('div',null,'game-grid');

   for(const choice of ['A','B']){

    grid.append(button(

     choice+' 선택',

     ()=>{

      const n = Number(amount.value);

      if(
       !Number.isSafeInteger(n) ||
       n<100 || n>100000 ||
       n>Number(state.balance)
      ){

       alert('참여 금액과 잔액을 확인해주세요.');
       return;

      }

      if(confirm(
       choice+' 선택 · '+fmt(n)+'개 차감\n'+
       '미적중 시 반환되지 않으며 적중 시 전체 참여 도토리를 적중자끼리 비율대로 나눕니다. 참여할까요?'
      )){

       act({
        action:'vote',
        id:p.id,
        choice,
        amount:n,
        anonymous:privacy.value==='true'
       });

      }

     },busy

    ));

   }

   c.append(amount,privacy,grid);

  }

  if(p.can_manage){

   if(p.status==='open'){

    c.append(button(
     '참여 마감',
     ()=>{
      if(confirm('새 참여를 마감할까요?')){
       act({action:'close',id:p.id});
      }
     },busy
    ));

   }

   if(p.status==='closed'){

    for(const choice of ['A','B']){

     c.append(button(
      choice+' 결과 확정 및 정산',
      ()=>{
       if(confirm(
        choice+'를 최종 결과로 정산할까요? 되돌릴 수 없습니다.'
       )){
        act({
         action:'settle',
         id:p.id,
         choice
        });
       }
      },busy
     ));

    }

   }

   if(['open','closed'].includes(p.status)){

    c.append(button(
     '게시물 취소 및 전체 환불',
     ()=>{
      if(confirm('취소하고 참여 도토리를 전부 반환할까요?')){
       act({action:'cancel',id:p.id});
      }
     },busy
    ));

   }

  }

  if(
   Array.isArray(p.participants) &&
   p.participants.length
  ){

   const det = el('details');

   det.append(el('summary',
    '참여 내역 (최대 100명)'
   ));

   for(const x of p.participants){

    det.append(el('small',
     x.name+' · '+x.choice+' · '+
     fmt(x.amount)+'개'
    ));

   }

   c.append(det);
  }

  pl.append(c);
 }
}

async function load(){

 const m = await who();
 const s = await json('/api/acorn/games');

 if((await who()).user_id !== m.user_id)
  throw Error('로그인 계정이 변경되었습니다.');

 member = m;
 state = s;
}

async function refresh(){

 if(busy) return;

 busy = true;
 render();
 notes('불러오는 중…');

 try{

  await load();

 }catch(e){

  state = null;
  member = null;
  notes(e.message);

 }finally{

  busy = false;

  if(state){

   render();

  }else{

   $('odd-refresh').disabled = false;
   $('pred-refresh').disabled = false;

  }

 }
}

async function act(body){

 if(busy || !member) return;

 const user = member.user_id;

 busy = true;
 render();
 notes('처리 중…');

 let msg = '';

 try{

  if((await who()).user_id !== user)
   throw Error('로그인 계정이 변경되었습니다.');

  const r = await json('/api/acorn/games',body);

  if(r.success !== true)
   throw Error('처리 결과 확인 필요');

  msg = r.already
   ? '이전 요청이 이미 처리되었습니다.'
   : '처리 완료';

  if(body.action==='create'){

   createPending = null;
   $('pred-form').reset();
   $('pred-new').open = false;

  }

  await load();

 }catch(e){

  msg = e.message+' · 내역을 확인해주세요.';

  try{
   await load();
  }catch{
   state = null;
   member = null;
  }

 }finally{

  busy = false;
  render();

  notes(
   (state
   ? '보유 도토리 🌰 '+fmt(state.balance)+'개\n'
   : '')+msg
  );

  if(state){

   const wallet = document.querySelector('.wallet p');

   if(wallet)
    wallet.textContent = '🌰 '+fmt(state.balance)+'개';

   const shopBal = $('shop-balance');

   if(shopBal)
    shopBal.textContent =
     '나의 도토리 · 🌰 '+fmt(state.balance)+'개';

  }

 }
}

function oddKey(user){
 return 'ryupldan-odd-pending-v2:'+user;
}

function readOddPending(){

 if(!member) return null;

 const raw = localStorage.getItem(
  oddKey(member.user_id)
 );

 return raw ? JSON.parse(raw) : null;
}

async function playOdd(choice){

 if(busy || !member || !state) return;

 const user = member.user_id;
 const key = oddKey(user);

 let msg = '';

 if(!navigator.locks || !crypto.randomUUID){

  notes('최신 브라우저에서 참여해주세요.');
  return;

 }

 busy = true;
 render();

 try{

  await navigator.locks.request(

   'ryupldan-odd-v2:'+user,

   {ifAvailable:true},

   async lock=>{

    if(!lock)
     throw Error('다른 탭에서 참여 중입니다.');

    if((await who()).user_id !== user)
     throw Error('로그인 계정이 변경되었습니다.');

    let pending = readOddPending();

    if(!pending){

     if(!choice) return;

     await load();

     if(member.user_id !== user)
      throw Error('로그인 계정이 변경되었습니다.');

     if(!state.odd_enabled)
      throw Error('현재 운영 준비 중입니다.');

     const fee = Number(state.odd_next_cost);

     if(
      ![0,50].includes(fee) ||
      Number(state.balance)<fee
     )
      throw Error('참여 조건 및 잔액 확인 필요');

     if(fee>0 && !confirm(
      '도토리 50개 차감 · 정답 보상 '+
      fmt(state.odd_reward)+
      '개 · 오답 시 반환 없음 · 당첨 확률 50%. 참여할까요?'
     )) return;

     pending = {
      action:'odd',
      user_id:user,
      choice,
      request_id:crypto.randomUUID(),
      day:state.odd_day,
      cost:fee
     };

     localStorage.setItem(
      key,
      JSON.stringify(pending)
     );

    }

    let r;

    try{

     r = await json('/api/acorn/games',pending);

    }catch(e){

     if(e.status===409 && [
      'QUOTE_CHANGED',
      'INSUFFICIENT',
      'DISABLED',
      'MEMBER_REQUIRED',
      'INVALID_INPUT'
     ].includes(e.code)){

      localStorage.removeItem(key);
      throw e;

     }

     throw Error(
      e.message+
      ' · 이전 요청 결과 확인 버튼을 이용해주세요.'
     );

    }

    if(
     r.success !== true ||
     r.odd?.request_id !== pending.request_id
    )
     throw Error(
      '처리 결과 확인 필요 · 동일 요청으로 다시 확인해주세요.'
     );

    const o = r.odd;

    localStorage.removeItem(key);

    msg =
     (r.already?'이전 요청 확인: ':'')+
     (o.choice===o.result?'🎉 정답!':'오답')+
     ' · 차감 '+fmt(o.cost)+'개'+
     ' / 지급 '+fmt(o.reward)+'개';

   }

  );

 }catch(e){

  msg = e.message;

 }finally{

  try{

   await load();

  }catch{

   state = null;
   member = null;

  }

  busy = false;
  render();

  if(msg){

   notes(
    (state
    ? '보유 도토리 🌰 '+fmt(state.balance)+'개\n'
    : '')+msg
   );

  }

  if(state){

   const wallet = document.querySelector('.wallet p');

   if(wallet)
    wallet.textContent =
     '🌰 '+fmt(state.balance)+'개';

   const shopBal = $('shop-balance');

   if(shopBal)
    shopBal.textContent =
     '나의 도토리 · 🌰 '+fmt(state.balance)+'개';

  }

 }
}

$('pred-form').onsubmit = e => {

 e.preventDefault();

 if(
  busy ||
  !member ||
  !state?.prediction_enabled
 ) return;

 const title = $('pred-title').value.trim();
 const a = $('pred-a').value.trim();
 const b = $('pred-b').value.trim();

 if(!title || !a || !b || a===b){

  alert('제목과 서로 다른 두 선택지를 입력해주세요.');
  return;

 }

 const signature = JSON.stringify([
  member.user_id,title,a,b
 ]);

 if(
  !createPending ||
  createPending.signature !== signature
 ){

  createPending = {
   signature,
   id:crypto.randomUUID()
  };

 }

 act({
  action:'create',
  title,
  a,
  b,
  request_id:createPending.id
 });

};

$('odd-refresh').onclick = refresh;
$('pred-refresh').onclick = refresh;

for(const p of [odd,pred]){

 p.addEventListener('toggle',()=>{

  if(p.open) refresh();

 });

}

if(odd.open || pred.open) refresh();

})();

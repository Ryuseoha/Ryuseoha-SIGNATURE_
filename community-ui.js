
(() => {
'use strict';

const old = document.getElementById('community-odd');

if(!old || !document.getElementById('odd-content')) return;
if(document.getElementById('fast-odd')) return;

const panel = old.cloneNode(false);
panel.id = 'fast-odd';
panel.hidden = false;

panel.append(
 old.querySelector('summary').cloneNode(true)
);

const box = document.createElement('div');
box.className = 'poster-wrap community-wrap';

box.innerHTML = `
<style>
#fast-odd button{
 width:100%;
 padding:15px;
 margin:6px 0;
 border:1px solid #c6a36b;
 border-radius:14px;
 background:#e8cb92;
 color:#302419;
 font:inherit;
 font-weight:bold;
}
#fast-odd button:disabled{
 opacity:.45;
}
#fast-odd .fast-grid{
 display:grid;
 grid-template-columns:1fr 1fr;
 gap:10px;
}
#fast-dice{
 font-size:48px;
 text-align:center;
 margin:18px;
}
#fast-dice.rolling{
 animation:fastRoll .35s infinite;
}
@keyframes fastRoll{
 0%{transform:rotate(-15deg)}
 50%{transform:rotate(15deg) scale(1.1)}
 100%{transform:rotate(-15deg)}
}
</style>

<h2>🎲 류플단 홀짝 게임</h2>

<p id="fast-balance">잔액 조회 중</p>

<p id="fast-free">무료 참여 확인 중</p>

<div id="fast-dice">🎲</div>

<h2 id="fast-prize">정답 시 500개 지급</h2>

<p id="fast-cost"></p>

<div class="fast-grid">
<button id="fast-odd-btn" disabled>홀</button>
<button id="fast-even-btn" disabled>짝</button>
</div>

<p id="fast-result" role="status"></p>

<button id="fast-retry" hidden>
이전 요청 확인
</button>

<button id="fast-refresh">새로고침</button>

<small>
하루 5회 무료 · 이후 50개 차감
· 홀짝 각 50% · 오답 시 반환 없음
</small>
`;

panel.append(box);
old.before(panel);
old.open = false;
old.style.setProperty('display','none','important');

const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString('ko-KR');

let state = null;
let member = null;
let busy = false;

function message(text){
 $('fast-result').textContent = text;
}

async function api(path,body){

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

 const d = await r.json();

 if(!r.ok || d.success === false){

  const e = Error(d.error || '요청 실패');

  e.status = r.status;
  e.code = d.code;

  throw e;
 }

 return d;
}

function key(){
 return 'ryupldan-odd-pending-v2:' +
  member.user_id;
}

function pending(){

 if(!member) return null;

 const raw = localStorage.getItem(key());

 return raw ? JSON.parse(raw) : null;
}

function render(){

 let p = null;
 let storageOK = true;

 try{
  p = pending();
 }catch{
  storageOK = false;
 }

 const fee = Number(state?.odd_next_cost);

 const ready =
  !busy &&
  storageOK &&
  !!member &&
  !!state?.odd_enabled &&
  [0,50].includes(fee) &&
  Number(state.balance) >= fee &&
  !p;

 $('fast-odd-btn').disabled = !ready;
 $('fast-even-btn').disabled = !ready;
 $('fast-refresh').disabled = busy;

 $('fast-retry').hidden = !p;
 $('fast-retry').disabled = busy;

 if(!state) return;

 $('fast-balance').textContent =
  '보유 도토리 🌰 ' +
  fmt(state.balance) + '개';

 $('fast-free').textContent =
  '남은 무료 참여: ' +
  state.odd_free_remaining + '/5회';

 $('fast-prize').textContent =
  '정답 시 🌰 ' +
  fmt(state.odd_reward) + '개 지급';

 $('fast-cost').textContent =
  fee === 0
  ? '이번 참여는 무료입니다.'
  : '이번 참여는 도토리 50개 차감';

 const label = fee === 0 ? '무료' : '50개';

 $('fast-odd-btn').textContent =
  '홀 · ' + label;

 $('fast-even-btn').textContent =
  '짝 · ' + label;
}

async function load(){

 const [m,s] = await Promise.all([
  api('/api/soop/me'),
  api('/api/acorn/games')
 ]);

 if(!m.loggedIn || !m.user_id)
  throw Error('로그인이 필요합니다.');

 member = m;
 state = s;

 const wallet = document.querySelector('.wallet p');

 if(wallet)
  wallet.textContent =
   '🌰 '+fmt(s.balance)+'개';

 const shop = $('shop-balance');

 if(shop)
  shop.textContent =
   '나의 도토리 · 🌰 '+fmt(s.balance)+'개';
}

async function refresh(){

 if(busy) return;

 busy = true;
 render();

 message('불러오는 중...');

 try{

  await load();

  message(
   state.odd_enabled
   ? '홀 또는 짝을 선택해주세요.'
   : '현재 운영 준비 중입니다.'
  );

 }catch(e){

  state = null;
  member = null;

  message(e.message);

 }finally{

  busy = false;
  render();

 }
}

async function play(choice){

 if(busy || !member || !state) return;

 if(!navigator.locks || !crypto.randomUUID){

  message('최신 브라우저에서 이용해주세요.');
  return;

 }

 const user = member.user_id;
 const storageKey = key();

 busy = true;
 render();

 let resultText = '';

 try{

  await navigator.locks.request(
   'ryupldan-odd-v2:'+user,
   {ifAvailable:true},
   async lock => {

    if(!lock)
     throw Error('다른 탭에서 참여 중입니다.');

    let p = pending();

    if(!p){

     if(!choice) return;

     if(!state.odd_enabled)
      throw Error('운영 준비 중입니다.');

     const fee = Number(state.odd_next_cost);

     if(![0,50].includes(fee))
      throw Error('참여 조건 확인 필요');

     if(Number(state.balance)<fee)
      throw Error('도토리가 부족합니다.');

     if(fee>0 && !confirm(
      '50개 차감 · 정답 보상 '+
      fmt(state.odd_reward)+
      '개 · 확률 50% · 오답 시 반환 없음. 참여할까요?'
     )) return;

     p = {
      action:'odd',
      user_id:user,
      choice:choice,
      request_id:crypto.randomUUID(),
      day:state.odd_day,
      cost:fee
     };

     localStorage.setItem(
      storageKey,JSON.stringify(p)
     );
    }

    if(p.user_id !== user)
     throw Error('회원 정보 확인 필요');

    $('fast-dice').classList.add('rolling');

    message('🎲 결과 확인 중...');

    let r;

    try{

     r = await api('/api/acorn/games',p);

    }catch(e){

     if(e.status===409 && [
      'QUOTE_CHANGED',
      'INSUFFICIENT',
      'DISABLED',
      'MEMBER_REQUIRED',
      'INVALID_INPUT'
     ].includes(e.code)){

      localStorage.removeItem(storageKey);

     }

     throw e;
    }

    if(r.success!==true ||
       r.odd?.request_id!==p.request_id)
     throw Error('이전 요청 결과를 확인해주세요.');

    const g = r.odd;

    localStorage.removeItem(storageKey);

    $('fast-dice').classList.remove('rolling');

    const won = g.choice===g.result;

    $('fast-dice').textContent =
     won ? '🎉' : '🎲';

    resultText =
     (won ? '🎉 정답!' : '아쉬워요! 오답')+
     ' · 결과: '+(g.result==='odd'?'홀':'짝')+
     ' · 차감 '+fmt(g.cost)+'개'+
     ' / 지급 '+fmt(g.reward)+'개';

    message(resultText);

   }
  );

 }catch(e){

  resultText = e.message;
  message(resultText);

 }finally{

  $('fast-dice').classList.remove('rolling');

  try{

   await load();

  }catch{

   state = null;
   member = null;

   resultText += ' · 잔액 새로고침 필요';

  }

  busy = false;
  render();

  if(resultText)
   message(resultText);

 }
}

$('fast-odd-btn').onclick =
 ()=>play('odd');

$('fast-even-btn').onclick =
 ()=>play('even');

$('fast-retry').onclick =
 ()=>play(null);

$('fast-refresh').onclick = refresh;

panel.addEventListener('toggle',()=>{
 if(panel.open) refresh();
});

if(panel.open) refresh();

})();


(() => {
'use strict';

const panel=[...document.querySelectorAll('details')]
 .find(x=>x.querySelector(':scope > summary')
 ?.textContent.includes('도토리 선물하기'));

if(!panel||document.getElementById('gift-wrap'))return;

let box=panel.querySelector(':scope > .poster-wrap');

if(!box){
 box=document.createElement('div');
 box.className='poster-wrap';
 panel.append(box);
}

box.id='gift-wrap';

box.innerHTML=`
<style>
#gift-wrap input,#gift-wrap button{
 box-sizing:border-box;
 width:100%;
 margin:6px 0;
 padding:14px;
 border:1px solid #c6a36b;
 border-radius:12px;
 font:inherit;
}
#gift-wrap input{
 background:#21191e;
 color:#fff4e9;
}
#gift-wrap button{
 background:#e8cb92;
 color:#302419;
 font-weight:bold;
}
#gift-wrap button:disabled{
 opacity:.45;
}
#gift-wrap .gift-card{
 background:#38292e;
 border:1px solid #c6a36b88;
 border-radius:15px;
 padding:15px;
 margin:10px 0;
 overflow-wrap:anywhere;
}
#gift-wrap [hidden]{
 display:none!important;
}
#gift-balance,#gift-note{
 color:#f5d29a;
 text-align:center;
}
</style>

<h2>💌 류플단 도토리 선물하기</h2>

<div class="gift-card">
<p>나의 보유 도토리</p>
<h2 id="gift-balance">조회 대기</h2>
</div>

<label>받는 회원 SOOP 아이디</label>
<input id="gift-id"
 maxlength="64"
 autocomplete="off"
 placeholder="받는 회원 아이디">

<button id="gift-lookup">
받는 회원 확인
</button>

<p id="gift-target"></p>

<label>보낼 도토리 수량</label>
<input id="gift-amount"
 type="number"
 min="1" max="100000000" step="1"
 placeholder="보낼 도토리 개수">

<button id="gift-send" disabled>
🎁 도토리 선물 보내기
</button>

<button id="gift-retry" hidden>
이전 선물 요청 확인
</button>

<p id="gift-note" role="status"></p>
<p>선물 수수료 0개</p>
<small>완료된 선물은 자동 취소되지 않습니다.</small>

<button id="gift-refresh">
잔액 및 선물 내역 새로고침
</button>

<h3>💌 보낸·받은 선물 내역</h3>
<div id="gift-history"></div>
`;

const $=id=>document.getElementById(id);
const fmt=n=>Number(n).toLocaleString('ko-KR');

let state=null;
let target=null;
let busy=false;

function note(msg){
 $('gift-note').textContent=msg;
}

async function api(action,data={}){

 const r=await fetch('/api/acorn/games',{
  method:'POST',
  cache:'no-store',
  credentials:'same-origin',
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({action,...data})
 });

 const d=await r.json();

 if(!r.ok||d.success!==true){
  const e=Error(d.error||'요청 실패');
  e.status=r.status;
  e.code=d.code;
  throw e;
 }

 return d;
}

function key(){
 return 'ryupldan-gift-pending-v1:'+state.user_id;
}

function pending(){
 if(!state)return null;
 const raw=localStorage.getItem(key());
 return raw?JSON.parse(raw):null;
}

function render(){

 let p=null;
 let storageOK=true;

 try{
  p=pending();
 }catch{
  storageOK=false;
 }

 $('gift-id').disabled=busy||!!p;
 $('gift-amount').disabled=busy||!!p;
 $('gift-lookup').disabled=busy||!state||!!p;
 $('gift-refresh').disabled=busy;
 $('gift-send').disabled=
  busy||!state||!target||!!p||!storageOK;

 $('gift-retry').hidden=!p;
 $('gift-retry').disabled=busy||!storageOK;

 $('gift-target').textContent=target
  ?'✓ '+target.nickname+' ('+target.recipient+')'
  :'';

 if(!storageOK)
  note('브라우저 저장소를 확인해주세요.');

 $('gift-balance').textContent=state
  ?'🌰 '+BigInt(state.balance).toLocaleString('ko-KR')+'개'
  :'조회 대기';

 const history=$('gift-history');

 history.replaceChildren();

 if(!state)return;

 if(!state.history?.length){
  history.textContent='아직 선물 내역이 없어요.';
  return;
 }

 for(const g of state.history){

  const card=document.createElement('div');
  card.className='gift-card';

  const out=g.direction==='out';
  const title=document.createElement('strong');

  title.textContent=
   (out?'↗ 보낸 선물: ':'↘ 받은 선물: ')+
   (g.other_name||g.other_id);

  const amount=document.createElement('p');

  amount.textContent=
   (out?'-':'+')+fmt(g.amount)+' 도토리';

  amount.style.color=out?'#efaaaa':'#9ed8a7';

  const date=document.createElement('small');

  date.textContent=new Date(g.created_at)
   .toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});

  card.append(title,amount,date);
  history.append(card);

 }
}

async function load(){

 const s=await api('gift_state');

 if(state?.user_id!==s.user_id)
  target=null;

 state=s;

 const wallet=document.querySelector('.wallet p');

 if(wallet)
  wallet.textContent=
   '🌰 '+BigInt(s.balance).toLocaleString('ko-KR')+'개';

}

async function refresh(){

 if(busy)return;

 busy=true;
 render();
 note('불러오는 중...');

 try{
  await load();
  note('받는 회원을 검색해주세요.');
 }catch(e){
  state=null;
  target=null;
  note(e.message);
 }finally{
  busy=false;
  render();
 }

}

$('gift-id').oninput=()=>{
 target=null;
 render();
};

$('gift-lookup').onclick=async()=>{

 if(busy||!state)return;

 const id=$('gift-id').value.trim();

 if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)){
  note('SOOP 아이디를 확인해주세요.');
  return;
 }

 busy=true;
 target=null;
 render();

 try{
  target=await api('gift_lookup',{
   recipient:id
  });
  note('받는 회원을 확인했습니다.');
 }catch(e){
  note(e.message);
 }finally{
  busy=false;
  render();
 }

};

async function send(retry=false){

 if(busy||!state)return;

 if(!navigator.locks||!crypto.randomUUID){
  note('최신 브라우저에서 이용해주세요.');
  return;
 }

 const user=state.user_id;
 const storageKey=key();

 busy=true;
 render();

 try{

  await navigator.locks.request(
   'ryupldan-gift:'+user,
   {ifAvailable:true},
   async lock=>{

    if(!lock)
     throw Error('다른 탭에서 선물 처리 중입니다.');

    let p=pending();

    if(!p){

     if(retry)return;

     if(!target||
        target.recipient!==$('gift-id').value.trim())
      throw Error('받는 회원을 다시 확인해주세요.');

     const qty=Number($('gift-amount').value);

     if(!Number.isSafeInteger(qty)||
        qty<1||qty>100000000)
      throw Error('선물 수량을 확인해주세요.');

     if(BigInt(qty)>BigInt(state.balance))
      throw Error('도토리가 부족합니다.');

     if(!confirm(
      target.nickname+' ('+target.recipient+')에게 '+
      fmt(qty)+'개를 선물할까요?'
     ))return;

     p={
      sender:user,
      recipient:target.recipient,
      amount:qty,
      request_id:crypto.randomUUID()
     };

     localStorage.setItem(
      storageKey,JSON.stringify(p)
     );

    }else if(!retry){
     throw Error('이전 선물 요청부터 확인해주세요.');
    }

    if(p.sender!==user)
     throw Error('회원 정보 확인 필요');

    note('🎁 선물 처리 중...');

    let r;

    try{

     r=await api('gift_send',p);

    }catch(e){

     if(e.status===409&&[
      'GIFT_BALANCE','GIFT_TARGET',
      'GIFT_MEMBER','GIFT_INPUT'
     ].includes(e.code)){
      localStorage.removeItem(storageKey);
     }

     throw e;
    }

    if(r.request_id!==p.request_id)
     throw Error('이전 요청 결과 확인 필요');

    localStorage.removeItem(storageKey);

    target=null;
    $('gift-id').value='';
    $('gift-amount').value='';

    note('🎉 '+fmt(p.amount)+'개 선물 완료!');

    try{
     await load();
    }catch{
     state=null;
     note('선물 완료! 잔액을 다시 조회해주세요.');
    }

   }
  );

 }catch(e){

  note(e.message);

 }finally{

  busy=false;
  render();

 }

}

$('gift-send').onclick=()=>send(false);
$('gift-retry').onclick=()=>send(true);
$('gift-refresh').onclick=refresh;

panel.addEventListener('toggle',()=>{
 if(panel.open)refresh();
});

if(panel.open)refresh();

})();

// 모든 페이지 우측 상단에 로그인 / 회원 버튼을 띄우는 공용 스크립트
// 사용:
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
let expanded = false, list = [], pending = false, loggedOut = false, lastHeartbeat=0;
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
if (document.hidden || pending || loggedOut || Date.now()-lastHeartbeat<4000) return;
pending = true;lastHeartbeat=Date.now();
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
document.addEventListener('visibilitychange',() => { if(!document.hidden){loggedOut=false;heartbeat();} });
window.addEventListener('pageshow',event => { if(event.persisted){loggedOut=false;heartbeat();} });
})();
// 개인 알림함 + Web Push. 기존 도토리·접속자 위젯을 보존.
(function(){
if(window.__ryuNotifications)return;
window.__ryuNotifications=true;
if(/^\/(?:admin-|auth(?:\.html|\/|$)|invite-login|chat-test)/i.test(location.pathname))return;
const API='/api/acorn/data?mode=notifications';
const targets=new Set(['/board.html','/playground.html#community-pred','/playground.html#acorn-gift','/chat.html']);
const category={comment:'댓글',prediction:'승부예측',gift:'도토리 선물',chat_mention:'채팅 태그'};
const el=(tag,cls,content)=>{
const node=document.createElement(tag);if(cls)node.className=cls;
if(content!==undefined)node.textContent=content;return node;
};
const createLink=(rel,href,extras={})=>{
if(document.querySelector('link[rel="'+rel+'"]'))return;
const l=el('link');l.rel=rel;l.href=href;Object.assign(l,extras);document.head.append(l);
};
createLink('manifest','/manifest.webmanifest');
createLink('apple-touch-icon','/push-icon-192.png');
const style=el('style');
style.textContent=`
.rnot-bell{position:relative;box-sizing:border-box;display:grid;place-items:center;flex:none;width:35px;height:35px;padding:0;border-radius:10px;border:1px solid #dbe3ea;background:#fff;color:#223344;cursor:pointer}
.rnot-bell svg{width:20px;height:20px;display:block}
.rnot-bell:focus-visible,.rnot-ui button:focus-visible,.rnot-ui a:focus-visible{outline:2px solid #526b88;outline-offset:2px}
.rnot-badge{position:absolute;right:-6px;top:-6px;border:2px solid #fff;background:#d92d46;color:white;border-radius:20px;font:750 10px/16px system-ui,sans-serif;min-width:16px;height:16px;padding:0 3px;box-sizing:content-box;white-space:nowrap}
.rnot-badge[hidden],.rnot-ui[hidden],.rnot-ui [hidden]{display:none!important}
#portal-auth.rnot-auth{display:flex!important;align-items:center;gap:7px;overflow:visible!important}
#portal-auth.rnot-auth>#authWidget,#portal-auth.rnot-auth>.login{min-width:0;flex:1 1 auto}
.rnot-bell.rnot-fixed{position:fixed;top:12px;z-index:10001}
.rnot-ui{box-sizing:border-box;position:fixed;right:12px;top:64px;z-index:10002;width:min(365px,calc(100vw - 24px));max-height:calc(100dvh - 85px);background:#fff;color:#223344;border:1px solid #dbe3ea;border-radius:14px;box-shadow:0 14px 44px #22334436;font:500 13px/1.5 system-ui,sans-serif;text-align:left;overflow:auto;overscroll-behavior:contain}
.rnot-ui *{box-sizing:border-box}
.rnot-head{display:flex;align-items:center;gap:9px;padding:14px 15px;border-bottom:1px solid #e6ebef;position:sticky;top:0;background:#fff;z-index:1}
.rnot-head strong{font-size:16px;color:#223344;flex:1}
.rnot-head button,.rnot-more,.rnot-toggle{border:0;background:#edf2f6;color:#3e586e;padding:7px 9px;font:700 11px/1.4 system-ui,sans-serif;border-radius:7px;cursor:pointer;white-space:nowrap}
.rnot-head .rnot-close{font-size:18px;padding:1px 7px;background:transparent}
.rnot-head button:disabled,.rnot-toggle:disabled{opacity:.5;cursor:default}
.rnot-settings{background:#f5f8fa;display:flex;align-items:center;gap:9px;padding:11px 15px;border-bottom:1px solid #e6ebef}
.rnot-settings>div{min-width:0;flex:1}
.rnot-settings strong{color:#223344;font-size:12px;display:block}
.rnot-settings span{display:block;color:#697e8d;font-size:11px;overflow-wrap:anywhere;line-height:1.4}
.rnot-toggle{border:1px solid #d5e0e7;background:#fff}
.rnot-toggle[data-enabled="true"]{color:#28795b;background:#e6f5ee;border-color:#cbebdd}
.rnot-chat-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 15px;color:#38536a;background:#f1f5f9;text-decoration:none;border-bottom:1px solid #dbe3ea;font-weight:700}
.rnot-chat-count,.ryu-chat-unread{display:inline-block;margin-left:5px;background:#d92d46;color:#fff;font:750 10px/18px system-ui,sans-serif;padding:0 5px;border-radius:12px;vertical-align:middle;white-space:nowrap}
.rnot-chat-count[hidden],.ryu-chat-unread[hidden],.rnot-chat-row[hidden]{display:none!important}
.rnot-list{list-style:none;margin:0;padding:0}
.rnot-list li{border-bottom:1px solid #e7edf1}
.rnot-item{display:grid;grid-template-columns:9px minmax(0,1fr);gap:8px;width:100%;padding:12px 14px;text-align:left;color:#223344;text-decoration:none;white-space:normal}
.rnot-item:hover{background:#f0f5f8}
.rnot-item[data-unread="true"]{background:#f2f6f9}
.rnot-dot{margin-top:5px;width:7px;height:7px;border-radius:50%;background:transparent}
.rnot-item[data-unread="true"] .rnot-dot{background:#d92d46}
.rnot-info{min-width:0}
.rnot-meta{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#687f91;font-size:10px;line-height:1.3}
.rnot-info strong{display:block;margin:4px 0 2px;font-size:13px;line-height:1.4;overflow-wrap:anywhere}
.rnot-info p{margin:0;color:#667a8b;font-size:12px;overflow-wrap:anywhere}
.rnot-empty{padding:22px 15px;text-align:center;color:#697e8d;margin:0;font-size:12px;line-height:1.6}
.rnot-empty a{color:#405e77;text-decoration:underline}
.rnot-more{display:block;margin:10px auto}
@media(max-width:380px){.rnot-bell{width:31px;height:31px}.rnot-bell svg{width:18px;height:18px}#portal-auth.rnot-auth{gap:5px}.rnot-head{padding:12px 11px}.rnot-ui{right:8px;width:calc(100vw - 16px)}}
`;
document.head.append(style);
let panel,bell,badge,listing,empty,markAll,more,settings,toggle,settingState,chatRow,chatCount;
let chatBusy=false,chatGuest=false,lastChatCheck=0,lastNoticeCheck=0;
let items=[],unread=0,hasMore=false,opened=false,guest=false,loading=false,deviceBusy=false,deviceEnabled=false;
let registration=null,publicKey=null;
const supported=()=>window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function pos(){
if(!bell||!panel)return;
if(bell.classList.contains('rnot-fixed')){
const a=document.getElementById('authWidget');
const w=a?.getBoundingClientRect().width||85;
bell.style.right=(Math.min(w,innerWidth-65)+20)+'px';
}
const box=bell.getBoundingClientRect();
const top=Math.max(10,box.bottom+9);
panel.style.top=top+'px';panel.style.maxHeight='calc(100dvh - '+(top+12)+'px)';
}
function updateBadge(){
badge.hidden=unread<=0;badge.textContent=unread>99?'99+':String(unread);
bell.setAttribute('aria-label',unread?'알림 '+unread+'개':'알림');
markAll.disabled=unread<=0||guest;
}
function renderChatCount(count,allowed){
const n=Math.max(0,Number(count)||0);
if(chatRow){chatRow.hidden=!allowed;chatCount.hidden=!n;chatCount.textContent=n>99?'99+':String(n);}
for(const a of document.querySelectorAll('a[href="/chat.html"]')){
if(a===chatRow)continue;
let b=a.querySelector('.ryu-chat-unread');
if(!b&&allowed&&n){b=el('span','ryu-chat-unread');a.append(b);}
if(b){b.hidden=!allowed||!n;b.textContent=n>99?'99+':String(n);b.setAttribute('aria-label','안 읽은 채팅 '+n+'개');}
}
}
async function refreshChat(force=false){
if(chatBusy||document.hidden||(!force&&(chatGuest||Date.now()-lastChatCheck<4000)))return;
chatBusy=true;lastChatCheck=Date.now();
const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
try{
const r=await fetch('/api/acorn/games?chat=1&view=status',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
if(r.status===401){chatGuest=true;renderChatCount(0,false);return;}
chatGuest=false;
if(!r.ok)return;
const d=await r.json();
if(d.success===true&&Number.isFinite(Number(d.unread)))renderChatCount(d.unread,true);
}catch{}finally{clearTimeout(timer);chatBusy=false;}
}
function time(v){
const dt=new Date(v);if(!Number.isFinite(dt.getTime()))return '';
return new Intl.DateTimeFormat('ko-KR',{month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Asia/Seoul'}).format(dt);
}
async function api(body,offset){
const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
try{
const r=await fetch(API+(offset?'&offset='+offset:''),{
method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',
...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:controller.signal
});
if(r.status===401){let e=Error('로그인이 필요합니다.');e.status=401;throw e}
const data=await r.json();
if(!r.ok||!data.success)throw Error(data?.error||'알림 정보를 확인할 수 없어요.');
return data;
}finally{clearTimeout(timer)}
}
function render(message){
updateBadge();listing.replaceChildren();
settings.hidden=guest;
if(guest)renderChatCount(0,false);
more.hidden=guest||!hasMore;more.disabled=loading;
empty.replaceChildren();
if(guest){
empty.append(document.createTextNode('로그인 후 나의 알림을 확인해 주세요. '));
const a=el('a','', '로그인');a.href='/auth.html?returnUrl='+encodeURIComponent(location.pathname+location.search);empty.append(a);
empty.hidden=false;return;
}
for(const n of items){
if(!targets.has(n.target))continue;
const li=el('li'),a=el('a','rnot-item'),dot=el('span','rnot-dot');
a.href=n.target;a.dataset.unread=String(!n.read_at);
const body=el('div','rnot-info'),meta=el('div','rnot-meta');
meta.append(el('span','',category[n.kind]||'알림'),el('span','',time(n.created_at)));
body.append(meta,el('strong','',n.title||'새로운 알림'),el('p','',n.body||''));
a.append(dot,body);li.append(a);listing.append(li);
a.addEventListener('click',async evt=>{
if(evt.ctrlKey||evt.metaKey||evt.shiftKey||evt.altKey)return;
evt.preventDefault();
if(!n.read_at){
try{await api({action:'read',id:n.id});n.read_at=new Date().toISOString();unread=Math.max(0,unread-1);updateBadge()}catch{}
}
location.href=n.target;
});
}
empty.hidden=items.length>0;
empty.textContent=message||'아직 새로운 알림이 없어요.';
}
async function refresh(append=false,force=false){
if(loading||document.hidden||(!append&&!force&&(guest||Date.now()-lastNoticeCheck<4000)))return;
loading=true;lastNoticeCheck=Date.now();
try{
const offset=append?items.length:0;
const d=await api(null,offset);
guest=false;unread=Math.max(0,Number(d.unread)||0);
if(append){
const known=new Set(items.map(x=>x.id));items.push(...d.items.filter(x=>!known.has(x.id)));
hasMore=d.hasMore;
}else{
const prior=items.slice(50),known=new Set(d.items.map(x=>x.id));
items=[...d.items,...(d.hasMore?prior.filter(x=>!known.has(x.id)):[])];
if(!prior.length)hasMore=d.hasMore;
if(!d.hasMore)hasMore=false;
}
if(opened)render();else updateBadge();
}catch(e){
if(e.status===401){guest=true;unread=0;items=[];hasMore=false;if(opened)render();else updateBadge();}
else if(opened&&!items.length)render('알림을 불러오지 못했어요. 잠시 후 다시 확인해 주세요.');
}finally{loading=false;if(more)more.disabled=false}
}
function setDevice(enabled,msg,disabled=false){
deviceEnabled=enabled;toggle.dataset.enabled=String(enabled);
toggle.textContent=enabled?'푸시 끄기':'푸시 켜기';
toggle.disabled=disabled;settingState.textContent=msg;
}
async function prepareDevice(){
if(guest||deviceBusy)return;
if(!supported()){
setDevice(false,'Chrome 등 지원 브라우저에서 이용해 주세요. iPhone/iPad는 홈 화면에 추가 후 이용할 수 있어요.',true);return;
}
if(Notification.permission==='denied'){
setDevice(false,'브라우저의 사이트 알림 권한을 허용해 주세요.',true);return;
}
deviceBusy=true;setDevice(false,'기기 설정 확인 중…',true);
try{
// Registration and public key may be prepared before permission, but
// permission and subscription are requested only from the explicit button.
registration=await navigator.serviceWorker.register('/push-sw.js',{scope:'/'});
registration=await navigator.serviceWorker.ready;
const d=await api({action:'settings'});publicKey=d.publicKey;
const sub=await registration.pushManager.getSubscription();
if(Notification.permission==='granted'&&sub){
const st=await api({action:'device_status',endpoint:sub.endpoint});
setDevice(!!st.enabled,st.enabled?'이 기기로 알림을 받고 있어요.':'이 기기에서 푸시 알림을 받을 수 있어요.');
}else setDevice(false,'사이트를 닫아도 알림을 받을 수 있어요.');
}catch{setDevice(false,'기기 연결을 확인한 뒤 다시 시도해 주세요.')}
finally{deviceBusy=false}
}
function keyBytes(key){
const pad='='.repeat((4-key.length%4)%4),raw=atob((key+pad).replace(/-/g,'+').replace(/_/g,'/'));
return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function toggleDevice(){
if(deviceBusy||guest||!supported())return;
deviceBusy=true;toggle.disabled=true;
try{
if(deviceEnabled){
const sub=await registration?.pushManager.getSubscription();
if(sub){await api({action:'unsubscribe',endpoint:sub.endpoint});await sub.unsubscribe();}
setDevice(false,'이 기기의 푸시 알림을 껐어요.');return;
}
// Important: the permission prompt is initiated in the click handler.
const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
if(permission!=='granted'){
setDevice(false,permission==='denied'?'사이트 알림 권한을 허용해 주세요.':'알림 허용이 필요해요.',permission==='denied');return;
}
if(!registration){
await navigator.serviceWorker.register('/push-sw.js',{scope:'/'});registration=await navigator.serviceWorker.ready;
}
if(!publicKey)publicKey=(await api({action:'settings'})).publicKey;
const bytes=keyBytes(publicKey);
let sub=await registration.pushManager.getSubscription();
if(sub?.options?.applicationServerKey){
const old=new Uint8Array(sub.options.applicationServerKey);
if(old.length!==bytes.length||old.some((v,i)=>v!==bytes[i])){await sub.unsubscribe();sub=null;}
}
if(!sub)sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
await api({action:'subscribe',subscription:sub.toJSON()});
setDevice(true,'이 기기로 알림을 받고 있어요.');
}catch(e){setDevice(deviceEnabled,e?.message||'푸시 알림 설정에 실패했어요.')}
finally{deviceBusy=false;if(Notification.permission!=='denied')toggle.disabled=false}
}
function close(){
opened=false;panel.hidden=true;bell.setAttribute('aria-expanded','false');
}
async function open(){
if(opened){close();return;}
opened=true;panel.hidden=false;bell.setAttribute('aria-expanded','true');
render('알림 확인 중…');pos();refreshChat(true);await refresh(false,true);if(opened&&!guest)prepareDevice();
}
function init(){
bell=el('button','rnot-bell');bell.type='button';bell.setAttribute('aria-expanded','false');bell.setAttribute('aria-controls','ryuNotificationPanel');
const ns='http://www.w3.org/2000/svg';
const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');
const p=document.createElementNS(ns,'path');p.setAttribute('d','M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4');svg.append(p);
badge=el('span','rnot-badge');badge.hidden=true;bell.append(svg,badge);bell.addEventListener('click',open);
const portal=document.getElementById('portal-auth');
if(portal){
// Existing portal pages move the login anchor with replaceChildren() on
// DOMContentLoaded. Preserve the bell even if that handler runs later.
const attachBell=()=>{
portal.classList.add('rnot-auth');
if(bell.parentNode!==portal)portal.append(bell);
};
attachBell();
document.addEventListener('DOMContentLoaded',attachBell,{once:true});
if(typeof MutationObserver==='function'){
new MutationObserver(attachBell).observe(portal,{childList:true});
}
}
else{bell.classList.add('rnot-fixed');document.body.append(bell);setTimeout(pos,500)}
panel=el('section','rnot-ui');panel.id='ryuNotificationPanel';panel.hidden=true;panel.setAttribute('aria-label','나의 알림함');
const top=el('div','rnot-head'),closeButton=el('button','rnot-close','×');closeButton.type='button';closeButton.setAttribute('aria-label','알림함 닫기');closeButton.addEventListener('click',()=>{close();bell.focus()});
markAll=el('button','','모두 읽음');markAll.type='button';markAll.addEventListener('click',async()=>{
markAll.disabled=true;
try{await api({action:'read_all'});items.forEach(n=>{n.read_at=n.read_at||new Date().toISOString()});unread=0;render();await refresh()}catch{markAll.disabled=false}
});
top.append(el('strong','','알림'),markAll,closeButton);
settings=el('div','rnot-settings');const settingCopy=el('div');settingState=el('span','','내 기기로 알림 받기');
settingCopy.append(el('strong','','휴대폰 푸시 알림'),settingState);
toggle=el('button','rnot-toggle','푸시 켜기');toggle.type='button';toggle.addEventListener('click',toggleDevice);
settings.append(settingCopy,toggle);
listing=el('ul','rnot-list');empty=el('p','rnot-empty','알림 확인 중…');
more=el('button','rnot-more','지난 알림 더 보기');more.type='button';more.hidden=true;more.addEventListener('click',()=>refresh(true));
chatRow=el('a','rnot-chat-row');chatRow.href='/chat.html';chatRow.hidden=true;chatCount=el('span','rnot-chat-count');chatCount.hidden=true;chatRow.append(el('span','','실시간 채팅 · 안 읽은 메시지'),chatCount);
panel.append(top,settings,chatRow,listing,empty,more);document.body.append(panel);updateBadge();
document.addEventListener('click',e=>{if(opened&&!panel.contains(e.target)&&!bell.contains(e.target))close()});
document.addEventListener('keydown',e=>{if(opened&&e.key==='Escape'){close();bell.focus()}});
window.addEventListener('resize',pos);
window.addEventListener('scroll',()=>{if(opened)pos()},{passive:true});
if('ResizeObserver' in window){const a=document.getElementById('authWidget');if(a)new ResizeObserver(pos).observe(a)}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){guest=false;chatGuest=false;refresh();refreshChat()}});
window.addEventListener('pageshow',e=>{if(e.persisted){guest=false;chatGuest=false;refresh();refreshChat();}});
refresh();refreshChat();setInterval(()=>{if(!guest)refresh()},35000);setInterval(()=>refreshChat(),30000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

// SOOP VOD: open the official embed player within the current page.
// Works for homepage cards, Excel archive and dynamically rendered board links.
(function(){
  if(window.__ryuVodPlayer)return;
  window.__ryuVodPlayer=true;
  if(/^\/(?:admin-|auth(?:\.html|\/|$)|invite-login|chat-test)/i.test(location.pathname))return;
  const allowedHosts=new Set(['vod.sooplive.com','vod.sooplive.co.kr']);
  function getVod(href){
    try{
      const u=new URL(href,location.href);
      if(u.protocol!=='https:'||u.username||u.password||u.port||!allowedHosts.has(u.hostname))return null;
      const m=u.pathname.match(/^\/player\/(\d{1,20})(?:\/(catch|embed))?\/?$/i);
      if(!m)return null;
      const isCatch=m[2]?.toLowerCase()==='catch'||u.searchParams.get('type')==='catch';
      const embed=new URL('https://vod.sooplive.com/player/'+m[1]+'/embed');
      embed.searchParams.set('showChat','false');
      embed.searchParams.set('autoPlay','true');
      embed.searchParams.set('mutePlay','false');
      if(isCatch)embed.searchParams.set('type','catch');
      // Keep the original public link for an unavailable/private video.
      const original=new URL('https://vod.sooplive.com/player/'+m[1]+(isCatch?'/catch':''));
      if(/^\d+$/.test(u.searchParams.get('start')||''))original.searchParams.set('start',u.searchParams.get('start'));
      return {embed:embed.href,original:original.href,isCatch};
    }catch{return null}
  }
  function node(tag,cls,txt){
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(txt!==undefined)n.textContent=txt;
    return n;
  }
  const style=node('style');
  style.textContent=`
    .ryu-vod-dialog{box-sizing:border-box;width:min(940px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);background:#fff;color:#223344;border:1px solid #dbe3ea;border-radius:15px;padding:0;overflow:auto;position:fixed;inset:0;margin:auto;z-index:12000;box-shadow:0 18px 65px #0007;font:500 13px/1.5 system-ui,sans-serif}
    .ryu-vod-dialog[open]{display:block}
    .ryu-vod-dialog:not([open]){display:none}
    .ryu-vod-dialog::backdrop{background:#14202cd9;backdrop-filter:blur(5px)}
    .ryu-vod-dialog[data-catch="true"]{width:min(430px,calc(100vw - 24px))}
    .ryu-vod-head{display:flex;align-items:center;justify-content:space-between;padding:12px 15px;gap:10px;min-height:54px}
    .ryu-vod-head>div{min-width:0;flex:1}
    .ryu-vod-title{font-weight:750;font-size:15px;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ryu-vod-platform{color:#647b8d;font-size:10px;letter-spacing:.07em;font-weight:650;margin:0 0 2px}
    .ryu-vod-close{width:35px;height:35px;flex:none;display:grid;place-items:center;border:1px solid #dbe3ea;background:#f3f6f8;color:#223344;border-radius:9px;font:400 25px/1 system-ui,sans-serif;cursor:pointer}
    .ryu-vod-stage{aspect-ratio:16/9;max-height:calc(100dvh - 145px);width:100%;background:#10161b;position:relative;min-height:100px;overflow:hidden}
    .ryu-vod-dialog[data-catch="true"] .ryu-vod-stage{aspect-ratio:9/16;max-height:calc(100dvh - 145px)}
    .ryu-vod-stage iframe{display:block;border:0;position:absolute;inset:0;width:100%;height:100%;background:#10161b}
    .ryu-vod-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 15px;flex-wrap:wrap}
    .ryu-vod-note{font-size:11px;color:#647b8d;line-height:1.5;margin:0;flex:1;min-width:130px}
    .ryu-vod-external{white-space:nowrap;background:#eaf0f5;border:1px solid #dbe3ea;padding:7px 10px;border-radius:7px;color:#405e77;text-decoration:none;font-size:12px;font-weight:700}
    .ryu-vod-close:focus-visible,.ryu-vod-external:focus-visible{outline:2px solid #526b88;outline-offset:2px}
    @media(max-width:460px){.ryu-vod-dialog{width:calc(100vw - 16px);max-width:calc(100vw - 16px);border-radius:12px}.ryu-vod-head{padding:9px 10px}.ryu-vod-title{font-size:13px}.ryu-vod-foot{padding:9px 10px}.ryu-vod-note{font-size:10px}}
  `;
  document.head.append(style);
  let dialog,stage,title,external,closeButton,trigger=null,previousOverflow='';
  function clearPlayer(){
    if(stage)stage.replaceChildren();
    document.body.style.overflow=previousOverflow;
    if(trigger?.isConnected)trigger.focus({preventScroll:true});
    trigger=null;
  }
  function closePlayer(){
    if(!dialog?.open)return;
    // Removing the iframe immediately stops playback and sound.
    stage.replaceChildren();
    dialog.close();
  }
  function init(){
    if(dialog)return true;
    dialog=node('dialog','ryu-vod-dialog');
    // Older browsers without native modal support continue opening SOOP links.
    if(typeof dialog.showModal!=='function'){dialog=null;return false;}
    dialog.setAttribute('aria-labelledby','ryuVodTitle');
    const head=node('header','ryu-vod-head'),copy=node('div');
    title=node('h2','ryu-vod-title','SOOP 영상');title.id='ryuVodTitle';
    copy.append(node('p','ryu-vod-platform','SOOP VOD'),title);
    closeButton=node('button','ryu-vod-close','×');closeButton.type='button';
    closeButton.setAttribute('aria-label','영상 닫기');
    closeButton.addEventListener('click',closePlayer);
    head.append(copy,closeButton);
    stage=node('div','ryu-vod-stage');
    const foot=node('footer','ryu-vod-foot');
    const note=node('p','ryu-vod-note','재생이 안 되는 영상은 SOOP에서 열어주세요.');
    external=node('a','ryu-vod-external','SOOP에서 열기 ↗');
    external.target='_blank';external.rel='noopener noreferrer';
    foot.append(note,external);
    dialog.append(head,stage,foot);document.body.append(dialog);
    dialog.addEventListener('cancel',e=>{e.preventDefault();closePlayer()});
    dialog.addEventListener('close',clearPlayer);
    dialog.addEventListener('click',e=>{if(e.target===dialog){
      const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closePlayer();
    }});
    return true;
  }
  function openPlayer(vod,anchor){
    if(!init())return false;
    if(dialog.open)return false;
    const name=(anchor.getAttribute('aria-label')||anchor.textContent||'SOOP 영상').replace(/\s+/g,' ').trim().slice(0,150);
    title.textContent=name||'SOOP 영상';external.href=vod.original;
    dialog.dataset.catch=String(vod.isCatch);
    const frame=node('iframe');
    frame.title=name||'SOOP VOD 플레이어';
    frame.src=vod.embed;
    frame.setAttribute('allow','autoplay; fullscreen; encrypted-media; picture-in-picture');
    frame.setAttribute('allowfullscreen','');
    frame.referrerPolicy='strict-origin-when-cross-origin';
    trigger=anchor;previousOverflow=document.body.style.overflow;
    try{dialog.showModal();}
    catch{trigger=null;stage.replaceChildren();return false;}
    document.body.style.overflow='hidden';
    stage.replaceChildren(frame);
    closeButton.focus({preventScroll:true});
    return true;
  }
  document.addEventListener('click',e=>{
    if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    const a=e.target instanceof Element?e.target.closest('a[href]'):null;
    if(!a||a.classList.contains('ryu-vod-external')||a.hasAttribute('download'))return;
    const vod=getVod(a.getAttribute('href'));
    if(!vod)return;
    if(openPlayer(vod,a))e.preventDefault();
  });
})();

'use strict';
const crypto=require('crypto');
const SITE='https://ryuseoha-signature.vercel.app';
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kinds=['omok','yut'];
const names={'-1':'빽도',1:'도',2:'개',3:'걸',4:'윷',5:'모'};
function error(code){const e=new Error(code);e.code=code;throw e;}
function initial(kind){
  if(kind==='omok')return {turn:1,finished:false,winner:null,reason:null,board:Array(225).fill(0),moves:0,last:null};
  if(kind==='yut')return {turn:1,finished:false,winner:null,reason:null,pieces:[Array(4).fill('S'),Array(4).fill('S')],trails:[['S','S','S','S'].map(x=>[x]),['S','S','S','S'].map(x=>[x])],phase:'roll',roll:null,last:null};
  error('MP_INVALID');
}
function omok(s,seat,b){
  if(b.action!=='place'||!Number.isInteger(b.row)||!Number.isInteger(b.col)||b.row<0||b.row>=15||b.col<0||b.col>=15)error('MP_INVALID');
  const i=b.row*15+b.col,board=s.board.slice();
  if(board[i]!==0)error('MP_OCCUPIED');
  board[i]=seat;
  let win=false;
  for(const [dr,dc] of [[1,0],[0,1],[1,1],[1,-1]]){
    let n=1;
    for(const dir of [-1,1]){
      let r=b.row+dr*dir,c=b.col+dc*dir;
      while(r>=0&&r<15&&c>=0&&c<15&&board[r*15+c]===seat){n++;r+=dr*dir;c+=dc*dir;}
    }
    if(n>=5)win=true;
  }
  const moves=s.moves+1,finished=win||moves===225;
  return {...s,board,moves,turn:finished?seat:3-seat,finished,winner:win?seat:null,reason:win?'five':finished?'draw':null,last:{seat,row:b.row,col:b.col}};
}
// Trace every traversed space: a backdo reverses the actual last step, including shortcuts.
function trace(pos,steps){
  let route=pos==='O5'?'A':pos==='O10'||pos==='C'?'B':null;
  const path=[];
  for(let i=0;i<steps;i++){
    if(pos==='F')break;
    if(pos==='S')pos='O1';
    else if(i===0&&route==='A'&&pos==='O5')pos='A1';
    else if(i===0&&route==='B'&&pos==='O10')pos='B1';
    else if(pos==='C')pos=route==='A'?'A3':'B3';
    else if(/^O\d+$/.test(pos)){
      const n=Number(pos.slice(1));pos=n===19?'F':'O'+(n+1);
    }else{
      switch(pos){
        case 'A1':pos='A2';route='A';break;
        case 'A2':pos='C';route='A';break;
        case 'A3':pos='A4';route='A';break;
        case 'A4':pos='O15';break;
        case 'B1':pos='B2';route='B';break;
        case 'B2':pos='C';route='B';break;
        case 'B3':pos='B4';route='B';break;
        case 'B4':pos='F';break;
        default:error('MP_INVALID');
      }
    }
    path.push(pos);
  }
  return path;
}
function advance(pos,steps){return trace(pos,steps).at(-1)||pos;}
// Existing rooms (before this update) have positions but no route history.
// Recover a valid canonical approach for those pieces; new moves store the exact route.
function fallbackTrail(pos){
  const outer=['S',...Array.from({length:19},(_,i)=>'O'+(i+1))];
  const a=[...outer.slice(0,6),'A1','A2','C','A3','A4'];
  const b=[...outer.slice(0,11),'B1','B2','C','B3','B4'];
  if(pos==='F')return ['F'];
  for(const path of [outer,b,a]){const at=path.indexOf(pos);if(at>=0)return path.slice(0,at+1);}
  error('MP_INVALID');
}
function trailsOf(s){
  return s.pieces.map((team,t)=>team.map((p,i)=>{
    const path=s.trails?.[t]?.[i];
    return Array.isArray(path)&&path.length>0&&path.length<=64&&path.at(-1)===p?path.slice():fallbackTrail(p);
  }));
}
function yut(s,seat,b,randomInt=crypto.randomInt){
  if(b.action==='roll'){
    if(s.phase!=='roll')error('MP_PHASE');
    const faces=Array.from({length:4},()=>randomInt(2));
    const sum=faces.reduce((a,x)=>a+x,0),steps=sum===1&&faces[0]===1?-1:sum||5;
    const roll={faces,steps,name:names[steps]};
    if(steps===-1&&!s.pieces[seat-1].some(p=>p!=='S'&&p!=='F'))
      return {...s,turn:3-seat,phase:'roll',roll:null,last:{type:'pass',seat,...roll}};
    return {...s,phase:'move',roll,last:{type:'roll',seat,...roll}};
  }
  if(b.action!=='move'||s.phase!=='move'||!s.roll)error('MP_PHASE');
  if(!Number.isInteger(b.piece)||b.piece<0||b.piece>3)error('MP_INVALID');
  const own=s.pieces[seat-1].slice(),op=s.pieces[2-seat].slice(),from=own[b.piece];
  const back=s.roll.steps===-1;
  if(from==='F'||(back&&from==='S'))error('MP_INVALID');
  const trails=trailsOf(s),ownTrails=trails[seat-1],opTrails=trails[2-seat];
  const moving=from==='S'?[b.piece]:own.map((p,i)=>p===from?i:-1).filter(i=>i>=0);
  let path=ownTrails[b.piece].slice();
  if(back){if(path.length<2)error('MP_INVALID');path.pop();}
  else path.push(...trace(from,s.roll.steps));
  const to=path.at(-1);
  for(const i of moving){own[i]=to;ownTrails[i]=path.slice();}
  // When a group joins another own piece, the arriving route is shared by the stack.
  if(to!=='S'&&to!=='F')for(let i=0;i<own.length;i++)if(own[i]===to)ownTrails[i]=path.slice();
  let captured=0;
  if(to!=='F'&&to!=='S')for(let i=0;i<op.length;i++)if(op[i]===to){captured++;op[i]='S';opTrails[i]=['S'];}
  const finished=own.every(p=>p==='F');
  const extra=!finished&&(s.roll.steps>=4||captured>0);
  const pieces=seat===1?[own,op]:[op,own];
  return {...s,pieces,trails,turn:finished||extra?seat:3-seat,phase:'roll',roll:null,
    finished,winner:finished?seat:null,reason:finished?'home':null,
    last:{type:'move',seat,from,to,pieces:moving.map(i=>i+1),steps:s.roll.steps,name:s.roll.name,faces:s.roll.faces,captured,extra}};
}
function next(room,body,randomInt){
  if(room.status!=='playing')error('MP_CLOSED');
  const s=room.state,seat=room.seat;
  if(![1,2].includes(seat)||s.finished||s.turn!==seat)error('MP_TURN');
  if(room.kind==='omok')return omok(s,seat,body);
  if(room.kind==='yut')return yut(s,seat,body,randomInt);
  error('MP_INVALID');
}

const messages={
 MP_MEMBER:'회원 등록 후 이용해주세요.',MP_ACTIVE:'이미 참여 중인 방이 있어요.',MP_INVALID:'게임 입력을 확인해주세요.',MP_MISSING:'방을 찾을 수 없어요.',
 MP_CLOSED:'이미 시작했거나 종료된 방입니다.',MP_FORBIDDEN:'참가자만 이용할 수 있어요.',MP_STALE:'상태가 변경됐어요. 다시 확인해주세요.',
 MP_TURN:'상대방 차례예요.',MP_OCCUPIED:'이미 돌이 놓인 자리예요.',MP_PHASE:'윷 던지기 또는 말 이동 순서를 확인해주세요.'
};

async function handler({req,res,user,url,key,b,fail}){
  async function rpc(action,data){
    const r=await fetch(url.replace(/\/$/,'')+'/rest/v1/rpc/acorn_multiplayer_v1',{
      method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({p_user:user,p_action:action,p_data:data})
    });
    const d=await r.json();
    if(!r.ok){if(Object.hasOwn(messages,d.message))error(d.message);error('MP_SERVER');}
    if(d?.success!==true)error('MP_SERVER');
    return d;
  }
  try{
    const q=new URL(req.url||'/',SITE).searchParams;
    if(req.method==='GET'){
      const id=req.query?.room??q.get('room');
      if(id===null||id===undefined||id==='')return res.json(await rpc('lobby',{}));
      if(typeof id!=='string'||!ID.test(id))error('MP_INVALID');
      return res.json(await rpc('get',{id}));
    }
    const action=b.action;
    if(action==='create'){
      if(!kinds.includes(b.kind))error('MP_INVALID');
      return res.json(await rpc('create',{kind:b.kind,state:initial(b.kind)}));
    }
    if(typeof b.id!=='string'||!ID.test(b.id))error('MP_INVALID');
    if(action==='join'||action==='leave')return res.json(await rpc(action,{id:b.id}));
    if(!['place','roll','move'].includes(action)||!Number.isInteger(b.version)||b.version<0||b.version>999999999)error('MP_INVALID');
    const {room}=await rpc('get',{id:b.id});
    if(room.version!==b.version)error('MP_STALE');
    const state=next(room,b);
    return res.json(await rpc('commit',{id:b.id,version:b.version,state}));
  }catch(e){
    if(Object.hasOwn(messages,e.code))return fail(409,messages[e.code],e.code);
    console.error('MULTIPLAYER_RPC_ERROR',e.code||'MP_SERVER');
    return fail(502,'대전 서버에 연결할 수 없어요. 잠시 후 다시 확인해주세요.','MP_SERVER');
  }
}
module.exports=handler;
module.exports.engine={initial,omok,yut,advance,next};

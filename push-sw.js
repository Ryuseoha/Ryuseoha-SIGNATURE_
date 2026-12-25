'use strict';
const ALLOWED=new Set(['/board.html','/playground.html#community-pred','/playground.html#acorn-gift','/chat.html']);
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
// No caching or fetch interception: existing website and authentication remain unchanged.
async function accountMatches(audience){
  try{
    if(typeof audience!=='string'||! /^[0-9a-f]{64}$/.test(audience))return false;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),6000);
    let r;
    try{r=await fetch('/api/soop/me',{credentials:'same-origin',cache:'no-store',signal:controller.signal});}
    finally{clearTimeout(timer);}
    if(!r.ok)return false;
    const data=await r.json();if(!data.loggedIn||typeof data.user_id!=='string')return false;
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.user_id));
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')===audience;
  }catch{return false;}
}
self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    let data;try{data=event.data.json()}catch{return}
    if(!data||!ALLOWED.has(data.url)||typeof data.title!=='string'||typeof data.id!=='string')return;
    // Never show an old account's content if the device is logged out or switched accounts.
    if(!await accountMatches(data.audience))return;
    await self.registration.showNotification(data.title,{
      body:'류서하 공식 홈페이지에서 확인해 주세요.',
      icon:'/push-icon-192.png',tag:'ryu-'+data.id,
      data:{url:data.url},renotify:false
    });
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const path=event.notification.data?.url;
    if(!ALLOWED.has(path))return;
    const url=new URL(path,self.location.origin).href;
    const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of list){
      if(client.url===url){await client.focus();return;}
    }
    await self.clients.openWindow(url);
  })());
});

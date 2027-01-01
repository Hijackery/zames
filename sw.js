const CACHE='zames-shell-v3';
const ASSETS=['/','/index.html','/app.css','/app.js','/manifest.json','/icon.svg'];
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET') return;
  const url=new URL(e.request.url);
  if(url.origin!==location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/auth/')||url.pathname==='/metrics'||url.pathname==='/healthz') return;
  e.respondWith(fetch(e.request).then(res=>{
    if(res&&res.ok){
      const copy=res.clone();
      caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{});
    }
    return res;
  }).catch(()=>caches.match(e.request).then(r=>r||caches.match('/index.html').then(x=>x||caches.match('/')))));
});

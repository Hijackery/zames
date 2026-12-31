const CACHE='zames-shell-v2';
const ASSETS=['/','/index.html','/app.css','/app.js','/manifest.json','/icon.svg'];
const STATIC_RE=/\.(?:css|js|svg|woff2|png|webp)$/;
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
  if(e.request.mode==='navigate'){
    e.respondWith(fetch(e.request).then(res=>{
      const copy=res.clone();
      caches.open(CACHE).then(c=>c.put('/index.html',copy)).catch(()=>{});
      return res;
    }).catch(()=>caches.match('/index.html').then(r=>r||caches.match('/'))));
    return;
  }
  if(STATIC_RE.test(url.pathname)){
    e.respondWith(caches.match(e.request).then(cached=>{
      const network=fetch(e.request).then(res=>{
        if(res&&res.ok) caches.open(CACHE).then(c=>c.put(e.request,res.clone())).catch(()=>{});
        return res;
      }).catch(()=>cached);
      return cached||network;
    }));
  }
});

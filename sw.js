/* Gab's war - Lager est là : service worker « réseau d'abord »
   - le jeu (index.html) et ses fichiers sont toujours redemandés au serveur, sans passer par le cache HTTP du navigateur ;
   - chaque réponse reçue remplace la copie de secours : hors connexion, le jeu démarre avec la dernière version téléchargée ;
   - aucun numéro de version à changer : le cache garde toujours un nom fixe et se met à jour tout seul. */
const PREFIX='gabswar-',APP=PREFIX+'app',FONTS=PREFIX+'fonts',KEEP=[APP,FONTS];
const SCOPE=self.registration.scope;                              // ex. https://babaorum-49.github.io/Lagerwar/
const INDEX=new URL('index.html',SCOPE).href;
const CORE=['index.html','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png','icon-512-maskable.png'].map(f=>new URL(f,SCOPE).href);
const NET_TIMEOUT=6000;                                            // réseau très lent : on montre la copie de secours, la mise à jour continue en fond

// Safari refuse une réponse « redirigée » pour une page : on la recopie sans la redirection
const clean=r=>r&&r.redirected?r.blob().then(b=>new Response(b,{status:r.status,statusText:r.statusText,headers:r.headers})):Promise.resolve(r);
// « no-cache » : le navigateur revalide toujours auprès de GitHub Pages (ETag), donc jamais de copie HTTP périmée
const fresh=url=>fetch(url,{cache:'no-cache',credentials:'same-origin'});

self.addEventListener('install',e=>{
  self.skipWaiting();
  e.waitUntil(caches.open(APP).then(c=>Promise.all(CORE.map(u=>
    fetch(u,{cache:'reload',credentials:'same-origin'}).then(clean).then(r=>r&&r.ok?c.put(u,r):null).catch(()=>null)))));
});

self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    const names=(await caches.keys()).filter(n=>n.startsWith(PREFIX)&&!KEEP.includes(n));
    // reprise des fichiers de l'ancien cache s'ils manquent encore (installation faite sans réseau stable)
    const app=await caches.open(APP);
    for(const n of names){const old=await caches.open(n);
      for(const u of CORE){if(!(await app.match(u))){const h=(await old.match(u))||(u===INDEX?await old.match(SCOPE):null);if(h)await app.put(u,h);}}}
    await Promise.all(names.map(n=>caches.delete(n)));            // seulement les caches du jeu, jamais les sauvegardes
    await self.clients.claim();
  })());
});

self.addEventListener('message',e=>{if(e.data==='skipWaiting')self.skipWaiting();});

function fromCache(key){return caches.open(APP).then(c=>c.match(key,{ignoreSearch:true}));}
function offline(){return new Response('<!doctype html><meta charset="utf-8"><title>Hors connexion</title><p style="font:16px sans-serif;padding:2em">Hors connexion : ouvre le jeu une fois avec Internet pour pouvoir y jouer ensuite sans connexion.</p>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}});}

function networkFirst(e,url,key){
  let saved;const savedP=new Promise(r=>saved=r);e.waitUntil(savedP);
  const net=fresh(url).then(clean).then(r=>{
    if(r&&r.ok&&r.type==='basic'){const copy=r.clone();caches.open(APP).then(c=>c.put(key,copy)).then(saved,saved);}else saved();
    return r;},err=>{saved();throw err;});
  return new Promise(resolve=>{let done=false;const finish=r=>{if(!done){done=true;resolve(r);}};
    const timer=setTimeout(()=>{fromCache(key).then(h=>{if(h)finish(h);});},NET_TIMEOUT);
    net.then(r=>{clearTimeout(timer);if(r.ok)finish(r);else fromCache(key).then(h=>finish(h||r));},
             ()=>{clearTimeout(timer);fromCache(key).then(h=>finish(h||offline()));});});
}

// polices Google : fichiers de police immuables (cache d'abord), feuille de style rafraîchie en fond
function cacheFirst(req){return caches.open(FONTS).then(c=>c.match(req).then(h=>h||fetch(req).then(r=>{if(r&&(r.ok||r.type==='opaque'))c.put(req,r.clone());return r;})));}
function staleWhileRevalidate(e,req){return caches.open(FONTS).then(c=>c.match(req).then(h=>{
  const n=fetch(req).then(r=>{if(r&&(r.ok||r.type==='opaque'))return c.put(req,r.clone()).then(()=>r);return r;});
  e.waitUntil(n.catch(()=>{}));return h||n;}));}

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET'||req.headers.has('range'))return;
  const url=new URL(req.url);
  if(url.origin===self.location.origin){
    if(!req.url.startsWith(SCOPE))return;
    const path=url.pathname;
    if(path.endsWith('/sw.js'))return;                             // géré par le navigateur
    if(path.endsWith('/version.json')){e.respondWith(fetch(req.url,{cache:'no-store'}).catch(()=>new Response('{}',{headers:{'Content-Type':'application/json'}})));return;}
    const page=req.mode==='navigate'||(req.headers.get('accept')||'').includes('text/html')||path.endsWith('/')||path.endsWith('/index.html');
    e.respondWith(networkFirst(e,req.url,page?INDEX:url.origin+path));
    return;}
  if(url.hostname==='fonts.gstatic.com'){e.respondWith(cacheFirst(req));return;}
  if(url.hostname==='fonts.googleapis.com'){e.respondWith(staleWhileRevalidate(e,req));return;}
});

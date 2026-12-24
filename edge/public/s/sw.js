// หน้านักเรียนสำรองในเครื่อง: เปิดจากเว็บก่อนเสมอ เว็บเปิดไม่ได้หรือช้าเกิน 5 วินาที จึงขึ้นหน้าที่เก็บไว้
// เก็บแค่หน้าเว็บกับรูปพื้นหลัง ไม่เก็บคะแนน รหัส หรือ PIN
// จะเลิกใช้: แทนไฟล์นี้ด้วย  addEventListener('install',()=>skipWaiting());addEventListener('activate',()=>registration.unregister())  ห้ามลบไฟล์เฉยๆ
const C = 's1', PAGE = '/s/', FILES = ['/img/light.webp', '/img/navy.webp'];

addEventListener('install', e => {
  skipWaiting();
  // คำขอดูคะแนน (POST) ไม่ต้องผ่านไฟล์นี้ จะได้ไม่ช้าลง (เบราว์เซอร์ที่ยังไม่รู้จักคำสั่งนี้ก็ข้ามไป)
  if (e.addRoutes) e.waitUntil(new Promise(ok => ok(e.addRoutes([{ condition: { requestMethod: 'post' }, source: 'network' }]))).catch(() => {}));
  e.waitUntil(caches.open(C).then(c => c.addAll([PAGE, ...FILES])));
});
addEventListener('activate', e => e.waitUntil(Promise.all([
  clients.claim(),
  registration.navigationPreload && registration.navigationPreload.enable(), // เริ่มโหลดหน้าเลยไม่ต้องรอไฟล์นี้ตื่น เปิดเร็วเท่าตอนไม่มีไฟล์นี้
  caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))
])));

addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin) return;
  if (q.mode === 'navigate' && u.pathname === PAGE) e.respondWith(page(e));
  else if (FILES.includes(u.pathname)) e.respondWith(caches.match(u.pathname).then(r => r || fetch(q)));
  else if (u.pathname.startsWith('/img/look/')) e.respondWith(look(q)); // รูปแต่งหน้าของอาจารย์ โหลดครั้งเดียว (แก้รูปใช้ชื่อใหม่เสมอ)
});

async function look(q) {
  const c = await caches.open(C), had = await c.match(q.url);
  if (had) return had;
  const r = await fetch(q);
  if (r.ok) await c.put(q.url, r.clone()).catch(() => {});
  return r;
}

async function page(e) {
  const net = Promise.resolve(e.preloadResponse).then(r => r || fetch(e.request)).then(async r => {
    if (r.type === 'opaqueredirect') return { r, good: true }; // วันหลังย้ายหน้าไปที่อยู่ใหม่ ให้ตามไป
    // หน้าแจ้งปิดปรับปรุงหรือหน้าล็อกอิน Wi-Fi ห้ามเก็บทับของจริง
    const good = r.ok && (await r.clone().text()).includes('id="sid"');
    if (good) await caches.open(C).then(c => c.put(PAGE, r.clone())).catch(() => {});
    return { r, good };
  });
  e.waitUntil(net.catch(() => {}));
  const first = await Promise.race([net.catch(() => null), new Promise(ok => setTimeout(ok, 5000))]);
  if (first && first.good) return first.r;
  return (await caches.match(PAGE)) || (first ? first.r : net.then(x => x.r));
}

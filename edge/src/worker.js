// ทางด่วนของหน้านักเรียน บน Cloudflare (แพ็กเกจฟรี)
// - คะแนนและ PIN ของห้องอยู่ในความจำชั่วคราวเท่านั้น ไม่ได้บันทึกลงดิสก์ ของจริงอยู่ในชีตอาจารย์ที่เดียว
//   ที่บันทึก: ชื่อวิชา/ชื่อห้อง, จำนวนครั้งที่ใส่ PIN ผิด, และ PIN ใหม่ที่ยังเขียนลงชีตไม่เสร็จ (เข้ารหัสแล้ว ลบทันทีที่เขียนเสร็จ)
// - ชีตส่ง PIN ที่นักเรียนตั้งเองมาแบบเข้ารหัส พร้อมกุญแจไว้เทียบ (ตัวเชื่อม C16) กุญแจอยู่ในความจำเท่านั้น; คลังของคนที่ใช้ไฟล์ Excel PIN เข้ารหัสมาจากเครื่องนักเรียนแล้ว
// - ขออะไรไม่ได้หรือมีปัญหา ตอบ { nope: true } แล้วหน้านักเรียนไปทาง Google เหมือนเดิม
// - ขอข้อมูลห้องจากชีตด้วยลายเซ็น RSA กุญแจลับสร้างและเก็บใน Vault ใช้แค่ในโค้ดชุดนี้ ชีตดึงกุญแจสาธารณะจาก /key ไปตรวจ
// - ตอนที่ไฟล์นี้ทำงานไม่ได้ หน้านักเรียนไปทาง Google เอง PIN ที่ตั้งไว้ก่อนหน้านั้นยังเขียนลงชีตต่อได้ (ดู signer และ flush_)
import { DurableObject } from 'cloudflare:workers';
import CLIPS from '../clips.json';

const MAX_FAILS = 5, PIN_MIN = 4, PIN_MAX = 30, DEFAULT_PIN = '0';
const LOCK_STEPS = [[20, 21600], [10, 3600], [0, 600]]; // ผิดสะสมใน 6 ชั่วโมง -> ล็อกกี่วินาที เหมือนในตัวเชื่อม
const SUM = 21600000;  // จำรหัสที่ใส่ PIN ผิดไว้ 6 ชั่วโมง แล้วลบ
const HOLD = 60000;   // ข้อมูลห้องเก่ากว่านี้ต้องอ่านใหม่ก่อนตอบ
const RENEW = 20000;  // เก่ากว่านี้ตอบไปก่อนแล้วอ่านใหม่เบื้องหลัง
const DOUBT = 3000;   // เข้าไม่ได้ และข้อมูลเก่ากว่านี้ อ่านใหม่ก่อนบอกว่าผิด
const STATUS = 1800000; // เช็กสถานะลูกค้ากับระบบกลางทุก 30 นาทีที่มีคนใช้ (เบื้องหลัง ไม่มีใครต้องรอ)
const SLOW = 4000;     // ชีตตอบช้ากว่านี้หรือไม่ตอบ (ปกติ 2 ถึง 3 วินาที)
const WAIT = 5000;     // หน้าเว็บรอคำตอบทีละ 8 วินาที ชีตยังไม่มาในเวลานี้บอกให้ถามใหม่ (ดู until) เผื่อเวลาเดินทางตอนคนแน่นไว้ด้วย
const EXTRA = 6;       // อ่านซ้ำคู่กันได้ไม่เกินกี่ห้องพร้อมกัน รวมกับ READS แล้วต้องไม่เกิน 30
const SPARE = 600000;  // ให้ใช้ของที่จำไว้ไม่เกินเท่านี้ไปก่อน
const PASS_LIFE = 29 * 86400; // ตัวเชื่อม C12 (direct 3) รับบัตรที่หมดอายุแล้วไม่เกิน 30 วัน
const NOEDGE = 3600000;
const TYPING = 30000; // เตรียมห้องไว้แล้วรอคนพิมพ์รหัสกับ PIN นานเท่านี้ (ดู stay)
const JOB_LIFE = 7 * 86400000;
const CALLS = 12;     // แพ็กเกจฟรีให้ 1 เหตุการณ์ (คำขอ 1 ครั้งหรือนาฬิกาปลุก) ออกไปข้างนอกได้ 50 ครั้ง ไปหาชีต 1 ครั้งนับ 2 เกินแล้วไปไหนไม่ได้จนกว่าจะมีเหตุการณ์ใหม่ (ดู spend)
const READS = 20;     // Google ให้ชีตของอาจารย์ 1 คนทำงานพร้อมกันได้ 30 งาน อ่านพร้อมกันไม่เกินเท่านี้ ที่เหลือต่อคิว (ชีตเดียวมีทั้งโรงเรียนได้)

const OWN = '\n';     // นำหน้าคีย์ในตาราง fails = ช่องของเครื่องที่ถือตรา ชื่อห้องขึ้นต้นแบบนี้ไม่ได้ จึงไม่มีใครยิงมาชนได้

const norm = v => String(v == null ? '' : v).trim().replace(/^0+(?=\d)/, '');
const mark = v => { let h = 7; for (const c of v) h = (h * 31 + c.charCodeAt(0)) % 997; return h; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// ช่อง PIN ที่เข้ารหัสแล้ว รูปแบบเดียวกับ sealPin_ ในตัวเชื่อม: ตั้งแล้ว <เลขกุญแจ>.<เกลือ>.<HMAC>
const SET = 'ตั้งแล้ว ', SET_RE = /^ตั้งแล้ว ([0-9a-f]{6})\.([0-9a-f]{8})\.[\w-]{22}$/;
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
// รอ p ไม่เกิน ms ไม่ทันคืน undefined; ล้างนาฬิกาทิ้งเสมอ เพราะนาฬิกาที่เดินค้างอยู่กินโควตาเวลาทำงานของวัน
const within = async (p, ms) => { let k; try { return await Promise.race([p, new Promise(r => { k = setTimeout(r, ms); })]); } finally { clearTimeout(k); } };
const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
class Nope extends Error {}
class Wait extends Error {}

async function post(url, body, ms, stop = new AbortController()) {
  const k = setTimeout(() => stop.abort(), ms);
  try {
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: stop.signal });
    if (!r.ok) { r.body?.cancel().catch(() => {}); throw new Error('HTTP ' + r.status); }
    return JSON.parse(await r.text());
  } finally { clearTimeout(k); }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), from = req.headers.get('origin');
    const path = url.pathname.replace(/^\/api\//, '/'); // baoraeng.com/api/ มาที่นี่ ส่วนที่เหลือของชื่อนั้นเป็นของเว็บ (ดู routes ใน wrangler.jsonc)
    // หน้านักเรียนมี 3 ที่: baoraeng.com (ชื่อเดียวกับทางด่วน), ตัวสำรองบน Render (env.ORIGIN) และตัวที่อยู่ที่นี่เอง (/s/)
    const head = { 'access-control-allow-origin': from === url.origin ? from : env.ORIGIN, 'vary': 'origin', 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' };
    const say = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: head });
    try {
      if (path.startsWith('/clip/')) return await clip(req, env, url);
      if (req.method === 'GET' && path === '/key') return say(await vault(env).key());
      if (req.method !== 'POST' || path !== '/' || from !== env.ORIGIN && from !== url.origin) return say({ nope: true }, 404);
      if (Number(req.headers.get('content-length') || 0) > 2000) return say({ nope: true }, 413);
      const text = await req.text();
      const q = text.length <= 2000 ? JSON.parse(text) : null;
      if (!q || typeof q.t !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(q.t)) return say({ nope: true }, 400);
      return say(await env.TEACHER.get(env.TEACHER.idFromName(q.t), { locationHint: 'apac-se' }).ask(q));
    } catch (e) {
      console.error(String(e));
      return say({ nope: true });
    }
  }
};

// คลิปสอนของเว็บ: ไฟล์นิ่งของ Cloudflare ส่งเป็นช่วงไม่ได้ (iPhone ไม่เล่น และกดข้ามไม่ได้)
// จึงตัดคลิปเป็นท่อนใน public/part แล้วต่อท่อนให้ตรงกับช่วงที่ขอ (build.mjs เป็นคนตัดและจดขนาดไฟล์)
const PART = 2097152;
async function clip(req, env, url) {
  const name = url.pathname.slice(6, -4), size = Object.hasOwn(CLIPS, name) && CLIPS[name];
  if (!size || !url.pathname.endsWith('.mp4') || !/^(GET|HEAD)$/.test(req.method)) return new Response('', { status: 404 });
  const head = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=604800' };
  const range = req.headers.get('range'), m = /^bytes=(\d*)-(\d*)$/.exec(range || '');
  let a = 0, b = size - 1;
  if (m && m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); } else if (m && m[2]) a = Math.max(0, size - m[2]);
  if (a > b) return new Response('', { status: 416, headers: { 'content-range': `bytes */${size}` } });
  if (range) head['content-range'] = `bytes ${a}-${b}/${size}`;
  const status = range ? 206 : 200;
  if (req.method === 'HEAD') return new Response(null, { status, headers: { ...head, 'content-length': String(b - a + 1) } });

  const part = async i => {
    const r = await env.ASSETS.fetch(new URL(`/part/${name}/${i}`, url));
    if (!r.ok) throw new Error('clip ' + name + ' ' + i);
    return r;
  };
  const { readable, writable } = new FixedLengthStream(b - a + 1);
  let r = await part(Math.floor(a / PART)); // ท่อนแรกต้องได้ก่อนถึงจะเริ่มตอบ
  (async () => {
    for (let at = a; ;) {
      const i = Math.floor(at / PART), from = i * PART, end = Math.min(size, from + PART) - 1, to = Math.min(b, end);
      if (at === from && to === end) await r.body.pipeTo(writable, { preventClose: true });
      else {
        const w = writable.getWriter();
        await w.write(new Uint8Array(await r.arrayBuffer(), at - from, to - at + 1));
        w.releaseLock();
      }
      at = to + 1;
      if (at > b) break;
      r = await part(i + 1);
    }
    await writable.close();
  })().catch(e => writable.abort(e).catch(() => {})); // คนดูกดข้ามหรือปิด เลิกส่งต่อ
  return new Response(readable, { status, headers: head });
}

// กุญแจ RSA คู่เดียวของทั้งระบบ อยู่ใกล้ตัวที่ใช้มัน
const vault = env => env.VAULT.get(env.VAULT.idFromName('v2'), { locationHint: 'apac-se' });
export class Vault extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      let k = await ctx.storage.get('key');
      if (!k) {
        const pair = await crypto.subtle.generateKey({ ...ALG, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify']);
        k = await crypto.subtle.exportKey('jwk', pair.privateKey);
        await ctx.storage.put('key', k);
      }
      this.k = k;
    });
  }
  key() { return { n: this.k.n }; }
  secret() { return this.k; } // เรียกได้จาก Teacher ในไฟล์นี้เท่านั้น ไม่มีทางเรียกจากข้างนอก
}

// อาจารย์ 1 คน = 1 ตัว ทำงานทีละคำสั่ง จึงนับ PIN ผิดได้ครบแม้ยิงพร้อมกัน
export class Teacher extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // คนยิงรหัสอาจารย์มั่วๆ ต้องไม่ทำให้มีอะไรค้างในดิสก์ จึงสร้างตารางเมื่อรู้แล้วว่ามีอาจารย์คนนี้จริง (setInfo)
    this.saved = this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'fails'").toArray().length > 0;
    this.info = this.saved ? this.read('info') : null;
    this.t = this.saved ? this.read('t') : null;
    this.noedge = this.saved && this.read('noedge') || 0;
    this.rooms = new Map();
    this.loading = new Map();
    this.reads = this.extra = this.out = 0;
    this.line = [];
    this.typing = [];
    this.jobs = new Map(this.saved ? this.sql.exec('SELECT k, v FROM jobs').toArray().map(r => [r.k, JSON.parse(r.v)]) : []);
    this.tries = this.wake = this.sick = this.asked = 0;
    if (this.waiting()) this.later(this.flush());
  }
  read(k) { const r = this.sql.exec('SELECT v FROM kv WHERE k = ?', k).toArray()[0]; return r ? JSON.parse(r.v) : null; }
  write(k, v) { this.sql.exec('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', k, JSON.stringify(v)); }
  later(p) { this.ctx.waitUntil(p.catch(e => { if (!(e instanceof Nope)) console.warn(String(e)); })); }

  // ไม่มีงาน 10 วินาที Cloudflare จะพักเครื่องนี้และลืมคะแนนของห้อง นาฬิกาที่ตั้งไว้ทำให้ยังไม่พัก
  // แต่เวลาที่ตื่นอยู่กินโควตาของวัน จึงรอเฉพาะตอนมีคนกำลังพิมพ์: เปิดหน้ามา (came) นับเพิ่ม 1 คน,
  // เลือกห้องหรือใส่ผิดแล้วพิมพ์ใหม่ ต่อเวลาให้, ได้คะแนนแล้ว (gone) เอาออก
  stay(came, gone) {
    const now = Date.now();
    this.typing = this.typing.filter(t => t > now);
    if (!came) this.typing.shift();
    if (!gone) this.typing.push(now + TYPING);
    clearTimeout(this.awake);
    if (this.typing.length) this.awake = setTimeout(() => {}, this.typing.at(-1) - now);
  }

  // ทั้งโรงเรียนตั้ง PIN พร้อมกันต้องไปหาชีตหลายสิบครั้งทั้งที่ไม่มีใครขออะไรเข้ามาแล้ว ใกล้ครบโควตาจึงเรียกตัวเอง 1 ครั้ง = เหตุการณ์ใหม่ ได้โควตาใหม่
  more() { this.out = 0; }
  async spend() {
    while (this.out >= CALLS) await (this.topping ||= within(this.env.TEACHER.get(this.ctx.id).more().then(() => true), 3000).then(ok => { if (!ok) throw new Error('timeout'); }).catch(e => { console.warn('more: ' + e); this.out = 0; }).finally(() => { this.topping = null; }));
    this.out++;
  }

  async ask(q) {
    this.out = 0;
    if (this.t !== q.t) { this.t = q.t; }
    try {
      if (q.fn === 'info') return await this.getInfo(q);
      if (q.fn === 'warm') return this.warm(String(q.cls || ''));
      if (q.fn === 'lookup') return await this.lookup(q);
      if (q.fn === 'pin') return await this.changePin(q);
    } catch (e) {
      if (e instanceof Wait) return { wait: true };
      if (!(e instanceof Nope)) console.error(q.fn + ': ' + e);
    }
    return { nope: true };
  }

  /* ---------- ข้อมูลวิชาและห้อง ---------- */

  // เขียนลงดิสก์เฉพาะเมื่อเนื้อหาเปลี่ยนหรือเพิ่งเช็กสถานะมา อ่านชีตเฉยๆ ไม่ต้องเขียน
  setInfo(d) {
    const text = JSON.stringify({ ...d, at: 0 });
    this.info = d;
    if (this.saved && this.kept === text) return;
    if (!this.saved) {
      if (d.off) return;
      this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS jobs (k TEXT PRIMARY KEY, v TEXT)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS fails (k TEXT PRIMARY KEY, n INTEGER, sum INTEGER, till INTEGER, sumtill INTEGER, p INTEGER)');
      this.write('t', this.t);
      this.saved = true;
    }
    this.write('info', d);
    this.kept = text;
  }
  off() { return Date.now() < this.noedge; }

  // ระบบกลาง: เปิดใช้อยู่ไหม และบัตรผ่านไปหาชีต
  pull() { return this.pulling ||= this.pull_().finally(() => { this.pulling = null; }); }
  async pull_() {
    await this.spend();
    const d = await post(this.env.SERVER, { action: 'web', fn: 'info', t: this.t, fresh: true }, 20000);
    if (!d || d.off && d.retry || !d.off && !d.classes) throw new Error('info');
    const at = Date.now(), i = this.info;
    if (d.off) {
      this.rooms.clear();
      return this.setInfo({ off: true, msg: d.msg, at, srv: at });
    }
    // เคยอ่านจากชีตเองแล้ว เอาแค่บัตรผ่านกับสถานะ เพราะคำตอบนี้อาจเก่ากว่าที่อ่านเอง
    const own = i && !i.off && !this.off() ? i : { subject: d.subject, open: d.open, notice: d.notice, classes: d.classes, at };
    this.setInfo({ ...own, look: d.look, direct: d.direct, pass: d.pass, srv: at });
  }

  // บัตรผ่านใบเก่ายังใช้อ่านชีตได้ เพราะชีตดูลายเซ็นของเราที่มีเวลากำกับ คนแรกของวันจึงไม่ต้องรอขอบัตรใหม่
  async call(d, stop) {
    if (!this.info.pass) await this.pull();
    else if (Date.now() > Math.max(this.info.srv + STATUS, this.asked + 60000)) { this.asked = Date.now(); this.later(this.pull()); }
    let r = await this.send(d, stop);
    if (!r) { await this.pull(); r = await this.send(d, stop); } // อาจารย์อาจเพิ่งเปิดใช้งานใหม่ บัตรเดิมใช้ไม่ได้แล้ว
    if (!r) { // ตัวเชื่อมรุ่นเก่า ใช้ทาง Google ไปก่อน
      this.noedge = Date.now() + NOEDGE;
      this.write('noedge', this.noedge);
      throw new Nope();
    }
    if (!r.ok) throw new Error('sheet ' + r.code);
    return r;
  }
  // null = ชีตไม่รับ
  async send(d, stop) {
    const p = this.info.pass, t0 = Date.now();
    if (this.info.off) throw new Nope();
    if (!p || !p.u.startsWith(this.env.SHEETS)) return null;
    const text = JSON.stringify({ ...d, at: t0 }), sig = await this.sign(`edge\n${p.x}\n${p.s}\n${text}`), t1 = Date.now();
    await this.spend();
    const r = await post(p.u, { action: 'edge', pass: { x: p.x, s: p.s }, d: text, sig }, 40000, stop);
    console.log(`${d.pins ? 'pins' : 'read'}: sign ${t1 - t0} ms, sheet ${Date.now() - t1} ms`);
    if (!r) throw new Error('sheet empty');
    return r.code === 'auth' || r.code === 'badrequest' ? null : r;
  }

  // ขอกุญแจจาก Vault ครั้งเดียวต่อการตื่น 1 ครั้ง หลังจากนั้นเขียน PIN ลงชีตได้เองโดยไม่ต้องถามใครอีก
  signer() {
    return this.signing ||= vault(this.env).secret().then(k => crypto.subtle.importKey('jwk', k, ALG, false, ['sign'])).catch(e => { this.signing = null; throw e; });
  }
  async sign(msg) {
    const s = new Uint8Array(await crypto.subtle.sign(ALG.name, await this.signer(), new TextEncoder().encode(msg)));
    return Array.from(s, b => b.toString(16).padStart(2, '0')).join('');
  }

  /* ---------- กุญแจของชีต: เทียบ PIN ที่เข้ารหัสไว้ และทำตราให้เครื่องที่เข้าได้แล้ว ---------- */

  async unlock(r) {
    if (r.pk === this.pk) return;
    this.hk = r.pk ? await crypto.subtle.importKey('raw', new TextEncoder().encode(r.pk), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) : null;
    this.pk = r.pk; this.seals = r.seal === true;
  }
  async hmac(text) {
    const s = new Uint8Array(await crypto.subtle.sign('HMAC', this.hk, new TextEncoder().encode(text)));
    return btoa(String.fromCharCode(...s)).replace(/\+/g, '-').replace(/\//g, '_').slice(0, 22);
  }
  async seal(pin, salt = hex(crypto.getRandomValues(new Uint8Array(4)))) {
    return SET + this.pk.split('.')[0] + '.' + salt + '.' + await this.hmac(`pin\n${salt}\n${norm(pin)}`);
  }
  // PIN ที่พิมพ์มา ตรงกับค่าในช่องไหม
  async same(cur, pin) {
    const m = SET_RE.exec(cur);
    return m ? !!this.hk && await this.seal(pin, m[2]) === cur : cur !== '' && norm(cur) === norm(pin);
  }
  // ตราของเครื่องที่เคยเข้าด้วย PIN ปัจจุบัน (dev_ ในตัวเชื่อม)
  async dev(cls, sid, cur) { return this.hk && cur !== DEFAULT_PIN ? this.hmac(`dev\n${cls}\n${norm(sid)}\n${cur}`) : undefined; }

  // อ่านชีต: ทั้งห้องกดพร้อมกันก็ไปอ่านครั้งเดียว
  load(cls) {
    let p = this.loading.get(cls);
    if (!p) this.loading.set(cls, p = this.load_(cls).finally(() => this.loading.delete(cls)));
    return p;
  }
  async load_(cls) {
    if (this.off()) throw new Nope();
    while (this.reads >= READS) await new Promise(go => this.line.push(go));
    this.reads++;
    let at, r;
    try { ({ at, r } = await this.sheet(cls)); } finally { this.reads--; this.line.shift()?.(); }
    await this.unlock(r);
    this.setInfo({ ...this.info, subject: r.subject, open: r.open, notice: r.notice, classes: r.classes, at });
    for (const k of this.rooms.keys()) if (!r.classes.includes(k)) this.rooms.delete(k);
    if (!cls) return;
    // อาจารย์แตะช่อง PIN ของใคร = ปลดล็อกคนนั้น แม้ PIN จะเหมือนเดิม
    for (const [id, when] of r.free || []) this.sql.exec('DELETE FROM fails WHERE k IN (?, ?) AND sumtill < ?', this.key(cls, id), OWN + this.key(cls, id), when + SUM);
    const m = r.room, room = { at, code: !r.open ? 'closed' : !m ? 'noclass' : m.code || '' };
    if (!room.code) Object.assign(room, { h: m.h, m: m.m, r: m.r, ids: new Map(m.r.map((x, i) => [x[0], i])) });
    this.rooms.set(cls, room);
    for (const [k, j] of this.jobs) if (j.done && j.c === cls && j.done < at) this.jobs.delete(k);
  }
  // Google เปิดชีตค้างเองเป็นบางครั้ง (เจอจริง 2 ครั้งในราว 500 ครั้ง ค้างจนครบ 6 นาที) หรือสะดุดแวบเดียว
  // เกิน SLOW หรือพลาด อ่านใหม่อีก 1 ครั้งคู่กันไป ใครตอบก่อนใช้อันนั้น
  async sheet(cls) {
    const stop = new AbortController(), go = async () => { const at = Date.now(); return { at, r: await this.call({ cls }, stop) }; };
    const a = go(), ok = await within(a.then(() => true, e => { if (e instanceof Nope) throw e; return sleep(300); }), SLOW);
    if (ok || this.extra >= EXTRA) return a;
    this.extra++;
    try { return await Promise.any([a, go()]); } catch (e) { throw e.errors[1]; } finally { this.extra--; stop.abort(); }
  }
  // รอชีตไม่เกิน SLOW แล้วไปต่อด้วยของที่จำไว้ ระหว่างที่ชีตมีปัญหา คนถัดๆ ไปไม่ต้องรอซ้ำ
  async soon(p, end = Infinity) {
    this.later(p);
    const got = await within(p.then(() => true, e => { if (e instanceof Nope) throw e; }), this.sick > Date.now() - 15000 ? 0 : Math.min(SLOW, end - Date.now()));
    if (!got) this.sick = Date.now();
  }
  // ไม่มีของที่จำไว้ให้ใช้ ต้องรอชีตเท่านั้น: ถึงเวลา end แล้วยังไม่มา ให้หน้าเว็บถามใหม่ (ยังไม่ได้นับว่าใส่ PIN ผิด)
  // ไม่อย่างนั้นหน้าเว็บจะหมดเวลา แล้วไปแย่งคิวทาง Google ซึ่งช้ากว่า; หน้ารุ่นเก่าไม่รู้จักคำตอบนี้ (ไม่ส่ง w) รอไปจนได้
  async until(p, end) {
    if (!end) return p;
    this.later(p);
    if (!await within(p.then(() => true), end - Date.now())) throw new Wait();
  }
  // spare = ชีตช้าหรือไม่ตอบ ยอมใช้ของที่จำไว้ล่าสุดไปก่อน (ใช้กับคนที่ใส่ PIN ถูกเท่านั้น)
  async room(cls, age, spare, end) {
    let i = this.info;
    if (!i || i.off) throw new Nope();
    if (!i.classes.includes(cls)) { // ชื่อห้องมั่วไม่ทำให้ต้องไปอ่านชีตถี่ๆ
      if (Date.now() - i.at > RENEW) await this.load('');
      if (!this.info.classes || !this.info.classes.includes(cls)) return { at: Date.now(), code: 'noclass' };
    }
    let r = this.rooms.get(cls);
    if (!r || Date.now() - r.at > age) {
      const p = this.load(cls);
      await (r && spare && Date.now() - r.at < SPARE ? this.soon(p, end || undefined) : this.until(p, end));
      r = this.rooms.get(cls);
    }
    if (!r) throw new Nope();
    if (Date.now() - r.at > RENEW) this.later(this.load(cls));
    return r;
  }

  async getInfo(q) {
    const cls = String(q.cls || ''), age = this.info ? Date.now() - this.info.at : Infinity;
    if (!this.info || this.info.off && age > 15000) await this.pull();
    else if (!this.info.off && age > RENEW) {
      const p = this.off() ? this.pull() : this.load(this.info.classes.includes(cls) ? cls : '');
      if (q.fresh === true) await this.soon(p); else this.later(p);
    }
    const { at, srv, pass, ...out } = this.info;
    if (out.off) return out;
    if (q.fresh !== true) this.stay(true);
    if (Date.now() - at > RENEW) out.stale = true;
    if (pass && pass.x + (out.direct > 2 ? PASS_LIFE : -60) > Date.now() / 1000) out.pass = pass;
    out.edge = !this.off();
    out.hot = out.classes.flatMap((c, i) => Date.now() - this.rooms.get(c)?.at < RENEW ? [i] : []); // ห้องที่เพิ่งอ่านมา หน้าเว็บไม่ต้องขอให้เตรียมอีก ประหยัดคำขอ
    this.warm(cls || (out.classes.length === 1 ? out.classes[0] : ''));
    return out;
  }
  warm(cls) {
    if (this.info && !this.info.off && !this.off() && this.info.classes.includes(cls)) {
      const r = this.rooms.get(cls);
      if (!r || Date.now() - r.at > 5000) this.later(this.load(cls));
      this.stay();
    }
    return { ok: true };
  }

  /* ---------- ดูคะแนน ---------- */

  key(cls, sid) { return cls + '\n' + norm(sid); }

  // เทียบรหัสกับ PIN จากความจำ; cur = ค่าในช่อง PIN ตอนนี้, k = ช่องที่ใช้นับครั้งที่ใส่ผิด: เครื่องที่ถือตราของคนนี้ (devs) นับแยก คนอื่นใส่ผิดให้จนล็อกจึงไม่มีผล
  async match(room, cls, sid, pin, devs) {
    if (room.code) return { ok: false, code: room.code };
    const i = room.ids.get(norm(sid)), k = this.key(cls, sid);
    if (i === undefined) return { ok: false, code: 'bad', p: -1, k };
    const [, was, row] = room.r[i], j = this.jobs.get(k);
    const cur = j && (!j.done || room.at <= j.done) ? norm(j.n) : was, ok = await this.same(cur, pin);
    const dev = ok || devs.length ? await this.dev(cls, sid, cur) : undefined;
    const a = { ok, code: ok ? undefined : 'bad', p: mark(cur), cur, k: devs.includes(dev) ? OWN + k : k };
    if (ok) a.answer = { ok: true, header: room.h, maxRow: room.m, row, dev };
    return a;
  }

  async attempt(cls, sid, pin, devs, end) {
    if (!sid.trim() || !pin.trim() || sid.length > PIN_MAX || pin.length > PIN_MAX || cls.length > 100) return { ok: false, code: 'bad' };
    if (this.off()) throw new Nope();
    devs = Array.isArray(devs) ? devs.slice(0, 6).filter(x => typeof x === 'string' && x.length === 22) : [];
    let room = await this.room(cls, HOLD, true, end), a = await this.match(room, cls, sid, pin, devs);
    // เข้าไม่ได้หรือถูกล็อกอยู่ อาจารย์อาจเพิ่งแก้ชีต อ่านใหม่ก่อนตอบ
    if ((!a.ok || this.locked(a.k, a.p)) && Date.now() - room.at > DOUBT) {
      room = await this.room(cls, DOUBT, false, end);
      a = await this.match(room, cls, sid, pin, devs);
    }
    // จากตรงนี้ถึงจบไม่มีการรอ คำขอที่ยิงมาพร้อมกันจึงถูกนับทีละตัว
    if (!a.ok && a.code !== 'bad') return a;
    const k = a.k;
    if (this.locked(k, a.p)) return { ok: false, code: 'locked' };
    const f = this.fail(k, a.p), now = Date.now();
    if (a.ok) {
      if (f && f.n) this.sql.exec('UPDATE fails SET n = 0 WHERE k = ?', k);
      return a;
    }
    const n = (f && f.till > now ? f.n : 0) + 1, sum = (f && f.sumtill > now ? f.sum : 0) + 1;
    const step = LOCK_STEPS.find(s => sum >= s[0])[1];
    this.sql.exec('INSERT OR REPLACE INTO fails (k, n, sum, till, sumtill, p) VALUES (?, ?, ?, ?, ?, ?)', k, n, sum, now + step * 1000, now + SUM, a.p);
    this.later(this.tidy());
    return { ok: false, code: 'bad', left: MAX_FAILS - n };
  }
  // PIN ในชีตเปลี่ยนไปจากตอนที่ใส่ผิด = อาจารย์แก้ให้แล้ว เริ่มนับใหม่
  fail(k, p) {
    const f = this.sql.exec('SELECT * FROM fails WHERE k = ?', k).toArray()[0];
    if (f && p !== undefined && f.p !== p) { this.sql.exec('DELETE FROM fails WHERE k = ?', k); return null; }
    return f || null;
  }
  locked(k, p) { const f = this.fail(k, p); return !!f && f.n >= MAX_FAILS && f.till > Date.now(); }

  async lookup(q) {
    const a = await this.attempt(String(q.cls || ''), String(q.sid || ''), String(q.pin || ''), q.dev, q.w && Date.now() + WAIT);
    const { ok, code, left } = a.ok && a.cur === DEFAULT_PIN ? { ok: false, code: 'mustchange' } : a;
    this.stay(false, ok);
    return ok ? a.answer : { ok, code, left };
  }

  /* ---------- ตั้ง PIN ---------- */
  // จดลงดิสก์ก่อนแล้วตอบเลย จากนั้นเขียนลงชีตรวมกันเป็นชุด ชีตไม่ว่างก็ลองใหม่จนได้

  async changePin(q) {
    const cls = String(q.cls || ''), sid = String(q.sid || ''), pin = String(q.pin || ''), newPin = String(q.newPin || '');
    if (newPin.length < PIN_MIN || newPin.length > PIN_MAX || /^\s|\s$|^[=+\-@']|[\u0000-\u001f]/.test(newPin)) return { ok: false, code: 'badpin' };
    const k = this.key(cls, sid), had = this.jobs.get(k), end = q.w && Date.now() + WAIT;
    const sent = async () => { const j = this.jobs.get(k); return j && await this.same(j.o, pin) && await this.same(j.n, newPin) ? j : null; }; // คำขอเดิมส่งซ้ำ
    if (had && !this.pk) await this.room(cls, HOLD, true, end); // เพิ่งตื่น ยังไม่มีกุญแจไว้เทียบ
    if (had && !had.done && !await sent()) await within(this.flush().catch(() => {}), SLOW);
    let a = await this.attempt(cls, sid, await sent() ? newPin : pin, q.dev, end);
    if (a.code === 'bad' && await sent()) a = await this.attempt(cls, sid, newPin, q.dev, end); // คำขอแรกเพิ่งเสร็จระหว่างที่รอชีต
    if (!a.ok) return { ok: false, code: a.code, left: a.left };
    const again = async () => { const j = await sent(); return j && { ...a.answer, dev: await this.dev(cls, sid, norm(j.n)) }; };
    const done = await again();
    if (done) return done;
    if (norm(newPin) === DEFAULT_PIN) return { ok: false, code: 'defaultpin' };
    if (norm(newPin) === norm(pin)) return { ok: false, code: 'samepin' };
    const n = this.seals ? await this.seal(newPin) : newPin, dev = await this.dev(cls, sid, norm(n));
    const now = this.jobs.get(k); // จากตรงนี้ถึงจดเสร็จไม่มีการรอ
    if (now && !now.done) return await again() || { nope: true }; // มีคนเพิ่งตั้งของรหัสเดียวกัน
    const j = { i: crypto.randomUUID(), c: cls, s: norm(sid), o: a.cur, n, t: Date.now() };
    this.jobs.set(k, j);
    this.sql.exec('INSERT OR REPLACE INTO jobs (k, v) VALUES (?, ?)', k, JSON.stringify(j));
    if (this.wake < Date.now() + 5000) await this.ctx.storage.setAlarm(this.wake = Date.now() + 60000); // เผื่อเครื่องดับกลางทาง
    this.later(this.flush());
    this.stay(false, true);
    return { ...a.answer, dev };
  }

  waiting() { return [...this.jobs.values()].some(j => !j.done); }
  flush() {
    return this.flushing ||= this.flush_().then(() => {
      this.flushing = null;
      if (this.waiting()) this.later(this.flush()); // มีคนตั้งเข้ามาพอดีตอนกำลังจบรอบ
    }, e => { this.flushing = null; throw e; });
  }
  // ชีตไม่ว่างลองใหม่ตรงนี้ก่อนราวครึ่งนาที ยังไม่ได้ค่อยพึ่งนาฬิกาปลุก
  async flush_() {
    await sleep(300); // รอเพื่อนที่ตั้งพร้อมกัน
    for (let i = 0; i < 4; i++) {
      try { return await this.flushOnce(); } catch (e) { console.warn('PIN: ' + e); }
      await sleep(2000 * 2 ** i);
    }
    return this.flushOnce(true);
  }
  async flushOnce(last) {
    try {
      for (;;) {
        // ห้องเดียวกันไปด้วยกัน เริ่มจากห้องที่รอนานสุด ชีตจะได้เปิดไม่กี่แท็บต่อรอบ
        const by = new Map();
        for (const x of this.jobs) if (!x[1].done) by.set(x[1].c, [...by.get(x[1].c) || [], x]);
        const list = [...by.values()].flat().slice(0, 100);
        if (!list.length) break;
        const r = await this.call({ pins: list.map(([, { i, c, s, o, n }]) => ({ i, c, s, o, n })) });
        let left = 0;
        for (const [k, j] of list) {
          const code = r.done[j.i];
          if (code === 'ok') j.done = Date.now();
          else if (['bad', 'noclass', 'setup'].includes(code) || Date.now() - j.t > JOB_LIFE) { // อาจารย์แก้ PIN หรือลบนักเรียนไปก่อน ใช้ของในชีต
            console.warn('ตั้ง PIN ไม่ได้: ' + code);
            this.jobs.delete(k);
            this.rooms.delete(j.c);
          } else { left++; continue; }
          this.sql.exec('DELETE FROM jobs WHERE k = ?', k);
        }
        if (left) throw new Error('เหลือ PIN ' + left);
      }
      this.tries = 0;
      await this.tidy(true);
    } catch (e) {
      if (!last) throw e;
      for (const [k, j] of this.jobs) if (!j.done && Date.now() - j.t > JOB_LIFE) { this.jobs.delete(k); this.sql.exec('DELETE FROM jobs WHERE k = ?', k); }
      await this.ctx.storage.setAlarm(this.wake = Date.now() + Math.min(30000 * 2 ** this.tries++, 600000));
      throw e;
    }
  }
  // ตั้งปลุกไว้ลบรหัสที่ใส่ผิดเมื่อครบเวลา (มี PIN รอเขียนอยู่ ปลุกของ PIN มาก่อน)
  async tidy(done) {
    if (!done && await this.ctx.storage.getAlarm()) return;
    if (this.wake && done && this.waiting()) return;
    const { t } = this.sql.exec('SELECT MIN(sumtill) AS t FROM fails').one();
    this.wake = 0;
    await (t ? this.ctx.storage.setAlarm(t + 1000) : this.ctx.storage.deleteAlarm());
  }
  async alarm() {
    this.out = 0;
    this.sql.exec('DELETE FROM fails WHERE sumtill < ?', Date.now());
    if (this.waiting()) await this.flush().catch(e => console.warn('alarm ' + e));
    else await this.tidy(true);
  }
}

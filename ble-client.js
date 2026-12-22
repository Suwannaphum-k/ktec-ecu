/* KTEC BLE client v2 : ค่าสด + อัปโหลด/อัดไฟล์ผ่านบลูทูธ
   ใช้คู่กับเฟิร์มแวร์ KTEC_C3_ble_flash.cpp  (Chrome / Edge / Bluefy ผ่าน HTTPS) */
(function () {
  'use strict';
  const SVC = '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
        RXU = '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
        TXU = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  let dev = null, rx = null, onFrame = null, onStatus = null;
  let line = '', dec = new TextDecoder(), q = Promise.resolve();
  let authed = false, S = {}, uploading = false, cancel = false, ack = 0, nak = false, endReply = null;
  const waiters = {}, enc = new TextEncoder(), sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  const status = (m, s) => { if (onStatus) onStatus(m, s); say('kfSt', m); };
  const say = (id, m) => { const e = $(id); if (e) e.textContent = m; };
  const linked = () => !!(dev && dev.gatt && dev.gatt.connected);

  /* ---------------- การเชื่อมต่อ ---------------- */
  async function connect(frameCb, statusCb) {
    onFrame = frameCb || onFrame; onStatus = statusCb || onStatus;
    if (!navigator.bluetooth) throw new Error('เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth (Android ใช้ Chrome / iPhone ใช้ Bluefy)');
    if (linked()) { status('Bluetooth connected', 'connected'); return; }
    status('กำลังค้นหา KTEC-GAUGE...', 'connecting');
    dev = await navigator.bluetooth.requestDevice({ filters: [{ name: 'KTEC-GAUGE' }, { services: [SVC] }], optionalServices: [SVC] });
    dev.removeEventListener('gattserverdisconnected', lost);
    dev.addEventListener('gattserverdisconnected', lost);
    status('กำลังเชื่อมต่อ...', 'connecting');
    const svc = await (await dev.gatt.connect()).getPrimaryService(SVC);
    const tx = await svc.getCharacteristic(TXU);
    line = ''; dec = new TextDecoder(); q = Promise.resolve(); authed = false;
    tx.addEventListener('characteristicvaluechanged', onData);
    await tx.startNotifications();
    try { rx = await svc.getCharacteristic(RXU); } catch (e) { rx = null; }   // เฟิร์มแวร์เก่า: ดูค่าสดได้อย่างเดียว
    status('Bluetooth connected', 'connected');
    buttons();
  }
  function disconnect() { if (linked()) dev.gatt.disconnect(); }
  function lost() {
    rx = null; authed = false; cancel = true; S.busy = false; buttons();
    status('บลูทูธหลุด (ถ้ากำลังอัดอยู่ เกจยังอัดต่อเอง) กดเชื่อมต่อใหม่', 'disconnected');
  }
  function onData(e) {
    line += dec.decode(e.target.value, { stream: true });
    let i;
    while ((i = line.indexOf('\n')) >= 0) {
      const s = line.slice(0, i); line = line.slice(i + 1);
      let m; try { m = JSON.parse(s); } catch (x) { continue; }
      if (m && m.fr) reply(m);
      if (onFrame) onFrame(m);
    }
    if (line.length > 20000) line = '';
  }

  /* ---------------- โปรโตคอลอัปโหลด / อัด ---------------- */
  function crc32(u) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u.length; i++) { c ^= u[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function pkt(cmd, ...parts) {
    const a = parts.map(p => typeof p === 'string' ? enc.encode(p) : p);
    const o = new Uint8Array(1 + a.reduce((s, x) => s + x.length, 0));
    o[0] = cmd; let i = 1; for (const x of a) { o.set(x, i); i += x.length; }
    return o;
  }
  function u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; }
  function write(data, fast) {                       // GATT ส่งได้ทีละคำสั่ง: ต่อคิว
    const p = q.then(() => {
      if (!rx) throw new Error('ไม่ได้เชื่อมต่อ หรือเฟิร์มแวร์ยังไม่รองรับการอัดผ่านบลูทูธ');
      return fast ? rx.writeValueWithoutResponse(data) : rx.writeValueWithResponse(data);
    });
    q = p.catch(() => {});
    return p;
  }
  function ask(type, data, ms = 8000) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => { delete waiters[type]; rej(new Error('เกจไม่ตอบ')); }, ms);
      waiters[type] = m => { clearTimeout(t); delete waiters[type]; res(m); };
      write(data).catch(e => { clearTimeout(t); delete waiters[type]; rej(e); });
    });
  }
  function reply(m) {
    if (m.fr === 'ack') { if (m.nak) { ack = m.off; nak = true; } else ack = Math.max(ack, m.off); return; }
    if (m.fr === 'state') { S = m.d; draw(); }
    if (m.fr === 'msg') say('kfFm', m.msg);
    if (m.fr === 'end') endReply = m;
    if (m.fr === 'auth' && !m.ok) { authed = false; say('kfSt', m.msg); buttons(); }
    if (waiters[m.fr]) waiters[m.fr](m);
  }
  const fail = e => say('kfSt', 'ผิดพลาด: ' + e.message);

  async function unlock() {
    try {
      if (!linked()) await connect();
      const a = await ask('auth', pkt(0x01, $('kfPin').value));
      authed = a.ok; say('kfSt', a.ok ? 'PIN ถูกต้อง พร้อมใช้งาน' : a.msg); buttons();
      if (authed) await ask('state', pkt(0x02));
    } catch (e) { fail(e); }
  }

  async function upload() {
    const f = $('kfFile').files[0];
    if (!f) { say('kfUm', 'เลือกไฟล์ก่อน'); return; }
    if (!/\.bin$/i.test(f.name)) { say('kfUm', 'ใช้ได้เฉพาะไฟล์ .bin'); return; }
    const d = new Uint8Array(await f.arrayBuffer());
    uploading = true; cancel = false; endReply = null; buttons();
    try {
      const b = await ask('begin', pkt(0x03, u32(d.length), u32(crc32(d)), f.name), 15000);
      if (!b.ok) throw new Error(b.msg);
      let next = 0, last = 0, moved = Date.now(), rew = 0;
      const chunk = b.chunk, t0 = Date.now();
      ack = 0; nak = false;
      while (ack < d.length) {
        if (cancel) throw new Error('ยกเลิกแล้ว');
        if (endReply) throw new Error(endReply.msg);
        if (ack !== last) { last = ack; moved = Date.now(); }
        if (nak) { nak = false; if (Date.now() - rew > 300) { next = ack; rew = Date.now(); } }
        if (Date.now() - moved > 15000) throw new Error('ส่งไม่ไป (หมดเวลา)');
        if (Date.now() - moved > 1500 && Date.now() - rew > 1500) { next = ack; rew = Date.now(); }
        if (next < d.length && next - ack < 3072) {
          const n = Math.min(chunk, d.length - next);
          await write(pkt(0x04, u32(next), d.subarray(next, next + n)), true);
          next += n;
        } else await sleep(10);
        const p = ack * 100 / d.length;
        $('kfUp').value = p;
        say('kfUm', p.toFixed(0) + '%  ' + (ack / 1024 / ((Date.now() - t0) / 1000 + .1)).toFixed(1) + ' KB/s');
      }
      const e = await ask('end', pkt(0x05), 30000);
      if (!e.ok) throw new Error(e.msg);
      $('kfUp').value = 100;
      say('kfUm', 'อัปโหลดสำเร็จ ตรวจ CRC ผ่าน: ' + e.msg);
    } catch (e) {
      say('kfUm', 'ไม่สำเร็จ: ' + e.message);
      write(pkt(0x09)).catch(() => {});
    }
    uploading = false; buttons();
  }

  function go(name, real) {
    if (real) {
      if (!confirm('อัดจริง: ' + name + '\nเครื่องดับ เปิดกุญแจไว้ ห้ามปิดกุญแจหรือถอดไฟระหว่างอัด')) return;
      if (prompt('พิมพ์ FLASH เพื่อยืนยัน') !== 'FLASH') return;
    }
    write(pkt(0x06, new Uint8Array([real]), real ? 'FLASH' : '', name)).catch(fail);
  }

  /* ---------------- หน้าจอ ---------------- */
  function buttons() {
    if (!$('kf')) return;
    const ok = authed && !uploading && !S.busy;
    $('kfSend').disabled = !ok; $('kfRef').disabled = !ok;
    $('kfCancel').disabled = !uploading; $('kfStop').disabled = !(authed && S.busy);
    $('kfLs').querySelectorAll('button').forEach(b => { b.disabled = !ok || !!(b.dataset.real && S.block); });
  }
  function draw() {
    if (!$('kf')) return;
    const names = ['ว่าง', 'กำลังทำงาน', 'เสร็จแล้ว', 'ผิดพลาด', 'ยกเลิก'];
    $('kfFl').value = S.pct || 0;
    say('kfFm', S.st || S.busy
      ? (S.real ? 'REAL ' : 'SIM ') + (S.cur || '') + ' : ' + (S.busy ? 'กำลังทำงาน' : names[S.st]) + ' ' + S.pct + '% ' + (S.ph || '') + ' ' + (S.msg || '')
      : (S.block ? 'อัดจริงยังไม่ได้: ' + S.block : 'พร้อมอัดจริง'));
    const ls = $('kfLs'); ls.textContent = '';
    for (const f of S.files || []) {
      const d = document.createElement('div'); d.className = 'kff';
      d.append(f.n + ' (' + (f.s / 1024).toFixed(1) + ' KB)', document.createElement('br'));
      for (const [t, cls, fn, real] of [
        ['SIM', '', () => go(f.n, 0)],
        ['อัดจริง', 'o', () => go(f.n, 1), true],
        ['ลบ', 'r', () => { if (confirm('ลบ ' + f.n + ' ?')) write(pkt(0x0A, f.n)).catch(fail); }]]) {
        const b = document.createElement('button');
        b.textContent = t; b.className = cls; b.onclick = fn; if (real) b.dataset.real = '1';
        d.append(b);
      }
      ls.append(d);
    }
    if (!(S.files || []).length) ls.textContent = 'ยังไม่มีไฟล์';
    buttons();
  }
  const CSS = '#kf{position:fixed;inset:0;z-index:1200;background:#000;color:#eee;overflow:auto;font:15px Tahoma,"Noto Sans Thai",sans-serif;padding:max(10px,env(safe-area-inset-top)) max(10px,env(safe-area-inset-right)) 20px max(10px,env(safe-area-inset-left))}' +
    '#kf[hidden]{display:none}#kf .w{max-width:640px;margin:auto}#kf .c{border:1px solid #3a3a40;padding:10px;margin-bottom:10px;overflow-wrap:anywhere}' +
    '#kf button{background:#111;color:#fff;border:1px solid #777;border-radius:2px;padding:9px 14px;font:inherit;margin:3px 2px}#kf button:disabled{opacity:.35}' +
    '#kf button.o{border-color:#ff8c14;color:#ff8c14}#kf button.r{border-color:#f33;color:#f33}#kf input{background:#111;color:#fff;border:1px solid #555;padding:8px;font:inherit;max-width:100%}' +
    '#kf progress{width:100%;height:14px}#kf .m{color:#aaa;min-height:1.3em}#kf .kff{border-top:1px solid #333;padding:6px 0}#kf .h{display:flex;justify-content:space-between;align-items:center;color:#ff8c14;font-weight:700}';
  const HTML = '<div class="w"><div class="c h">KTEC BLE FLASH<button id="kfX">ปิด ×</button></div>' +
    '<div class="c">PIN <input id="kfPin" type="password" inputmode="numeric" size="8"> <button id="kfCon">เชื่อมต่อ</button><div class="m" id="kfSt"></div></div>' +
    '<div class="c"><b>1. ส่งไฟล์ .bin เข้าเกจ</b><br><input id="kfFile" type="file" accept=".bin"><br><button id="kfSend">อัปโหลด</button><button id="kfCancel">ยกเลิก</button><progress id="kfUp" max="100" value="0"></progress><div class="m" id="kfUm"></div></div>' +
    '<div class="c"><b>2. ไฟล์ในเกจ</b> <button id="kfRef">รีเฟรช</button><div id="kfLs"></div></div>' +
    '<div class="c"><b>สถานะอัด</b><progress id="kfFl" max="100" value="0"></progress><div class="m" id="kfFm"></div><button class="r" id="kfStop">หยุด</button></div>' +
    '<div class="c"><button id="kfWifi">ใช้หน้าอัดผ่าน Wi-Fi แทน</button></div></div>';
  function openFlash(frameCb, statusCb, wifiCb) {
    onFrame = frameCb || onFrame; onStatus = statusCb || onStatus;
    if (!$('kf')) {
      const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      const el = document.createElement('div'); el.id = 'kf'; el.innerHTML = HTML; document.body.appendChild(el);
      $('kfX').onclick = () => { el.hidden = true; };
      $('kfCon').onclick = unlock; $('kfSend').onclick = upload;
      $('kfCancel').onclick = () => { cancel = true; };
      $('kfRef').onclick = () => write(pkt(0x02)).catch(fail);
      $('kfStop').onclick = () => write(pkt(0x07)).catch(fail);
      el.addEventListener('keydown', e => e.stopPropagation());   // ลูกศรในช่องกรอก ไม่ให้เปลี่ยนหน้าเกจ
    }
    $('kf').hidden = false;
    $('kfWifi').onclick = wifiCb || null;
    buttons();
  }
  window.KtecBle = { connect, disconnect, openFlash };
})();

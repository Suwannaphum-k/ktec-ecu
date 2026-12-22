/* KTEC BLE tunnel v3 — ส่งคำขอแบบเดียวกับ Wi-Fi ผ่าน Bluetooth
   แพ็กเก็ต: [ชนิด, id, ลำดับ, แฟล็ก(1=แรก 2=สุดท้าย)] + ข้อมูล ; แพ็กเก็ตแรกขึ้นต้นด้วยความยาวรวม 4 ไบต์ (LE)
   ชนิด: 1=คำขอ 2=คำตอบ 3=ข้อมูลสด */
(() => {
  const SVC = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const RX  = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // เว็บ -> ESP32
  const TX  = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // ESP32 -> เว็บ
  const CHUNK = 180;
  const enc = new TextEncoder(), dec = new TextDecoder();
  let dev = null, rx = null, onEvent = () => {}, onStatus = () => {};
  let pending = null, chain = Promise.resolve(), nextId = 0, wanted = false;
  const parts = {};

  function receive(e) {
    const v = e.target.value, p = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    if (p.length < 4) return;
    const [kind, id, seq, flags] = p;
    let body = p.slice(4), m = parts[kind];
    if (flags & 1) {
      if (body.length < 4) return;
      const len = new DataView(body.buffer).getUint32(0, true);
      if (len > 100000) return;
      m = parts[kind] = { id, seq: 0, len, got: 0, buf: new Uint8Array(len) };
      body = body.slice(4);
    }
    // แพ็กเก็ตหายหรือสลับ: ทิ้งทั้งข้อความ ดีกว่าแสดงค่าผิด
    if (!m || m.id !== id || m.seq !== seq || m.got + body.length > m.len) { delete parts[kind]; return; }
    m.buf.set(body, m.got); m.got += body.length; m.seq = (m.seq + 1) & 255;
    if (!(flags & 2)) return;
    delete parts[kind];
    if (m.got !== m.len) return;
    if (kind === 2 && pending && pending.id === id) pending.done(m.buf);
    else if (kind === 3) {
      const i = m.buf.indexOf(10);
      if (i >= 0) onEvent(dec.decode(m.buf.subarray(0, i)), dec.decode(m.buf.subarray(i + 1)));
    }
  }

  async function send(id, msg) {
    const all = new Uint8Array(4 + msg.length);
    new DataView(all.buffer).setUint32(0, msg.length, true); all.set(msg, 4);
    for (let off = 0, seq = 0; off < all.length; off += CHUNK, seq++) {
      const part = all.subarray(off, off + CHUNK), pkt = new Uint8Array(4 + part.length);
      pkt.set([1, id, seq & 255, (off === 0 ? 1 : 0) | (off + CHUNK >= all.length ? 2 : 0)]);
      pkt.set(part, 4);
      await rx.writeValueWithResponse(pkt);
    }
  }

  function exchange(method, path, body) {
    return new Promise((resolve, reject) => {
      if (!rx) return reject(new Error('ไม่ได้ต่อ Bluetooth'));
      const id = nextId = (nextId + 1) & 255;
      const head = enc.encode(method + ' ' + path + '\n');
      const msg = new Uint8Array(head.length + (body ? body.length : 0));
      msg.set(head); if (body) msg.set(body, head.length);
      const end = () => { clearTimeout(timer); pending = null; };
      const timer = setTimeout(() => { end(); reject(new Error('ESP32 ไม่ตอบ')); }, 8000);
      pending = {
        id,
        done(buf) {
          end();
          if (buf.length < 2) return reject(new Error('คำตอบเสีย'));
          const status = buf[0] | (buf[1] << 8), data = buf.slice(2);
          resolve({
            ok: status >= 200 && status < 300, status,
            text: async () => dec.decode(data),
            json: async () => JSON.parse(dec.decode(data)),
            arrayBuffer: async () => data.buffer
          });
        },
        fail(err) { end(); reject(err); }
      };
      send(id, msg).catch(err => { if (pending && pending.id === id) pending.fail(err); });
    });
  }

  // ทีละคำขอ และไม่ส่งคำสั่งซ้ำเอง (กันล้าง DTC / รีเซ็ต ECU สองรอบ)
  function bleFetch(path, opt = {}) {
    const run = chain.then(() => exchange(opt.method || 'GET', path, opt.body));
    chain = run.catch(() => {});
    return run;
  }

  async function open() {
    const gatt = await dev.gatt.connect();
    const svc = await gatt.getPrimaryService(SVC);
    const tx = await svc.getCharacteristic(TX);
    rx = await svc.getCharacteristic(RX);
    tx.addEventListener('characteristicvaluechanged', receive);
    await tx.startNotifications();
    onStatus('เชื่อมต่อแล้ว · ' + (dev.name || 'KTEC-GAUGE'), 'connected');
  }

  async function lost() {
    rx = null;
    if (pending) pending.fail(new Error('Bluetooth หลุด'));
    onStatus('Bluetooth หลุด', 'disconnected');
    for (let i = 1; wanted && i <= 5; i++) {
      onStatus('กำลังต่อใหม่ ' + i + '/5', 'connecting');
      await new Promise(r => setTimeout(r, 1500));
      if (!wanted) return;
      try { await open(); return; } catch (e) {}
    }
    if (wanted) onStatus('ต่อใหม่ไม่สำเร็จ กด CONNECT อีกครั้ง', 'error');
  }

  window.KtecBle = {
    async connect(eventCb, statusCb) {
      onEvent = eventCb; onStatus = statusCb;
      if (!navigator.bluetooth) throw new Error('เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth (ใช้ Chrome/Edge ผ่าน HTTPS)');
      onStatus('กำลังค้นหา...', 'connecting');
      const d = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC] }] });
      if (dev !== d) { dev = d; dev.addEventListener('gattserverdisconnected', lost); }
      wanted = true;
      await open();
    },
    disconnect() {
      wanted = false;
      if (dev && dev.gatt.connected) dev.gatt.disconnect();
      else onStatus('ตัดการเชื่อมต่อแล้ว', 'disconnected');
    },
    fetch: bleFetch
  };
})();

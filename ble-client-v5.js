/* KTEC C3 BLE bridge v5
 * Web Bluetooth transport for all dashboard telemetry + ECU file upload/flash.
 * Nordic UART Service; compatible with KTEC_C3_ble_tunnel_v4.cpp.
 */
(() => {
  'use strict';
  // Opened inside index.html: reuse its Bluetooth connection.
  let host=null;try{if(parent!==window&&parent.KtecBle)host=parent}catch(e){}
  if(host){
    window.KtecBle=host.KtecBle;window.fetch=(i,o)=>host.fetch(i,o);window.XMLHttpRequest=host.XMLHttpRequest;
    addEventListener('click',e=>{const a=e.target.closest('a[href="./"]');if(a){e.preventDefault();host.ktecClose()}},true);
    return;
  }
  window.ktecClose=()=>{const o=document.getElementById('ktecOver');if(o)o.remove()};
  window.ktecOpen=p=>{
    if(p[0]==='/'){if(window.KtecBle.isConnected)alert('เมนูนี้ใช้ได้เฉพาะ Wi-Fi ของเกจ');else location.href=p;return}
    if(location.protocol==='file:'){location.href=p;return}
    window.ktecClose();
    const o=document.createElement('div');o.id='ktecOver';o.style.cssText='position:fixed;inset:0;z-index:999;background:#000;display:flex;flex-direction:column';
    const b=document.createElement('button');b.textContent='← กลับหน้าปัด';b.style.cssText='padding:10px;background:#132248;color:#fff;border:0';b.onclick=window.ktecClose;
    const f=document.createElement('iframe');f.src=p;f.style.cssText='flex:1;border:0;width:100%';
    o.append(b,f);document.body.appendChild(o);
  };
  const SVC='6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const RX='6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const TX='6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const enc=new TextEncoder(), dec=new TextDecoder();
  let dev=null,rx=null,tx=null,connected=false,wanted=false,rememberedDevices=[];
  // Preload devices already authorized by the user so later uploads can reconnect silently.
  try{if(navigator.bluetooth&&navigator.bluetooth.getDevices){navigator.bluetooth.getDevices().then(ds=>{rememberedDevices=ds||[];}).catch(()=>{});}}catch(e){}
  let onStatus=()=>{}, chain=Promise.resolve(),nextId=0,pending=null;
  const parts={}; let rawBytes=[],lastState=null,uploading=false,ack={off:0,nak:false};
  const listeners=new Map(), frameWaiters=[], frameCache=new Map();
  const emit=(name,data)=> {
    const ev={type:name,data,target:ble};
    (listeners.get(name)||[]).slice().forEach(fn=>{try{fn(ev)}catch(e){}});
    if(name==='s' && ble.onSnapshot) try{ble.onSnapshot(data)}catch(e){}
  };
  function frame(obj) {
    if(!obj||!obj.fr)return;
    if(obj.fr==='state')lastState=obj.d;
    if(obj.fr==='ack'){ack.off=Number(obj.off)||0;if(obj.nak)ack.nak=true;return;}
    for(let i=frameWaiters.length-1;i>=0;i--){
      const w=frameWaiters[i];
      if(w.types.includes(obj.fr)){frameWaiters.splice(i,1);clearTimeout(w.timer);w.resolve(obj);return;}
    }
    frameCache.set(obj.fr,obj);
    emit('control',obj);
  }
  function waitFrame(types,ms=12000){
    const wantedTypes=Array.isArray(types)?types:[types];
    for(const t of wantedTypes){if(frameCache.has(t)){const cached=frameCache.get(t);frameCache.delete(t);return Promise.resolve(cached)}}
    return new Promise((resolve,reject)=>{
      const w={types:wantedTypes,resolve,reject,timer:null};
      w.timer=setTimeout(()=>{const i=frameWaiters.indexOf(w);if(i>=0)frameWaiters.splice(i,1);reject(new Error('BLE response timeout: '+w.types.join('/')))},ms);
      frameWaiters.push(w);
    });
  }
  function parseRaw(bytes){
    for(const c of bytes){
      if(c===10){const t=dec.decode(new Uint8Array(rawBytes));rawBytes=[];try{frame(JSON.parse(t))}catch(e){}}
      else if(rawBytes.length<8192)rawBytes.push(c);else rawBytes=[];
    }
  }
  function receive(e){
    const v=e.target.value,p=new Uint8Array(v.buffer,v.byteOffset,v.byteLength);
    if(!p.length)return;
    // binary tunnel packets start with 2 or 3; everything else is JSON text (the newline arrives alone)
    if(p[0]!==2&&p[0]!==3){parseRaw(p);return;}
    if(p.length<4)return;
    const [kind,id,seq,flags]=p;
    if(kind!==2&&kind!==3){parseRaw(p);return;}
    let m=parts[kind],body=p.slice(4);
    if(flags&1){
      if(body.length<4)return;
      const len=new DataView(body.buffer,body.byteOffset,4).getUint32(0,true);
      if(!len||len>100000){if(kind===2&&pending&&pending.id===id)pending.fail(new Error('คำตอบใหญ่เกิน ('+len+' B)'));return;}
      m=parts[kind]={id,seq:0,len,got:0,buf:new Uint8Array(len)};
      body=body.slice(4);
    }
    if(!m||m.id!==id||m.seq!==seq||m.got+body.length>m.len){
      delete parts[kind];
      if(kind===2&&pending&&pending.id===id)pending.fail(new Error('แพ็กเก็ตหาย (ได้ '+(m&&m.id===id?m.got+'/'+m.len:'0')+' B)'));
      return;
    }
    m.buf.set(body,m.got);m.got+=body.length;m.seq=(m.seq+1)&255;
    if(kind===2&&pending&&pending.id===id)pending.touch();
    if(!(flags&2))return;
    delete parts[kind];if(m.got!==m.len)return;
    if(kind===2&&pending&&pending.id===id)pending.done(m.buf);
    else if(kind===3){const i=m.buf.indexOf(10);if(i>=0)emit(dec.decode(m.buf.subarray(0,i)),dec.decode(m.buf.subarray(i+1)));}
  }
  async function writePacket(p,withResponse=true){
    if(!rx||!connected)throw new Error('ไม่ได้เชื่อมต่อ Bluetooth');
    if(withResponse){
      if(rx.writeValueWithResponse)await rx.writeValueWithResponse(p);
      else await rx.writeValue(p);
    }else{
      if(rx.writeValueWithoutResponse)await rx.writeValueWithoutResponse(p);
      else await rx.writeValue(p);
    }
  }
  async function tunnelSend(id,msg){
    const all=new Uint8Array(4+msg.length);
    new DataView(all.buffer).setUint32(0,msg.length,true);all.set(msg,4);
    for(let off=0,seq=0;off<all.length;off+=16,seq++){
      const part=all.subarray(off,Math.min(off+16,all.length)),pkt=new Uint8Array(4+part.length);
      pkt.set([1,id,seq&255,(off===0?1:0)|(off+part.length>=all.length?2:0)]);
      pkt.set(part,4);await writePacket(pkt,true);
    }
  }
  function exchange(method,path,body){
    return new Promise((resolve,reject)=>{
      if(!connected||!rx)return reject(new Error('ไม่ได้ต่อ Bluetooth'));
      const id=nextId=(nextId+1)&255;
      const head=enc.encode(method+' '+path+'\n'),msg=new Uint8Array(head.length+(body?body.length:0));
      msg.set(head);if(body)msg.set(body,head.length);
      const wait=path==='/afr'?25000:10000;
      const end=()=>{clearTimeout(timer);if(pending&&pending.id===id)pending=null};
      let timer;const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>{end();const m=parts[2],got=m&&m.id===id?m.got+'/'+m.len+' B':'ไม่มีข้อมูลกลับมาเลย';reject(new Error('ESP32 ไม่ตอบ '+path+' ('+got+')'))},wait)};arm();
      pending={id,touch:arm,done(buf){end();if(buf.length<2)return reject(new Error('คำตอบ BLE เสีย'));
        const status=buf[0]|(buf[1]<<8),data=buf.slice(2);
        resolve({ok:status>=200&&status<300,status,text:async()=>dec.decode(data),json:async()=>JSON.parse(dec.decode(data)),arrayBuffer:async()=>data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)});
      },fail(err){end();reject(err)}};
      tunnelSend(id,msg).catch(e=>{if(pending&&pending.id===id)pending.fail(e)});
    });
  }
  // /afr is large: one request at a time, cached; the live cursor comes from the fast 'f' frames.
  let afrText=null,afrAt=0,afrJob=null,cur=null,gen=0;
  listeners.set('f',[e=>{try{const f=JSON.parse(e.data);cur={lr:f.lr,lc:f.lc}}catch(x){}}]);
  function afrLoad(){
    if(afrJob)return afrJob;
    const g=gen,get=()=>queued('/afr',{}).then(async r=>{const t=await r.text();if(!r.ok)throw new Error('AFR '+r.status);JSON.parse(t);return t});
    const again=()=>new Promise(r=>setTimeout(r,800)).then(get);
    const job=get().catch(again).catch(again).then(t=>{if(g===gen){afrText=t;afrAt=Date.now()}return t}).finally(()=>{if(afrJob===job)afrJob=null});
    return afrJob=job;
  }
  function afrFetch(){
    const out=t=>{const o=JSON.parse(t);if(cur&&cur.lr!==undefined)Object.assign(o,cur);return new Response(JSON.stringify(o),{status:200})};
    if(!afrText)return afrLoad().then(out);
    if(Date.now()-afrAt>6000)afrLoad().catch(()=>{});
    return Promise.resolve(out(afrText));
  }
  function bleFetch(path,opt={}){
    if(path==='/afr?fresh=1'){afrText=null;return afrFetch()}
    if(path==='/afr')return afrFetch();
    // a command may change the table: drop the cached copy
    if(path.startsWith('/c?')){gen++;afrText=null;afrJob=null;return queued(path,opt).finally(()=>{gen++;afrText=null;afrJob=null})}
    return queued(path,opt);
  }
  function queued(path,opt={}){
    if(path.startsWith('/fl/')&&(uploading||(lastState&&lastState.busy))){
      const t=JSON.stringify(lastState||{});return Promise.resolve(new Response(t,{status:200}));
    }
    if(/[?&]n=(dtcclr|ecurst)\b/.test(path)&&!authPin){
      return authenticate().then(()=>bleFetch(path,opt)).catch(e=>{alert(e.message);throw e});
    }
    const run=chain.then(()=>exchange(opt.method||'GET',path,opt.body));
    chain=run.catch(()=>{});return run;
  }
  function u32(n){return new Uint8Array([n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255])}
  function crc32(buf){
    let c=0xffffffff;
    for(let i=0;i<buf.length;i++){c^=buf[i];for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}
    return (c^0xffffffff)>>>0;
  }
  async function command(cmd,payload=new Uint8Array()){
    const b=new Uint8Array(1+payload.length);b[0]=cmd;b.set(payload,1);if(cmd!==4)frameCache.clear();await writePacket(b,true);
  }
  // Must match BLE_FLASH_PIN in the ESP32-C3 firmware.
  let authPin=null;
  async function ensureConnected(){
    if(connected)return true;
    if(!navigator.bluetooth)throw new Error('ใช้ Chrome หรือ Edge ผ่าน HTTPS เพื่อเชื่อมต่อ BLE');
    if(!dev&&rememberedDevices.length)dev=rememberedDevices.find(d=>d.gatt)||null;
    if(dev){try{wanted=true;await open();return true}catch(e){dev=null}}
    // Must be invoked synchronously from the upload button gesture on first-time pairing.
    onStatus('กรุณาเลือก KTEC BLE ในหน้าต่าง Bluetooth...','connecting');
    dev=await navigator.bluetooth.requestDevice({filters:[{name:'KTEC BLE'},{services:[SVC]}],optionalServices:[SVC]});
    dev.removeEventListener('gattserverdisconnected',lost);
    dev.addEventListener('gattserverdisconnected',lost);
    wanted=true;await open();return true;
  }
  async function authenticate(pin){
    if(!pin)pin=prompt('ใส่ PIN ของเกจ');
    if(!pin)throw new Error('ยกเลิกการใส่ PIN');
    await command(1,enc.encode(String(pin)));
    const a=await waitFrame('auth',8000);
    if(!a.ok)throw new Error(a.msg||'PIN ไม่ถูกต้อง');
    authPin=String(pin);return true;
  }
  function cleanName(n){return String(n||'ktec.bin').replace(/^.*[\\/]/,'').replace(/[^A-Za-z0-9._-]/g,'_').slice(0,63)||'ktec.bin'}
  async function uploadFile(file,onProgress){
    if(uploading)throw new Error('กำลังอัปโหลดอยู่');
    uploading=true;
    try{return await doUpload(file,onProgress)}catch(e){command(9).catch(()=>{});throw e}finally{uploading=false}
  }
  async function doUpload(file,onProgress){
    await ensureConnected();
    if(!/\.bin$/i.test(file.name))throw new Error('รองรับเฉพาะไฟล์ .bin');
    if(!authPin)await authenticate();
    const data=new Uint8Array(await file.arrayBuffer()),name=cleanName(file.name),crc=crc32(data);
    const begin=new Uint8Array(8+enc.encode(name).length);
    begin.set(u32(data.length),0);begin.set(u32(crc),4);begin.set(enc.encode(name),8);
    const readyP=waitFrame('begin',15000);await command(3,begin);
    const ready=await readyP;if(!ready.ok)throw new Error(ready.msg||'เริ่มอัปโหลดไม่สำเร็จ');
    const chunk=Math.max(1,Math.min(239,Number(ready.chunk)||15));
    // keep up to 3 KB in flight (gauge buffer is 8 KB) instead of stopping at every ACK
    ack={off:0,nak:false};
    let off=0,seen=0,t=Date.now(),stall=0;
    while(ack.off<data.length){
      if(!connected)throw new Error('Bluetooth หลุด');
      if(ack.nak){ack.nak=false;off=ack.off;await new Promise(r=>setTimeout(r,100))}
      if(ack.off!==seen){seen=ack.off;t=Date.now();stall=0;if(onProgress)onProgress(Math.round(seen*100/data.length),seen,data.length)}
      if(off<data.length&&off-ack.off<3072){
        const end=Math.min(off+chunk,data.length),pk=new Uint8Array(5+end-off);
        pk[0]=4;pk.set(u32(off),1);pk.set(data.subarray(off,end),5);
        await writePacket(pk,false);off=end;
      }else{
        await new Promise(r=>setTimeout(r,8));
        if(Date.now()-t>3000){if(++stall>5)throw new Error('อัปโหลดค้าง ลองใหม่');off=ack.off;t=Date.now()}
      }
    }
    const endP=waitFrame('end',20000);await command(5);
    const result=await endP;if(!result.ok)throw new Error(result.msg||'บันทึกไฟล์ไม่สำเร็จ');
    authPin=authPin;return {ok:true,name:result.msg||name,size:data.length,crc};
  }
  async function flashFile(name,real=false){
    await ensureConnected();if(!authPin)await authenticate();
    const n=enc.encode(cleanName(name)),prefix=real?enc.encode('FLASH'):new Uint8Array();
    const p=new Uint8Array(1+prefix.length+n.length);p[0]=real?1:0;p.set(prefix,1);p.set(n,1+prefix.length);
    const w=waitFrame('msg',10000);await command(6,p);const r=await w;
    if(!r.ok)throw new Error(r.msg||'สั่งอัดไฟล์ไม่สำเร็จ');return r;
  }
  async function stopFlash(){await ensureConnected();if(!authPin)await authenticate();const w=waitFrame('msg',8000);await command(7);return await w}
  async function deleteFile(name){await ensureConnected();if(!authPin)await authenticate();const w=waitFrame('msg',10000);await command(10,enc.encode(cleanName(name)));return await w}
  async function scanFiles(){await ensureConnected();if(!authPin)await authenticate();await command(2);return await waitFrame('state',12000)}
  async function connect(eventCb,statusCb){
    if(eventCb)ble.onSnapshot=eventCb;if(statusCb)onStatus=statusCb;
    if(connected)return true;
    onStatus('กำลังค้นหา KTEC BLE...','connecting');
    await ensureConnected();
  }
  async function open(){
    const gatt=await dev.gatt.connect(),svc=await gatt.getPrimaryService(SVC);
    tx=await svc.getCharacteristic(TX);rx=await svc.getCharacteristic(RX);
    tx.addEventListener('characteristicvaluechanged',receive);await tx.startNotifications();
    connected=true;onStatus('เชื่อมต่อ Bluetooth แล้ว · '+(dev.name||'KTEC BLE'),'connected');
  }
  async function lost(){
    connected=false;rx=null;tx=null;authPin=null;lastState=null;rawBytes=[];if(pending)pending.fail(new Error('Bluetooth หลุด'));
    frameWaiters.splice(0).forEach(w=>{clearTimeout(w.timer);w.reject(new Error('Bluetooth หลุด'))});
    onStatus('Bluetooth หลุด','disconnected');
    for(let i=1;wanted&&i<=5;i++){onStatus('กำลังเชื่อมต่อใหม่ '+i+'/5','connecting');await new Promise(r=>setTimeout(r,1200));try{await open();return}catch(e){}}
    if(wanted)onStatus('เชื่อมต่อใหม่ไม่สำเร็จ','error');
  }
  const ble={
    onSnapshot:null,
    get isConnected(){return connected},
    connect,disconnect(){wanted=false;connected=false;if(dev&&dev.gatt.connected)dev.gatt.disconnect();onStatus('ตัดการเชื่อมต่อแล้ว','disconnected')},
    fetch:bleFetch,addEventListener(n,fn){if(!listeners.has(n))listeners.set(n,[]);listeners.get(n).push(fn)},
    uploadFile,flashFile,stopFlash,deleteFile,scanFiles,authenticate,ensureConnected
  };
  window.KtecBle=ble;
  window.ktecConnect=async function(){
    try{
      if(connected){if(typeof window.sse==='function')window.sse();if(typeof window.tick==='function')window.tick();return;}
      await ble.connect(null,(msg)=>{const b=document.getElementById('bleStatus');if(b)b.textContent=msg;});
      const b=document.getElementById('bleStatus');if(b)b.textContent='BLUETOOTH CONNECTED';
      if(typeof window.sse==='function')window.sse();
      if(typeof window.tick==='function')window.tick();
      if(typeof window.poll==='function')window.poll();
    }catch(e){alert(e&&e.message||e);}
  };

  // Route the existing dashboard's fetch calls through the BLE request tunnel.
  const nativeFetch=window.fetch.bind(window);
  window.fetch=function(input,init){
    const raw=typeof input==='string'?input:(input&&input.url)||'';
    // '/fl/s' style paths are gauge requests; do not resolve them against file:///C:/...
    const local=raw[0]==='/'&&raw[1]!=='/';
    let u;try{u=new URL(raw,local?'http://ktec.local':location.href)}catch(e){return nativeFetch(input,init)}
    if(!connected||(!local&&u.origin!==location.origin))return nativeFetch(input,init);
    const path=u.pathname+u.search,method=((init&&init.method)||'GET').toUpperCase();
    if(path.startsWith('/fl/go?')){
      const q=new URLSearchParams(u.search),name=q.get('f')||'',real=q.get('m')==='real';
      return flashFile(name,real).then(x=>new Response(JSON.stringify({ok:true,msg:x.msg}),{status:200,headers:{'Content-Type':'application/json'}})).catch(e=>new Response(JSON.stringify({ok:false,msg:e.message}),{status:400,headers:{'Content-Type':'application/json'}}));
    }
    if(path.startsWith('/fl/del?')){
      const q=new URLSearchParams(u.search);return deleteFile(q.get('f')||'').then(x=>new Response(JSON.stringify({ok:x.ok,msg:x.msg}),{status:200,headers:{'Content-Type':'application/json'}}));
    }
    if(u.pathname==='/fl/stop')return stopFlash().then(x=>new Response(JSON.stringify(x),{status:200,headers:{'Content-Type':'application/json'}}));
    if(method==='GET'&&(['/s','/afr','/lv','/fl/s','/fl/scan','/ecu','/ecu/read','/lib/list'].includes(u.pathname)||u.pathname==='/c'||u.pathname==='/lib/get')){
      return bleFetch(path,{method}).then(async r=>new Response(await r.text(),{status:r.status,headers:{'Content-Type':'application/json'}}));
    }
    if(u.pathname==='/tune/get')return Promise.resolve(new Response('ดึงไฟล์จากเกจผ่านบลูทูธไม่ได้ ให้เลือกไฟล์จากเครื่อง',{status:404}));
    return nativeFetch(input,init);
  };

  // tune.html saves with XHR POST /up: send it over BLE instead.
  const xo=XMLHttpRequest.prototype.open,xs=XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open=function(m,url,...r){this._ktec=url;return xo.call(this,m,url,...r)};
  XMLHttpRequest.prototype.send=function(body){
    if(!connected||this._ktec!=='/up')return xs.call(this,body);
    const file=body.get('f'),done=o=>{
      Object.defineProperty(this,'responseText',{configurable:true,value:JSON.stringify(o)});
      if(this.upload.onload)this.upload.onload({});if(this.onload)this.onload({})};
    uploadFile(file,(p,l,t)=>{if(this.upload.onprogress)this.upload.onprogress({lengthComputable:true,loaded:l,total:t})})
      .then(j=>done({ok:true,name:j.name,msg:j.name}),e=>done({ok:false,msg:e.message}));
  };

  // Pages without their own connect button (flash.html) get one.
  addEventListener('DOMContentLoaded',()=>{
    if(document.querySelector('[onclick*="ktecConnect"]'))return;
    const b=document.createElement('button');b.textContent='CONNECT BLUETOOTH';
    b.style.cssText='position:fixed;right:8px;bottom:8px;z-index:99;padding:10px;background:#132248;color:#fff;border:1px solid #89a';
    b.onclick=()=>window.ktecConnect();document.body.appendChild(b);
  });

  // Replace the dashboard's Wi-Fi EventSource with BLE notifications.
  const NativeES=window.EventSource;
  if(NativeES)window.EventSource=function(url){
    if(!connected)return new NativeES(url);
    const mine=[];
    const obj={onmessage:null,onopen:null,onerror:null,readyState:1,closed:false,
      addEventListener(type,fn){ble.addEventListener(type,fn);mine.push([type,fn])},
      removeEventListener(){},close(){mine.forEach(([t,f])=>{const a=listeners.get(t)||[],i=a.indexOf(f);if(i>=0)a.splice(i,1)});this.closed=true;this.readyState=2}};
    const full=e=>{if(obj.onmessage)obj.onmessage({data:e.data,type:'message'})};
    const state=e=>{if(obj.onmessage)obj.onmessage({data:e.data,type:'message'})};
    obj.addEventListener('s',full);obj.addEventListener('snapshot',state);
    setTimeout(()=>{if(obj.onopen)obj.onopen({})},0);return obj;
  };
})();

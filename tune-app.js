/* KTEC TUNE app layout: model library + full-screen table editor, on top of the existing tune.html logic */
(()=>{
const css=`
body{padding:0 0 70px!important;background:#08090c!important}
#kNav{position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;gap:6px;padding:8px 8px calc(8px + env(safe-area-inset-bottom));background:#10131a;border-top:1px solid #262b36}
#kNav button{flex:1;margin:0;padding:12px 0;border:1px solid #262b36;border-radius:12px;font-style:normal}
#kNav button.on{background:#201508!important;color:#ff8c14;border-color:#ff8c14}
#kLib{padding:10px;max-width:760px;margin:auto}
#kLib input[type=search]{width:100%;padding:13px;border-radius:12px;border:1px solid #2b303c;background:#12151d;color:#fff;font-size:16px}
.kbar{display:flex;gap:8px;margin:8px 0;flex-wrap:wrap}
.kh{color:#8b93a5;font-weight:700;margin:16px 2px 6px}
.km{display:flex;gap:10px;align-items:center;padding:13px;margin:7px 0;border:1px solid #232834;border-radius:14px;background:#12151d;cursor:pointer}
.km div{flex:1;min-width:0;word-break:break-all}
.kb{font-size:11px;font-weight:700;border:1px solid;border-radius:7px;padding:2px 8px}
.kx{background:none;border:0;color:#778;padding:4px 8px;margin:0}
.card{border-radius:14px!important;border-color:#232834!important;background:#0e1016!important}
body.kt-table #wrap{grid-template-columns:1fr!important}
body.kt-table .sc{max-height:calc(100dvh - 230px)!important}
body.kt-table #wrap button{border-radius:10px}`;
document.head.insertAdjacentHTML('beforeend','<style>'+css+'</style>');
const $=i=>document.getElementById(i), wrap=$('wrap');
const tools=[...document.querySelectorAll('.card')].filter(c=>!wrap.contains(c));
const lib=document.createElement('div');lib.id='kLib';
lib.innerHTML=`<input type=search placeholder="ค้นหารุ่น เช่น wave 125, dream, K2F">
<div class=kbar><button id=kAdd>+ เพิ่มไฟล์ BIN / XDF</button><button id=kOnly>มี XDF</button></div>
<input type=file id=kPick multiple hidden><div id=kList></div>`;
wrap.parentNode.insertBefore(lib,tools[0]||wrap);
document.body.insertAdjacentHTML('beforeend','<nav id=kNav><button data-s=lib>คลังรุ่น</button><button data-s=table>ตาราง</button><button data-s=tools>เครื่องมือ</button></nav>');
function show(s){
  lib.style.display=s==='lib'?'':'none';
  tools.forEach(c=>c.style.display=s==='tools'?'':'none');
  wrap.style.display=s==='table'?'':'none';
  document.body.classList.toggle('kt-table',s==='table');
  document.querySelectorAll('#kNav button').forEach(b=>b.classList.toggle('on',b.dataset.s===s));
  if(s==='table')dispatchEvent(new Event('resize'));
}
document.querySelectorAll('#kNav button').forEach(b=>b.onclick=()=>show(b.dataset.s));
// files stay on this device (IndexedDB)
let db,only=false,files=[];
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const store=m=>db.transaction('f',m).objectStore('f');
const key=n=>(n.toUpperCase().match(/K[A-Z0-9]{2}-[A-Z][A-Z0-9]{2}(?![A-Z0-9])/)||[n.replace(/\.\w+$/,'')])[0];
const family=n=>['WAVE','DREAM','SCOOPY','CLICK','PCX','MSX','ZOOMER','SUPER CUB'].find(f=>n.toUpperCase().replace(/[_-]/g,' ').includes(f))||'อื่น ๆ';
const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function draw(){
  const q=lib.querySelector('[type=search]').value.toLowerCase().split(/\s+/),models={};
  files.forEach(f=>(models[key(f.name)]=models[key(f.name)]||[]).push(f));
  const groups={};
  for(const [k,v] of Object.entries(models)){
    const names=v.map(f=>f.name).join(' '),xdf=v.some(f=>/\.(xdf|xml)$/i.test(f.name));
    if((only&&!xdf)||!q.every(w=>names.toLowerCase().includes(w)))continue;
    (groups[family(names)]=groups[family(names)]||[]).push({k,v,xdf,bin:v.some(f=>/\.bin$/i.test(f.name))});
  }
  $('kList').innerHTML=Object.entries(groups).map(([g,a])=>`<div class=kh>${g} (${a.length})</div>`+a.map(m=>
    `<div class=km data-k="${esc(m.k)}"><div><b>${esc(m.v[0].name.replace(/\.\w+$/,''))}</b><br><small>${esc(m.k)}</small></div>
    ${m.bin?'<span class=kb style="color:#ffc93c">BIN</span>':''}${m.xdf?'<span class=kb style="color:#35e06a">XDF</span>':''}<button class=kx>✕</button></div>`).join('')).join('')
    ||'<div class=kh>ยังไม่มีไฟล์ กด “เพิ่มไฟล์” เพื่อเก็บไฟล์รถของคุณไว้ในคลัง</div>';
}
async function reload(){files=await req(store('readonly').getAll());draw()}
$('kList').onclick=async e=>{
  const row=e.target.closest('.km');if(!row)return;
  const mine=files.filter(f=>key(f.name)===row.dataset.k);
  if(e.target.closest('.kx')){if(confirm('ลบรุ่นนี้ออกจากคลัง?')){for(const f of mine)await req(store('readwrite').delete(f.name));reload()}return}
  const bins=mine.filter(f=>/\.bin$/i.test(f.name));
  if(bins.length>1&&!confirm('รุ่นนี้มี BIN หลายไฟล์ จะเปิด '+bins[0].name+' ใช่ไหม?'))return;
  const dt=new DataTransfer();
  [...bins.slice(0,1),...mine.filter(f=>!/\.bin$/i.test(f.name)).slice(0,1)].forEach(f=>dt.items.add(new File([f.data],f.name)));
  $('lf').files=dt.files;await window.lo();show('table');
};
$('kAdd').onclick=()=>$('kPick').click();
$('kPick').onchange=async e=>{for(const f of e.target.files){const data=await f.arrayBuffer();await req(store('readwrite').put({name:f.name,data}))}e.target.value='';reload()};
$('kOnly').onclick=()=>{only=!only;$('kOnly').style.color=only?'#35e06a':'';draw()};
lib.querySelector('[type=search]').oninput=draw;
show('lib');
$('lf').removeAttribute('accept'); // iOS greys out .xdf when a type filter is set
const open=indexedDB.open('ktec-lib',1);open.onupgradeneeded=()=>open.result.createObjectStore('f',{keyPath:'name'});
req(open).then(d=>{db=d;reload()}).catch(()=>{$('kList').textContent='เบราว์เซอร์นี้เก็บคลังไฟล์ไม่ได้ ใช้แท็บเครื่องมือเพื่อเลือกไฟล์'});
})();

/* KTEC focus view: table only, with a side rail that drives the existing edit buttons */
(()=>{
const $=i=>document.getElementById(i),gr=$('gr');if(!gr)return;
document.head.insertAdjacentHTML('beforeend',`<style>
#kFocus{display:none}
body.kt-table #kFocus{display:block;position:fixed;right:8px;bottom:86px;z-index:60}
#kFocus button{margin:0}
body.kt-full #kNav,body.kt-full #kFocus>button{display:none}
body.kt-full #gr{position:fixed;left:0;top:0;right:92px;bottom:0;max-height:none!important;z-index:70;background:#08090c}
#kRail{display:none;position:fixed;right:0;top:0;bottom:0;width:92px;z-index:71;background:#14100a;border-left:2px solid #ff8c14;padding:6px;box-sizing:border-box;overflow:auto;text-align:center;color:#ffb866;font-size:12px}
body.kt-full #kRail{display:block}
#kRail button{width:100%;margin:3px 0!important;padding:9px 0;letter-spacing:0;font-size:13px}
#kRail input{width:100%}</style>`);
document.body.insertAdjacentHTML('beforeend',`<div id=kFocus><button style="background:#ff8c14;color:#000;padding:12px 16px">เต็มจอ</button></div>
<div id=kRail><button data-x=close>ออก</button><div id=kInfo></div>ขนาด<input id=kZoom type=range min=7 max=22 step=0.5 value=12>
<button data-b="+">+</button><button data-b="−">−</button><button data-b="SELECT ALL">ทั้งหมด</button><button data-b="CLEAR SEL">ยกเลิก</button>
<button data-b="UNDO">ย้อน</button><button data-b="REDO">ทำซ้ำ</button><button data-b="COPY">คัดลอก</button><button data-b="PASTE">วาง</button></div>`);
const size=()=>{const px=$('kZoom').value+'px';gr.querySelectorAll('table,td,th').forEach(e=>{e.style.fontSize=px});};
const info=()=>{const r=gr.querySelectorAll('tr'),c=r[0]?r[0].children.length:0;$('kInfo').textContent=c?(r.length-1)+'×'+(c-1):''};
const set=on=>{document.body.classList.toggle('kt-full',on);if(on){info();size()}else gr.querySelectorAll('table,td,th').forEach(e=>e.style.fontSize='')};
$('kFocus').firstChild.onclick=()=>set(true);
$('kZoom').oninput=size;
new MutationObserver(()=>{if(document.body.classList.contains('kt-full')){info();size()}}).observe(gr,{childList:true,subtree:true});
$('kRail').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.x)return set(false);
  const t=[...$('wrap').querySelectorAll('button')].find(x=>x.textContent.trim()===b.dataset.b);if(t)t.click()};
document.querySelectorAll('#kNav button').forEach(n=>n.addEventListener('click',()=>set(false)));
})();

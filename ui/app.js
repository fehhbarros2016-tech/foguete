/* Foguete — frontend. Com Tauri usa o backend; sem Tauri roda em modo demonstração. */
{
const T = window.__TAURI__;
const REAL = !!T;
const inv = (c, a) => REAL ? T.core.invoke(c, a) : Promise.reject('demo');
window.inv = inv;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}}, set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const num = (v, d=0) => v==null||isNaN(v) ? '—' : (+v).toFixed(d);
if (!REAL) $('demoTag').hidden = false;

/* ---------- modal / toast ---------- */
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('on'),2600)}
function modal(html, buttons=[['Fechar',null,'']]) {
  return new Promise(res => {
    $('mbox').innerHTML = html + `<div class="mact">${buttons.map(([l,v,c],i)=>`<button class="btn ${c}" data-i="${i}">${l}</button>`).join('')}</div>`;
    $('modal').classList.add('on');
    $('mbox').querySelectorAll('.mact button').forEach(b => b.onclick = () => { $('modal').classList.remove('on'); res(buttons[b.dataset.i][1]); });
  });
}
const ask = (title, text) => modal(`<h2>${title}</h2><p style="color:var(--mut)">${text}</p>`, [['Cancelar',false,''],['Continuar',true,'pri']]);

/* ---------- navegação ---------- */
const NAV=[
 ['painel','Painel','<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>'],
 ['otim','Otimização','<path d="M13 2L3 14h8l-1 8 10-12h-8z"/>'],
 ['fans','Fans','<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7s2 5-2 8M14 12c4 0 7 1 7 4s-5 2-8-2M12 14c0 4-1 7-4 7s-2-5 2-8M10 12c-4 0-7-1-7-4s5-2 8 2"/>'],
 ['jogos','Jogos','<rect x="2" y="7" width="20" height="11" rx="4"/><path d="M7 11v3M5.5 12.5h3M15 12h.01M18 13h.01"/>'],
 ['proc','Processos','<path d="M4 6h16M4 12h10M4 18h6"/>'],
 ['temp','Temperatura','<path d="M14 14.8V4a2 2 0 10-4 0v10.8a4 4 0 104 0z"/>'],
 ['config','Configurações','<circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'],
];
$('nav').innerHTML = NAV.map(([id,n,ic])=>`<button class="nav${id==='painel'?' on':''}" data-p="${id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ic}</svg>${n}</button>`).join('')
 + `<span class="sp"></span><div class="score"><b id="scoreV">—</b><span>Pontuação de otimização</span></div>`;
$('nav').addEventListener('click', e => { const b=e.target.closest('.nav'); if(b) go(b.dataset.p) });
let page='painel';
function go(p){page=p;document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('on',b.dataset.p===p));document.querySelectorAll('.page').forEach(s=>s.classList.toggle('on',s.id==='p-'+p));
  if(p==='fans')drawCurve(); if(p==='proc'&&!procLoaded)loadProcs(); if(p==='jogos')renderSess();}
window.go = go;

/* ---------- estado ao vivo ---------- */
let L = {cpu:0,ram_used:0,ram_total:32,controls:[],fans:[],disks:[]};
const hist={cpu:[],gpu:[],ct:[],gt:[]};
const demo={cpu:20,gpu:10,ct:42,gt:45,ram:9.4,vram:1.2};
const jit=(v,a,lo,hi)=>Math.min(hi,Math.max(lo,v+(Math.random()-.5)*a));
function demoLive(){
  demo.cpu=jit(demo.cpu,10,4,98);demo.gpu=jit(demo.gpu,14,2,99);demo.ct=jit(demo.ct,2,35,88);demo.gt=jit(demo.gt,2,35,82);demo.ram=jit(demo.ram,.3,6,20);demo.vram=jit(demo.vram,.2,.5,5.8);
  return {cpu:demo.cpu,cpu_t:demo.ct,cpu_clk:4000+Math.random()*400,ram_used:demo.ram,ram_total:32,gpu:demo.gpu,gpu_t:demo.gt,gpu_clk:1400+Math.random()*400,vram:demo.vram*1024,vram_total:6144,ping:12,sensors:true,
    disks:[{name:'SSD SATA 256 GB',v:38},{name:'HDD 1 TB',v:34}],
    fans:[{id:'f1',name:'Placa-mãe · Fan #1',v:900},{id:'f2',name:'Placa-mãe · Fan #2',v:780},{id:'g',name:'GPU · GPU Fan',v:1200}],
    controls:[{id:'/lpc/nct6798d/control/0',name:'Placa-mãe · Fan #1',v:40},{id:'/lpc/nct6798d/control/1',name:'Placa-mãe · Fan #2',v:35},{id:'/gpu-nvidia/0/control/1',name:'GPU · GPU Fan',v:30}]};
}
let paused=false;
async function tick(){
  if(paused) return;
  try { L = REAL ? await inv('live') : demoLive(); } catch(e) { return }
  for(const [k,v] of [['cpu',L.cpu],['gpu',L.gpu],['ct',L.cpu_t],['gt',L.gpu_t]]){hist[k].push(v??0);if(hist[k].length>60)hist[k].shift()}
  renderLive(); checkTemps();
}

/* ---------- painel ---------- */
function ring(id,label,col){return `<div class="card"><h3><span class="live"></span>${label}</h3><div class="ring sk" id="r-${id}" style="--col:${col}"><div><b id="v-${id}">0</b><span id="s-${id}"></span></div></div><canvas class="spark" id="sp-${id}"></canvas></div>`}
$('gauges').innerHTML=ring('cpu','CPU','var(--g)')+ring('gpu','GPU','var(--c)')+ring('ram','RAM','var(--p)')+ring('vram','VRAM','var(--y)');
const skCard=(t,n)=>`<div class="card sk"><h3>${t}</h3>${'<div class="row"><span>.</span><span>.</span></div>'.repeat(n)}</div>`;
$('hwcards').innerHTML=skCard('Sistema',3)+skCard('Processador',4)+skCard('Placa de vídeo',4)+skCard('Memória',3)+skCard('Discos',2)+skCard('Fans',3);
const row=(a,b)=>`<div class="row"><span>${a}</span><span>${b}</span></div>`;
let INFO=null;
async function loadInfo(){
  try{ INFO = REAL ? await inv('get_info') : {os:'Windows 10 Pro 22H2',cpu:'Intel Core i5-12400F',cores:'6 núcleos / 12 threads',cpuMax:2500,gpu:'NVIDIA GeForce RTX 2060',drv:'NVIDIA 581.xx',mb:'ASUS PRIME B760M-A',bios:'—',ramGb:32,ramSpd:3333,ramMax:3333,ramSticks:2,disks:[{name:'SSD SATA',type:'SSD',bus:'SATA',gb:256},{name:'HDD',type:'HDD',bus:'SATA',gb:1000}],net:'Ethernet · 1 Gbps',sysFree:80,sysUsed:158}; }
  catch(e){ INFO={}; toast('Não deu pra ler o hardware: '+e) }
  const I=INFO;
  $('hwcards').innerHTML=
   `<div class="card"><h3>Sistema</h3>${row('Windows',esc(I.os))}${row('Placa-mãe',esc(I.mb))}${row('BIOS',esc(I.bios))}${row('Rede',esc(I.net))}</div>`+
   `<div class="card"><h3>Processador</h3>${row('Modelo',esc(I.cpu))}${row('Núcleos',esc(I.cores))}${row('Clock agora','<b id="hw-cclk">—</b>')}${row('Temp','<b id="hw-ct">—</b>')}${row('Consumo','<b id="hw-cw">—</b>')}</div>`+
   `<div class="card"><h3>Placa de vídeo</h3>${row('Modelo',esc(I.gpu))}${row('Driver',esc(I.drv))}${row('Clock agora','<b id="hw-clk">—</b>')}${row('Temp','<b id="hw-gt">—</b>')}${row('Consumo','<b id="hw-gw">—</b>')}</div>`+
   `<div class="card"><h3>Memória</h3>${row('Total',esc(I.ramGb)+' GB · '+esc(I.ramSticks)+' pentes')}${row('Velocidade',`${esc(I.ramSpd)} MT/s`+(I.ramSpd&&I.ramSpd<3000?' <span class="tag lo">XMP off?</span>':''))}${row('Em uso','<b id="hw-ram">—</b>')}${row('Standby','<b id="hw-sb">—</b>')}</div>`+
   `<div class="card"><h3>Discos</h3>${(I.disks||[]).map(d=>row(esc(d.name),`${esc(d.type)} · ${esc(d.gb)} GB`)).join('')}${row('Livre no '+(REAL?'C:':'C:'),`<b>${esc(I.sysFree)} GB</b>`)}<div id="hw-dt"></div></div>`+
   `<div class="card"><h3>Fans e rede</h3><div id="hw-fans"></div>${row('Ping (1.1.1.1)','<b id="hw-ping">—</b>')}</div>`;
  document.querySelectorAll('.ring.sk').forEach(e=>e.classList.remove('sk'));
  $('alertRam')?.remove();
}
function spark(id,arr,col,max){const c=$('sp-'+id);if(!c||!c.offsetWidth)return;const w=c.width=c.offsetWidth*devicePixelRatio,h=c.height=46*devicePixelRatio,x=c.getContext('2d');
 x.beginPath();arr.forEach((v,i)=>{const px=i/59*w,py=h-(v/max)*h*.9-2;i?x.lineTo(px,py):x.moveTo(px,py)});x.strokeStyle=col;x.lineWidth=1.6*devicePixelRatio;x.stroke();
 x.lineTo(w,h);x.lineTo(0,h);x.closePath();const g=x.createLinearGradient(0,0,0,h);g.addColorStop(0,col+'40');g.addColorStop(1,col+'00');x.fillStyle=g;x.fill()}
function setRing(id,pct,val,sub){const r=$('r-'+id);if(!r)return;r.style.setProperty('--v',pct||0);$('v-'+id).textContent=val;$('s-'+id).textContent=sub}
const tc=t=>t==null?'':t>=85?'var(--r)':t>=75?'var(--y)':'var(--g)';
const tspan=t=>t==null?'—':`<span style="color:${tc(t)}">${Math.round(t)} °C</span>`;
function renderLive(){
  const vt=(L.vram_total||6144)/1024, v=(L.vram||0)/1024;
  setRing('cpu',L.cpu,Math.round(L.cpu)+'%',L.cpu_t!=null?Math.round(L.cpu_t)+' °C':'');
  setRing('gpu',L.gpu,L.gpu!=null?Math.round(L.gpu)+'%':'—',L.gpu_t!=null?Math.round(L.gpu_t)+' °C':'');
  setRing('ram',L.ram_used/(L.ram_total||32)*100,num(L.ram_used,1),`de ${Math.round(L.ram_total||32)} GB`);
  setRing('vram',L.vram!=null?v/vt*100:0,L.vram!=null?v.toFixed(1):'—',`de ${vt.toFixed(0)} GB`);
  spark('cpu',hist.cpu,'#2bf08a',100);spark('gpu',hist.gpu,'#3dd6ff',100);spark('ram',hist.ct,'#a27bff',100);spark('vram',hist.gt,'#ffc43d',100);
  const s=(id,h)=>{const e=$(id);if(e)e.innerHTML=h};
  s('hw-ct',tspan(L.cpu_t));s('hw-gt',tspan(L.gpu_t));s('hw-cclk',L.cpu_clk?num(L.cpu_clk)+' MHz':'—');s('hw-clk',L.gpu_clk?num(L.gpu_clk)+' MHz':'—');
  s('hw-cw',L.cpu_w?num(L.cpu_w)+' W':'—');s('hw-gw',L.gpu_w?num(L.gpu_w)+' W':'—');
  s('hw-ram',num(L.ram_used,1)+' GB');s('hw-sb',L.standby_mb!=null?(L.standby_mb/1024).toFixed(1)+' GB':'—');s('hw-ping',L.ping!=null?L.ping+' ms':'—');
  s('hw-dt',(L.disks||[]).map(d=>row('Temp '+esc(d.name.slice(0,18)),tspan(d.v))).join(''));
  s('hw-fans',(L.fans||[]).length?L.fans.map(f=>row(esc(f.name),`<b>${num(f.v)} RPM</b>`)).join(''):row('Sensores',L.sensors?'—':'<span class="tag lo">desligados</span>'));
  if(page==='fans')renderFanNow();
}

/* ---------- alertas de temperatura ---------- */
let AL=LS.get('alerts',{cpu:85,gpu:80,ssd:65});
$('alCpu').value=AL.cpu;$('alGpu').value=AL.gpu;$('alSsd').value=AL.ssd;
window.saveAl=()=>{AL={cpu:+$('alCpu').value,gpu:+$('alGpu').value,ssd:+$('alSsd').value};LS.set('alerts',AL);toast('Alertas salvos')};
function checkTemps(){const ssd=Math.max(0,...(L.disks||[]).map(d=>d.v));
  const hot=L.cpu_t>=AL.cpu?`CPU em ${Math.round(L.cpu_t)} °C`:L.gpu_t>=AL.gpu?`GPU em ${Math.round(L.gpu_t)} °C`:ssd>=AL.ssd?`SSD em ${Math.round(ssd)} °C`:'';
  $('tempAlert').classList.toggle('on',!!hot); if(hot)$('tempAlertTx').textContent=hot}

/* ---------- otimização ---------- */
let TW={tabs:{},items:[]}, active=new Set(), curTab='sistema', needReboot=LS.get('reboot',false);
async function loadTweaks(){
  try{ TW = await (await fetch('tweaks.json')).json(); }catch(e){ toast('tweaks.json não carregou'); }
  if(REAL){ try{ const s=await inv('tweaks_state'); active=new Set(s.active); $('sensSw').classList.toggle('on',!s.sensors_off) }catch{} }
  else active=new Set(LS.get('active',[]));
  $('otabs').innerHTML=Object.entries(TW.tabs).map(([k,n])=>`<button class="tab${k==='agressivo'?' danger':''}${k===curTab?' on':''}" data-t="${k}">${n}<span class="n" id="n-${k}"></span></button>`).join('');
  renderOpts();
}
$('otabs').addEventListener('click',e=>{const b=e.target.closest('.tab');if(!b)return;curTab=b.dataset.t;document.querySelectorAll('#otabs .tab').forEach(x=>x.classList.toggle('on',x===b));renderOpts()});
const KIND={action:'▶ Executar agora',check:'🔍 Verificar',guide:'📋 Passo a passo',page:'↗ Abrir'};
function pills(o){let h='';if(o.fps)h+=`<span class="pill ${o.fps>0?'g':'y'}">${o.fps>0?'+':''}${o.fps}% FPS</span>`;if(o.low)h+=`<span class="pill c">+${o.low}% 1% low</span>`;if(o.temp)h+=`<span class="pill c">${o.temp}</span>`;if(o.ram)h+=`<span class="pill">RAM ${o.ram}</span>`;if(o.ping)h+=`<span class="pill">${o.ping}</span>`;if(o.space)h+=`<span class="pill">${o.space}</span>`;if(o.reboot)h+=`<span class="pill y">${o.reboot==='logoff'?'sair e entrar':'reiniciar'}</span>`;if(!o.safe)h+=`<span class="pill r">risco</span>`;return h}
function renderOpts(){
  $('owarn').innerHTML=curTab==='agressivo'?`<div class="warn">⚠️ <b>Zona vermelha.</b> Mais ganho, menos segurança ou estabilidade. Um ponto de restauração é criado antes. Depois, compare no <b>Jogos</b>.</div>`:curTab==='gpu'?`<div class="info">💡 Undervolt fácil + curva de fan "Gelado" é o combo que mais esfria a 2060 sem perder FPS.</div>`:'';
  $('opts').innerHTML=TW.items.filter(o=>o.tab===curTab).map(o=>`<button class="opt${active.has(o.id)?' on':''}${o.safe?'':' risk'}" data-id="${o.id}"><h4>${esc(o.t)}</h4><p>${esc(o.d)}</p><div class="gain">${pills(o)}</div><div class="src">${o.k==='m'?'📊 Medido':'≈ Estimado'} · ${esc(o.src)}${o.kind!=='toggle'?` · <span class="kind">${KIND[o.kind]}</span>`:''}</div></button>`).join('');
  updSum(); $('reboot').classList.toggle('on',needReboot);
}
$('opts').addEventListener('click',e=>{const b=e.target.closest('.opt');if(b)clickOpt(b.dataset.id,b)});
async function clickOpt(id,el){
  const o=TW.items.find(x=>x.id===id); if(!o)return;
  if(o.kind==='page') return go(o.page);
  if(o.kind==='guide') return modal(`<h2>${esc(o.t)}</h2><ol>${o.steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>`);
  if(o.kind==='check') return runCheck(o);
  const on = o.kind==='action' ? true : !active.has(id);
  if(on && !o.safe && !(await ask(esc(o.t), esc(o.d)+'<br><br>Um ponto de restauração do Windows é criado antes. Continuar?'))) return;
  if(o.kind==='action' && o.safe && !(await ask(esc(o.t), esc(o.d)))) return;
  el.classList.add('busy');
  try{
    const out = REAL ? await inv('apply_tweak',{id,on}) : await new Promise(r=>setTimeout(()=>r(o.kind==='action'?'(demo) feito':''),600));
    if(o.kind==='toggle'){ on?active.add(id):active.delete(id); if(!REAL)LS.set('active',[...active]); }
    if(o.reboot){ needReboot=true; LS.set('reboot',true) }
    toast(o.kind==='action' ? `✅ ${out||'Feito'}` : on?`✅ ${o.t} ativado`:`↩️ ${o.t} desfeito`);
  }catch(e){ toast('❌ '+e); }
  el.classList.remove('busy'); renderOpts();
}
async function runCheck(o){
  if(!REAL) return modal(`<h2>${esc(o.t)}</h2><p style="color:var(--mut)">No app, isso lê o seu PC de verdade.</p>`);
  toast('Verificando…');
  try{
    const r=await inv('run_check',{kind:o.check}); let h=`<h2>${esc(o.t)}</h2>`;
    if(o.check==='ram'){ const ok=r.cur>=r.max-50&&r.cur>=3000; h+=`<p>Rodando a <b>${r.cur} MT/s</b> (pente suporta ${r.max}). ${r.sticks} pentes · ${esc(r.part)}</p>`+(ok?`<p style="color:var(--g);margin-top:8px">✅ XMP está ativo.</p>`:`<p style="color:var(--y);margin-top:8px">⚠️ RAM abaixo do que pode. Ligue o XMP:</p><ol><li>Reinicie e aperte <b>Del</b> várias vezes</li><li>No EZ Mode da ASUS, em <b>XMP</b>, escolha <b>XMP I</b></li><li>F10 → Salvar e sair</li></ol>`); }
    if(o.check==='rebar'){ const ok=r.bar>256; h+=`<p>Janela BAR1: <b>${r.bar} MiB</b> de ${r.vram} MiB de VRAM.</p>`+(ok?`<p style="color:var(--g);margin-top:8px">✅ Resizable BAR ligado.</p>`:`<p style="color:var(--y);margin-top:8px">Desligado. Pra ligar:</p><ol><li>Atualize a VBIOS da 2060 pela ferramenta de Resizable BAR da ASUS/NVIDIA (se existir pro seu modelo)</li><li>BIOS: Advanced → PCI Subsystem → <b>Above 4G Decoding: Ativado</b> e <b>Re-Size BAR: Ativado</b></li><li>Boot → CSM: <b>Desativado</b> (Windows precisa estar em UEFI/GPT)</li></ol><p class="src">Aviso: muitas RTX 2060 não recebem suporte oficial. Se não tiver VBIOS, fica desligado mesmo.</p>`); }
    if(o.check==='ssd'){ const tot=r.free+r.used, pct=Math.round(r.free/tot*100); h+=`<p><b>${r.free} GB livres</b> de ${tot.toFixed(0)} GB (${pct}%).</p><div class="bar ${pct<15?'h':pct<25?'w':''}"><i style="width:${100-pct}%"></i></div>`+(pct<20?`<p style="color:var(--y);margin-top:8px">⚠️ Abaixo de 20%. Mova jogos que não joga pro HDD (Steam: Propriedades → Arquivos instalados → Mover).</p>`:`<p style="color:var(--g);margin-top:8px">✅ Folga boa.</p>`)+`<p style="margin-top:10px"><b>Maiores pastas</b></p>${(r.top||[]).map(t=>row(esc(t.n),t.gb+' GB')).join('')}`; }
    modal(h);
  }catch(e){ toast('❌ '+e) }
}
function updSum(){
  const on=TW.items.filter(o=>active.has(o.id));
  const comb=k=>Math.round((1-on.reduce((a,o)=>a*(1-Math.max(0,o[k]||0)/100),1))*100);
  $('actCount').textContent=on.length; $('gainFps').textContent='+'+comb('fps')+'%'; $('gainLow').textContent='+'+comb('low')+'%';
  for(const k in TW.tabs){const n=TW.items.filter(o=>o.tab===k&&active.has(o.id)).length;const e=$('n-'+k);if(e)e.textContent=n||''}
  const togg=TW.items.filter(o=>o.kind==='toggle'); $('scoreV').textContent=togg.length?Math.round(on.length/togg.length*100):'—';
}
window.presetSafe=async()=>{
  const list=TW.items.filter(o=>o.kind==='toggle'&&o.safe&&(o.fps||0)>=0&&!active.has(o.id)&&o.id!=='dns');
  if(!list.length) return toast('Recomendados já ativos');
  if(!(await ask('Aplicar recomendado',`${list.length} otimizações seguras serão ativadas. Um ponto de restauração é criado antes.`)))return;
  for(const o of list){ try{ if(REAL) await inv('apply_tweak',{id:o.id,on:true}); active.add(o.id); if(o.reboot)needReboot=true; renderOpts(); }catch(e){ toast(`❌ ${o.t}: ${e}`) } }
  if(!REAL)LS.set('active',[...active]); LS.set('reboot',needReboot); renderOpts(); toast('🚀 Recomendados ativados');
};
window.undoAll=async()=>{
  if(!(await ask('Desfazer tudo','Todas as otimizações ativas voltam ao que eram antes.')))return;
  for(const id of [...active]){ try{ if(REAL) await inv('apply_tweak',{id,on:false}); active.delete(id); renderOpts(); }catch(e){ toast('❌ '+e) } }
  if(!REAL)LS.set('active',[]); renderOpts(); toast('↩️ Tudo desfeito');
};

/* ---------- fans ---------- */
const PRESETS={silent:[[30,20],[50,30],[65,45],[75,65],[85,100]],bal:[[30,25],[50,40],[65,60],[75,80],[85,100]],perf:[[30,35],[45,55],[60,75],[70,90],[80,100]],max:[[30,100],[50,100],[65,100],[75,100],[85,100]]};
let curves={}, curFan=null;
$('fanSensor').innerHTML=[['cpu','CPU'],['gpu','GPU'],['max','Maior entre CPU e GPU']].map(([v,n])=>`<option value="${v}">${n}</option>`).join('');
async function loadCurves(){ curves = REAL ? await inv('get_curves').catch(()=>({})) : LS.get('curves2',{}); }
function saveCurves(){ if(REAL) inv('set_curves',{curves}).catch(e=>toast('❌ '+e)); else LS.set('curves2',curves); }
function cur(){ if(!curFan)return null; if(!curves[curFan]) curves[curFan]={pts:PRESETS.bal.map(p=>[...p]),src:/gpu/i.test(curFan)?'gpu':'cpu',on:false}; return curves[curFan]; }
function renderFanTabs(){
  const cs=L.controls||[];
  $('fanInfo').hidden = cs.length>0;
  $('fanInfo').innerHTML = L.sensors ? 'Nenhuma fan controlável encontrada. Confira na BIOS se as fans estão em modo PWM/DC (não "Full Speed").' : 'Sensores desligados ou driver PawnIO não instalado. Reinstale o Foguete ou ligue o "Modo sensores" em Configurações.';
  if(!curFan && cs.length) curFan=cs[0].id;
  const html=cs.map(c=>`<button class="tab${c.id===curFan?' on':''}" data-f="${esc(c.id)}">${esc(c.name)}${curves[c.id]?.on?' ●':''}</button>`).join('');
  if($('ftabs')._h!==html){$('ftabs').innerHTML=html;$('ftabs')._h=html}
}
$('ftabs').addEventListener('click',e=>{const b=e.target.closest('.tab');if(!b)return;curFan=b.dataset.f;$('ftabs')._h='';renderFanTabs();drawCurve();syncFanCtl()});
function syncFanCtl(){const c=cur();if(!c)return;$('fanOn').classList.toggle('on',c.on);$('fanSensor').value=c.src}
window.fanToggle=()=>{const c=cur();if(!c)return;c.on=!c.on;saveCurves();syncFanCtl();$('ftabs')._h='';renderFanTabs();toast(c.on?'Foguete controlando essa fan':'Fan devolvida pra BIOS')};
window.fanSrc=v=>{const c=cur();if(c){c.src=v;saveCurves();drawCurve()}};
window.fanPreset=p=>{const c=cur();if(!c)return;c.pts=PRESETS[p].map(x=>[...x]);c.on=true;saveCurves();syncFanCtl();drawCurve();toast('Curva aplicada')};
function fanAt(pts,t){if(t<=pts[0][0])return pts[0][1];for(let i=1;i<pts.length;i++)if(t<=pts[i][0]){const[a,b]=pts[i-1],[d,e]=pts[i];return b+(e-b)*(t-a)/(d-a)}return pts[pts.length-1][1]}
const srcT=c=>c.src==='gpu'?L.gpu_t:c.src==='max'?Math.max(L.cpu_t||0,L.gpu_t||0):L.cpu_t;
const cv=$('curve');let drag=-1;const P={l:34,r:12,t:12,b:24};
const toPx=(t,s)=>{const w=cv.offsetWidth,h=cv.offsetHeight;return[P.l+(t-20)/80*(w-P.l-P.r),P.t+(1-s/100)*(h-P.t-P.b)]};
const fromPx=(x,y)=>{const w=cv.offsetWidth,h=cv.offsetHeight;return[Math.round(20+(x-P.l)/(w-P.l-P.r)*80),Math.round((1-(y-P.t)/(h-P.t-P.b))*100)]};
function drawCurve(){
  renderFanTabs(); const c=cur(); if(!cv.offsetWidth)return;
  $('fanName').textContent=(L.controls||[]).find(x=>x.id===curFan)?.name||'—';
  const d=devicePixelRatio;cv.width=cv.offsetWidth*d;cv.height=cv.offsetHeight*d;const x=cv.getContext('2d');x.scale(d,d);
  const w=cv.offsetWidth,h=cv.offsetHeight;x.font='10px Segoe UI';x.fillStyle='#566070';x.strokeStyle='rgba(255,255,255,.05)';
  for(let s=0;s<=100;s+=25){const[,py]=toPx(20,s);x.beginPath();x.moveTo(P.l,py);x.lineTo(w-P.r,py);x.stroke();x.fillText(s+'%',4,py+3)}
  for(let t=20;t<=100;t+=20){const[px]=toPx(t,0);x.fillText(t+'°',px-8,h-6)}
  const[hx]=toPx(80,0);x.fillStyle='rgba(255,77,94,.06)';x.fillRect(hx,P.t,w-P.r-hx,h-P.t-P.b);
  if(!c)return;
  x.beginPath();c.pts.forEach(([t,s],i)=>{const[px,py]=toPx(t,s);i?x.lineTo(px,py):x.moveTo(px,py)});
  x.strokeStyle=c.on?'#2bf08a':'#566070';x.lineWidth=2;x.shadowColor='#2bf08a';x.shadowBlur=c.on?10:0;x.stroke();x.shadowBlur=0;
  c.pts.forEach(([t,s])=>{const[px,py]=toPx(t,s);x.beginPath();x.arc(px,py,5,0,7);x.fillStyle='#07090d';x.fill();x.strokeStyle=c.on?'#2bf08a':'#8792a2';x.lineWidth=2;x.stroke()});
  const tt=srcT(c); if(tt){const[tx,ty]=toPx(tt,fanAt(c.pts,tt));x.setLineDash([3,3]);x.strokeStyle='rgba(61,214,255,.5)';x.beginPath();x.moveTo(tx,P.t);x.lineTo(tx,h-P.b);x.stroke();x.setLineDash([]);x.beginPath();x.arc(tx,ty,4,0,7);x.fillStyle='#3dd6ff';x.fill()}
}
cv.addEventListener('pointerdown',e=>{const c=cur();if(!c)return;const r=cv.getBoundingClientRect();drag=c.pts.findIndex(([t,s])=>{const[px,py]=toPx(t,s);return Math.hypot(px-(e.clientX-r.left),py-(e.clientY-r.top))<12});if(drag>=0)cv.setPointerCapture(e.pointerId)});
cv.addEventListener('pointermove',e=>{if(drag<0)return;const c=cur(),p=c.pts,r=cv.getBoundingClientRect();let[t,s]=fromPx(e.clientX-r.left,e.clientY-r.top);
  t=Math.max(drag?p[drag-1][0]+2:20,Math.min(drag<p.length-1?p[drag+1][0]-2:100,t));s=Math.max(drag?p[drag-1][1]:0,Math.min(drag<p.length-1?p[drag+1][1]:100,s));p[drag]=[t,s];drawCurve()});
cv.addEventListener('pointerup',()=>{if(drag>=0){const c=cur();c.on=true;saveCurves();syncFanCtl();toast('Curva salva e ativa')}drag=-1});
function renderFanNow(){
  const fans=L.fans||[];
  $('fanNow').innerHTML=fans.length?fans.map(f=>{const dur=f.v?Math.max(.15,1.8-f.v/1500):0;return row(`<svg class="fanico" style="animation-duration:${dur}s;vertical-align:-3px;margin-right:6px${f.v?'':';animation:none'}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7s2 5-2 8M14 12c4 0 7 1 7 4s-5 2-8-2M12 14c0 4-1 7-4 7s-2-5 2-8M10 12c-4 0-7-1-7-4s5-2 8 2"/></svg>${esc(f.name)}`,`<b>${num(f.v)} RPM</b>`)}).join('')
    + row('CPU',tspan(L.cpu_t))+row('GPU',tspan(L.gpu_t)):'<div class="src">Sem leitura de fans.</div>';
  drawCurve();
}

/* ---------- jogos (comparador) ---------- */
const ISSUES=['Congelou','Tela azul','Stutter / travadinhas','Crash pro desktop','Artefatos na tela','Input lag','Superaquecimento'];
$('jChk').innerHTML=ISSUES.map(i=>`<button>${i}</button>`).join('');
$('jChk').addEventListener('click',e=>{const b=e.target.closest('button');if(b)b.classList.toggle('on')});
let games={};
async function loadGames(){ games = REAL ? await inv('load_tests').catch(()=>({})) : LS.get('games',{}); renderTests(); }
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
// sessão de teste: o overlay acumula FPS e temperatura enquanto você joga
function renderSess(){
  const s=LS.get('sess',null), el=$('sess');
  if(!s||!s.on){ el.className='sess idle'; el.innerHTML=`<div><b>Medição automática</b><div class="src">Clique em iniciar, jogue 3–5 min com o overlay ligado. O Foguete mede FPS médio, 1% low e temperaturas sozinho.</div></div><span class="tb-sp"></span><button class="btn pri" onclick="sessStart()">Iniciar medição</button>`; return }
  const n=s.n||0, avg=k=>n?(s[k]/n):null;
  el.className='sess'; el.innerHTML=`<span class="live"></span><div><b>Medindo${s.app?': '+esc(s.app):''}</b><div class="src">${n} s · FPS ${num(avg('fps'))} · 1% low ${num(s.lowMin)} · CPU ${num(avg('ct'))}° · GPU ${num(avg('gt'))}°</div></div><span class="tb-sp"></span><button class="btn" onclick="sessStop(false)">Cancelar</button><button class="btn pri" onclick="sessStop(true)">Parar e usar</button>`;
}
window.sessStart=async()=>{ LS.set('sess',{on:true,start:Date.now(),n:0,fps:0,ct:0,gt:0,lows:[]}); if(REAL) await inv('set_overlay',{on:true}); renderSess(); toast('Medição iniciada — vai jogar!'); };
window.sessStop=use=>{ const s=LS.get('sess',null); LS.set('sess',{on:false});
  if(use&&s&&s.n>5){ $('jFps').value=Math.round(s.fps/s.n); $('jLow').value=Math.round(s.lowMin||0); if(s.app&&!$('jName').value)$('jName').value=s.app; $('jName').dataset.ct=Math.round(s.ct/s.n); $('jName').dataset.gt=Math.round(s.gt/s.n); toast('Dados preenchidos. Confira e salve.'); }
  else if(use) toast('Pouco tempo medido (precisa do overlay ligado durante o jogo)');
  renderSess(); };
setInterval(()=>{ if(page==='jogos'&&!paused) renderSess() },2000);
window.saveTest=async()=>{
  const n=$('jName').value.trim(), f=+$('jFps').value;
  if(!n||!f) return toast('Preencha jogo e FPS');
  const key=slug(n); const g=games[key]||{name:n,list:[]};
  g.list.push({date:new Date().toISOString(),fps:f,low:+$('jLow').value||null,res:$('jRes').value,
    ct:+$('jName').dataset.ct||Math.round(L.cpu_t||0)||null, gt:+$('jName').dataset.gt||Math.round(L.gpu_t||0)||null,
    active:[...active], issues:[...document.querySelectorAll('#jChk .on')].map(b=>b.textContent)});
  if(g.list.length>5){ g.list.splice(1,1); } // mantém a base e os 4 mais recentes
  games[key]=g;
  try{ if(REAL) await inv('save_game',{game:g}); else LS.set('games',games); }catch(e){ return toast('❌ '+e) }
  ['jFps','jLow'].forEach(i=>$(i).value=''); delete $('jName').dataset.ct; delete $('jName').dataset.gt;
  document.querySelectorAll('#jChk .on').forEach(b=>b.classList.remove('on')); renderTests(); toast('💾 Teste salvo: '+n);
};
function renderTests(){
  const name=id=>(TW.items.find(o=>o.id===id)||{}).t||id;
  $('jlist').innerHTML=Object.values(games).map(t=>`<option value="${esc(t.name)}">`).join('');
  const keys=Object.keys(games);
  $('timelines').innerHTML=keys.length?keys.map(k=>{const t=games[k],b=t.list[0];return `<div class="card" style="margin-bottom:12px"><h3>🎮 ${esc(t.name)} <span class="tb-sp"></span><span class="src">${t.list.length}/5 testes</span><button class="btn sm" data-del="${esc(k)}">Apagar</button></h3><div class="tl">${t.list.map((x,i)=>{
    const d=i?Math.round((x.fps-b.fps)/b.fps*100):null,dl=i&&x.low&&b.low?Math.round((x.low-b.low)/b.low*100):null,prev=i?t.list[i-1]:null;
    const added=prev?x.active.filter(a=>!prev.active.includes(a)):x.active, removed=prev?prev.active.filter(a=>!x.active.includes(a)):[];
    return `<div class="tln"><div class="src">${i?'Teste '+(i+1):'Base'} · ${new Date(x.date).toLocaleDateString('pt-BR')}</div>
     <div class="fps">${x.fps} <small style="font-size:12px;color:var(--mut)">FPS</small> ${d!==null?`<span class="delta ${d>=0?'up':'dn'}">${d>=0?'▲':'▼'} ${Math.abs(d)}%</span>`:''}</div>
     <div class="src">${x.low?`1% low ${x.low}${dl!==null?` <span class="delta ${dl>=0?'up':'dn'}">${dl>=0?'▲':'▼'}${Math.abs(dl)}%</span>`:''} · `:''}CPU ${x.ct??'—'}° · GPU ${x.gt??'—'}°${x.res?' · '+esc(x.res):''}</div>
     ${x.issues.length?`<div class="chips">${x.issues.map(s=>`<span style="color:var(--r)">⚠ ${esc(s)}</span>`).join('')}</div>`:''}
     <div class="chips">${added.slice(0,5).map(a=>`<span>${i?'+ ':''}${esc(name(a))}</span>`).join('')}${added.length>5?`<span>+${added.length-5}</span>`:''}${removed.map(a=>`<span style="text-decoration:line-through">${esc(name(a))}</span>`).join('')}${!added.length&&!removed.length?'<span>sem mudanças</span>':''}</div></div>`}).join('')}</div></div>`}).join('')
   :`<div class="card" style="text-align:center;color:var(--mut);padding:30px">Nenhum teste ainda. Faça a <b>base</b> antes de otimizar: jogue, meça e salve. Depois ative as otimizações e teste de novo.</div>`;
}
$('timelines').addEventListener('click',async e=>{const b=e.target.closest('[data-del]');if(!b)return;if(!(await ask('Apagar linha do tempo','Os testes desse jogo serão apagados.')))return;const k=b.dataset.del;delete games[k];if(REAL)inv('delete_game',{key:k}).catch(()=>{});else LS.set('games',games);renderTests()});

/* ---------- processos ---------- */
const KB=[ // [regex, tag, nome amigável, como reduzir]
 [/^chrome/i,'lo','Google Chrome','Configurações → Desempenho: ligar Economia de memória; Sistema: desligar "continuar executando apps em 2º plano"'],
 [/^msedge\.exe/i,'lo','Microsoft Edge','Configurações → Sistema: desligar Startup boost e apps em 2º plano'],
 [/^msedgewebview2/i,'lo','WebView2 (Teams, Widgets…)','Fecha sozinho se tirar Teams/Widgets da inicialização'],
 [/^(msmpeng|nissrv)/i,'no','Antivírus (Defender)','Não desligar. Pra jogo, deixe a verificação agendada pra madrugada'],
 [/^discord/i,'lo','Discord','Configurações → Avançado: desligar aceleração de hardware; Overlay do jogo: desligar'],
 [/^(steam|steamwebhelper)/i,'lo','Steam','Configurações → Interface: desligar GPU acelerada na web; Em jogo: overlay off'],
 [/^epicgameslauncher/i,'ok','Epic Games','Pode fechar e tirar da inicialização'],
 [/^(searchindexer|searchhost)/i,'lo','Indexação do Windows','Bloco "Sem indexação no HDD"'],
 [/^onedrive/i,'ok','OneDrive','Pode tirar da inicialização se não usa'],
 [/^(nvcontainer|nvidia (overlay|app)|nvidia share)/i,'ok','NVIDIA App / overlay','Pode desligar o overlay da NVIDIA — o Foguete tem o dele'],
 [/^(dwm|csrss|lsass|services|svchost|system|registry|smss|wininit|winlogon|explorer|memory compression|fontdrvhost|audiodg|ctfmon|sihost)/i,'no','Sistema','Essencial do Windows'],
 [/^(teams|ms-teams)/i,'ok','Teams','Tirar da inicialização'],
 [/^(spotify)/i,'lo','Spotify','Configurações: desligar aceleração de hardware e "abrir ao iniciar"'],
 [/^(foguete|foguetehw|presentmon)/i,'no','Foguete','É este app'],
 [/^(armoury|asus|ac2|lightingservice)/i,'ok','ASUS Armoury Crate','Pesado. Se não usa RGB, desinstale pelo instalador da ASUS'],
 [/^(widgets|widgetservice)/i,'ok','Widgets','Desligue o botão de Widgets na barra de tarefas'],
];
const tagN={ok:'Pode desligar',lo:'Dá pra reduzir',no:'Não mexer'};
let procLoaded=false;
window.loadProcs=async()=>{
  procLoaded=true; $('procs').innerHTML='<tr><td colspan="5"><div class="sk" style="height:120px"></div></td></tr>';
  let list;
  try{ list = REAL ? await inv('processes') : [['chrome.exe',2400,6,14],['MsMpEng.exe',310,2,1],['Discord.exe',620,1,6],['steamwebhelper.exe',540,1,8],['dwm.exe',380,2,1],['OneDrive.exe',150,0,1]].map(([name,mb,cpu,n])=>({name,mb,cpu,n})); }catch(e){ return toast('❌ '+e) }
  $('procs').innerHTML=list.map(p=>{const k=KB.find(x=>x[0].test(p.name))||[0,'',p.name.replace(/\.exe$/i,''),'Sem dica ainda. Se não reconhece, pesquise o nome antes de fechar'];
    return `<tr><td><b>${esc(k[2])}</b><div class="src">${esc(p.name)}${p.n>1?` ×${p.n}`:''}</div></td><td>${p.mb>=1000?(p.mb/1024).toFixed(1)+' GB':p.mb+' MB'}</td><td>${p.cpu}%</td><td>${k[1]?`<span class="tag ${k[1]}">${tagN[k[1]]}</span>`:''}<div class="src" style="margin-top:4px;max-width:360px">${esc(k[3])}</div></td><td>${k[1]!=='no'?`<button class="btn sm" data-kill="${esc(p.name)}">Fechar</button>`:''}</td></tr>`}).join('');
  loadStartup();
};
$('procs').addEventListener('click',async e=>{const b=e.target.closest('[data-kill]');if(!b)return;if(!(await ask('Fechar '+esc(b.dataset.kill),'O programa fecha agora. Trabalho não salvo nele se perde.')))return;try{if(REAL)await inv('kill_process',{name:b.dataset.kill});toast('Fechado');loadProcs()}catch(e){toast('❌ '+e)}});
let SU=[];
async function loadStartup(){
  try{ SU = REAL ? await inv('startup_list') : [{name:'Discord',cmd:'Update.exe --processStart Discord.exe',root:'HKCU:',sub:'Run',on:true},{name:'Steam',cmd:'steam.exe -silent',root:'HKCU:',sub:'Run',on:true},{name:'OneDrive',cmd:'OneDrive.exe /background',root:'HKCU:',sub:'Run',on:false}]; }catch(e){ SU=[]; }
  $('startup').innerHTML=SU.length?SU.map((s,i)=>`<div class="set"><div><b>${esc(s.name)}</b><p class="src" style="max-width:520px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.cmd)}</p></div><button class="switch${s.on?' on':''}" data-su="${i}"></button></div>`).join(''):'<div class="src">Nada iniciando com o Windows.</div>';
}
$('startup').addEventListener('click',async e=>{const b=e.target.closest('[data-su]');if(!b)return;const s=SU[b.dataset.su];const on=!s.on;
  try{ if(REAL) await inv('set_startup',{name:s.name,root:s.root,sub:s.sub,on}); s.on=on; b.classList.toggle('on',on); toast(on?`${s.name} volta a iniciar`:`${s.name} não inicia mais`) }catch(err){ toast('❌ '+err) }});

/* ---------- temperatura: dicas ---------- */
const TIPS=[
 ['🌬️','Fluxo de ar','Fans da frente puxando pra dentro, de trás e de cima jogando pra fora. Costuma baixar 3–8 °C no geral.'],
 ['🧊','Undervolt fácil na 2060','Bloco na aba GPU. Mesma performance na prática com menos voltagem — o que mais esfria a placa.'],
 ['🎯','Limite de FPS','Trave o FPS um pouco abaixo do monitor (ex: 141 em 144 Hz) no Painel NVIDIA. Menos calor e frame time mais liso.'],
 ['🧴','Pasta térmica','Se a CPU passa de 85 °C em jogo com o cooler do box, a pasta pode estar seca ou o cooler é fraco pro verão.'],
 ['🧹','Poeira','Filtros e dissipadores sujos podem custar 10 °C. Limpe a cada 3 meses com ar comprimido, segurando as fans paradas.'],
 ['🌡️','Calor do quarto','Cada 1 °C a mais no quarto é ~1 °C a mais nos componentes. No verão, a curva "Gelado" ajuda.'],
 ['💾','SSD quente','SSD SATA raramente esquenta; se passar de 60 °C, falta fluxo de ar na parte de baixo do gabinete.'],
];
$('tips').innerHTML=TIPS.map(([i,t,p])=>`<div class="tip"><div class="ic">${i}</div><div><b>${t}</b><p>${p}</p></div></div>`).join('');

/* ---------- overlay ---------- */
const OVL_ITEMS={fps:'FPS',low:'1% low',cpu:'CPU %',gpu:'GPU %',ct:'CPU °C',gt:'GPU °C',ram:'RAM',vram:'VRAM',clk:'GPU clock',ping:'Ping',fan:'Fans'};
let ovlCfg=LS.get('ovl',{fps:1,low:1,cpu:1,gpu:1,ct:1,gt:1,ram:1,vram:1,clk:0,ping:1,fan:0});
$('ovlCfg').innerHTML=Object.entries(OVL_ITEMS).map(([k,n])=>`<div class="set" style="padding:7px 0"><b style="font-weight:500">${n}</b><button class="switch${ovlCfg[k]?' on':''}" data-o="${k}"></button></div>`).join('');
$('ovlCfg').addEventListener('click',e=>{const b=e.target.closest('[data-o]');if(!b)return;ovlCfg[b.dataset.o]=ovlCfg[b.dataset.o]?0:1;b.classList.toggle('on');LS.set('ovl',ovlCfg)});
let ovlOn=false, moving=false;
window.toggleOverlay=async()=>{ if(REAL){ ovlOn=await inv('set_overlay',{on:!ovlOn}); } else { $('ovl').classList.toggle('on'); ovlOn=$('ovl').classList.contains('on'); } toast(ovlOn?'Overlay ligado (Ctrl+Shift+F)':'Overlay desligado') };
window.ovlMove=async()=>{ if(!REAL) return toast('No app: destrava pra arrastar'); if(!ovlOn){ ovlOn=await inv('set_overlay',{on:true}); } moving=!moving; await inv('overlay_edit',{on:moving}); $('ovlMove').textContent=moving?'Travar':'Mover'; LS.set('ovlEdit',moving); toast(moving?'Arraste o overlay e clique em Travar':'Overlay travado'); };
function renderDemoOvl(){const o=$('ovl');if(REAL||!o.classList.contains('on'))return;const hot=v=>v>=80?' style="color:var(--r)"':'';const fps=Math.round(90+Math.random()*20);
  const V={fps:`<span class="fpsv">${fps}</span>`,low:Math.round(fps*.72),cpu:Math.round(L.cpu)+'%',gpu:Math.round(L.gpu)+'%',ct:`<span${hot(L.cpu_t)}>${Math.round(L.cpu_t)}°</span>`,gt:`<span${hot(L.gpu_t)}>${Math.round(L.gpu_t)}°</span>`,ram:num(L.ram_used,1)+'G',vram:num(L.vram/1024,1)+'G',clk:num(L.gpu_clk)+'MHz',ping:L.ping+'ms',fan:'40%'};
  o.innerHTML=Object.keys(OVL_ITEMS).filter(k=>ovlCfg[k]).map(k=>`<div class="l"><span class="k">${OVL_ITEMS[k]}</span><span>${V[k]}</span></div>`).join('')}

/* ---------- config / atualização ---------- */
const cmpV=(a,b)=>{a=String(a).split('.').map(Number);b=String(b).split('.').map(Number);for(let i=0;i<3;i++)if((a[i]||0)!==(b[i]||0))return(a[i]||0)-(b[i]||0);return 0};
let VER='0.1.0';
async function checkUpdate(manual){
  $('vChk').textContent=new Date().toLocaleString('pt-BR');
  let r; try{ r = REAL ? await inv('check_update') : {current:VER,latest:{version:'0.1.0',notes:'',url:''}} }catch(e){ if(manual)toast('Sem conexão com o servidor de atualização'); return }
  const L2=Array.isArray(r.latest)?r.latest[0]:r.latest;
  if(L2&&cmpV(L2.version,r.current)>0){ $('updBadge').classList.add('on');
    $('updBox').innerHTML=`<div class="info" style="margin:0"><b>Versão ${esc(L2.version)} disponível</b>${L2.size_mb?` · ${esc(L2.size_mb)} MB`:''}<pre style="white-space:pre-wrap;font:inherit;margin-top:6px">${esc(L2.notes||'')}</pre><button class="btn pri sm" style="margin-top:8px" id="doUpd">Baixar e instalar</button></div>`;
    $('doUpd').onclick=async()=>{ $('doUpd').textContent='Baixando…'; $('doUpd').disabled=true; try{ await inv('install_update',{url:L2.url}) }catch(e){ toast('❌ '+e); $('doUpd').textContent='Tentar de novo'; $('doUpd').disabled=false } };
    if(!manual) toast(`🚀 Atualização ${L2.version} disponível`);
  } else { $('updBox').innerHTML='<div class="src">Você está na versão mais nova.</div>'; if(manual)toast('Tudo atualizado ✅') }
}
window.checkUpdate=checkUpdate;
window.autoStart=async()=>{const b=$('autoSw'),on=!b.classList.contains('on');try{if(REAL)await inv('set_autostart',{on});b.classList.toggle('on',on);toast(on?'Inicia com o Windows':'Não inicia mais com o Windows')}catch(e){toast('❌ '+e)}};
window.sensToggle=async()=>{const b=$('sensSw'),on=!b.classList.contains('on');if(REAL)await inv('set_sensors',{off:!on});b.classList.toggle('on',on);toast('Vale quando reabrir o Foguete')};

/* ---------- janela e pausa ---------- */
window.winAct=a=>{try{const w=T.window.getCurrentWindow();a==='min'?w.minimize():a==='max'?w.toggleMaximize():w.close()}catch{toast('(só no app)')}};
document.querySelector('.titlebar').addEventListener('mousedown',e=>{ if(REAL&&e.buttons===1&&!e.target.closest('button')){ e.detail===2?T.window.getCurrentWindow().toggleMaximize():T.window.getCurrentWindow().startDragging() } });
function setPaused(p){ if(paused===p)return; paused=p; document.body.classList.toggle('paused',p); if(REAL) inv('set_active',{main:!p}).catch(()=>{}); if(!p) tick(); }
document.addEventListener('visibilitychange',()=>setPaused(document.hidden));
window.addEventListener('blur',()=>setPaused(true)); window.addEventListener('focus',()=>setPaused(false));

/* ---------- início ---------- */
(async()=>{
  if(REAL){ try{ VER=await inv('version') }catch{} inv('autostart_on').then(v=>$('autoSw').classList.toggle('on',v)).catch(()=>{}); }
  else $('sensSw').classList.add('on');
  $('ver').textContent='v'+VER; $('vInst').textContent=VER;
  await Promise.all([loadTweaks(), loadCurves()]);
  loadGames(); loadInfo(); renderSess();
  if(!REAL) for(let i=0;i<60;i++){ L=demoLive(); for(const [k,v] of [['cpu',L.cpu],['gpu',L.gpu],['ct',L.cpu_t],['gt',L.gpu_t]]){hist[k].push(v);if(hist[k].length>60)hist[k].shift()} }
  tick(); setInterval(()=>{ tick(); renderDemoOvl(); },1000);
  addEventListener('resize',()=>{renderLive();drawCurve()});
  setTimeout(()=>checkUpdate(false),2500);
})();
}

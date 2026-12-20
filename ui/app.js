/* Foguete — interface. Com Tauri fala com o backend; sem Tauri roda em modo demonstração. */
{
const T = window.__TAURI__, REAL = !!T;
const inv = (c, a) => REAL ? T.core.invoke(c, a) : Promise.reject('demo');
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}}, set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = (v, d=0) => v==null || isNaN(v) ? '—' : (+v).toFixed(d);
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
if (!REAL) $('demoTag').hidden = false;

/* ============ utilidades de interface ============ */
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('on'),2800)}
function modal(html, buttons=[['Fechar',null,'']], wide){
  return new Promise(res=>{
    const box=$('mbox'); box.style.width=wide?'min(720px,100%)':'';
    box.innerHTML=html+`<div class="mact">${buttons.map(([l,v,c],i)=>`<button class="btn ${c||''}" data-i="${i}">${l}</button>`).join('')}</div>`;
    $('modal').classList.add('on');
    box.querySelectorAll('.mact [data-i]').forEach(b=>b.onclick=()=>{ $('modal').classList.remove('on'); res(buttons[b.dataset.i][1]) });
  });
}
const ask=(t,x,ok='Continuar',cls='pri')=>modal(`<h2>${t}</h2><p>${x}</p>`,[['Cancelar',false],[ok,true,cls]]);
const log=msg=>{const l=LS.get('log',[]);l.unshift({t:Date.now(),msg});LS.set('log',l.slice(0,80));renderLog()};
const ICO={
 jogo:'<rect x="2" y="7" width="20" height="11" rx="4"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="15.5" cy="12" r=".6"/><circle cx="18" cy="13.5" r=".6"/>',
 otim:'<path d="M13 2L3 14h8l-1 8 10-12h-8z"/>',
 fans:'<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7s2 5-2 8M14 12c4 0 7 1 7 4s-5 2-8-2M12 14c0 4-1 7-4 7s-2-5 2-8M10 12c-4 0-7-1-7-4s5-2 8 2"/>',
 games:'<path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/>',
 proc:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 13h8M8 16h5"/>',
 temp:'<path d="M14 14.8V4a2 2 0 10-4 0v10.8a4 4 0 104 0z"/>',
 config:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
};
const svg=(p,s=17)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const fanSvg=(dur,s=16)=>`<svg class="${dur?'spin anim':''}" style="animation-duration:${dur||1}s" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${ICO.fans}</svg>`;

/* ============ abas ============ */
const TABS=[['jogo','Modo Jogo'],['otim','Otimização'],['fans','Fans'],['games','Jogos'],['proc','Processos'],['temp','Temperatura'],['config','Configurações']];
$('tabs').innerHTML=TABS.map(([id,n])=>`<button class="tab" data-p="${id}" title="${n}">${svg(ICO[id])}<span class="lb">${n}</span><span class="badge" id="tb-${id}" hidden></span></button>`).join('');
$('tabs').onclick=e=>{const b=e.target.closest('.tab');if(b)go(b.dataset.p)};
let page=LS.get('page','otim');
function go(p){page=p;LS.set('page',p);
  document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('on',b.dataset.p===p));
  document.querySelectorAll('.page').forEach(s=>s.classList.toggle('on',s.id==='p-'+p));
  $('applybar').style.display=p==='otim'?'':'none';
  if(p==='fans')renderFans(); if(p==='proc')loadProcs(); if(p==='games')renderGames(); if(p==='temp')drawTChart(); if(p==='config')renderLog();
}

/* ============ hardware e compatibilidade ============ */
let INFO=null, CAPS=new Set();
const DEMO_INFO={pcName:'PC-FELIPE',os:'Windows 10 Pro 22H2',build:19045,cpu:'12th Gen Intel(R) Core(TM) i5-12400F',cpuVendor:'intel',cores:'6 núcleos / 12 threads',cpuMax:2500,gpu:'NVIDIA GeForce RTX 2060',gpuVendor:'nvidia',drv:'NVIDIA 581.57',mb:'ASUS PRIME B760M-A D4',bios:'1820',ramGb:32,ramSpd:3333,ramMax:3333,ramSticks:2,
  disks:[{name:'Kingston SA400S37 256GB',type:'SSD',bus:'SATA',gb:240},{name:'Seagate ST1000DM010',type:'HDD',bus:'SATA',gb:932}],net:'Realtek PCIe GbE · 1 Gbps',netType:'ethernet',sysFree:61.4,sysUsed:177.2,laptop:false};
function computeCaps(I){const c=new Set();
  if(/nvidia/i.test(I.gpuVendor||I.gpu))c.add('nvidia'); if(/amd|radeon/i.test(I.gpuVendor||I.gpu))c.add('amd'); if(/intel/i.test(I.gpuVendor||''))c.add('intelgpu');
  if((I.build||0)>=22000)c.add('win11'); if((I.build||0)>=19041)c.add('build19041');
  (I.disks||[]).forEach(d=>{if(/ssd/i.test(d.type))c.add('ssd');if(/hdd/i.test(d.type))c.add('hdd')});
  if(I.netType==='wifi')c.add('wifi'); if(I.netType==='ethernet')c.add('ethernet'); if(I.hasWifi)c.add('wifi');
  if((I.ramGb||0)>=16)c.add('ram16'); if(!I.touch)c.add('notouch'); return c}
const WHY={nvidia:'Precisa de placa de vídeo NVIDIA',amd:'Precisa de placa de vídeo AMD Radeon',win11:'Só existe no Windows 11',build19041:'Precisa do Windows 10 versão 2004 ou mais nova',ssd:'Nenhum SSD encontrado neste PC',hdd:'Nenhum HD mecânico (HDD) neste PC',ethernet:'Sem rede por cabo ativa',wifi:'Este PC não está usando Wi-Fi',ram16:'Precisa de 16 GB de RAM ou mais',notouch:'Este PC tem tela touch ou caneta'};
const why=it=>(it.req||[]).filter(r=>!CAPS.has(r)).map(r=>WHY[r]||r)[0];
const short=s=>String(s||'').replace(/\(R\)|\(TM\)|CPU|Processor|NVIDIA GeForce |AMD Radeon |12th Gen |13th Gen |14th Gen |Intel |Core /g,'').replace(/\s+/g,' ').trim();

/* ============ leitura ao vivo ============ */
let L={cpu:0,ram_used:0,ram_total:32,fans:[],controls:[],disks:[]};
const H={cpu:[],gpu:[],ct:[],gt:[],dt:[]};
const D={cpu:18,gpu:9,ct:41,gt:44,ram:9.4,vram:1.1};
const jit=(v,a,lo,hi)=>clamp(v+(Math.random()-.5)*a,lo,hi);
function demoLive(){D.cpu=jit(D.cpu,10,3,96);D.gpu=jit(D.gpu,14,2,99);D.ct=jit(D.ct,2,34,90);D.gt=jit(D.gt,2,34,84);D.ram=jit(D.ram,.3,6,20);D.vram=jit(D.vram,.2,.4,5.8);
  const c1=Math.round(curveAt(curves['/lpc/nct6798d/control/1']?.pts||PRE.bal,D.ct)),c2=Math.round(curveAt(curves['/gpu-nvidia/0/control/1']?.pts||PRE.bal,D.gt));
  return{cpu:D.cpu,cpu_t:D.ct,cpu_clk:4000+Math.random()*400,cpu_w:35+D.cpu*.6,ram_used:D.ram,ram_total:32,gpu:D.gpu,gpu_t:D.gt,gpu_clk:300+D.gpu*16,gpu_w:20+D.gpu*1.4,vram:D.vram*1024,vram_total:6144,ping:9+Math.round(Math.random()*5),sensors:true,standby_mb:3100,
   fps:ovlOn?Math.round(110+Math.random()*15):null,low:ovlOn?Math.round(80+Math.random()*8):null,fps_app:ovlOn?'Cyberpunk2077':null,
   disks:[{name:'Kingston SA400S37',v:37},{name:'Seagate ST1000DM010',v:33}],
   fans:[{id:'a',name:'Placa-mãe · Fan #1 (CPU)',v:400+c1*14},{id:'b',name:'Placa-mãe · Fan #2',v:300+c1*10},{id:'c',name:'GPU · GPU Fan',v:c2*28}],
   controls:[{id:'/lpc/nct6798d/control/1',name:'Placa-mãe · Fan #1 (CPU)',v:c1},{id:'/lpc/nct6798d/control/2',name:'Placa-mãe · Fan #2',v:c1},{id:'/gpu-nvidia/0/control/1',name:'GPU · GPU Fan',v:c2}]}}
let paused=false, lastPoll=0;
async function poll(force){
  const now=Date.now(); if(paused&&!force&&now-lastPoll<5000)return; lastPoll=now;
  try{L=REAL?await inv('live'):demoLive()}catch{return}
  const dmax=Math.max(0,...(L.disks||[]).map(d=>d.v));
  for(const[k,v]of[['cpu',L.cpu],['gpu',L.gpu],['ct',L.cpu_t],['gt',L.gpu_t],['dt',dmax||null]]){H[k].push(v);if(H[k].length>600)H[k].shift()}
  checkAlerts();
  if(paused)return;
  renderSide(); if($('drawer').classList.contains('on'))renderFull(true);
  if(page==='fans')renderFans(true); if(page==='temp')drawTChart(); if(page==='games')renderSess();
}

/* ============ painel lateral ============ */
const tcol=t=>t==null?'var(--mut)':t>=85?'var(--r)':t>=75?'var(--y)':'var(--g)';
const bcls=p=>p>=90?'h':p>=75?'w':'';
function stat(lb,v,unit,t,pct,sub,cls=''){return `<div class="st"><div class="st-top"><span class="lb">${lb}</span><span class="v">${v}<small>${unit}</small></span>${t!=null?`<span class="t" style="color:${tcol(t)}">${Math.round(t)} °C</span>`:''}</div>${pct!=null?`<div class="bar ${cls||bcls(pct)}"><i style="width:${clamp(pct,0,100)}%"></i></div>`:''}${sub?`<div class="st-sub">${sub}</div>`:''}</div>`}
function renderSide(){
  const I=INFO||{}, vt=(L.vram_total||6144)/1024, fanMax=Math.max(0,...(L.fans||[]).map(f=>f.v));
  $('pcName').textContent=I.pcName||'Seu PC';
  $('sideStats').innerHTML=
    stat('CPU',Math.round(L.cpu),'%',L.cpu_t,L.cpu,esc(short(I.cpu))+(L.cpu_clk?` · ${(L.cpu_clk/1000).toFixed(1)} GHz`:''))+
    stat('GPU',L.gpu==null?'—':Math.round(L.gpu),'%',L.gpu_t,L.gpu,esc(short(I.gpu))+(L.gpu_clk?` · ${Math.round(L.gpu_clk)} MHz`:''),'c')+
    stat('RAM',num(L.ram_used,1),` / ${Math.round(L.ram_total||I.ramGb||0)} GB`,null,L.ram_used/(L.ram_total||1)*100,`${I.ramSpd||'—'} MT/s`)+
    stat('VRAM',L.vram==null?'—':(L.vram/1024).toFixed(1),` / ${vt.toFixed(0)} GB`,null,L.vram!=null?L.vram/1024/vt*100:null)+
    stat('FPS',L.fps?Math.round(L.fps):'—','',null,null,L.fps?`1% low ${Math.round(L.low)} · ${esc(L.fps_app||'')}`:ovlOn?esc(L.fps_err||'Nenhum jogo rodando agora'):'Ligue o overlay pra medir')+
    `<div class="st"><div class="st-top"><span class="lb">Rede</span><span class="v">${L.ping??'—'}<small>ms</small></span><span class="t mut">${fanSvg(fanMax?Math.max(.2,1.6-fanMax/1600):0,13)} ${fanMax?Math.round(fanMax)+' RPM':'—'}</span></div><div class="st-sub">${esc(I.sysFree!=null?`C: ${I.sysFree} GB livres`:'')}</div></div>`;
}

/* ============ painel completo ============ */
$('openFull').onclick=()=>{$('drawer').classList.add('on');renderFull()};
$('closeFull').onclick=()=>$('drawer').classList.remove('on');
$('drawer').onclick=e=>{if(e.target.id==='drawer')$('drawer').classList.remove('on')};
const kv=(a,b)=>`<div class="kv"><span>${a}</span><b>${b}</b></div>`;
function renderFull(live){
  const I=INFO||{};
  if(!live) $('full').innerHTML=
   `<div class="panel"><h3>Sistema</h3>${kv('Computador',esc(I.pcName))}${kv('Windows',esc(I.os))}${kv('Build',esc(I.build))}${kv('Placa-mãe',esc(I.mb))}${kv('BIOS',esc(I.bios))}</div>`+
   `<div class="panel"><h3>Processador</h3>${kv('Modelo',esc(short(I.cpu)))}${kv('Núcleos',esc(I.cores))}${kv('Clock agora','<span id="f-cclk"></span>')}${kv('Temperatura','<span id="f-ct"></span>')}${kv('Consumo','<span id="f-cw"></span>')}<canvas class="spark" id="sp-cpu"></canvas></div>`+
   `<div class="panel"><h3>Placa de vídeo</h3>${kv('Modelo',esc(I.gpu))}${kv('Driver',esc(I.drv))}${kv('Clock agora','<span id="f-gclk"></span>')}${kv('Temperatura','<span id="f-gt"></span>')}${kv('Consumo','<span id="f-gw"></span>')}<canvas class="spark" id="sp-gpu"></canvas></div>`+
   `<div class="panel"><h3>Memória</h3>${kv('Total',esc(I.ramGb)+' GB')}${kv('Pentes',esc(I.ramSticks))}${kv('Velocidade',`${esc(I.ramSpd)} MT/s`+(I.ramMax&&I.ramSpd<I.ramMax-50?' <span class="tag lo">abaixo do máximo</span>':''))}${kv('Em uso','<span id="f-ram"></span>')}${kv('Standby','<span id="f-sb"></span>')}</div>`+
   `<div class="panel"><h3>Discos</h3>${(I.disks||[]).map(d=>kv(esc(d.name),`${esc(d.type)} ${esc(d.bus)} · ${esc(d.gb)} GB`)).join('')}${kv('Livre no C:',esc(I.sysFree)+' GB')}<div id="f-dt"></div></div>`+
   `<div class="panel"><h3>Fans e rede</h3><div id="f-fans"></div>${kv('Rede',esc(I.net))}${kv('Ping','<span id="f-ping"></span>')}</div>`;
  const s=(id,h)=>{const e=$(id);if(e)e.innerHTML=h}, tt=t=>t==null?'—':`<span style="color:${tcol(t)}">${Math.round(t)} °C</span>`;
  s('f-cclk',L.cpu_clk?Math.round(L.cpu_clk)+' MHz':'—');s('f-ct',tt(L.cpu_t));s('f-cw',L.cpu_w?Math.round(L.cpu_w)+' W':'—');
  s('f-gclk',L.gpu_clk?Math.round(L.gpu_clk)+' MHz':'—');s('f-gt',tt(L.gpu_t));s('f-gw',L.gpu_w?Math.round(L.gpu_w)+' W':'—');
  s('f-ram',num(L.ram_used,1)+' GB');s('f-sb',L.standby_mb!=null?(L.standby_mb/1024).toFixed(1)+' GB':'—');s('f-ping',L.ping!=null?L.ping+' ms':'—');
  s('f-dt',(L.disks||[]).map(d=>kv('Temp '+esc(d.name),tt(d.v))).join(''));
  s('f-fans',(L.fans||[]).length?L.fans.map(f=>kv(esc(f.name),Math.round(f.v)+' RPM')).join(''):kv('Fans',L.sensors?'nenhuma lida':esc(L.bridge||'sensores desligados')));
  spark('sp-cpu',H.cpu.slice(-60),'#3ddc84');spark('sp-gpu',H.gpu.slice(-60),'#4fb3ff');
}
function spark(id,arr,col){const c=$(id);if(!c||!c.offsetWidth)return;const d=devicePixelRatio,w=c.width=c.offsetWidth*d,h=c.height=40*d,x=c.getContext('2d');
  x.beginPath();arr.forEach((v,i)=>{const px=i/59*w,py=h-((v||0)/100)*h*.9-2;i?x.lineTo(px,py):x.moveTo(px,py)});x.strokeStyle=col;x.lineWidth=1.5*d;x.stroke();
  x.lineTo(w,h);x.lineTo(0,h);x.closePath();x.fillStyle=col+'22';x.fill()}

/* ============ catálogo de otimizações ============ */
let TW={tabs:{},items:[],gamemode:{}};
let applied=new Set(), want=new Map(), runOnce=new Set(), curTab=LS.get('otab','sistema'), filt='all', query='', needReboot=LS.get('reboot',false);
const byId=id=>TW.items.find(i=>i.id===id);
async function loadCatalog(){
  try{TW=await(await fetch('tweaks.json')).json()}catch{toast('Catálogo não carregou')}
  if(REAL){try{const s=await inv('tweaks_state');applied=new Set(s.active);$('cfSens').classList.toggle('on',!s.sensors_off)}catch{}}
  else applied=new Set(LS.get('applied',['plano','gamemode']));
}
$('oSearch').oninput=e=>{query=e.target.value.trim().toLowerCase();renderOpts()};
$('oFilter').onclick=e=>{const b=e.target.closest('button');if(!b)return;filt=b.dataset.f;[...$('oFilter').children].forEach(x=>x.classList.toggle('on',x===b));renderOpts()};
$('otabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;curTab=b.dataset.t;LS.set('otab',curTab);query='';$('oSearch').value='';renderOpts()};
const KIND={action:'executa 1 vez',check:'só verifica',guide:'passo a passo',page:'abre outra aba'};
function pills(o){let h='';if(o.fps)h+=`<span class="pill ${o.fps>0?'g':'y'}">${o.fps>0?'+':''}${o.fps}% FPS</span>`;if(o.low)h+=`<span class="pill c">+${o.low}% 1% low</span>`;if(o.temp)h+=`<span class="pill c">${esc(o.temp)}</span>`;if(o.ram)h+=`<span class="pill">RAM ${esc(o.ram)}</span>`;if(o.ping)h+=`<span class="pill">${esc(o.ping)}</span>`;if(o.space)h+=`<span class="pill">${esc(o.space)}</span>`;if(o.reboot)h+=`<span class="pill y">${o.reboot==='logoff'?'sair e entrar':'reiniciar'}</span>`;if(!o.safe)h+=`<span class="pill r">risco</span>`;return h}
const isOn=id=>want.has(id)?want.get(id):applied.has(id);
function cardHTML(o){
  const na=why(o), sel=o.kind==='toggle'?isOn(o.id):runOnce.has(o.id), changed=want.has(o.id)||runOnce.has(o.id);
  let st='';
  if(o.kind==='toggle'){ if(want.has(o.id)) st=want.get(o.id)?'<span class="state pend">vai ligar</span>':'<span class="state rm">vai desligar</span>'; else if(applied.has(o.id)) st='<span class="state on">ATIVO</span>'; }
  else if(runOnce.has(o.id)) st='<span class="state pend">vai executar</span>';
  return `<div class="card${sel?' sel':''}${want.get(o.id)===false?' sel off':''}${na?' na':''}" data-id="${o.id}" role="button" tabindex="0">
    <div class="top"><h4>${esc(o.t)}</h4>${st}<button class="q" data-help="${o.id}" title="O que é isso?">?</button></div>
    <p>${esc(o.d)}</p>
    ${na?`<div class="why">⚠ Não disponível neste PC: ${esc(na)}</div>`:`<div class="pills">${pills(o)}</div>`}
    <div class="foot">${o.k==='m'?'Medido':'Estimado'} · ${esc(o.src)}${o.kind!=='toggle'?' · '+KIND[o.kind]:''}</div></div>`;
}
function renderOpts(){
  const tabs=Object.entries(TW.tabs);
  $('otabs').innerHTML=tabs.map(([k,n])=>{const c=TW.items.filter(o=>o.tab===k&&o.kind==='toggle'&&isOn(o.id)).length;return `<button data-t="${k}" class="${k===curTab&&!query?'on':''}${k==='agressivo'?' red':''}">${n}${c?`<span class="n">${c}</span>`:''}</button>`}).join('');
  let list=query?TW.items.filter(o=>(o.t+' '+o.d+' '+(o.grp||'')).toLowerCase().includes(query)):TW.items.filter(o=>o.tab===curTab);
  if(filt==='on')list=list.filter(o=>applied.has(o.id)); if(filt==='ok')list=list.filter(o=>!why(o));
  $('owarn').innerHTML=query?`<div class="infobox">Resultados da busca em todas as abas.</div>`:curTab==='agressivo'?`<div class="warnbox"><b>Zona vermelha.</b> Mais ganho, menos segurança ou estabilidade. Leia o <b>?</b> de cada um antes. Um ponto de restauração é criado antes de aplicar.</div>`:curTab==='ferramentas'?`<div class="infobox">Ferramentas de reparo e manutenção. Rodam uma vez quando você aplica.</div>`:'';
  renderExtra();
  const groups=[...new Set(list.map(o=>query?TW.tabs[o.tab]:o.grp))];
  $('ogroups').innerHTML=list.length?groups.map(g=>{const its=list.filter(o=>(query?TW.tabs[o.tab]:o.grp)===g);const can=its.filter(o=>!why(o)&&o.kind==='toggle'&&o.safe);
    return `<div class="grp"><div class="grp-h"><b>${esc(g)}</b><span class="line"></span>${can.length>1&&!query?`<button data-gall="${esc(g)}">selecionar o grupo</button>`:''}</div><div class="cards">${its.map(cardHTML).join('')}</div></div>`}).join('')
   :`<div class="note">Nada aqui com esse filtro.</div>`;
  renderApplyBar();
}
$('ogroups').onclick=e=>{
  const h=e.target.closest('[data-help]'); if(h){e.stopPropagation();return help(h.dataset.help)}
  const g=e.target.closest('[data-gall]'); if(g){TW.items.filter(o=>o.tab===curTab&&o.grp===g.dataset.gall&&!why(o)&&o.kind==='toggle'&&o.safe).forEach(o=>setWant(o.id,true));return renderOpts()}
  const c=e.target.closest('.card'); if(c)clickCard(c.dataset.id);
};
$('ogroups').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){const c=e.target.closest('.card');if(c){e.preventDefault();clickCard(c.dataset.id)}}};
function setWant(id,on){ if(applied.has(id)===on)want.delete(id); else want.set(id,on) }
function clickCard(id){
  const o=byId(id); if(!o)return; const na=why(o);
  if(na) return toast('Não disponível neste PC: '+na);
  if(o.kind==='page') return go(o.page);
  if(o.kind==='guide') return modal(`<h2>${esc(o.t)}</h2><ol>${o.steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>`);
  if(o.kind==='check') return runCheck(o);
  if(o.kind==='action'){ runOnce.has(id)?runOnce.delete(id):runOnce.add(id); return renderOpts() }
  setWant(id,!isOn(id)); renderOpts();
}
function help(id){
  const o=byId(id), h=o.help||{}, na=why(o);
  modal(`<h2>${esc(o.t)}</h2><div class="pills" style="margin:6px 0 4px">${pills(o)}<span class="pill">${o.k==='m'?'Ganho medido':'Ganho estimado'} · ${esc(o.src)}</span></div>
   ${na?`<p style="color:var(--y);margin-top:8px">⚠ Não disponível neste PC: ${esc(na)}</p>`:''}
   <h4>O que faz</h4><p>${esc(h.o||o.d)}</p><h4>Como funciona</h4><p>${esc(h.c||'—')}</p><h4>Riscos e quando não usar</h4><p>${esc(h.r||'—')}</p><h4>Como volta ao normal</h4><p>${esc(h.u||'—')}</p>
   ${o.apply?`<details style="margin-top:12px"><summary class="mut" style="cursor:pointer">Ver os comandos exatos</summary><h4>Ao ligar</h4><pre>${esc(o.apply)}</pre>${o.revert?`<h4>Ao desligar</h4><pre>${esc(o.revert)}</pre>`:''}</details>`:''}`,[['Fechar',null]],true);
}
function gainOf(ids){const on=ids.map(byId).filter(Boolean);const c=k=>Math.round((1-on.reduce((a,o)=>a*(1-Math.max(0,o[k]||0)/100),1))*100);return{fps:c('fps'),low:c('low')}}
function renderApplyBar(){
  const n=want.size+runOnce.size; $('applybar').classList.toggle('on',n>0);
  $('abCount').textContent=n===1?'1 mudança':`${n} mudanças`;
  const g=gainOf(TW.items.filter(o=>o.kind==='toggle'&&isOn(o.id)).map(o=>o.id));
  $('abGain').textContent=`Ganho total estimado: +${g.fps}% FPS · +${g.low}% no 1% low`;
}
$('abClear').onclick=()=>{want.clear();runOnce.clear();renderOpts()};
$('oRec').onclick=()=>{TW.items.filter(o=>o.kind==='toggle'&&o.safe&&!why(o)&&(o.fps||0)>=0&&!['dns','mpo','hiber','uv','pl'].includes(o.id)&&o.tab!=='agressivo').forEach(o=>{if(!applied.has(o.id))want.set(o.id,true)});renderOpts();toast('Recomendadas selecionadas. Confira e clique em Aplicar.')};
$('abApply').onclick=async()=>{
  const ops=[...[...want].map(([id,on])=>({o:byId(id),on})),...[...runOnce].map(id=>({o:byId(id),on:true}))];
  if(!ops.length)return;
  const risky=ops.filter(x=>x.on&&!x.o.safe), reb=ops.some(x=>x.o.reboot);
  const ok=await modal(`<h2>Aplicar ${ops.length} ${ops.length>1?'mudanças':'mudança'}?</h2><p>Antes de mexer, o Foguete cria um ponto de restauração do Windows e guarda o valor antigo de cada item.</p>
    <div class="chg">${ops.map(x=>`<div>${x.o.kind==='action'?'<span class="tag in">executar</span>':x.on?'<span class="tag ok">ligar</span>':'<span class="tag no">desligar</span>'}${esc(x.o.t)}${!x.o.safe&&x.on?' <span class="tag no">risco</span>':''}</div>`).join('')}</div>
    ${risky.length?`<p style="color:var(--y);margin-top:10px">⚠ ${risky.length} ${risky.length>1?'itens são':'item é'} da zona vermelha.</p>`:''}${reb?`<p class="mut" style="margin-top:6px">Alguns itens só valem depois de reiniciar.</p>`:''}`,[['Cancelar',false],['Aplicar agora',true,'pri']]);
  if(!ok)return;
  const res=await runDeck('Aplicando otimizações',ops);
  want.clear();runOnce.clear();renderOpts();renderGM();
  if(res.fail)toast(`${res.ok} aplicadas, ${res.fail} com erro (veja o histórico)`);
};
async function execOp(x){
  const id=x.o.id;
  if(REAL){const out=await inv('apply_tweak',{id,on:x.on});if(x.o.kind==='toggle'){x.on?applied.add(id):applied.delete(id)}return out}
  await sleep(250+Math.random()*900); if(x.o.kind==='toggle'){x.on?applied.add(id):applied.delete(id);LS.set('applied',[...applied])} return x.o.kind==='action'?'concluído':'';
}

/* ============ baralho de aplicação ============ */
async function runDeck(title,ops){
  const n=ops.length, per=clamp(2400/n,280,800);
  $('deck').classList.add('on'); $('deckTitle').textContent=title; $('deckFoot').textContent=''; $('deckBar').style.width='0%';
  const stage=$('deckStage');
  stage.innerHTML=ops.map((x,i)=>`<div class="dk" id="dk${i}"><h4>${esc(x.o.t)}</h4><p>${esc(x.o.d)}</p><span class="st2">${x.o.kind==='action'?'EXECUTANDO':x.on?'LIGANDO':'DESLIGANDO'}</span></div>`).join('');
  const place=cur=>ops.forEach((_,i)=>{const e=$('dk'+i),k=i-cur;if(!e||k<0)return;e.style.zIndex=100-k;e.style.opacity=k>2?0:1;e.style.transform=`translateY(${k*24}px) scale(${1-k*.07})`;e.style.filter=k?`blur(${k*2.5}px) brightness(${1-k*.15})`:'none'});
  place(0); await sleep(120);
  let ok=0,fail=0;
  if(REAL&&ops.some(o=>o.on&&o.o.kind!=='check')){
    $('deckSub').textContent='Antes de mexer: ponto de restauração do Windows';
    $('deckFoot').innerHTML='Criando ponto de restauração… pode levar até 1 min <button class="btn sm" id="rpSkip" style="margin-left:8px">Pular</button>';
    const r=await Promise.race([inv('restore_point_now').catch(e=>'falhou: '+e),new Promise(res=>$('rpSkip').onclick=()=>res('pulado por você'))]);
    if(r!=='ok'&&r!=='já criado hoje')log('Ponto de restauração: '+r+' (cada item continua com backup próprio)');
    $('deckFoot').textContent=r==='ok'?'✓ Ponto de restauração criado':r==='já criado hoje'?'Ponto de restauração de hoje já existe':'Ponto de restauração: '+r+' · seguindo com backup por item';
  }
  for(let i=0;i<n;i++){
    const x=ops[i],e=$('dk'+i);
    $('deckSub').textContent=`${i+1} de ${n} · ${x.o.t}`; e.classList.add('reading');
    try{ const [out]=await Promise.all([execOp(x),sleep(per)]); ok++; log(`${x.o.kind==='action'?'Executado':x.on?'Ligado':'Desligado'}: ${x.o.t}${out?` — ${out}`:''}`); $('deckFoot').textContent=out||'✓ '+x.o.t; if(x.o.reboot&&x.on){needReboot=true;LS.set('reboot',true)} }
    catch(err){ fail++; e.classList.add('fail'); log(`Erro em ${x.o.t}: ${err}`); $('deckFoot').textContent='✗ '+String(err).slice(0,120); await sleep(600) }
    e.classList.remove('reading'); e.classList.add('done'); $('deckBar').style.width=((i+1)/n*100)+'%';
    await sleep(90); place(i+1);
  }
  stage.innerHTML=`<div class="okicon">${svg('<path d="M5 12l5 5L20 7"/>',30).replace('currentColor','#3ddc84')}</div>`;
  $('deckTitle').textContent=fail?'Terminado com avisos':'Pronto!';
  $('deckSub').textContent=`${ok} ${ok===1?'item':'itens'} concluído${ok===1?'':'s'}${fail?` · ${fail} com erro`:''}`;
  $('deckFoot').innerHTML=(needReboot?'Reinicie o PC pra tudo valer. ':'')+'<button class="btn pri sm" id="deckOk" style="margin-left:6px">Fechar</button>';
  await new Promise(r=>$('deckOk').onclick=r); $('deck').classList.remove('on');
  return{ok,fail};
}

/* ============ verificações ============ */
async function runCheck(o){
  if(!REAL)return modal(`<h2>${esc(o.t)}</h2><p>No app instalado, isso lê o PC de verdade e mostra o resultado com o passo a passo.</p>`);
  toast('Verificando…');
  try{const r=await inv('run_check',{kind:o.check});let h=`<h2>${esc(o.t)}</h2>`;const mb=esc(INFO?.mb||'sua placa-mãe');
    if(o.check==='ram'){const ok=r.cur>=r.max-50;h+=`<p>Rodando a <b>${r.cur} MT/s</b>; o pente aguenta <b>${r.max} MT/s</b>. ${r.sticks} pente(s) · ${esc(r.part)}</p>`+(ok?`<p style="color:var(--g);margin-top:8px">✓ Está na velocidade máxima.</p>`:`<p style="color:var(--y);margin-top:8px">A RAM está mais lenta do que pode. Pra ligar o XMP/EXPO na ${mb}:</p><ol><li>Reinicie e aperte <b>Del</b> (ou F2) várias vezes</li><li>Procure <b>XMP</b>, <b>D.O.C.P</b> ou <b>EXPO</b> (ASUS: tela inicial, "XMP I")</li><li>Escolha o perfil 1 e salve com <b>F10</b></li></ol>`)}
    if(o.check==='rebar'){const ok=r.bar>256;h+=`<p>Janela BAR1: <b>${r.bar} MiB</b> de ${r.vram} MiB de VRAM.</p>`+(ok?`<p style="color:var(--g);margin-top:8px">✓ Resizable BAR ligado.</p>`:`<p style="color:var(--y);margin-top:8px">Desligado. Pra ligar:</p><ol><li>Confira no site do fabricante da placa se há VBIOS com Resizable BAR</li><li>BIOS: <b>Above 4G Decoding</b> e <b>Re-Size BAR</b> ativados</li><li><b>CSM</b> desativado (Windows instalado em UEFI)</li></ol><p class="mut">Muitas placas mais antigas não têm suporte. Se não tiver VBIOS, fica desligado mesmo.</p>`)}
    if(o.check==='ssd'){const tot=r.free+r.used,p=Math.round(r.free/tot*100);h+=`<p><b>${r.free} GB livres</b> de ${tot.toFixed(0)} GB (${p}%).</p><div class="bar ${p<15?'h':p<25?'w':''}"><i style="width:${100-p}%"></i></div>`+(p<20?`<p style="color:var(--y);margin-top:8px">Abaixo de 20%. Mova jogos que você não joga pro HDD (Steam: Propriedades → Arquivos instalados → Mover).</p>`:`<p style="color:var(--g);margin-top:8px">✓ Folga boa.</p>`)+`<h4>Maiores pastas do C:</h4>${(r.top||[]).map(t=>kv(esc(t.n),t.gb+' GB')).join('')}`}
    modal(h)}catch(e){toast('Erro: '+e)}
}

/* ============ modo jogo ============ */
let GM=LS.get('gm',{on:false,level:'equilibrado',owned:[],auto:false,ovl:true,fans:false});
const saveGM=()=>LS.set('gm',GM);
function renderGM(){
  const lv=TW.gamemode||{}, keys=Object.keys(lv), cur=lv[GM.level]||{ids:[]};
  $('levels').innerHTML=keys.map((k,i)=>`<button class="lvl${k===GM.level?' on':''}${k==='extremo'?' ext':''}" data-l="${k}" ${GM.on?'disabled':''}><b>${esc(lv[k].n)}${k==='extremo'?' <span class="tag lo">agressivo</span>':''}</b><p>${esc(lv[k].d)}</p><div class="meter">${keys.map((_,j)=>`<i class="${j<=i?'f':''}"></i>`).join('')}</div></button>`).join('');
  const ids=cur.ids.map(byId).filter(Boolean);
  $('gmList').innerHTML=ids.map(o=>`<span class="${why(o)?'na':''}${o.tab==='agressivo'?' ag':''}" title="${esc(why(o)||o.d)}">${esc(o.t)}</span>`).join('');
  const g=gainOf(ids.filter(o=>!why(o)).map(o=>o.id));
  $('gmCount').textContent=`${ids.filter(o=>!why(o)).length} itens · até +${g.fps}% FPS · +${g.low}% 1% low`;
  $('gmHero').classList.toggle('on',GM.on); $('gmSw').classList.toggle('on',GM.on); $('sideGm').classList.toggle('on',GM.on); $('sideGmSw').classList.toggle('on',GM.on);
  $('gmTitle').textContent=GM.on?`Modo Jogo ligado · ${cur.n}`:'Modo Jogo desligado';
  $('gmSub').textContent=GM.on?`${GM.owned.length} ajustes ligados por ele. Desligar devolve só esses ao que eram.`:'Escolha o nível e ligue antes de jogar. Desligar devolve tudo como estava.';
  $('sideGmTx').textContent=GM.on?cur.n:'desligado';
  ['gmOvl','gmFans'].forEach(id=>$(id).classList.toggle('on',!!GM[{gmOvl:'ovl',gmFans:'fans'}[id]]));
  $('tb-jogo').hidden=!GM.on; $('tb-jogo').textContent='ON';
}
$('levels').onclick=e=>{const b=e.target.closest('.lvl');if(!b||GM.on)return;GM.level=b.dataset.l;saveGM();renderGM()};
[['gmOvl','ovl'],['gmFans','fans']].forEach(([id,k])=>$(id).onclick=()=>{GM[k]=!GM[k];saveGM();renderGM()});
async function toggleGM(){
  const lv=TW.gamemode[GM.level];
  if(!GM.on){
    const ids=lv.ids.filter(id=>{const o=byId(id);return o&&!why(o)&&!applied.has(id)});
    if(GM.level==='extremo'&&!(await ask('Modo Jogo Extremo','Inclui pausar o Windows Update, deixar serviços em manual e desligar o dynamic tick. Tudo volta ao desligar o Modo Jogo.','Ligar')))return;
    const res=await runDeck(`Ligando Modo Jogo · ${lv.n}`,ids.map(id=>({o:byId(id),on:true})));
    GM.owned=ids.filter(id=>applied.has(id)); GM.on=true;
    if(GM.fans){GM.savedCurves=JSON.parse(JSON.stringify(curves));(L.controls||[]).forEach(c=>{curves[c.id]={pts:PRE.perf.map(p=>[...p]),src:curves[c.id]?.src||(/gpu/i.test(c.id)?'gpu':'cpu'),on:true}});saveCurves()}
    saveGM();
    if(GM.ovl&&!ovlOn)toggleOverlay(true);
    log(`Modo Jogo ligado (${lv.n}) — ${res.ok} ajustes`);
  } else {
    const res=await runDeck('Desligando Modo Jogo',GM.owned.filter(id=>applied.has(id)).map(id=>({o:byId(id),on:false})));
    if(GM.savedCurves){curves=GM.savedCurves;delete GM.savedCurves;saveCurves()}
    GM.on=false; GM.owned=[]; saveGM(); log(`Modo Jogo desligado — ${res.ok} ajustes devolvidos`);
  }
  renderGM(); renderOpts();
}
$('gmSw').onclick=toggleGM; $('sideGmSw').onclick=toggleGM;

/* ============ fans ============ */
const PRE={silent:[[30,20],[50,30],[65,45],[75,65],[85,100]],bal:[[30,25],[50,40],[65,60],[75,80],[85,100]],perf:[[30,35],[45,55],[60,75],[70,90],[80,100]],max:[[30,100],[50,100],[65,100],[75,100],[85,100]]};
let curves={}, curFan=null;
function curveAt(p,t){if(t==null)return 0;if(t<=p[0][0])return p[0][1];for(let i=1;i<p.length;i++)if(t<=p[i][0]){const[a,b]=p[i-1],[c,d]=p[i];return b+(d-b)*(t-a)/(c-a)}return p[p.length-1][1]}
async function loadCurves(){curves=REAL?await inv('get_curves').catch(()=>({})):LS.get('curves3',{})}
const saveCurves=()=>{if(REAL)inv('set_curves',{curves}).catch(e=>toast('Erro: '+e));else LS.set('curves3',curves)};
const cur=()=>{if(!curFan)return null;if(!curves[curFan])curves[curFan]={pts:PRE.bal.map(p=>[...p]),src:/gpu/i.test(curFan)?'gpu':'cpu',on:false};return curves[curFan]};
const srcT=c=>c.src==='gpu'?L.gpu_t:c.src==='max'?Math.max(L.cpu_t||0,L.gpu_t||0):L.cpu_t;
function renderFans(live){
  const cs=L.controls||[];
  $('fanInfo').hidden=cs.length>0;
  $('fanInfo').textContent=L.sensors?'Nenhuma fan controlável encontrada. Na BIOS, deixe as fans em modo PWM ou DC (não "Full Speed").':'Sensores desligados ou driver PawnIO não instalado. Ligue em Configurações → Sensores e reabra o Foguete.';
  if(!curFan&&cs.length)curFan=cs[0].id;
  $('fanList').innerHTML=cs.map(c=>{const rpm=(L.fans||[]).find(f=>f.name===c.name)?.v;return `<button class="fanitem${c.id===curFan?' on':''}" data-f="${esc(c.id)}">${fanSvg(c.v?Math.max(.2,1.6-c.v/70):0)}<span class="nm">${esc(c.name)}<small>${Math.round(c.v)}%${rpm?` · ${Math.round(rpm)} RPM`:''}</small></span>${curves[c.id]?.on?'<span class="ctl">FOGUETE</span>':'<span class="mut" style="font-size:10px">BIOS</span>'}</button>`}).join('')||'<p class="mut">—</p>';
  const c=cur(); if(c&&!live){$('fanOn').classList.toggle('on',c.on);$('fanSrc').value=c.src}
  drawCurve();
}
$('fanList').onclick=e=>{const b=e.target.closest('.fanitem');if(!b)return;curFan=b.dataset.f;renderFans()};
$('fanOn').onclick=()=>{const c=cur();if(!c)return;c.on=!c.on;saveCurves();renderFans();toast(c.on?'Foguete controlando essa fan':'Fan devolvida pra BIOS')};
$('fanSrc').onchange=e=>{const c=cur();if(c){c.src=e.target.value;saveCurves();drawCurve()}};
$('fanPresets').onclick=e=>{const b=e.target.closest('button');const c=cur();if(!b||!c)return;c.pts=PRE[b.dataset.p].map(p=>[...p]);c.on=true;saveCurves();renderFans();toast('Curva aplicada')};
const cv=$('curve'),P={l:36,r:12,t:12,b:24};let drag=-1;
const toPx=(t,s)=>[P.l+(t-20)/80*(cv.offsetWidth-P.l-P.r),P.t+(1-s/100)*(cv.offsetHeight-P.t-P.b)];
const fromPx=(x,y)=>[Math.round(20+(x-P.l)/(cv.offsetWidth-P.l-P.r)*80),Math.round((1-(y-P.t)/(cv.offsetHeight-P.t-P.b))*100)];
function drawCurve(){
  if(!cv.offsetWidth)return; const c=cur(); $('fanName').textContent=(L.controls||[]).find(x=>x.id===curFan)?.name||'—';
  const d=devicePixelRatio,w=cv.offsetWidth,h=cv.offsetHeight;cv.width=w*d;cv.height=h*d;const x=cv.getContext('2d');x.scale(d,d);
  x.font='10px Segoe UI';x.fillStyle='#636a74';x.strokeStyle='#26282d';
  for(let s=0;s<=100;s+=25){const[,py]=toPx(20,s);x.beginPath();x.moveTo(P.l,py);x.lineTo(w-P.r,py);x.stroke();x.fillText(s+'%',6,py+3)}
  for(let t=20;t<=100;t+=10){const[px]=toPx(t,0);x.beginPath();x.moveTo(px,P.t);x.lineTo(px,h-P.b);x.stroke();if(t%20===0)x.fillText(t+'°',px-8,h-7)}
  const[hx]=toPx(80,0);x.fillStyle='rgba(239,83,80,.07)';x.fillRect(hx,P.t,w-P.r-hx,h-P.t-P.b);
  if(!c)return;
  x.beginPath();c.pts.forEach(([t,s],i)=>{const[px,py]=toPx(t,s);i?x.lineTo(px,py):x.moveTo(px,py)});x.strokeStyle=c.on?'#3ddc84':'#636a74';x.lineWidth=2;x.stroke();
  c.pts.forEach(([t,s])=>{const[px,py]=toPx(t,s);x.beginPath();x.arc(px,py,5,0,7);x.fillStyle='#17181b';x.fill();x.strokeStyle=c.on?'#3ddc84':'#9aa1ab';x.lineWidth=2;x.stroke()});
  const tt=srcT(c);if(tt){const[tx,ty]=toPx(tt,curveAt(c.pts,tt));x.setLineDash([3,3]);x.strokeStyle='#4fb3ff88';x.beginPath();x.moveTo(tx,P.t);x.lineTo(tx,h-P.b);x.stroke();x.setLineDash([]);x.beginPath();x.arc(tx,ty,4,0,7);x.fillStyle='#4fb3ff';x.fill();x.fillStyle='#4fb3ff';x.fillText(`${Math.round(tt)}° → ${Math.round(curveAt(c.pts,tt))}%`,tx+6,ty-8)}
}
cv.onpointerdown=e=>{const c=cur();if(!c)return;const r=cv.getBoundingClientRect();drag=c.pts.findIndex(([t,s])=>{const[px,py]=toPx(t,s);return Math.hypot(px-(e.clientX-r.left),py-(e.clientY-r.top))<12});if(drag>=0)cv.setPointerCapture(e.pointerId)};
cv.onpointermove=e=>{if(drag<0)return;const p=cur().pts,r=cv.getBoundingClientRect();let[t,s]=fromPx(e.clientX-r.left,e.clientY-r.top);
  t=clamp(t,drag?p[drag-1][0]+2:20,drag<p.length-1?p[drag+1][0]-2:100);s=clamp(s,drag?p[drag-1][1]:0,drag<p.length-1?p[drag+1][1]:100);p[drag]=[t,s];drawCurve()};
cv.onpointerup=()=>{if(drag>=0){cur().on=true;saveCurves();renderFans();toast('Curva salva e ativa')}drag=-1};

/* ============ jogos: comparador ============ */
const ISSUES=['Congelou','Tela azul','Travadinhas (stutter)','Fechou sozinho (crash)','Artefatos ou pontos na tela','Input lag / mouse pesado','Esquentou demais','Tela preta','Áudio picotando'];
const FIELDS={res:['Resolução','text','1920x1080'],low:['1% low (FPS)','number',''],preset:['Preset gráfico','text','Alto'],up:['DLSS / FSR','text','Qualidade'],ct:['Temp. da CPU (°C)','number',''],gpu:['Uso da GPU (%)','number',''],ping:['Ping (ms)','number',''],scene:['Cena ou mapa testado','text',''],obs:['Observação','text','']};
const MAXF=6;
let games={};
async function loadGames(){games=REAL?await inv('load_tests').catch(()=>({})):LS.get('games2',{})}
const saveGame=async(k,g)=>{if(REAL)await inv('save_game',{game:g});else{games[k]=g;LS.set('games2',games)}games[k]=g};
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
function renderSess(){
  const s=LS.get('sess',null),el=$('sess'),n=s?.n||0,a=k=>n?s[k]/n:null;
  if(!s||!s.on){el.className='sess';el.innerHTML=`${svg(ICO.games,22)}<div class="grow"><b>Medição automática</b><p>Clique em iniciar e jogue 3 a 5 minutos. O Foguete mede FPS médio, 1% low e temperatura sozinho.</p></div><button class="btn pri" id="sessGo">Iniciar medição</button>`;$('sessGo').onclick=sessStart;return}
  el.className='sess on';el.innerHTML=`<span class="dot"></span><div class="grow"><b>Medindo${s.app?' · '+esc(s.app):''}</b><p>${n} s · FPS ${num(a('fps'))} · 1% low ${num(s.lowAvg)} · GPU ${num(a('gt'))} °C · CPU ${num(a('ct'))} °C</p></div><button class="btn" id="sessNo">Cancelar</button><button class="btn pri" id="sessOk">Parar e salvar</button>`;
  $('sessNo').onclick=()=>{LS.set('sess',{on:false});renderSess()};
  $('sessOk').onclick=()=>{LS.set('sess',{on:false});if(n<10){toast('Pouco tempo medido. Deixe o overlay ligado durante o jogo.');return renderSess()}
    const key=Object.keys(games).find(k=>slug(games[k].name)===slug(s.app||''));
    openGameForm(key,{fps:Math.round(a('fps')),temp:Math.round(a('gt')),name:s.app,extra:{low:Math.round(s.lowAvg),ct:Math.round(a('ct'))}});renderSess()};
}
async function sessStart(){LS.set('sess',{on:true,start:Date.now(),n:0,fps:0,ct:0,gt:0,lows:[]});if(!ovlOn)await toggleOverlay(true);renderSess();toast('Medição iniciada. Vá jogar!');
  if(!REAL){const t=setInterval(()=>{const s=LS.get('sess',null);if(!s?.on)return clearInterval(t);s.n++;s.fps+=110+Math.random()*12;s.gt+=D.gt;s.ct+=D.ct;s.lows.push(82+Math.random()*6);s.lowAvg=s.lows.reduce((a,b)=>a+b)/s.lows.length;s.app='Cyberpunk 2077';LS.set('sess',s)},200)}}
function openGameForm(key,pre={}){
  const g=key?games[key]:null, last=g?.list[g.list.length-1];
  let extras=last?Object.keys(last.extra||{}):['res']; if(pre.extra)extras=[...new Set([...extras,...Object.keys(pre.extra)])].slice(0,MAXF);
  const vals={...(last?.extra||{}),...(pre.extra||{})}; if(!last&&!vals.res)vals.res='1920x1080';
  const issues=new Set();
  const fieldRow=(k)=>`<div class="field" data-k="${k}"><select class="lab">${Object.entries(FIELDS).filter(([f])=>f===k||!extras.includes(f)).map(([f,[n]])=>`<option value="${f}"${f===k?' selected':''}>${n}</option>`).join('')}</select><input type="${FIELDS[k][1]}" value="${esc(vals[k]??'')}" placeholder="${esc(FIELDS[k][2])}"><button class="rm" title="Remover">×</button></div>`;
  const html=()=>`<h2>${g?`Nova medição · ${esc(g.name)}`:'Novo jogo'}</h2>
    <p>${g?'Essa medição fica do lado das anteriores, pra você comparar o antes e depois. Use as mesmas configurações do jogo da última vez.':'A primeira medição vira a <b>base</b>. Faça antes de otimizar.'}</p>
    <h4>Dados do teste</h4><div class="fields" id="ff">
      <div class="field"><span class="lab">Nome do jogo</span><input id="fName" value="${esc(g?.name||pre.name||'')}" ${g?'readonly':''} placeholder="Ex: Cyberpunk 2077"><span></span></div>
      <div class="field"><span class="lab">FPS médio</span><input id="fFps" type="number" value="${esc(pre.fps??'')}" placeholder="Ex: 92"><span></span></div>
      <div class="field"><span class="lab">Temperatura média (°C)</span><input id="fTemp" type="number" value="${esc(pre.temp??'')}" placeholder="GPU, ex: 71"><span></span></div>
      ${extras.map(fieldRow).join('')}
      <button class="addf" id="fAdd" ${extras.length>=MAXF?'disabled':''}>+ Adicionar campo ${extras.length>=MAXF?'(limite)':''}</button></div>
    <h4>Aconteceu algum problema?</h4>
    <div class="checks" id="fChk">${ISSUES.map(i=>`<button class="ck${issues.has(i)?' on':''}" data-i="${esc(i)}"><i></i>${esc(i)}</button>`).join('')}</div>
    <button class="more" id="fMore">${svg('<path d="M6 9l6 6 6-6"/>',14)}<span>Ver mais opções</span></button>`;
  const read=()=>{document.querySelectorAll('#ff .field[data-k]').forEach(r=>{vals[r.dataset.k]=r.querySelector('input').value})};
  const bind=()=>{
    $('fAdd').onclick=()=>{read();const free=Object.keys(FIELDS).find(f=>!extras.includes(f));if(free&&extras.length<MAXF){extras.push(free);redraw()}};
    document.querySelectorAll('#ff .field[data-k]').forEach(r=>{const k=r.dataset.k;
      r.querySelector('select').onchange=e=>{read();extras[extras.indexOf(k)]=e.target.value;redraw()};
      r.querySelector('.rm').onclick=()=>{read();extras.splice(extras.indexOf(k),1);delete vals[k];redraw()}});
    $('fChk').onclick=e=>{const b=e.target.closest('.ck');if(!b)return;b.classList.toggle('on');issues.has(b.dataset.i)?issues.delete(b.dataset.i):issues.add(b.dataset.i)};
    $('fMore').onclick=()=>{$('fChk').classList.toggle('open');$('fMore').classList.toggle('open');$('fMore').querySelector('span').textContent=$('fChk').classList.contains('open')?'Mostrar menos':'Ver mais opções'};
  };
  const redraw=()=>{const n=$('fName')?.value,f=$('fFps')?.value,t=$('fTemp')?.value;const open=$('fChk')?.classList.contains('open');$('mbox').firstChild&&($('mbox').innerHTML=html()+$('mbox').querySelector('.mact').outerHTML);if(n!=null){$('fName').value=n;$('fFps').value=f;$('fTemp').value=t}if(open){$('fChk').classList.add('open');$('fMore').classList.add('open')}rebindAct();bind()};
  let resolve;const done=new Promise(r=>resolve=r);
  const rebindAct=()=>$('mbox').querySelectorAll('.mact [data-i]').forEach(b=>b.onclick=()=>{if(b.dataset.i==='1'){read();const name=$('fName').value.trim(),fps=+$('fFps').value;if(!name||!fps){toast('Preencha o nome do jogo e o FPS médio');return}resolve({name,fps,temp:+$('fTemp').value||null})}else resolve(null);$('modal').classList.remove('on')});
  modal(html(),[['Cancelar',null],['Salvar medição',true,'pri']],true); rebindAct(); bind();
  done.then(async r=>{if(!r)return;
    const k=key||slug(r.name), gg=games[k]||{name:r.name,list:[]};
    const extra={};extras.forEach(f=>{if(vals[f]!==''&&vals[f]!=null)extra[f]=vals[f]});
    gg.list.push({date:new Date().toISOString(),fps:r.fps,temp:r.temp,extra,issues:[...issues],active:[...applied],gm:GM.on?GM.level:null});
    if(gg.list.length>5)gg.list.splice(1,1);
    try{await saveGame(k,gg);toast(gg.list.length>1?'Medição salva. Compare na linha do tempo.':'Base salva! Agora otimize e meça de novo.');renderGames()}catch(e){toast('Erro ao salvar: '+e)}});
}
$('gNew').onclick=()=>openGameForm(null);
$('gFolder').onclick=()=>REAL?inv('open_tests_folder'):toast('No app abre Documentos\\Foguete\\testes');
function renderGames(){
  renderSess(); const name=id=>byId(id)?.t||id, keys=Object.keys(games);
  $('timelines').innerHTML=keys.length?keys.map(k=>{const g=games[k],b=g.list[0];return `<div class="panel game"><div class="game-h">${svg(ICO.jogo,18)}<h3>${esc(g.name)}</h3><span class="mut">${g.list.length}/5 medições</span><span class="grow"></span><button class="btn sm" data-del="${esc(k)}">Apagar</button><button class="btn pri sm" data-again="${esc(k)}">Medir de novo e comparar</button></div><div class="tl">${g.list.map((x,i)=>{
    const d=i?Math.round((x.fps-b.fps)/b.fps*100):null, dt=i&&x.temp&&b.temp?x.temp-b.temp:null, prev=i?g.list[i-1]:null;
    const add=prev?x.active.filter(a=>!prev.active.includes(a)):[], del=prev?prev.active.filter(a=>!x.active.includes(a)):[];
    return `<div class="tln"><div class="when">${i?'Medição '+(i+1):'Base'} · ${new Date(x.date).toLocaleDateString('pt-BR')}${x.gm?` · Modo Jogo ${esc(TW.gamemode[x.gm]?.n||'')}`:''}</div>
      <div class="fps">${x.fps}<small> FPS</small>${d!==null?`<span class="delta ${d>=0?'up':'dn'}">${d>=0?'▲':'▼'} ${Math.abs(d)}%</span>`:''}</div>
      ${kv('Temperatura',x.temp?`${x.temp} °C${dt!==null?` <span class="delta ${dt<=0?'up':'dn'}">${dt>0?'+':''}${dt}°</span>`:''}`:'—')}
      ${Object.entries(x.extra||{}).map(([f,v])=>kv(esc(FIELDS[f]?.[0]||f),esc(v))).join('')}
      <div class="chips">${x.issues.map(s=>`<span class="bad">⚠ ${esc(s)}</span>`).join('')}${!i?`<span>${x.active.length} otimizações ativas</span>`:''}${add.slice(0,4).map(a=>`<span class="add">+ ${esc(name(a))}</span>`).join('')}${add.length>4?`<span class="add">+${add.length-4}</span>`:''}${del.slice(0,3).map(a=>`<span class="del">${esc(name(a))}</span>`).join('')}${i&&!add.length&&!del.length?'<span>sem mudanças</span>':''}</div></div>`}).join('')}</div></div>`}).join('')
  :`<div class="panel" style="text-align:center;padding:30px"><p class="mut">Nenhum jogo ainda. Faça a <b>base</b> antes de otimizar: jogue, meça e salve. Depois otimize e clique em <b>Medir de novo e comparar</b>.</p></div>`;
}
$('timelines').onclick=async e=>{const a=e.target.closest('[data-again]');if(a)return openGameForm(a.dataset.again);
  const d=e.target.closest('[data-del]');if(!d)return;if(!(await ask('Apagar este jogo?','Todas as medições dele somem.','Apagar','red')))return;const k=d.dataset.del;delete games[k];if(REAL)inv('delete_game',{key:k}).catch(()=>{});else LS.set('games2',games);renderGames()};

/* ============ processos (estilo Gerenciador de Tarefas) ============ */
const KB=[ // regex, categoria, nome amigável, tag, dica
 [/^chrome/i,'app','Google Chrome','lo','Em Configurações → Desempenho, ligue a Economia de memória. Em Sistema, desligue "continuar executando apps em segundo plano".'],
 [/^msedge\.exe/i,'app','Microsoft Edge','lo','Em Configurações → Sistema, desligue o "Startup boost" e os apps em segundo plano.'],
 [/^firefox/i,'app','Firefox','lo','Feche abas pesadas. Em about:preferences, limite processos de conteúdo.'],
 [/^discord/i,'app','Discord','lo','Configurações → Avançado: desligue a aceleração de hardware. Em Overlay do jogo, desligue.'],
 [/^(steam|steamwebhelper)/i,'app','Steam','lo','Configurações → Interface: desligue "aceleração por GPU nas views da web". No jogo, desligue o overlay.'],
 [/^epicgameslauncher/i,'app','Epic Games','ok','Pode fechar depois de abrir o jogo e tirar da inicialização.'],
 [/^spotify/i,'app','Spotify','lo','Configurações: desligue a aceleração de hardware e "abrir ao iniciar".'],
 [/^(teams|ms-teams)/i,'app','Microsoft Teams','ok','Feche se não estiver usando e tire da inicialização.'],
 [/^(obs64|obs)/i,'app','OBS Studio','no','Se estiver gravando, deixe. Use o encoder da placa de vídeo (NVENC/AMF).'],
 [/^(cyberpunk|cs2|valorant|fortnite|gta5|eldenring|r5apex|cod)/i,'app','Jogo','no','É o jogo que está rodando.'],
 [/^msedgewebview2/i,'bg','WebView2 (Teams, Widgets…)','lo','Some sozinho quando os apps que usam ele fecham (Widgets, Teams).'],
 [/^(msmpeng|nissrv|securityhealth)/i,'bg','Antivírus (Defender)','no','Não desligue. Deixe a verificação completa agendada pra madrugada.'],
 [/^(searchindexer|searchhost|searchprotocolhost)/i,'bg','Indexação de pesquisa','lo','Otimização → Disco → "Sem indexação no HDD" reduz esse uso.'],
 [/^onedrive/i,'bg','OneDrive','ok','Pode tirar da inicialização se não usa a nuvem da Microsoft.'],
 [/^(nvcontainer|nvidia (overlay|app|share)|nvdisplay)/i,'bg','Serviços NVIDIA','lo','O overlay da NVIDIA pode ser desligado no NVIDIA App. O "NVDisplay" é o driver: não mexa.'],
 [/^(radeonsoftware|amdrsserv|atieclxx)/i,'bg','AMD Software','lo','Desligue o overlay e gravação instantânea no AMD Software se não usar.'],
 [/^(armoury|asus|ac2|lightingservice|aura)/i,'bg','ASUS Armoury Crate','ok','Pesado. Se não usa RGB, desinstale pelo desinstalador da ASUS.'],
 [/^(widgets|widgetservice)/i,'bg','Widgets do Windows','ok','Otimização → Sistema → "Desligar Widgets".'],
 [/^(foguete|foguetehw|presentmon)/i,'bg','Foguete','no','É este app.'],
 [/^(dwm|csrss|lsass|services|svchost|system|registry|smss|wininit|winlogon|explorer|memory compression|fontdrvhost|audiodg|ctfmon|sihost|runtimebroker|taskhostw|spoolsv|wudfhost|dllhost|conhost)/i,'win','Processo do Windows','no','Faz parte do Windows. Não feche.'],
];
const TAGN={ok:'Pode desligar',lo:'Dá pra reduzir',no:'Essencial'};
let PROCS=[], pSort=LS.get('psort','mb'), pSel=null, closedGrp=new Set(), procTimer=null;
const icoColor=s=>`hsl(${[...s].reduce((a,c)=>a+c.charCodeAt(0),0)%360} 55% 60%)`;
const kbOf=n=>KB.find(k=>k[0].test(n))||[0,'bg',n.replace(/\.exe$/i,''),'','Sem dica ainda. Se não reconhecer, pesquise o nome antes de fechar.'];
$('ptabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;[...$('ptabs').children].forEach(x=>x.classList.toggle('on',x===b));$('pv-procs').hidden=b.dataset.t!=='procs';$('pv-startup').hidden=b.dataset.t!=='startup';$('pv-apps').hidden=b.dataset.t!=='apps';if(b.dataset.t==='startup')loadStartup();if(b.dataset.t==='apps')loadApps()};
async function loadProcs(){
  if(!PROCS.length)$('tmBody').innerHTML='<div class="sk" style="height:300px;margin:10px"></div>';
  try{PROCS=REAL?await inv('processes'):[['chrome.exe',2310,4.2,18],['Cyberpunk2077.exe',6120,38.5,1],['Discord.exe',640,0.6,6],['steamwebhelper.exe',512,0.4,9],['MsMpEng.exe',290,0.8,1],['dwm.exe',210,1.6,1],['explorer.exe',180,0.2,1],['svchost.exe',890,0.9,74],['msedgewebview2.exe',420,0.1,7],['OneDrive.exe',110,0,1],['SearchIndexer.exe',95,0.3,1],['nvcontainer.exe',140,0.1,3],['Foguete.exe',85,0.4,1],['Spotify.exe',330,0.5,5]].map(([name,mb,cpu,n])=>({name,mb:mb+Math.round(Math.random()*20),cpu:+(cpu+Math.random()*.4).toFixed(1),n}))}catch(e){return toast('Erro: '+e)}
  renderProcs(); clearInterval(procTimer); procTimer=setInterval(()=>{if(page==='proc'&&!paused&&!$('pv-procs').hidden)loadProcs()},4000);
}
function renderProcs(){
  const ram=L.ram_used/(L.ram_total||1)*100, sortBy=(a,b)=>pSort==='name'?a.name.localeCompare(b.name):b[pSort]-a[pSort];
  $('tmHead').innerHTML=`<span data-s="name" class="${pSort==='name'?'on':''}">Nome</span><span>Status</span><span data-s="cpu" class="${pSort==='cpu'?'on':''}"><b class="sum">${Math.round(L.cpu)}%</b>CPU</span><span data-s="mb" class="${pSort==='mb'?'on':''}"><b class="sum">${Math.round(ram)}%</b>Memória</span>`;
  const G=[['app','Aplicativos'],['bg','Processos em segundo plano'],['win','Processos do Windows']];
  const maxMb=Math.max(...PROCS.map(p=>p.mb),1);
  $('tmBody').innerHTML=G.map(([g,n])=>{const ps=PROCS.filter(p=>kbOf(p.name)[1]===g).sort(sortBy);if(!ps.length)return'';
    return `<div class="tm-grp${closedGrp.has(g)?' closed':''}" data-g="${g}">${svg('<path d="M6 9l6 6 6-6"/>',14)}${n} (${ps.length})</div>`+(closedGrp.has(g)?'':ps.map(p=>{const k=kbOf(p.name);
      return `<div class="tm-row${pSel===p.name?' sel':''}" data-p="${esc(p.name)}"><div><span class="ic" style="background:${icoColor(p.name)}">${esc(k[2][0].toUpperCase())}</span><span class="nm">${esc(k[2]===p.name.replace(/\.exe$/i,'')?k[2]:k[2])}</span>${p.n>1?`<span class="cnt">(${p.n})</span>`:''}</div><div>${k[3]?`<span class="tag ${k[3]}">${TAGN[k[3]]}</span>`:''}</div><div class="heat" style="--a:${clamp(p.cpu/40,0,.55)}">${p.cpu.toFixed(1)}%</div><div class="heat" style="--a:${clamp(p.mb/maxMb*.5,0,.5)}">${p.mb>=1024?(p.mb/1024).toFixed(1)+' GB':p.mb+' MB'}</div></div>`}).join(''))}).join('');
  if(pSel)showProc(pSel);
}
$('tmHead').onclick=e=>{const s=e.target.closest('[data-s]');if(!s)return;pSort=s.dataset.s;LS.set('psort',pSort);renderProcs()};
$('tmBody').onclick=e=>{const g=e.target.closest('.tm-grp');if(g){closedGrp.has(g.dataset.g)?closedGrp.delete(g.dataset.g):closedGrp.add(g.dataset.g);return renderProcs()}
  const r=e.target.closest('.tm-row');if(r){pSel=r.dataset.p;renderProcs()}};
function showProc(name){const p=PROCS.find(x=>x.name===name);if(!p)return;const k=kbOf(name);
  $('tmDetail').innerHTML=`<span class="ic" style="width:34px;height:34px;border-radius:8px;display:grid;place-items:center;font-weight:700;color:#0d1f14;background:${icoColor(name)}">${esc(k[2][0].toUpperCase())}</span><div class="d"><b>${esc(k[2])}</b> <span class="mut">${esc(name)}${p.n>1?` · ${p.n} processos`:''}</span><p>${esc(k[4])}</p></div>${k[3]!=='no'?`<button class="btn" id="killP">Finalizar tarefa</button>`:'<span class="tag no">Não feche</span>'}`;
  const kb=$('killP');if(kb)kb.onclick=async()=>{if(!(await ask(`Finalizar ${esc(k[2])}?`,'O programa fecha agora. O que não foi salvo nele se perde.','Finalizar','red')))return;try{if(REAL)await inv('kill_process',{name});log('Finalizado: '+k[2]);pSel=null;$('tmDetail').innerHTML='<span class="mut">Finalizado.</span>';loadProcs()}catch(e){toast('Erro: '+e)}}}
const IMPACT=n=>/steam|epic|discord|teams|onedrive|armoury|asus|spotify|riot|battle|origin|ea ?app|ubisoft|adobe|creative cloud|dropbox|google drive|icloud/i.test(n)?['Alto','no']:/nvidia|realtek|amd|radeon|intel|logitech|razer|corsair|security|defender/i.test(n)?['Baixo','ok']:['Médio','lo'];
let SU=[];
async function loadStartup(){
  $('suBody').innerHTML='<div class="sk" style="height:160px;margin:10px"></div>';
  try{SU=REAL?await inv('startup_list'):[{name:'Steam',cmd:'"C:\\Program Files (x86)\\Steam\\steam.exe" -silent',root:'HKCU:',sub:'Run',on:true},{name:'Discord',cmd:'Update.exe --processStart Discord.exe',root:'HKCU:',sub:'Run',on:true},{name:'EpicGamesLauncher',cmd:'EpicGamesLauncher.exe -silent',root:'HKCU:',sub:'Run',on:true},{name:'OneDrive',cmd:'OneDrive.exe /background',root:'HKCU:',sub:'Run',on:false},{name:'RtkAudUService',cmd:'RtkAudUService64.exe -background',root:'HKLM:',sub:'Run',on:true},{name:'SecurityHealth',cmd:'SecurityHealthSystray.exe',root:'HKLM:',sub:'Run',on:true}]}catch{SU=[]}
  $('suBody').innerHTML=SU.length?SU.map((s,i)=>{const[im,ic]=IMPACT(s.name+' '+s.cmd);return `<div class="tm-row su"><div><span class="ic" style="background:${icoColor(s.name)}">${esc(s.name[0].toUpperCase())}</span><span class="nm">${esc(s.name)}</span></div><div class="cmd" title="${esc(s.cmd)}">${esc(s.cmd)}</div><div><span class="tag ${ic}">${im}</span></div><div>${s.on?'Habilitado':'<span class="mut">Desabilitado</span>'}</div><div><button class="btn sm" data-su="${i}">${s.on?'Desabilitar':'Habilitar'}</button></div></div>`}).join(''):'<p class="mut" style="padding:14px">Nada abrindo com o Windows.</p>';
}
$('suBody').onclick=async e=>{const b=e.target.closest('[data-su]');if(!b)return;const s=SU[b.dataset.su],on=!s.on;
  try{if(REAL)await inv('set_startup',{name:s.name,root:s.root,sub:s.sub,on});s.on=on;log(`${on?'Habilitado':'Desabilitado'} na inicialização: ${s.name}`);loadStartup()}catch(err){toast('Erro: '+err)}};

/* ============ temperatura e alerta sonoro ============ */
let AL=LS.get('alerts2',{cpu:85,gpu:80,ssd:65,sound:true,tone:'soft',vol:70,rep:60,top:true}), lastAlert=0;
const saveAL=()=>LS.set('alerts2',AL);
function initAlerts(){$('alCpu').value=AL.cpu;$('alGpu').value=AL.gpu;$('alSsd').value=AL.ssd;$('alTone').value=AL.tone;$('alVol').value=AL.vol;$('alRep').value=AL.rep;$('alSound').classList.toggle('on',AL.sound);$('alTop').classList.toggle('on',AL.top)}
['alCpu','alGpu','alSsd'].forEach(id=>$(id).onchange=e=>{AL[{alCpu:'cpu',alGpu:'gpu',alSsd:'ssd'}[id]]=+e.target.value;saveAL()});
$('alTone').onchange=e=>{AL.tone=e.target.value;saveAL();beep()};$('alVol').onchange=e=>{AL.vol=+e.target.value;saveAL()};$('alRep').onchange=e=>{AL.rep=+e.target.value;saveAL()};
$('alSound').onclick=()=>{AL.sound=!AL.sound;saveAL();initAlerts()};$('alTop').onclick=()=>{AL.top=!AL.top;saveAL();initAlerts()};
$('alTest').onclick=()=>showAlert('Teste de alerta','Assim que o Foguete vai te avisar.');
let ac=null;
function beep(){try{ac=ac||new AudioContext();const v=AL.vol/100*.35,t=ac.currentTime,o=ac.createOscillator(),g=ac.createGain();o.connect(g);g.connect(ac.destination);g.gain.value=0;
  o.type='sine';g.gain.setValueAtTime(0,t);
  const notes=AL.tone==='chime'?[[784,0],[988,.3],[1175,.6]]:AL.tone==='double'?[[660,0],[880,.35],[660,.9],[880,1.25]]:[[660,0],[880,.35]];
  notes.forEach(([f,s])=>{o.frequency.setValueAtTime(f,t+s);g.gain.setValueAtTime(0,t+s);g.gain.linearRampToValueAtTime(v,t+s+.05);g.gain.linearRampToValueAtTime(v*.6,t+s+.3)});
  const end=notes[notes.length-1][1]+.6;g.gain.linearRampToValueAtTime(0,t+end)
  o.start(t);o.stop(t+1.6)}catch{}}
function showAlert(title,text){
  if(AL.sound)beep();
  // app em foco: aviso dentro da janela; fora de foco (jogando): janelinha por cima de tudo
  if(REAL&&AL.top&&(paused||document.hidden)){inv('alert_popup',{title,text}).catch(()=>{});return}
  const p=$('alertpop');p.innerHTML=`<div class="ic">${svg(ICO.temp,20).replace('currentColor','#fff')}</div><div class="grow"><b>${esc(title)}</b><p>${esc(text)}</p></div><button class="btn sm" id="alX">OK</button>`;
  p.classList.remove('on');void p.offsetWidth;p.classList.add('on');$('alX').onclick=()=>p.classList.remove('on');
}
function checkAlerts(){
  if(!$('boot').hidden)return;
  const dmax=Math.max(0,...(L.disks||[]).map(d=>d.v));
  const hot=L.cpu_t>=AL.cpu?['CPU',L.cpu_t,AL.cpu]:L.gpu_t>=AL.gpu?['Placa de vídeo',L.gpu_t,AL.gpu]:dmax>=AL.ssd?['Disco',dmax,AL.ssd]:null;
  if(hot&&Date.now()-lastAlert>AL.rep*1000){lastAlert=Date.now();showAlert(`${hot[0]} em ${Math.round(hot[1])} °C`,`Passou do seu limite de ${hot[2]} °C. Veja as dicas na aba Temperatura.`)}
}
function drawTChart(){
  const c=$('tchart');if(!c.offsetWidth)return;const d=devicePixelRatio,w=c.offsetWidth,h=c.offsetHeight;c.width=w*d;c.height=h*d;const x=c.getContext('2d');x.scale(d,d);
  const lo=20,hi=100,py=v=>h-18-(v-lo)/(hi-lo)*(h-26);x.font='10px Segoe UI';x.fillStyle='#636a74';x.strokeStyle='#26282d';
  for(let v=30;v<=90;v+=20){x.beginPath();x.moveTo(30,py(v));x.lineTo(w,py(v));x.stroke();x.fillText(v+'°',4,py(v)+3)}
  x.fillText('-10 min',30,h-3);x.fillText('agora',w-30,h-3);
  [['ct','#3ddc84'],['gt','#4fb3ff'],['dt','#f2b33d']].forEach(([k,col])=>{const a=H[k];if(!a.length)return;x.beginPath();let s=false;a.forEach((v,i)=>{if(v==null)return;const px=30+(i+600-a.length)/599*(w-30);s?x.lineTo(px,py(v)):x.moveTo(px,py(v));s=true});x.strokeStyle=col;x.lineWidth=1.6;x.stroke()});
  [['cpu',AL.cpu,'#3ddc84'],['gpu',AL.gpu,'#4fb3ff']].forEach(([,v,col])=>{x.setLineDash([4,4]);x.strokeStyle=col+'66';x.beginPath();x.moveTo(30,py(v));x.lineTo(w,py(v));x.stroke();x.setLineDash([])});
}
const TIPS=[
 [ICO.fans,'Fluxo de ar','Fans da frente puxando ar pra dentro, de trás e de cima jogando pra fora. Costuma baixar de 3 a 8 °C em tudo.'],
 ['<path d="M12 2v20M4 6l16 12M20 6L4 18"/>','Undervolt na placa de vídeo','Na aba Otimização → Placa de vídeo. É o ajuste que mais esfria sem perder FPS.'],
 ['<path d="M4 12h16M12 4v16"/>','Limite de FPS','Trave o FPS um pouco abaixo do monitor (141 num de 144 Hz). Menos calor e frame time mais liso.'],
 ['<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>','Pasta térmica','Se a CPU passa de 85 °C em jogo, a pasta pode estar seca (troque a cada 3–4 anos) ou o cooler é fraco.'],
 ['<path d="M3 6h18M3 12h18M3 18h18"/>','Poeira','Filtro e dissipador sujos custam até 10 °C. Limpe a cada 3 meses com ar comprimido, segurando as fans paradas.'],
 [ICO.temp,'Calor do ambiente','Cada 1 °C a mais no quarto vira ~1 °C a mais nas peças. No verão, use a curva Gelado nas fans.'],
 ['<rect x="4" y="4" width="16" height="16" rx="2"/>','Gabinete','Não encoste o gabinete na parede nem deixe dentro de móvel fechado. Precisa de 10 cm livres atrás.'],
 ['<path d="M12 3l9 16H3z"/>','Notebook','Use em superfície dura e com suporte levantando a parte de trás. Almofada e cama bloqueiam a entrada de ar.'],
];
$('tips').innerHTML=TIPS.map(([i,t,p])=>`<div class="tip"><div class="ic">${svg(i,18)}</div><div><b>${t}</b><p>${p}</p></div></div>`).join('');

/* ============ overlay ============ */
const OVL={fps:'FPS',low:'1% low',cpu:'Uso CPU',gpu:'Uso GPU',ct:'Temp CPU',gt:'Temp GPU',ram:'RAM',vram:'VRAM',clk:'Clock GPU',ping:'Ping',fan:'Fans'};
let ovlCfg=LS.get('ovl',{fps:1,low:1,cpu:1,gpu:1,ct:1,gt:1,ram:1,vram:1,clk:0,ping:1,fan:0}), ovlOn=false, moving=false;
$('ovlCfg').innerHTML=Object.entries(OVL).map(([k,n])=>`<div class="set"><span>${n}</span><button class="sw${ovlCfg[k]?' on':''}" data-o="${k}"></button></div>`).join('');
$('ovlCfg').onclick=e=>{const b=e.target.closest('[data-o]');if(!b)return;ovlCfg[b.dataset.o]=ovlCfg[b.dataset.o]?0:1;b.classList.toggle('on');LS.set('ovl',ovlCfg)};
async function toggleOverlay(force){const on=force===true?true:!ovlOn;ovlOn=REAL?await inv('set_overlay',{on}):on;$('btnOvl').style.color=ovlOn?'var(--g)':'';toast(ovlOn?'Overlay ligado (Ctrl+Shift+F)':'Overlay desligado')}
$('btnOvl').onclick=()=>toggleOverlay();
$('ovlMove').onclick=async()=>{if(!REAL)return toast('No app: destrava pra arrastar');if(!ovlOn)await toggleOverlay(true);moving=!moving;await inv('overlay_edit',{on:moving});LS.set('ovlEdit',moving);$('ovlMove').textContent=moving?'Travar':'Mover'};

/* ============ configurações ============ */
let CFG=LS.get('cfg',{pause:true,tray:true});
const saveCFG=()=>LS.set('cfg',CFG);
$('cfPause').classList.toggle('on',CFG.pause);$('cfTray').classList.toggle('on',CFG.tray);
$('cfPause').onclick=()=>{CFG.pause=!CFG.pause;saveCFG();$('cfPause').classList.toggle('on',CFG.pause);if(!CFG.pause)setPaused(false)};
$('cfTray').onclick=()=>{CFG.tray=!CFG.tray;saveCFG();$('cfTray').classList.toggle('on',CFG.tray);if(REAL)inv('set_tray_close',{on:CFG.tray}).catch(()=>{})};
$('cfAuto').onclick=async()=>{const on=!$('cfAuto').classList.contains('on');try{if(REAL)await inv('set_autostart',{on});$('cfAuto').classList.toggle('on',on);toast(on?'Inicia com o Windows':'Não inicia mais com o Windows')}catch(e){toast('Erro: '+e)}};
$('cfSens').onclick=async()=>{const on=!$('cfSens').classList.contains('on');if(REAL)await inv('set_sensors',{off:!on});$('cfSens').classList.toggle('on',on);toast('Vale quando reabrir o Foguete')};
function renderLog(){const l=LS.get('log',[]);$('log').innerHTML=l.length?l.map(x=>`<div><span>${new Date(x.t).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</span>${esc(x.msg)}</div>`).join(''):'<p class="mut">Nada alterado ainda.</p>';
  const b=LS.get('baseline',null);$('bkInfo').textContent=b?`Guardado em ${new Date(b).toLocaleString('pt-BR')}. Desfaz tudo que o Foguete mudou.`:'Ainda não foi feito'}
$('bkRestore').onclick=async()=>{const ids=[...applied];if(!ids.length)return toast('Nada pra desfazer: está tudo como era');
  if(!(await ask('Voltar tudo como era?',`${ids.length} ajustes do Foguete serão desfeitos, cada um voltando ao valor que estava antes. Se quiser, depois dá pra usar também o ponto de restauração do primeiro uso.`,'Voltar tudo','red')))return;
  await runDeck('Voltando tudo como era',ids.map(id=>({o:byId(id),on:false})).filter(x=>x.o));GM.on=false;GM.owned=[];saveGM();renderGM();renderOpts()};
$('pfExport').onclick=()=>{const data=JSON.stringify({foguete:1,applied:[...applied],gm:GM.level,curves,alerts:AL,ovl:ovlCfg},null,1);
  modal(`<h2>Exportar configuração</h2><p>Mande esse texto (ou o arquivo) pro seu amigo. Quando ele importar, o Foguete só <b>seleciona</b> os itens que funcionam no PC dele, e ele confere antes de aplicar.</p><pre id="pfTx">${esc(data)}</pre>`,[['Fechar',null],['Copiar',true,'pri']]).then(c=>{if(c)navigator.clipboard?.writeText(data).then(()=>toast('Copiado'),()=>toast('Selecione e copie o texto'))});
  if(REAL)inv('export_profile',{data}).catch(()=>{})};
$('pfImport').onclick=()=>$('fileIn').click();
$('fileIn').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const p=JSON.parse(await f.text());if(!p.foguete)throw'arquivo inválido';
  const ok=p.applied.filter(id=>byId(id)&&!why(byId(id))),skip=p.applied.length-ok.length;ok.forEach(id=>{if(!applied.has(id))want.set(id,true)});
  if(p.alerts){AL={...AL,...p.alerts};saveAL();initAlerts()}go('otim');renderOpts();toast(`${ok.length} selecionados pra aplicar${skip?` · ${skip} não servem neste PC`:''}`)}catch(err){toast('Não deu pra importar: '+err)}e.target.value=''};
$('rescan').onclick=()=>boot(true);
$('rescan2').onclick=()=>{$('drawer').classList.remove('on');boot(true)};

/* ============ atualização ============ */
const cmpV=(a,b)=>{a=String(a).split('.').map(Number);b=String(b).split('.').map(Number);for(let i=0;i<3;i++)if((a[i]||0)!==(b[i]||0))return(a[i]||0)-(b[i]||0);return 0};
let VER='0.3.5';
async function checkUpdate(manual){
  $('vChk').textContent=new Date().toLocaleString('pt-BR');
  let r;try{r=REAL?await inv('check_update'):{current:VER,latest:[]}}catch{if(manual)toast('Sem conexão com o servidor de atualização');return}
  const n=Array.isArray(r.latest)?r.latest[0]:r.latest;
  if(n&&cmpV(n.version,r.current)>0){$('updBadge').hidden=false;
    $('updBox').innerHTML=`<div class="infobox" style="margin:10px 0"><b>Versão ${esc(n.version)}</b>${n.size_mb?` · ${esc(n.size_mb)} MB`:''}<p style="white-space:pre-wrap;margin-top:4px">${esc(n.notes||'')}</p><button class="btn pri sm" id="doUpd" style="margin-top:8px">Baixar e instalar</button></div>`;
    $('doUpd').onclick=async()=>{$('doUpd').textContent='Baixando…';$('doUpd').disabled=true;try{await inv('install_update',{url:n.url})}catch(e){toast('Erro: '+e);$('doUpd').textContent='Tentar de novo';$('doUpd').disabled=false}};
    if(!manual)toast(`Atualização ${n.version} disponível`)}
  else{$('updBox').innerHTML='<p class="mut" style="margin:10px 0">Você está na versão mais nova.</p>';if(manual)toast('Tudo atualizado')}
}
$('btnUpd').onclick=()=>checkUpdate(true);$('updBadge').onclick=()=>go('config');

/* ============ primeira leitura (boot) ============ */
async function boot(again){
  $('boot').hidden=false;$('bootEnd').innerHTML='';$('bootBar').style.width='0%';
  const steps=[
    ['Processador e placa-mãe',async()=>{try{INFO=REAL?await inv('get_info',{fresh:true}):DEMO_INFO}catch(e){INFO={};throw e}const er=Object.entries(INFO.errors||{});if(er.length)log('Leitura parcial: '+er.map(([k,v])=>k+': '+v).join(' | '));if(INFO.wmiOk===false)log('WMI do Windows não responde — use Otimização → Ferramentas → Reparar WMI');if(!INFO.cpu)throw 'não lido';return `${short(INFO.cpu)} · ${INFO.mb||'placa-mãe —'}`}],
    ['Placa de vídeo e driver',async()=>{if(!INFO.gpu)throw 'não lido';return `${short(INFO.gpu)} · ${INFO.drv||'—'}`}],
    ['Memória',async()=>{if(!INFO.ramGb)throw 'não lido';return `${INFO.ramGb} GB${INFO.ramSpd?` · ${INFO.ramSpd} MT/s`:''}`}],
    ['Discos',async()=>{if(!(INFO.disks||[]).length)throw 'não lido';return INFO.disks.map(d=>`${d.type} ${d.gb} GB`).join(' + ')}],
    ['Windows e rede',async()=>{if(!INFO.os)throw 'não lido';return `${INFO.os} · ${INFO.netType==='wifi'?'Wi-Fi':INFO.netType==='ethernet'?'Cabo':'sem rede'}`}],
    ['Sensores e fans',async()=>{const v=$('bs5').querySelector('.val');for(let i=0;i<40&&!L.sensors;i++){await poll(true);v.textContent=L.bridge&&L.bridge!=='ok'?L.bridge:`aguardando sensores… ${Math.round(i/2)} s`;await sleep(500)}if(!L.sensors)throw (L.bridge||'sensores não responderam');return `${(L.fans||[]).length} fans · ${(L.controls||[]).length} controláveis`}],
    ['Guardando como seu Windows está hoje',async()=>{if(REAL)await inv('baseline');LS.set('baseline',Date.now());return 'ponto de restauração + valores atuais'}],
    ['Checando o que funciona neste PC',async()=>{CAPS=computeCaps(INFO);const na=TW.items.filter(o=>why(o)).length;return `${TW.items.length-na} de ${TW.items.length} disponíveis`}],
  ];
  let fails=0;
  $('bootSteps').innerHTML=steps.map(([n],i)=>`<div class="bs" id="bs${i}"><span class="ic"></span>${n}<span class="val"></span></div>`).join('');
  for(let i=0;i<steps.length;i++){
    const e=$('bs'+i);e.className='bs run';e.querySelector('.ic').innerHTML='<span class="ring"></span>';
    try{const[v]=await Promise.all([steps[i][1](),sleep(450+Math.random()*350)]);e.querySelector('.val').textContent=v;e.querySelector('.ic').innerHTML=svg('<path d="M5 12l5 5L20 7"/>',14).replace('currentColor','#3ddc84')}
    catch(err){fails++;const m=String(err);e.querySelector('.val').textContent=m;e.querySelector('.val').title=m;e.querySelector('.ic').innerHTML='<span style="color:var(--y);font-weight:700">!</span>'}
    e.className='bs ok';$('bootBar').style.width=((i+1)/steps.length*100)+'%';
  }
  if(INFO&&INFO.wmiOk===false)$('bootEnd').innerHTML='';
  $('bootEnd').innerHTML=(INFO&&INFO.wmiOk===false?`<p class="note" style="margin:0 0 12px;text-align:left">O <b>WMI</b> do seu Windows não está respondendo, então algumas informações vieram por outro caminho. Pra consertar: Otimização → Ferramentas → <b>Reparar WMI</b>.</p>`:'')+(fails?`<p style="color:var(--y);margin:0 0 12px">${fails} ${fails>1?'leituras falharam':'leitura falhou'}. Passe o mouse no aviso pra ver o motivo.</p><div class="boot-act"><button class="btn" id="bootLog">Copiar detalhes</button><button class="btn" id="bootRetry">Tentar de novo</button><button class="btn pri" id="bootGo">Continuar assim</button></div>`:`<button class="btn pri" id="bootGo">Começar</button>`);
  if(fails){$('bootLog').onclick=()=>{const t=[...document.querySelectorAll('.bs')].map(b=>b.textContent.trim()).join('\n')+'\nPonte: '+(L.bridge||'—')+'\nCampos: '+JSON.stringify(INFO?.errors||{});navigator.clipboard?.writeText(t).then(()=>toast('Copiado. Cole no chat pra eu ver.'),()=>toast('Não deu pra copiar'))}}
  const retry=await new Promise(r=>{$('bootGo').onclick=()=>r(false);if(fails)$('bootRetry').onclick=()=>r(true)});
  if(retry)return boot(again);
  LS.set('booted',1);$('boot').hidden=true;renderAll();if(again)toast('Leitura atualizada');
}


/* ============ v0.3: limitador de FPS ============ */
let FPS=LS.get('fps',{on:false,v:141});
function renderFps(){
  const nv=CAPS.has('nvidia');
  $('fpsPanel').innerHTML=`<h3>Limitador de FPS <span class="grow"></span>${nv?`<button class="sw${FPS.on?' on':''}" id="fpsSw"></button>`:''}</h3>
   ${nv?`<p class="mut">Trava o FPS pelo driver da NVIDIA em todos os jogos. Deixa o frame time mais liso e a placa mais fria. Ideal: um pouco abaixo do seu monitor.</p>
   <div class="fpsbig"><input type="number" id="fpsV" min="20" max="500" value="${FPS.v}"><input type="range" id="fpsR" min="30" max="360" value="${clamp(FPS.v,30,360)}"></div>
   <div class="presets">${[[57,'60 Hz'],[72,'75 Hz'],[117,'120 Hz'],[141,'144 Hz'],[162,'165 Hz'],[237,'240 Hz']].map(([v,n])=>`<button class="btn sm" data-fv="${v}">${n} → ${v}</button>`).join('')}</div>
   <p class="note">Usa o limitador oficial do driver (Frame Rate Limiter V3), o mesmo do Painel NVIDIA. O Foguete guarda um backup do seu perfil antes da primeira mudança.</p>`
   :`<p class="mut">Disponível só pra placas NVIDIA neste app.</p><p class="note">${CAPS.has('amd')?'Na AMD: AMD Software → Jogos → Gráficos → <b>Radeon Chill</b> (mínimo e máximo iguais) ou <b>Frame Rate Target Control</b>.':'Use o limitador dentro do jogo (geralmente em Vídeo → Limite de FPS).'}</p>`}`;
  if(!nv)return;
  const set=v=>{FPS.v=clamp(+v||141,20,500);$('fpsV').value=FPS.v;$('fpsR').value=clamp(FPS.v,30,360);LS.set('fps',FPS)};
  $('fpsV').onchange=e=>{set(e.target.value);if(FPS.on)applyFps()};$('fpsR').oninput=e=>set(e.target.value);$('fpsR').onchange=()=>{if(FPS.on)applyFps()};
  $('fpsPanel').querySelectorAll('[data-fv]').forEach(b=>b.onclick=()=>{set(b.dataset.fv);if(FPS.on)applyFps()});
  $('fpsSw').onclick=async()=>{FPS.on=!FPS.on;LS.set('fps',FPS);await applyFps();renderFps()};
}
async function applyFps(){try{if(REAL)await inv('fps_limit',{fps:FPS.on?FPS.v:0});log(FPS.on?`Limite de FPS: ${FPS.v}`:'Limite de FPS desligado');toast(FPS.on?`FPS travado em ${FPS.v}`:'Limite de FPS desligado')}catch(e){FPS.on=false;LS.set('fps',FPS);toast('Erro: '+e);renderFps()}}

/* ============ v0.3: ajustes por jogo ============ */
let PG=LS.get('pergame',[]);
const PGK=[['prio','Prioridade alta','O Windows dá prioridade de CPU e disco pro jogo assim que ele abre (via Image File Execution Options). Vale toda vez, sem o Foguete aberto.'],['fso','Sem otimização de tela cheia','Desliga as "otimizações de tela cheia" do Windows só neste jogo. Em alguns jogos diminui o input lag; em outros não muda. Compare no Jogos.'],['gpu','GPU dedicada','Força o jogo a usar a placa de vídeo mais forte (útil em notebook com 2 GPUs).']];
function renderPerGame(){
  $('perGame').innerHTML=`<h3>Ajustes por jogo <span class="grow"></span><button class="btn sm" id="pgAdd">+ Adicionar jogo aberto</button></h3>
   ${PG.length?PG.map((g,i)=>`<div class="pg"><div class="nm"><b>${esc(g.name)}</b><small title="${esc(g.path)}">${esc(g.path)}</small></div>${PGK.map(([k,n,tip])=>`<label title="${esc(tip)}"><button class="sw${g[k]?' on':''}" data-pg="${i}" data-k="${k}"></button>${n}</label>`).join('')}<button class="rm" data-pgdel="${i}" title="Remover e desfazer">×</button></div>`).join('')
   :`<p class="mut">Abra o jogo, volte aqui e clique em <b>Adicionar jogo aberto</b>. Cada jogo pode ter prioridade alta, sem otimização de tela cheia e GPU dedicada.</p>`}`;
  $('pgAdd').onclick=addGame;
  $('perGame').querySelectorAll('[data-pg]').forEach(b=>b.onclick=async()=>{const g=PG[b.dataset.pg],k=b.dataset.k,on=!g[k];try{if(REAL)await inv('game_tweak',{path:g.path,kind:k,on});g[k]=on;LS.set('pergame',PG);log(`${g.name}: ${PGK.find(x=>x[0]===k)[1]} ${on?'ligado':'desligado'}`);renderPerGame()}catch(e){toast('Erro: '+e)}});
  $('perGame').querySelectorAll('[data-pgdel]').forEach(b=>b.onclick=async()=>{const g=PG[b.dataset.pgdel];for(const[k]of PGK)if(g[k]&&REAL)await inv('game_tweak',{path:g.path,kind:k,on:false}).catch(()=>{});PG.splice(b.dataset.pgdel,1);LS.set('pergame',PG);renderPerGame();toast('Removido e desfeito')});
}
async function addGame(){
  let apps;try{apps=REAL?await inv('running_apps'):[{name:'Cyberpunk2077',path:'D:\\Steam\\steamapps\\common\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe',title:'Cyberpunk 2077',mb:6100},{name:'chrome',path:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',title:'Google Chrome',mb:2300},{name:'Discord',path:'C:\\Users\\Felipe\\AppData\\Local\\Discord\\app-1.0\\Discord.exe',title:'Discord',mb:640}]}catch(e){return toast('Erro: '+e)}
  apps=apps.filter(a=>!PG.some(g=>g.path===a.path));
  modal(`<h2>Qual é o jogo?</h2><p>Programas com janela aberta agora, do que usa mais memória pro que usa menos.</p><div class="chg">${apps.map((a,i)=>`<div style="cursor:pointer" data-pick="${i}"><b>${esc(a.title||a.name)}</b><span class="mut" style="margin-left:auto">${a.mb} MB</span></div>`).join('')||'<p class="mut">Nenhum programa com janela aberta.</p>'}</div>`,[['Cancelar',null]]);
  $('mbox').querySelectorAll('[data-pick]').forEach(d=>d.onclick=()=>{const a=apps[d.dataset.pick];PG.push({name:a.title||a.name,path:a.path,prio:false,fso:false,gpu:false});LS.set('pergame',PG);$('modal').classList.remove('on');renderPerGame();toast('Adicionado. Ligue os ajustes que quiser.')});
}

/* ============ v0.3: agendador (Ferramentas) e teste de ping (Rede) ============ */
const SCH=[['clean','Limpeza profunda','Temp, cache, lixeira, restos de update'],['trim','TRIM no SSD','Mantém o SSD rápido'],['defrag','Desfragmentar HDD','Só discos mecânicos'],['shader','Limpar shader cache','Útil depois de update de driver']];
let SCHED=LS.get('sched',{}), schedLoaded=false;
async function loadSched(){if(schedLoaded||!REAL)return;schedLoaded=true;try{const l=await inv('schedule_list');SCHED={};l.forEach(x=>SCHED[x.id]={freq:x.freq,hour:x.hour,last:x.last});LS.set('sched',SCHED);renderExtra()}catch{}}
const PING_DEF=[['1.1.1.1','Cloudflare (referência)'],['ec2.sa-east-1.amazonaws.com','AWS São Paulo · Fortnite, Apex, PUBG, Rainbow Six'],['dynamodb.sa-east-1.amazonaws.com','AWS São Paulo (2ª rota)'],['br.api.riotgames.com','Riot Brasil · Valorant, LoL'],['8.8.8.8','Google DNS (referência)']];
let PINGS=LS.get('pingHosts',PING_DEF.map(x=>x[0])), PINGR=null, pinging=false;
function renderExtra(){
  const box=$('otabExtra');
  if(query||!['ferramentas','rede'].includes(curTab)){box.innerHTML='';return}
  if(curTab==='ferramentas'){ loadSched();
    box.innerHTML=`<div class="panel extra"><h3>Agendador de manutenção</h3><p class="mut" style="margin-bottom:6px">Roda sozinho no horário escolhido, mesmo com o Foguete fechado (pelo Agendador de Tarefas do Windows).</p>
    ${SCH.map(([id,n,d])=>{const o=byId(id),na=o&&why(o),s=SCHED[id]||{freq:'off',hour:3};return `<div class="sched"${na?' style="opacity:.45"':''}><div><b>${n}</b><small>${na?esc(na):d}${s.last&&!/^1\/1\/1999|0001/.test(s.last)?` · última vez: ${esc(s.last)}`:''}</small></div>
      <select data-sf="${id}" ${na?'disabled':''}><option value="off"${s.freq==='off'?' selected':''}>Desligado</option><option value="daily"${s.freq==='daily'?' selected':''}>Todo dia</option><option value="weekly"${s.freq==='weekly'?' selected':''}>Todo domingo</option></select>
      <select data-sh="${id}" ${na||s.freq==='off'?'disabled':''}>${Array.from({length:24},(_,h)=>`<option value="${h}"${h===s.hour?' selected':''}>${String(h).padStart(2,'0')}:00</option>`).join('')}</select></div>`}).join('')}</div>`;
    const save=async id=>{const f=box.querySelector(`[data-sf="${id}"]`).value,h=+box.querySelector(`[data-sh="${id}"]`).value;try{if(REAL)await inv('schedule_set',{id,freq:f,hour:h});SCHED[id]={freq:f,hour:h};LS.set('sched',SCHED);log(f==='off'?`Agendamento removido: ${id}`:`Agendado ${byId(id)?.t||id}: ${f==='daily'?'todo dia':'todo domingo'} às ${h}h`);toast(f==='off'?'Agendamento removido':'Agendado');renderExtra()}catch(e){toast('Erro: '+e)}};
    box.querySelectorAll('[data-sf]').forEach(s=>s.onchange=()=>save(s.dataset.sf));box.querySelectorAll('[data-sh]').forEach(s=>s.onchange=()=>save(s.dataset.sh));
  } else {
    const name=h=>(PING_DEF.find(x=>x[0]===h)||[0,'Servidor personalizado'])[1];
    box.innerHTML=`<div class="panel extra"><h3>Teste de ping <span class="grow"></span><button class="btn pri sm" id="pingGo" ${pinging?'disabled':''}>${pinging?'Testando…':'Testar agora'}</button></h3>
     <p class="mut" style="margin-bottom:4px">Mede o tempo até data centers usados por jogos no Brasil (10 tentativas cada). Jitter é a variação: quanto menor, mais estável.</p>
     ${PINGS.map(h=>{const r=PINGR?.find(x=>x.host===h);const c=!r?'':r.loss>=30||r.avg>120?'h':r.avg>60||r.jitter>10?'w':'';
       return `<div class="pingrow"><div><b>${esc(name(h))}</b><small>${esc(h)}${r?.ip?` · ${esc(r.ip)}`:''}</small></div><div class="bar ${c}"><i style="width:${r?.avg?clamp(r.avg/150*100,3,100):0}%"></i></div><div><b>${r?.avg!=null?r.avg+' ms':r?.err?'—':r?'falhou':''}</b></div><div class="mut">${r?.jitter!=null?'±'+r.jitter+' ms':''}</div><div class="${r?.loss?'':'mut'}" style="color:${r?.loss?'var(--r)':''}">${r?r.loss+'% perda':''}</div></div>`}).join('')}
     <div class="row2" style="margin-top:10px"><input id="pingAdd" placeholder="Adicionar IP ou endereço do servidor (ex: 177.54.144.1:27015)" style="flex:1"><button class="btn sm" id="pingAddB">Adicionar</button><button class="btn sm" id="pingReset">Padrão</button></div></div>`;
    $('pingGo').onclick=async()=>{pinging=true;renderExtra();try{PINGR=REAL?await inv('ping_test',{hosts:PINGS}):await new Promise(r=>setTimeout(()=>r(PINGS.map(h=>({host:h,ip:'—',avg:Math.round(8+Math.random()*40),jitter:+(Math.random()*4).toFixed(1),loss:Math.random()<.15?10:0}))),1500))}catch(e){toast('Erro: '+e)}pinging=false;renderExtra()};
    $('pingAddB').onclick=()=>{const v=$('pingAdd').value.trim();if(!/^[a-z0-9.\-:]+$/i.test(v))return toast('Endereço inválido');if(!PINGS.includes(v))PINGS.push(v);LS.set('pingHosts',PINGS);renderExtra()};
    $('pingReset').onclick=()=>{PINGS=PING_DEF.map(x=>x[0]);LS.set('pingHosts',PINGS);PINGR=null;renderExtra()};
  }
}

/* ============ v0.3: programas instalados ============ */
let APPS=[], apSort='mb', apQ='';
async function loadApps(){
  if(!APPS.length)$('apBody').innerHTML='<div class="sk" style="height:240px;margin:10px"></div>';
  try{APPS=REAL?await inv('installed_programs'):[['Steam','Valve Corporation',1210,'12/03/2025'],['Discord','Discord Inc.',410,'01/06/2026'],['Epic Games Launcher','Epic Games, Inc.',840,'22/09/2025'],['WinRAR 7.01','win.rar GmbH',9,'05/01/2025'],['Google Chrome','Google LLC',610,'18/12/2026'],['Armoury Crate','ASUSTeK',1830,'02/02/2025'],['NVIDIA App','NVIDIA Corporation',520,'10/11/2026'],['Spotify','Spotify AB',380,'14/08/2026']].map(([name,pub,mb,date])=>({name,pub,mb,date,key:'demo'}))}catch(e){return toast('Erro: '+e)}
  renderApps();
}
$('apSearch').oninput=e=>{apQ=e.target.value.toLowerCase();renderApps()};
document.querySelector('.tm-head.ap').onclick=e=>{const s=e.target.closest('[data-s]');if(s){apSort=s.dataset.s;renderApps()}};
const dkey=d=>d?d.split('/').reverse().join(''):'';
function renderApps(){
  const l=APPS.filter(a=>(a.name+' '+a.pub).toLowerCase().includes(apQ)).sort((a,b)=>apSort==='name'?a.name.localeCompare(b.name):apSort==='date'?dkey(b.date).localeCompare(dkey(a.date)):b.mb-a.mb);
  $('apSum').textContent=`${APPS.length} programas · ${(APPS.reduce((s,a)=>s+(a.mb||0),0)/1024).toFixed(1)} GB`;
  $('apBody').innerHTML=l.map(a=>`<div class="tm-row ap"><div><span class="ic" style="background:${icoColor(a.name)}">${esc(a.name[0]?.toUpperCase())}</span><span class="nm">${esc(a.name)}</span></div><div class="pub">${esc(a.pub)}</div><div>${a.mb?(a.mb>=1024?(a.mb/1024).toFixed(1)+' GB':a.mb+' MB'):'—'}</div><div class="mut">${esc(a.date||'—')}</div><div><button class="btn sm" data-un="${esc(a.key)}" data-nm="${esc(a.name)}">Desinstalar</button></div></div>`).join('')||'<p class="mut" style="padding:14px">Nada encontrado.</p>';
}
$('apBody').onclick=async e=>{const b=e.target.closest('[data-un]');if(!b)return;if(!(await ask(`Desinstalar ${esc(b.dataset.nm)}?`,'Vai abrir o desinstalador do próprio programa. Siga os passos dele.','Abrir desinstalador','red')))return;
  try{if(REAL)await inv('uninstall_program',{key:b.dataset.un});else toast('No app abre o desinstalador');log('Desinstalador aberto: '+b.dataset.nm)}catch(err){toast('Erro: '+err)}};

/* ============ janela e pausa ============ */
document.querySelectorAll('[data-win]').forEach(b=>b.onclick=()=>{try{const w=T.window.getCurrentWindow(),a=b.dataset.win;a==='min'?w.minimize():a==='max'?w.toggleMaximize():w.close()}catch{toast('Botões da janela funcionam no app')}});
document.querySelector('.titlebar').addEventListener('mousedown',e=>{if(REAL&&e.buttons===1&&!e.target.closest('button')){e.detail===2?T.window.getCurrentWindow().toggleMaximize():T.window.getCurrentWindow().startDragging()}});
function setPaused(p){if(p&&!CFG.pause)p=false;if(paused===p)return;paused=p;document.body.classList.toggle('paused',p);$('sideState').textContent=p?'pausado':'ao vivo';if(REAL)inv('set_active',{main:!p}).catch(()=>{});if(!p)poll(true)}
document.addEventListener('visibilitychange',()=>setPaused(document.hidden));
addEventListener('blur',()=>setPaused(true));addEventListener('focus',()=>setPaused(false));
addEventListener('resize',()=>{drawCurve();drawTChart()});

/* ============ início ============ */
function renderAll(){CAPS=computeCaps(INFO||{});renderSide();renderOpts();renderGM();renderFps();renderPerGame();initAlerts();renderLog();go(page)}
(async()=>{
  if(REAL){try{VER=await inv('version')}catch{}inv('overlay_state').then(v=>{ovlOn=v;$('btnOvl').style.color=v?'var(--g)':''}).catch(()=>{});inv('autostart_on').then(v=>$('cfAuto').classList.toggle('on',v)).catch(()=>{})}
  $('ver').textContent='v'+VER;$('vInst').textContent=VER;
  $('sideStats').innerHTML='<div class="sk" style="height:300px"></div>';
  await Promise.all([loadCatalog(),loadCurves(),loadGames()]);
  if(!REAL)for(let i=0;i<300;i++){const l=demoLive();H.ct.push(l.cpu_t);H.gt.push(l.gpu_t);H.dt.push(36);H.cpu.push(l.cpu);H.gpu.push(l.gpu)}
  if(!LS.get('booted',0))await boot();
  else{try{INFO=REAL?await inv('get_info'):DEMO_INFO}catch{INFO={}}renderAll()}
  poll(true);setInterval(poll,1000);
  setTimeout(()=>checkUpdate(false),3000);
})();
}

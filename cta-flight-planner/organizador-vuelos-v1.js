/* CTA pruebas: simulador local, no modifica turnos, no publica asignaciones. */
(function(root){
'use strict';
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
const mins=s=>{const m=String(s??'').match(/^(\d{1,2}):(\d{2})$/);return m&&+m[1]<24&&+m[2]<60?+m[1]*60+ +m[2]:null;};
const fmt=m=>{if(!Number.isFinite(m))return '—';const day=Math.floor(m/1440),n=((m%1440)+1440)%1440;return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')+(day>0?' (+1 día)':day<0?' (ayer)':'');};
const dur=n=>Math.floor(n/60)+' h '+String(n%60).padStart(2,'0')+' min';
const escape=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const round15=n=>Math.max(0,Math.ceil(n/15)*15);
function roles(category,allowChief=true){
 const s=norm(category);if(!/^RAMPA\s*·/.test(s)||/JEFE[S]?\s+DE\s+SERVICIO/.test(s))return [];
 const sup=/SUPERVIS/.test(s)&&/FIJIS|FTP/.test(s);
 const chief=/AGENTES?\s+JEFE/.test(s),op=!chief&&(sup||/OPERARI|AGSAS|FD\b|EVENTUAL/.test(s));
 return [...(sup?['supervisor']:[]),...(op?['operario']:[]),...(op||(chief&&allowChief)?['conductor']:[])];
}
function segments(t,day=0){
 if(!t)return [];
 let out=[],prior=null;
 for(const [a,b] of [[t.e1,t.s1],[t.e2,t.s2]]){
  let s=mins(a),e=mins(b);if(s===null||e===null||s===e)continue;
  if(prior!==null&&s<prior)s+=1440;
  if(e<=s)e+=1440;
  if(e<=s||e-s>1440)continue;
  out.push({start:s+day*1440,end:e+day*1440,canExtend:false});
  prior=s;
 }
 if(out.length&&!t.hlParcialRecortada)out[out.length-1].canExtend=true;
 return out;
}
const slotNames=['supervisor','operario','operario','conductor'];
const overlaps=(a,b,c,d)=>a<d&&c<b;
function assign(flights,employees,settings={}){
 const rounds=24, maxExtra=Number.isFinite(settings.maxExtra)?settings.maxExtra:540;
 const candidates=(f,role)=>employees.flatMap(w=>{
  if(!w.roles.includes(role))return [];
  if(role==='conductor'&&settings.drivers&& !settings.drivers.has(w.id))return [];
  const starts=w.segments.filter(s=>s.start<=f.start&&s.end>f.start);
  const c=starts.flatMap(s=>{
   // End strictly after departure; only extend the final ordinary shift, never a split break.
   const extra=round15(f.end+1-s.end),finish=extra?s.end+extra:f.end;
   if(extra&&(!s.canExtend||extra>maxExtra||w.segments.some(z=>z!==s&&overlaps(s.end,finish,z.start,z.end))))return [];
   if(extra&&s.nextStart!=null&&s.nextStart-finish<600)return [];
   if(extra&&s.workMinutes!=null&&s.workMinutes+extra>540)return [];
   return [{w,s,extra,finish}];
  }).sort((a,b)=>a.extra-b.extra||b.s.end-a.s.end);
  return c.length?[c[0]]:[];
 });
 const data=flights.map(f=>({...f,cands:slotNames.map(r=>candidates(f,r))}));
 let best=null, bestScore=null;
 for(let trial=0;trial<rounds;trial++){
  const busy=new Map(),assigns=new Map(),loads=new Map();
  const order=data.slice().sort((a,b)=>{
   // Try chronological, constrained, and reverse ordering. Stable, deterministic.
   const ca=Math.min(...a.cands.map(c=>c.length)),cb=Math.min(...b.cands.map(c=>c.length));
   if(trial%4===1)return ca-cb||a.start-b.start;
   if(trial%4===2)return b.start-a.start;
   if(trial%4===3)return a.end-b.end||ca-cb;
   return a.start-b.start||ca-cb;
  });
  const free=(c,f)=>!(busy.get(c.w.id)||[]).some(z=>overlaps(f.start,c.finish,z.start,z.end));
  for(const f of order){
   const slots=[null,null,null,null],used=new Set();
   const slotOrder=[0,1,2,3].sort((a,b)=>f.cands[a].filter(c=>free(c,f)).length-f.cands[b].filter(c=>free(c,f)).length||a-b);
   for(const i of slotOrder){
    const cands=f.cands[i].filter(c=>!used.has(c.w.id)&&free(c,f));
    const hash=id=>{let h=trial+1;for(const c of String(id))h=(Math.imul(h,31)+c.charCodeAt(0))|0;return ((h>>>0)%997)/997;};
    const cost=c=>c.extra*100+(slotNames[i]!=='supervisor'&&c.w.roles.includes('supervisor')?40:0)+(loads.get(c.w.id)||0)*(trial%3+1)+hash(c.w.id)*2;
    cands.sort((a,b)=>cost(a)-cost(b)||String(a.w.id).localeCompare(String(b.w.id)));
    const picked=cands[0];if(!picked)continue;
    slots[i]={role:slotNames[i],id:picked.w.id,name:picked.w.name,category:picked.w.category,shiftStart:picked.s.start,shiftEnd:picked.s.end,extra:picked.extra,finish:picked.finish};
    used.add(picked.w.id);
    if(!busy.has(picked.w.id))busy.set(picked.w.id,[]);
    busy.get(picked.w.id).push({start:f.start,end:picked.finish});
    loads.set(picked.w.id,(loads.get(picked.w.id)||0)+1);
   }
   assigns.set(f.id,slots);
  }
  const plan=flights.map(f=>({...f,slots:assigns.get(f.id)}));
  const filled=plan.reduce((n,f)=>n+f.slots.filter(Boolean).length,0),full=plan.filter(f=>f.slots.every(Boolean)).length;
  const supervisors=plan.filter(f=>f.slots[0]).length;
  const extras=extraByWorker(plan),total=extras.reduce((n,a)=>n+a.extra,0);
  const score=[filled,full,supervisors,-total,-extras.length];
  const better=!bestScore||score.some((v,i)=>v!==bestScore[i]&&score.slice(0,i).every((x,j)=>x===bestScore[j])&&v>bestScore[i]);
  if(better){bestScore=score;best={plan,filled,full,supervisors,extras,total};}
 }
 return best||{plan:[],filled:0,full:0,supervisors:0,extras:[],total:0};
}
function extraByWorker(plan){
 const m=new Map();
 for(const f of plan)for(const p of f.slots||[])if(p?.extra){
  const k=p.id+'|'+p.shiftEnd,old=m.get(k);
  if(!old)m.set(k,{id:p.id,name:p.name,start:p.shiftEnd,end:p.shiftEnd+p.extra,extra:p.extra,flights:[f.label]});
  else{old.end=Math.max(old.end,p.shiftEnd+p.extra);old.extra=Math.max(old.extra,p.extra);old.flights.push(f.label);}
 }
 return [...m.values()].sort((a,b)=>a.start-b.start);
}
function movements(raw,dir){
 const seen=new Set(),out=[];
 for(const v of raw||[]){
  if(!v||/CANCEL|ANUL/.test(norm(v.estadoClass+' '+v.estado)))continue;
  const code=norm(v.numero||v.vuelo||v.flightNumber).replace(/\s/g,''),route=String(dir==='arr'?v.origen:v.destino||'').trim();
  const tm=mins(v.horaReal);const p=mins(v.horaProg);
  let time=tm===null?p:tm;if(time===null||!code)continue;
  const day=v.esManana?1:0;time+=day*1440;
  const id=[dir,code,day,p??time,norm(route)].join('|');
  if(seen.has(id))continue;seen.add(id);
  out.push({id,code,route,time,day,real:tm!==null,reg:norm(v.matricula||v.registration||v.aircraftRegistration||''),status:String(v.estado||'')});
 }
 return out.sort((a,b)=>a.time-b.time);
}
function related(a,d){
 if(d.time<=a.time||d.time-a.time>180)return 0;
 if(a.reg&&d.reg&&a.reg===d.reg)return 2;
 const am=a.code.match(/^([A-Z0-9]{2})(\d+)$/),dm=d.code.match(/^([A-Z0-9]{2})(\d+)$/);
 return am&&dm&&am[1]===dm[1]&&Math.abs(+am[2]- +dm[2])===1&&norm(a.route)===norm(d.route)?1:0;
}
function buildFlights(arr,dep,offset,links={},windows={}){
 const shift=offset*1440,used=new Set(),list=[],reserved=new Set(Object.values(links).filter(Boolean));
 const available=arr.filter(a=>a.day===offset||a.day===offset-1&&a.time+180>shift);
 for(const a of available){
  let d=null,linkMode='none';
  if(Object.prototype.hasOwnProperty.call(links,a.id)){
   d=dep.find(x=>x.id===links[a.id]&&x.time>a.time&&!used.has(x.id))||null;
   if(d)linkMode='manual';
  }else{
   const matches=dep.filter(x=>!used.has(x.id)&&!reserved.has(x.id)&&related(a,x)>0);
   const max=Math.max(0,...matches.map(x=>related(a,x))),top=matches.filter(x=>related(a,x)===max);
   if(top.length===1&&available.filter(other=>related(other,top[0])>=max).length===1){d=top[0];linkMode=max===2?'registration':'suggested';}
  }
  if(a.day!==offset&&!d)continue;
  if(d)used.add(d.id);
  const id=a.id,win=windows[id],start=win?.start??(a.time-shift),end=win?.end??(d?d.time-shift:a.time-shift+45);
  if(end<=0)continue;
  list.push({id,label:a.code+(d?' → '+d.code:''),route:a.route+(d&&norm(a.route)!==norm(d.route)?' → '+d.route:''),start,end,arrival:a,departure:d,linkMode,provisional:!win&&(linkMode==='none'||linkMode==='suggested'),estimateStart:false,estimateEnd:!d&&!win});
 }
 for(const d of dep.filter(d=>d.day===offset&&!used.has(d.id))){
  const win=windows[d.id];list.push({id:d.id,label:d.code,route:d.route,start:win?.start??(d.time-shift-45),end:win?.end??(d.time-shift),departure:d,linkMode:'departure',provisional:!win,estimateStart:!win,estimateEnd:false});
 }
 return list.filter(f=>f.end>f.start).sort((a,b)=>a.start-b.start||a.end-b.end);
}
const api={roles,segments,assign,buildFlights,movements,round15,extraByWorker,fmt};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.CTAFlightPlanner=api;
if(typeof document==='undefined')return;
let dialog,offset=0,arr=[],dep=[],workers=[],links={},windows={},stale=false,loadError='',driverMode=false,driverIds=new Set(),showAll=true,allowChief=true,loading=false;
function localDay(off){const d=new Date();d.setDate(d.getDate()+off);return d;}
function roster(target){
 const result=new Map();
 for(const rel of [-1,0,1]){
  const d=new Date(target.getFullYear(),target.getMonth(),target.getDate()+rel);
  const map=typeof _ctaPdfMapParaDia==='function'?_ctaPdfMapParaDia(d):null;
  if(!map)continue;
  const key=_GRUPO_MONTHS[d.getMonth()],iso=_fechaISOPlantilla(d);
  for(const [id,emp] of Object.entries(map)){
   if(!/^RAMPA\s*·/.test(norm(emp.categoria))||_estaExcluidoPlantilla(emp.nombre||emp.nomina,iso))continue;
   const eligible=roles(emp.categoria,allowChief);if(!eligible.length)continue;
   let t=emp.meses?.[key]?.[d.getDate()];t=_turnoGrupoConCambioCompartido(emp,d,t);t=_aplicarHLPersonalLocalAEmpleado(emp,d,t);
   if(!_turnoGrupoOperativo(t))continue;
   const segs=segments(t,rel);const total=segs.reduce((n,s)=>n+s.end-s.start,0);
   if(!result.has(id))result.set(id,{id,name:emp.nombreOficial||emp.nombre,category:emp.categoria,roles:eligible,segments:[]});
   const w=result.get(id);for(const s of segs)w.segments.push({...s,workMinutes:total});
  }
 }
 for(const w of result.values()){
  w.segments.sort((a,b)=>a.start-b.start);
  for(const s of w.segments){const next=w.segments.find(z=>z.start>=s.end&&z!==s);if(next)s.nextStart=next.start;}
 }
 return [...result.values()].filter(w=>w.segments.some(s=>s.end>0&&s.start<1440));
}
function html(tag,attrs={},children=[]){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')e.className=v;else if(k==='text')e.textContent=v;else e.setAttribute(k,v);}for(const c of children)e.append(c);return e;}
function render(){
 const content=dialog.querySelector('.cf-content');
 const driverOpen=Boolean(content.querySelector('#cf-driver-detail')?.open),scroll=content.scrollTop;
 const date=localDay(offset).toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 dialog.querySelector('.cf-date').textContent=date;
 if(loading){content.innerHTML='<div class="cf-note">Cargando vuelos de Rampa y turnos publicados…</div>';return;}
 if(offset!==0&&offset!==1){content.innerHTML='<div class="cf-note">La fuente de vuelos solo tiene hoy y mañana. Selecciona uno de esos días.</div>';return;}
 workers=roster(localDay(offset));
 if(!workers.length){content.innerHTML='<div class="cf-note">No hay horarios operativos de Rampa disponibles. Vincula/carga los PDF en Compañeros por día y vuelve a calcular.</div>';return;}
 const flights=buildFlights(arr,dep,offset,links,windows);
 if(!flights.length){content.innerHTML='<div class="cf-note">No hay vuelos disponibles para esta fecha. '+escape(loadError||'La fuente aún no los ha publicado.')+'</div>';return;}
 const plan=assign(flights,workers,{drivers:driverMode?driverIds:null,maxExtra:540});
 const provisional=flights.filter(f=>f.provisional).length,slots=flights.length*4,percent=slots?Math.round(plan.filled/slots*100):0;
 content.innerHTML='<div class="cf-note">'+(loadError?'⚠ '+escape(loadError)+'<br>':'')+(stale?'⚠ La fuente de vuelos indica datos en caché/no actualizados. ': '')+'Solo vuelos que devuelve Rampa: no garantiza todo el día. Horas previstas/reales según la fuente. Las parejas sugeridas y las ventanas estimadas requieren revisión; no se guarda ningún cambio.</div>'+
 '<div class="cf-kpis"><div><small>Equipos propuestos</small><b>'+plan.full+'/'+flights.length+'</b></div><div><small>Puestos propuestos</small><b class="'+(percent===100?'cf-ok':'cf-bad')+'">'+percent+'%</b></div><div><small>Personas perentoria</small><b>'+new Set(plan.extras.map(x=>x.id)).size+'</b></div><div><small>Tiempo total</small><b>'+dur(plan.total)+'</b></div></div>'+
 '<div class="cf-note">'+workers.length+' personas de Rampa disponibles en el cuadrante · '+provisional+' operaciones con intervalos provisionales. Perentoria: desde fin de turno, en bloques de 15 min; no adelanta la entrada ni rompe una pausa. Máximo 9 h de trabajo efectivo y mínimo 10 h hasta la siguiente entrada conocida. Si no hay turno siguiente publicado, ese descanso debe comprobarse. Confirmar habilitación de conductor, descansos y disponibilidad real.</div>'+
 '<div class="cf-options"><label><input type="checkbox" id="cf-only-deficit" '+(!showAll?'checked':'')+'> Solo incidencias / perentorias</label><label><input type="checkbox" id="cf-chief" '+(allowChief?'checked':'')+'> Agente jefe: solo conductor</label></div>'+
 '<details class="cf-detail" id="cf-driver-detail" '+(driverOpen?'open':'')+'><summary>Conductores · '+(driverMode?'selección manual':'candidatos por categoría, sin habilitación verificada')+'</summary><label><input type="checkbox" id="cf-driver-mode" '+(driverMode?'checked':'')+'> Usar únicamente conductores que confirme</label><div class="cf-driver-list">'+workers.filter(w=>w.roles.includes('conductor')).map(w=>'<label><input type="checkbox" data-driver="'+escape(w.id)+'" '+(driverIds.has(w.id)?'checked':'')+'> '+escape(w.name)+'</label>').join('')+'</div></details>'+
 '<details class="cf-detail" '+(plan.total?'open':'')+'><summary>Perentorias · '+dur(plan.total)+'</summary>'+(!plan.extras.length?'<p>No se proponen perentorias.</p>':plan.extras.map(p=>'<div class="cf-extra"><b>'+escape(p.name)+'</b><span>'+fmt(p.start)+'–'+fmt(p.end)+' · +'+dur(p.extra)+'</span><small>'+escape(p.flights.join(', '))+'</small></div>').join(''))+'</details>'+
 '<div class="cf-cards">'+plan.plan.filter(f=>showAll||f.provisional||f.slots.some(p=>!p||p.extra)).map(f=>{
  const missing=f.slots.filter(p=>!p).length,extra=f.slots.reduce((n,p)=>n+(p?.extra||0),0);
  let label=f.linkMode==='suggested'?'Pareja sugerida (número/ruta, no matrícula)':f.linkMode==='manual'?'Pareja confirmada manualmente':f.linkMode==='registration'?'Matrícula coincidente':f.estimateEnd?'Salida sin identificar · 45 min estimados':f.estimateStart?'Salida sin llegada vinculada · inicio −45 min':'Intervalo manual';
  const link=f.arrival?'<label class="cf-field">Salida vinculada<select data-link="'+escape(f.id)+'"><option value="">Sin identificar</option>'+dep.filter(d=>d.time>f.arrival.time&&d.time-f.arrival.time<=1440).map(d=>'<option value="'+escape(d.id)+'" '+(f.departure?.id===d.id?'selected':'')+'>'+escape(d.code+' · '+d.route+' · '+fmt(d.time-offset*1440))+'</option>').join('')+'</select></label>': '';
  return '<article class="cf-flight"><header><div><b>'+escape(f.label)+'</b><small>'+escape(f.route)+'</small></div><strong class="'+(missing?'cf-bad':f.provisional?'cf-warn':'cf-ok')+'">'+(missing?'Faltan '+missing:f.provisional?'Propuesta':'4/4')+'</strong></header><div class="cf-window">'+fmt(f.start)+' → '+fmt(f.end)+' <span>'+escape(label)+'</span></div><div class="cf-slots">'+f.slots.map((p,i)=>'<div><small>'+['Supervisor','Operario 1','Operario 2','Conductor'][i]+'</small>'+(p?'<b>'+escape(p.name)+'</b><span>'+fmt(p.shiftStart)+'–'+fmt(p.shiftEnd)+(p.extra?' <em>+'+p.extra+' min</em>':'')+'</span>':'<b class="cf-bad">Sin cubrir</b>')+'</div>').join('')+'</div>'+(extra?'<p class="cf-warn">Perentoria: '+f.slots.filter(p=>p?.extra).length+' personas · '+dur(extra)+'</p>':'')+'<details><summary>Comprobar / ajustar operación</summary>'+link+(f.linkMode==='suggested'?'<button data-confirm-link="'+escape(f.id)+'">Confirmar esta pareja</button>':'')+'<div class="cf-edit"><label>Inicio<input type="time" data-start="'+escape(f.id)+'" value="'+fmt(f.start).slice(0,5)+'"></label><label>Salida<input type="time" data-end="'+escape(f.id)+'" value="'+fmt(f.end).slice(0,5)+'"></label><button data-window="'+escape(f.id)+'">Aplicar horas</button></div><small>Confirma las horas reales de la operación. Si la salida es menor que el inicio, se entiende al día siguiente.</small></details></article>';
 }).join('')+'</div>';
 content.scrollTop=scroll;
 content.querySelector('#cf-only-deficit').onchange=e=>{showAll=!e.target.checked;render();};
 content.querySelector('#cf-chief').onchange=e=>{allowChief=e.target.checked;render();};
 content.querySelector('#cf-driver-mode').onchange=e=>{driverMode=e.target.checked;render();};
 content.querySelectorAll('[data-driver]').forEach(e=>e.onchange=()=>{if(e.checked)driverIds.add(e.dataset.driver);else driverIds.delete(e.dataset.driver);render();});
 content.querySelectorAll('[data-confirm-link]').forEach(e=>e.onclick=()=>{const f=flights.find(x=>x.id===e.dataset.confirmLink);if(f?.departure){links[f.id]=f.departure.id;render();}});
 content.querySelectorAll('[data-link]').forEach(e=>e.onchange=()=>{if(e.value&&Object.entries(links).some(([k,v])=>k!==e.dataset.link&&v===e.value)){alert('Esa salida ya está vinculada manualmente a otra llegada.');render();return;}links[e.dataset.link]=e.value;delete windows[e.dataset.link];render();});
 content.querySelectorAll('[data-window]').forEach(e=>e.onclick=()=>{let card=e.closest('article'),f=flights.find(x=>x.id===e.dataset.window),s=mins(card.querySelector('[data-start]').value),end=mins(card.querySelector('[data-end]').value);if(s===null||end===null){alert('Introduce ambas horas.');return;}if(f.start<0&&s>720)s-=1440;if(end<=s)end+=1440;if(f.end>=1440&&end<1440)end+=1440;if(end-s>480||end<=s){alert('Revisa el intervalo: máximo ocho horas por operación.');return;}windows[f.id]={start:s,end};render();});
}
async function refresh(){
 if(loading)return;loading=true;render();loadError='';stale=false;
 try{
  // Use only the existing Rampa feed. No additional private data is transmitted.
  const read=async(tipo)=>{const r=await fetch(RAILWAY+'/vuelos?tipo='+tipo,{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();if(j.ok===false||!Array.isArray(j.vuelos))throw Error('Fuente no disponible');return j;};
  const a=await read('llegadas'),d=await read('salidas');stale=!!(a.stale||d.stale);
  const srcA=extractLiveVuelos(a,'llegadas'),srcD=extractLiveVuelos(d,'salidas');
  _liveAsegurarDiaCache();
  arr=movements(_liveFusionarLista(liveTimelineData?.lle||[],srcA,'llegadas'),'arr');
  dep=movements(_liveFusionarLista(liveTimelineData?.sal||[],srcD,'salidas'),'dep');
 }catch(e){loadError='No se han podido actualizar ambos listados. Los datos anteriores, si existen, pueden estar desactualizados.';stale=true;}
 try{if(typeof _ctaPdfSyncForOffset==='function')await _ctaPdfSyncForOffset(offset,false);}catch(e){}
 loading=false;render();
}
function create(){
 dialog=html('dialog',{id:'cta-flight-planner','aria-labelledby':'cf-title'});
 dialog.innerHTML='<header class="cf-head"><div><small>CTA PRUEBAS · RAMPA</small><h2 id="cf-title">Organizar vuelos</h2></div><button class="cf-close" aria-label="Cerrar">✕</button></header><div class="cf-toolbar"><button data-day="0">Hoy</button><button data-day="1">Mañana</button><span class="cf-date"></span><button class="cf-refresh">↻ Calcular</button></div><div class="cf-content"></div>';
 document.body.append(dialog);dialog.querySelector('.cf-close').onclick=()=>dialog.close();
 dialog.querySelector('.cf-refresh').onclick=refresh;
 dialog.querySelectorAll('[data-day]').forEach(b=>b.onclick=async()=>{if(loading)return;offset=+b.dataset.day;links={};windows={};await refresh();});
}
root.ctaOpenFlightPlanner=function(){
 if(typeof _ctaCompSector==='undefined'||_ctaCompSector!=='RAMPA')return;
 if(!dialog)create();offset=Number(root._grupoOffsetDias||0);links={};windows={};showAll=true;dialog.showModal();if(offset===0||offset===1)refresh();else render();
};
})(typeof window!=='undefined'?window:globalThis);

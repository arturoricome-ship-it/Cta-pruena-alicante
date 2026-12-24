'use strict';
(()=>{
 const el=id=>document.getElementById(id);
 const carriers={VLG:['Vueling','VY','#ffda4e'],EIN:['Aer Lingus','EI','#52dbb0'],ANE:['Air Nostrum','YW','#e8b1aa'],IBE:['Iberia','IB','#ef9489'],BAW:['British Airways','BA','#9abfff']};
 const views=['radar','airport','airlines','live','3d'];
 const frames={live:'https://map.flights/embed/map?c=38.2822,-0.5582&z=7&f=airline&header=off&airports=major&clickthrough=off&lang=es','3d':'https://map.flights/embed/airport3d?airport=LEAL&header=off&clickthrough=off&lang=es'};
 const fmt=new Intl.NumberFormat('es-ES'),clockFmt=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',second:'2-digit'}),dateFmt=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',weekday:'short',day:'numeric',month:'short'});
 let tab='radar',profile='VLG';
 function switchTab(t){if(!views.includes(t))return;tab=t;for(const name of views){el('view-'+name).classList.toggle('hidden',name!==t);if(frames[name]){const f=el('embed-'+name);if(name===t){if(!f.hasAttribute('src'))f.src=frames[name]}else f.removeAttribute('src')}}document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===t)));if(t==='radar')requestAnimationFrame(()=>map?.invalidateSize());update()}
 function stat(v,label,cls=''){return '<div><b class="'+cls+'">'+(v===null?'—':fmt.format(v))+'</b><small>'+label+'</small></div>'}
 function dashboard(op=null){
  const now=Date.now(),valid=data.boardAt&&now-data.boardAt<8*60000,live=data.adsbAt&&now-data.adsbAt<8*60000;
  const rows=valid?data.board.filter(r=>(!op||r.op===op)&&!r.cancelled&&!r.done&&Number.isFinite(r.target)&&r.target>=now&&r.target<=now+86400000):[];
  const detected=live?data.planes.filter(p=>(!op||p.op===op)&&Number.isFinite(p.positionAt)&&now-p.positionAt<10*60000):[];
  const routes=new Map();for(const r of rows){let v=routes.get(r.other)||{n:0,city:city(r.other,r.city)};v.n++;routes.set(r.other,v)}
  const list=[...routes.entries()].sort((a,b)=>b[1].n-a[1].n).slice(0,8),max=list[0]?.[1].n||1;
  return '<section class="statpanel"><span class="overline">AENA · '+(op?'ESTA COMPAÑÍA':'CINCO COMPAÑÍAS SEGUIDAS')+' · PRÓXIMAS 24 H</span><h2>Tráfico previsto en Alicante</h2><div class="statgrid">'+stat(valid?rows.filter(r=>r.direction==='in').length:null,'Llegadas pendientes','mint')+stat(valid?rows.filter(r=>r.direction==='out').length:null,'Salidas pendientes','blue')+stat(valid?routes.size:null,'Aeropuertos conectados')+stat(live?detected.length:null,'Detectados por ADS-B')+'</div><p class="hint">'+(valid?'Horarios actualizados '+time(data.boardAt)+'.':'Horarios no disponibles o desactualizados.')+' '+(live?'Posiciones '+time(data.adsbAt)+'.':'Posiciones no disponibles o desactualizadas.')+' Cobertura parcial; no son totales mundiales ni de todo ALC.</p></section><section class="statpanel"><span class="overline">PRÓXIMAS 24 H · AENA</span><h2>Rutas con más movimientos</h2>'+(list.length?list.map(([iata,r])=>'<div class="routebar"><span>'+esc(r.city)+' <small>'+esc(iata)+'</small></span><i><span style="width:'+Math.round(100*r.n/max)+'%"></span></i><b>'+r.n+'</b></div>').join(''):'<p class="muted">'+(valid?'Sin rutas pendientes en los datos recibidos.':'Sin información reciente.')+'</p>')+'</section>';
 }
 function update(){
  const now=Date.now();el('local-clock').textContent=clockFmt.format(now);el('local-date').textContent=dateFmt.format(now);
  if(tab==='airport'){const w=data.weather,ok=w&&Number.isFinite(w.observedAt)&&now-w.observedAt<2*3600000;el('weather-temp').textContent=ok?Math.round(w.temp)+' °C':'—';el('weather-cat').textContent=ok?(w.category||'—'):'—';el('weather-time').textContent=ok?'Observado '+time(w.observedAt)+' · hora local':'Sin observación reciente';el('weather-wind').textContent=ok&&w.windSpeed!=null?'Viento '+w.windSpeed+' kt'+(w.windDirection!=null?' · '+w.windDirection+'°':''):'—';el('airport-stats').innerHTML=dashboard()}
  if(tab==='airlines'){const [name,iata,color]=carriers[profile];el('airline-hero').innerHTML='<div class="carrier-code" style="--carrier:'+color+'">'+iata+'</div><div><span class="overline">PERFIL · AEROPUERTO ALICANTE</span><h2>'+name+'</h2><p>IATA '+iata+' · OACI '+profile+(profile==='ANE'?' · incluye vuelos IB operados por Air Nostrum':'')+'</p></div>';el('airline-stats').innerHTML=dashboard(profile)}
 }
 document.addEventListener('click',e=>{const t=e.target.closest('[data-tab]');if(t)switchTab(t.dataset.tab);const p=e.target.closest('[data-profile]');if(p&&carriers[p.dataset.profile]){profile=p.dataset.profile;document.querySelectorAll('[data-profile]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.profile===profile)));update()}});
 setInterval(()=>{if(!document.hidden){el('local-clock').textContent=clockFmt.format(Date.now());el('local-date').textContent=dateFmt.format(Date.now())}},1000);setInterval(()=>{if(!document.hidden&&tab!=='radar')update()},15000);update();
})();

'use strict';
const API='https://aena-vuelos-server-production.up.railway.app/radar-cta-test';
let state={airline:'all',direction:'all',selected:null},data={board:[],planes:[],boardAt:0,adsbAt:0},loaded=false,busy=false,error='',timer=null,lastRequest=0,firstMapFit=false;
const names={VLG:'Vueling',EIN:'Aer Lingus',ANE:'Air Nostrum',IBE:'Iberia',BAW:'British Airways'};
const states={SCH:'Programado',DEL:'Retrasado',RET:'Retrasado',NEW:'Programado',HOR:'En hora',FLY:'En vuelo',AIR:'En vuelo',DEP:'En vuelo',IBK:'En vuelo',OFB:'En vuelo',TKO:'En vuelo',LND:'Aterrizado',ARR:'Aterrizado',REC:'Aterrizado',EQP:'Entrega equipajes',FNL:'Finalizado',FIN:'Finalizado',CAN:'Cancelado',CNX:'Cancelado',DIV:'Desviado',TXI:'Rodando',BOR:'Estado AENA BOR',OPN:'Abierto',EMB:'Embarcando',GCL:'Puerta cerrada',CLO:'Cerrado',INI:'Programado'};
const $=id=>document.getElementById(id);
const cityNames={ALC:'Alicante',BCN:'Barcelona',MAD:'Madrid',BRU:'Bruselas',ORY:'París',CDG:'París',AMS:'Ámsterdam',BIO:'Bilbao',PMI:'Palma',IBZ:'Ibiza',TFN:'Tenerife',TFS:'Tenerife',LPA:'Gran Canaria',ORN:'Orán',ALG:'Argel',DUB:'Dublín',LHR:'Londres',LGW:'Londres',STN:'Londres',MAN:'Mánchester',EDI:'Edimburgo',LIS:'Lisboa',OPO:'Oporto',FCO:'Roma',MXP:'Milán',AGP:'Málaga',SVQ:'Sevilla',VLC:'Valencia',MAH:'Menorca',ZRH:'Zúrich',GVA:'Ginebra',BER:'Berlín',HAM:'Hamburgo',MUC:'Múnich',FRA:'Fráncfort',CPH:'Copenhague',OSL:'Oslo',ARN:'Estocolmo',HEL:'Helsinki',VIE:'Viena',PRG:'Praga',BUD:'Budapest',NCE:'Niza',LYS:'Lyon',NTE:'Nantes',MRS:'Marsella',BOD:'Burdeos',SCQ:'Santiago de Compostela',OVD:'Asturias',SDR:'Santander',VGO:'Vigo',GRX:'Granada',XRY:'Jerez',EAS:'San Sebastián',RBA:'Rabat',CMN:'Casablanca',RAK:'Marrakech'};
function city(code,raw=''){if(cityNames[code])return cityNames[code];let name=String(raw||'').split(/[\/-]/)[0].trim();return name?name.toLocaleLowerCase('es-ES').replace(/(^|\s)\p{L}/gu,m=>m.toLocaleUpperCase('es-ES')):code||'—'}
const airport=[38.2822,-0.558156];
let map=null,flightLayer=null;
if(typeof L!=='undefined'){
 map=L.map('map',{zoomControl:false,minZoom:1,maxZoom:19,worldCopyJump:true,scrollWheelZoom:true,touchZoom:true,zoomSnap:.25}).setView(airport,8);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',detectRetina:false,keepBuffer:1}).addTo(map);
 L.marker(airport,{icon:L.divIcon({className:'alc-map-icon',html:'✈ ALC',iconSize:[55,29],iconAnchor:[27,14]}),interactive:false}).addTo(map);
 flightLayer=L.layerGroup().addTo(map);
}
function fitAll(){
 if(!map)return;const loc=[airport,...currentPlanes().map(p=>[p.lat,p.lon])];
 if(loc.length===1)map.setView(airport,8);else map.fitBounds(loc,{padding:[45,45],maxZoom:10,animate:false});
}
function findPlane(id,planes=currentPlanes()){return planes.find(x=>x.id===id||x.link===id)}
function focusFlight(id){const p=findPlane(id);if(!map||!p)return false;map.invalidateSize();map.setView([p.lat,p.lon],Math.max(9,Math.min(12,map.getZoom())),{animate:false});return true}
function goToMap(){const p=findPlane(state.selected);if(!p)return;state.selected=p.link||p.id;$('flight-dialog').close();render();const update=()=>{focusFlight(state.selected);$('map').scrollIntoView?.({behavior:'smooth',block:'center'})};if(typeof requestAnimationFrame==='function')requestAnimationFrame(update);else update()}
function renderMap(planes){
 if(!map||!flightLayer)return;flightLayer.clearLayers();
 for(const p of planes){const sel=state.selected===p.id||state.selected===p.link,heading=isNum(p.heading)?p.heading:0,color=p.direction==='in'?'#51dbb2':'#8ebeff';
 const html='<div class="plane-symbol '+(p.direction==='out'?'out':'')+(sel?' selected':'')+'"><svg viewBox="-5 -5 10 10" style="transform:rotate('+heading+'deg)" aria-hidden="true"><path d="M0 -4.7 L1 -2 L1 .2 L4 2 L4 3 L1 2.2 L.7 4 L1.6 5 L-1.6 5 L-.7 4 L-1 2.2 L-4 3 L-4 2 L-1 .2 L-1 -2 Z" fill="'+color+'"/></svg></div><div class="plane-caption">'+esc(p.number||p.callsign)+'</div>';
 L.marker([p.lat,p.lon],{icon:L.divIcon({className:'plane-icon',html,iconSize:[32,45],iconAnchor:[16,16]}),title:(p.number||p.callsign)+' · '+city(p.origin)+' → '+city(p.destination),keyboard:true}).on('click',()=>openFlight(p.id)).addTo(flightLayer);
 }
 if(!firstMapFit&&loaded&&planes.length){firstMapFit=true;fitAll()}
}
const esc=x=>String(x??'—').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]));
const Madrid=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const day=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit'});
const time=t=>typeof t==='number'?Madrid.format(t):'—';
const isNum=n=>typeof n==='number'&&Number.isFinite(n);
function visible(input,dir=state.direction){return input.filter(x=>(state.airline==='all'||x.op===state.airline)&&(dir==='all'||x.direction===dir))}
function remaining(t,done,cancelled,now=Date.now(),dir='in'){
 if(cancelled)return ['Cancelado/desviado','done'];if(done)return [dir==='in'?'Llegado':'En vuelo','done'];if(!isNum(t))return ['Sin hora','done'];
 const sec=Math.ceil((t-now)/1000);if(sec<0)return ['Hace '+Math.floor(-sec/60)+' min','expired'];
 if(sec<60)return [sec+' s',''];let min=Math.ceil(sec/60);return [min>=60?Math.floor(min/60)+'h '+String(min%60).padStart(2,'0')+'m':min+' min',''];
}
function parts(v){return (v===null||v===undefined||v==='')?'Sin informar':esc(v)}
function statusLabel(v){if(v.direction==='out'&&v.state==='BOR')return 'Embarcando';return states[v.state]||v.state||'Sin informar'}
function age(t){if(!t)return 'sin datos';return Math.max(0,Math.floor((Date.now()-t)/60000))+' min'}
function sortBoard(input,now=Date.now()){
 const priority=r=>r.done||r.cancelled?2:!isNum(r.target)||r.target<now?1:0;
 return [...input].sort((a,b)=>priority(a)-priority(b)||(priority(a)===2?(b.target||0)-(a.target||0):(a.target??Infinity)-(b.target??Infinity)));
}
function distanceALC(p){if(!p||!isNum(p.lat)||!isNum(p.lon))return null;const rad=Math.PI/180,a=38.2822*rad,b=p.lat*rad,h=Math.sin((b-a)/2)**2+Math.cos(a)*Math.cos(b)*Math.sin((p.lon+.558156)*rad/2)**2;return Math.round(6371*2*Math.asin(Math.min(1,Math.sqrt(h))))}
function currentPlanes(){return visible(data.planes).filter(p=>isNum(p.positionAt)&&isNum(p.lat)&&isNum(p.lon)&&Date.now()-p.positionAt<10*60000)}
function updateCounts(){
 const now=Date.now();
 $('num').textContent=data.adsbAt&&Date.now()-data.adsbAt<8*60000?currentPlanes().length:'—';
 for(const [el,d] of [['arr','in'],['dep','out']])$(el).textContent=data.boardAt?visible(data.board,d).filter(r=>!r.done&&!r.cancelled&&r.target>=now).length:'—';
}
function render(){
 const planes=currentPlanes(),rows=sortBoard(visible(data.board));
 if(state.selected&&!rows.some(r=>r.id===state.selected)&&!planes.some(p=>p.id===state.selected||p.link===state.selected))state.selected=null;
 const warnings=[error,data.boardWarning,data.adsbWarning].filter(Boolean);
 if(data.boardAt&&Date.now()-data.boardAt>8*60000)warnings.push('Horarios antiguos: no usar como confirmación actual.');
 if(data.adsbAt&&Date.now()-data.adsbAt>8*60000)warnings.push('Posiciones antiguas; desaparecerán a los 10 min.');
 $('status').classList.toggle('warning',warnings.length>0);
 $('status').textContent=(!loaded?'Conectando con fuentes…':('AENA: '+(data.boardAt?time(data.boardAt)+' (hace '+age(data.boardAt)+')':'no disponible')+' · ADS-B: '+(data.adsbAt?time(data.adsbAt)+' (hace '+age(data.adsbAt)+')':'no disponible')+' · actualización cada 4 min.'))+(warnings.length?' '+warnings.join(' '):'');
 $('mapmode').textContent=data.adsbAt?'Última lectura '+time(data.adsbAt):'Sin señal ADS-B';
 updateCounts();
 $('boardtitle').textContent=state.direction==='in'?'Próximas llegadas':state.direction==='out'?'Próximas salidas':'Próximos movimientos';
 renderMap(planes);
 if(!rows.length){$('board').innerHTML='<p class="empty">'+(loaded?'No hay vuelos de AENA con estos filtros.':'Cargando vuelos…')+'</p>'}else{
 let section='';$('board').innerHTML=rows.map(r=>{
 let k=r.done||r.cancelled?'Finalizados / cancelados':r.target<Date.now()?'Hora superada · estado pendiente':'Pendientes · por hora de llegada/salida',head=k===section?'':'<div class="section-title">'+k+'</div>';section=k;
 const p=planes.find(v=>v.link===r.id),c=remaining(r.target,r.done,r.cancelled,Date.now(),r.direction);
 return head+'<div role="button" tabindex="0" class="boardrow '+((state.selected===r.id||p&&state.selected===p.id)?'selected':'')+'" data-select="'+esc(r.id)+'"><div><strong>'+esc(r.number)+'</strong><span class="secondary">'+esc(r.company)+'</span></div><div>'+ (r.direction==='in'?'↘ ':'↗ ')+esc(city(r.other,r.city))+' <span class="secondary" style="display:inline">('+esc(r.other)+')</span>'+'<span class="secondary">'+esc(statusLabel(r))+(p?' · <span class="active-plane">● Mapa</span>':'')+'</span><span class="secondary">'+(r.parking?'P '+esc(r.parking):'')+(r.gate?' · Puerta '+esc(r.gate):'')+(r.belt?' · Cinta '+esc(r.belt):'')+'</span></div><div style="text-align:right"><b>'+time(r.target)+'</b><span class="secondary">'+(day.format(r.target)!==day.format(Date.now())?day.format(r.target)+' · ':'')+esc(r.timeKind)+'</span></div><div class="remaining '+c[1]+'" data-target="'+(r.target??'')+'" data-done="'+r.done+'" data-cancelled="'+r.cancelled+'" data-dir="'+r.direction+'">'+esc(c[0])+'</div></div>';
 }).join('')}
 const unmatched=planes.filter(p=>!p.link||!rows.some(r=>r.id===p.link));
 if(unmatched.length)$('board').innerHTML+='<div class="section-title">Aviones detectados · sin vínculo AENA confirmado</div>'+unmatched.map(p=>'<div role="button" tabindex="0" class="boardrow '+(state.selected===p.id?'selected':'')+'" data-select="'+esc(p.id)+'"><div><strong>'+esc(p.callsign)+'</strong><span class="secondary">'+esc(p.company)+'</span></div><div>'+ (p.direction==='in'?'↘ ':'↗ ')+esc(city(p.direction==='in'?p.origin:p.destination))+'<span class="secondary">● Mapa · ruta sin confirmar</span></div><div style="text-align:right"><b>'+time(p.positionAt)+'</b><span class="secondary">Última señal</span></div><div class="remaining">'+(p.altitude==='ground'?'En tierra':'Detectado')+'</div></div>').join('');
 const counts={in:planes.filter(p=>p.direction==='in').length,out:planes.filter(p=>p.direction==='out').length};
 $('mapmode').textContent=(data.adsbAt?'Lectura '+time(data.adsbAt):'Sin señal ADS-B')+' · '+counts.in+' lleg. / '+counts.out+' sal.';
 renderDetail(planes,rows);
 document.querySelectorAll('[data-group]').forEach(b=>b.setAttribute('aria-pressed',String(state[b.dataset.group]===b.dataset.value)));
}
function openFlight(id){
 const p=findPlane(id);state.selected=p?.link||id;render();
 const dialog=$('flight-dialog');if(dialog&&typeof dialog.showModal==='function'&&!dialog.open)dialog.showModal();
}
function renderDetail(planes=currentPlanes(),rows=visible(data.board)){
 let p=planes.find(x=>x.id===state.selected)||planes.find(x=>x.link===state.selected),r=rows.find(x=>x.id===state.selected)||rows.find(x=>x.id===p?.link);
 if(!p&&!r){const b=$('dialog-map');if(b){b.disabled=true;b.textContent='Sin posición'}$('detail').innerHTML='<h2>Selecciona un vuelo</h2><p class="muted">Toca un avión o una fila para consultar sus datos.</p>';return}
 const q=r||p,t=r?.target??p?.target??null,c=remaining(t,r?.done||false,r?.cancelled||false,Date.now(),q.direction),tele=p?.telemetry||{};
 const val=(v,unit='',digits=0)=>isNum(v)?v.toLocaleString('es-ES',{maximumFractionDigits:digits})+(unit?' '+unit:''):null;
 const localTime=t=>isNum(t)?time(t)+' · '+day.format(t):null;
 const box=(label,v,cls='')=>v===null||v===undefined||v===''?'':'<div class="'+cls+'"><span>'+esc(label)+'</span><b>'+esc(v)+'</b></div>';
 const section=(title,body,note='')=>body?'<section class="detailgroup"><h3>'+title+'</h3><div class="detailgrid">'+body+'</div>'+(note?'<p class="detail-note">'+esc(note)+'</p>':'')+'</section>':'';
 let shift=isNum(r?.scheduled)&&isNum(r?.estimated)?Math.round((r.estimated-r.scheduled)/60000):null;
 let delay=shift===null?null:shift===0?'Sin diferencia':(shift>0?'+':'')+shift+' min';
 const scheduled=box('Hora programada',localTime(r?.scheduled))+box('Hora estimada / última AENA',localTime(r?.estimated))+box('Diferencia horaria',delay)+box('Terminal',r?.terminal)+box('Parking',r?.parking||p?.parking)+box('Puerta',r?.gate||p?.gate)+box('Cinta',r?.belt)+box('Códigos compartidos',r?.aliases?.join(' · '));
 let air=box('Aeronave',tele.model||p?.type||r?.type)+box('Tipo OACI',tele.icaoType||p?.type)+box('Tipo informado por AENA',r?.type&&r.type!==p?.type?r.type:null)+box('Matrícula',p?.registration)+box('Dirección ICAO24',tele.icao24)+box('Operador registrado',tele.operator)+box('Año de fabricación',tele.manufactureYear)+box('Indicativo',p?.callsign);
 const vertical=tele.verticalRate??tele.geometricRate;
 const flightState=p?.altitude==='ground'?'En tierra':isNum(vertical)?vertical>150?'Ascenso':vertical< -150?'Descenso':'Nivelado':isNum(p?.altitude)?'En vuelo':null;
 const speed=tele.groundSpeed??p?.speed;
 let motion=box('Fase según señal',flightState)+box('Altitud barométrica',p?.altitude==='ground'?'En tierra':val(p?.altitude,'ft'),'primary')+box('Altitud geométrica',val(tele.geometricAltitude,'ft'))+box('Velocidad sobre suelo',isNum(speed)?val(speed,'kt')+' · '+val(speed*1.852,'km/h'):null,'primary')+box('Velocidad indicada',val(tele.indicatedSpeed,'kt'))+box('Velocidad real aire',val(tele.trueAirspeed,'kt'))+box('Mach',val(tele.mach,'',3))+box('Régimen vertical',val(vertical,'ft/min'))+box('Trayectoria',val(tele.track??p?.heading,'°'))+box('Rumbo verdadero',val(tele.trueHeading,'°'))+box('Rumbo magnético',val(tele.magHeading,'°'))+box('Distancia a Alicante',p?val(distanceALC(p),'km'):null);
 let settings=box('Altitud seleccionada',val(tele.selectedAltitude,'ft'))+box('Altitud FMS',val(tele.fmsAltitude,'ft'))+box('Rumbo seleccionado',val(tele.selectedHeading,'°'))+box('Presión QNH',val(tele.qnh,'hPa',1))+box('Inclinación',val(tele.roll,'°',1))+box('Temperatura exterior',val(tele.outsideTemp,'°C'))+box('Temperatura total',val(tele.totalTemp,'°C'))+box('Viento en vuelo',isNum(tele.windSpeed)?val(tele.windSpeed,'kt')+(isNum(tele.windDirection)?' · '+val(tele.windDirection,'°'):''):null);
 let signal=box('Latitud',val(p?.lat,'°',5))+box('Longitud',val(p?.lon,'°',5))+box('Última posición',p?localTime(p.positionAt):null)+box('Fuente de posición',tele.positionSource)+box('Edad de la posición',val(tele.positionAge,'s',1))+box('Señal recibida',val(tele.signal,'dBFS',1));
 const from=city(q.origin,q.direction==='in'?r?.city:''),to=city(q.destination,q.direction==='out'?r?.city:'');
 let remainingCard='<div class="detailgrid" style="margin-top:12px"><div class="primary"><span>'+esc(q.direction==='in'?'Tiempo para llegar':'Tiempo para salir')+'</span><b id="detailTime" data-target="'+(t??'')+'" data-done="'+!!r?.done+'" data-cancelled="'+!!r?.cancelled+'" data-dir="'+q.direction+'">'+esc(c[0])+'</b></div>'+box('Hora local',localTime(t),'primary')+box('Estado',r?statusLabel(r):'Posición detectada · vuelo sin identificar')+'</div>';
 $('detail').innerHTML='<div class="flight-hero"><span class="overline">'+esc(q.company)+'</span><h2>'+esc(r?.number||p?.number||p?.callsign)+'</h2><small>'+esc(r?statusLabel(r):'Posición detectada · ruta/horario sin confirmar')+(p&&p.confidence==='probable'?' · correspondencia probable':'')+'</small><div class="routepair"><div><strong>'+esc(q.origin)+'</strong><span>'+esc(from)+'</span></div><i>✈</i><div class="dest"><strong>'+esc(q.destination)+'</strong><span>'+esc(to)+'</span></div></div><p class="muted" style="margin:2px 0">'+esc(from)+' → '+esc(to)+'</p>'+remainingCard+'</div>'+
 section('🕒 Horarios y terminal',scheduled,'Fuente AENA. Los campos aparecen únicamente cuando están informados.')+
 section('✈ Identificación del avión',air)+
 (p?section('📊 Datos de vuelo',motion)+section('🌡 Datos adicionales de a bordo',settings)+section('📍 Posición y señal',signal,'Última señal hace '+age(p.positionAt)+'. Datos informativos; la posición puede llevar retraso.'):'<section class="detailgroup"><h3>Datos de vuelo</h3><p class="empty">Todavía no hay una posición ADS-B identificada para este vuelo. Los datos del avión aparecerán cuando esté disponible la señal.</p></section>');
 const b=$('dialog-map');if(b){b.disabled=!p;b.textContent=p?'Ver en mapa':'Sin posición ADS-B';b.title=p?'Localizar y centrar avión':'No hay posición vinculada a este vuelo todavía'}
}
function tick(){
 document.querySelectorAll('[data-target]').forEach(el=>{const t=el.dataset.target===''?null:Number(el.dataset.target);let [s,c]=remaining(t,el.dataset.done==='true',el.dataset.cancelled==='true',Date.now(),el.dataset.dir);el.textContent=s;if(el.classList.contains('remaining')){el.classList.toggle('expired',c==='expired');el.classList.toggle('done',c==='done')}})
}

async function refresh(){
 if(busy||document.hidden)return;
 busy=true;lastRequest=Date.now();$('refresh').disabled=true;$('refresh').textContent='Consultando…';
 try{const response=await fetch(API,{cache:'no-store',signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('HTTP '+response.status);let d=await response.json();if(!d.ok||!Array.isArray(d.board)||!Array.isArray(d.planes))throw Error('Formato no disponible');data=d;loaded=true;error=''}
 catch(e){loaded=true;error='No se ha podido actualizar el radar. Se conservan únicamente los últimos datos recibidos.'}
 finally{busy=false;$('refresh').disabled=false;$('refresh').textContent='↻ Actualizar';render();if(timer)clearTimeout(timer);timer=setTimeout(refresh,240000)}
}
document.addEventListener('click',e=>{let b=e.target.closest('[data-group]');if(b){state[b.dataset.group]=b.dataset.value;state.selected=null;render();fitAll()}let a=e.target.closest('[data-select]');if(a)openFlight(a.dataset.select)});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-select]')){e.preventDefault();openFlight(e.target.dataset.select)}});
$('dialog-close').onclick=()=>$('flight-dialog').close();$('dialog-map').onclick=goToMap;
$('plus').onclick=()=>map?.zoomIn();$('minus').onclick=()=>map?.zoomOut();$('center').onclick=()=>map?.setView(airport,8);$('fit').onclick=fitAll;$('refresh').onclick=refresh;
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(Date.now()-lastRequest>=240000)refresh();else if(!timer)timer=setTimeout(refresh,240000)}});
let ticks=0;setInterval(()=>{tick();if(++ticks%30===0&&!document.hidden)render()},1000);render();refresh();


/* Parsing and validation of group shifts; no network, no external stores. */
(function(root){
'use strict';
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const ABBR=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const signature=s=>norm(s).split(/\s+/).sort().join(' ');
const allowed=new Set();
// Same exclusion set as CTA's _CODIGOS_AUSENCIA_GRUPO, _NOTA_TIPO and
// _turnoGrupoTieneMarcaNoOperativa, plus HV explicitly confirmed non-operative.
const NON_OPERATIONAL=new Set('v vac vacacion vacaciones ma fm fy exc baja b0 b1 b2 b4 b6 ac aci hl hlp hv festivo ft rm curso h6 hfun hfun8 hfuncion horasfuncion nh bp bl pp cp permiso al lf dt d0'.split(' '));
const OPERATIONAL_MARKS=new Set(['7b','7c','cce','da']);
function limitFor(){return[0,152]}
function parseCell(raw){
 const s=String(raw??'').trim(), ts=[...s.matchAll(/\b(\d{1,2}):(\d{2})\b/g)], arr=[];
 let bad='';
 for(const m of ts){let h=+m[1],mi=+m[2];if(h>23||mi>59||mi%15){bad='Hora inválida o no múltiplo de 15 min';break}let v=h*4+mi/15;if(arr.length&&v<arr.at(-1))v+=96;arr.push(v);}
 const note=norm(s.replace(/\b\d{1,2}:\d{2}\b/g,' ')), dl=/^(dl|libre|descanso|dia libre)$/.test(note),flag=/[!?]/.test(s);
 const tokens=note.split(/\s+/).filter(Boolean);
 const absence=tokens.some(t=>NON_OPERATIONAL.has(t)||/^b\d*$/.test(t)||/^hfun/.test(t));
 const knownNormal=!!tokens.length&&tokens.every(t=>OPERATIONAL_MARKS.has(t));
 const parts=[];if(ts.length&&![2,4].includes(arr.length))bad='Número de horas incorrecto';if(!bad)for(let i=0;i<arr.length;i+=2){if(arr[i+1]<=arr[i]||arr[i+1]>152){bad='Tramo inválido';break}parts.push([arr[i],arr[i+1]])}
 if(!s)return{raw,kind:'blank',parts:[],locked:true,dl:false};
 if(s==='SIN TURNO (CONFIRMADO)')return{raw,kind:'blank',parts:[],locked:true,dl:false,pdfConfirmed:true};
 if(dl||absence||flag){return{raw,kind:dl?'dl':absence?'absence':'flag',parts,locked:true,dl,bad};}
 if(bad||!parts.length||(note&&!knownNormal))return{raw,kind:'unknown',parts:[],locked:true,dl:false,bad:bad||'Celda no reconocida'};
 return{raw,kind:'work',parts,locked:false,dl:false};
}
const api={parseCell,limitFor,norm,allowed,signature};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CTAParser=api;
})(typeof self!=='undefined'?self:globalThis);

/* PDF roster import: coordinates and actual table row boxes, no OCR or guessing. */
(function(root){
'use strict';
const months=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const norm=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const date=(y,m,d)=>{let t=new Date(Date.UTC(y,m,d));if(t.getUTCMonth()!==m||t.getUTCDate()!==d)throw Error('Fecha inválida: '+d+'/'+(m+1)+'/'+y);return {key:t.toISOString().slice(0,10),serial:t.getTime()/86400000,day:d}};
function parsePages(pages,P,filename){
 const allDates=new Map(), people=new Map(),notes=[],fdTypes=new Set();
 for(const {items,rects,pageNumber} of pages){
   const t=items.filter(x=>x.str?.trim()).map(x=>({s:x.str.trim(),x:x.transform[4],y:x.transform[5],w:x.width,h:x.height,cx:x.transform[4]+x.width/2,cy:x.transform[5]+x.height/2}));
   const distinct=(a)=>[...new Set(a)];
   const headers=t.filter(x=>norm(x.s)==='nomina').sort((a,b)=>b.y-a.y);
   if(!headers.length)throw Error('Página '+pageNumber+': no se encontró tabla Nómina/Empleado. Si es escaneada, exporta a PDF con texto o Excel.');
   for(let hi=0;hi<headers.length;hi++){
     const header=headers[hi],lower=hi+1<headers.length?headers[hi+1].y+headers[hi+1].h:0;
     const near=(a,b)=>Math.abs(a-b)<=Math.max(1.5,header.h*0.4);
     const nameHead=t.find(x=>norm(x.s)==='empleado'&&near(x.y,header.y)&&x.cx>header.cx);
     if(!nameHead)throw Error('Página '+pageNumber+': columna Empleado no identificada.');
     let cols=t.filter(x=>near(x.y,header.y)&&x.cx>nameHead.cx&&/^[LMXJVSD]\s*\d{1,2}$/i.test(x.s)).sort((a,b)=>a.cx-b.cx);
     let weekly=false, dates=[];
     if(cols.length){
       const titles=t.filter(x=>x.y>headers[0].y&&/calendario\s+(?:de\s+)?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+20\d{2}/i.test(x.s));
       let period=distinct(titles.map(x=>norm(x.s).match(/calendario\s+(?:de\s+)?([a-z]+)\s+(20\d{2})/).slice(1).join(' ')));
       if(period.length!==1)throw Error('Página '+pageNumber+': mes y año no inequívocos.');
       let [m,y]=period[0].split(' '),month=months.indexOf(m);if(month<0)throw Error('Mes no reconocido.');
       dates=cols.map(x=>date(+y,month,+x.s.match(/\d+/)[0]));
     }else{
       weekly=true;
       cols=t.filter(x=>x.cx>nameHead.cx&&x.y<header.y&&x.y>header.y-header.h*4&&/^\d{2}\/\d{2}\/20\d{2}$/.test(x.s)).sort((a,b)=>a.cx-b.cx);
       dates=cols.map(x=>{let [d,m,y]=x.s.split('/').map(Number);return date(y,m-1,d)});
     }
     if(!cols.length||dates.some((d,i)=>i>0&&d.serial!==dates[i-1].serial+1))throw Error('Página '+pageNumber+': las fechas están ausentes, repetidas o no son consecutivas.');
     let gap=cols.length>1?Math.min(...cols.slice(1).map((x,i)=>x.cx-cols[i].cx)):0;
     if(!gap)throw Error('Página '+pageNumber+': no se puede delimitar una única columna.');
     const left=cols[0].cx-gap/2,right=cols.at(-1).cx+gap/2;
     const ids=t.filter(x=>x.y<header.y&&x.y>lower&&x.cx<nameHead.cx&&Math.abs(x.cx-header.cx)<header.w*0.55+5&&/^\d{4,9}$/.test(x.s)).sort((a,b)=>b.y-a.y);
     if(!ids.length)throw Error('Página '+pageNumber+': no se localizaron nóminas en el cuadrante.');
     const labels=t.filter(x=>x.y>ids[0].y&&x.y<header.y+header.h*5&&/\b(?:fd|ftp|fijis|fijos)\b/i.test(x.s));
     if(labels.some(x=>/\bFD\b/i.test(x.s)))fdTypes.add('fd');
     if(labels.some(x=>/\bFTP\b|\bFIJIS\b|\bFIJOS\b/i.test(x.s)))fdTypes.add('other');
     for(const d of dates)allDates.set(d.key,d);
     let boxes=[];
     for(let k=0;k<ids.length;k++){
       let id=ids[k],cand=rects.filter(a=>a.length===4&&a[0]<=id.x+0.5&&a[2]>=id.x+id.w-0.5&&a[1]<=id.y+0.2&&a[3]>=id.y+id.h-0.5&&a[3]-a[1]>=id.h&&a[3]-a[1]<Math.max(80,id.h*8)&&!ids.some(other=>other!==id&&other.cy>a[1]&&other.cy<a[3]));
       // The ID cell rectangle covers the actual row, including centred multi-line shifts.
       cand.sort((a,b)=>(a[2]-a[0])-(b[2]-b[0])||((b[3]-b[1])-(a[3]-a[1])));
       if(!cand.length)throw Error('Página '+pageNumber+': no se pudieron delimitar las filas con seguridad.');
       let [x0,bot,x1,top]=cand[0];
       if(boxes.some(b=>Math.min(top,b.top)-Math.max(bot,b.bot)>1.3))throw Error('Página '+pageNumber+': las filas se solapan en la extracción.');
       let nameItems=t.filter(x=>x.cy>bot&&x.cy<=top&&x.x>id.x+id.w-1&&x.x<left-1&&x.cx<left&&x!==id&&!/^\d+$/.test(x.s)).sort((a,b)=>b.y-a.y||a.x-b.x);
       if(!nameItems.length)throw Error('Página '+pageNumber+': falta el nombre de una nómina.');
       let name=nameItems.map(x=>x.s).join(' ');
       boxes.push({id:id.s,name,bot,top});
       let raw=cols.map(c=>[]);
       for(let x of t){
          if(x.cy<=bot||x.cy>top||x.cx<left||x.cx>=right)continue;
          let ci=cols.reduce((best,c,i)=>Math.abs(c.cx-x.cx)<Math.abs(cols[best].cx-x.cx)?i:best,0);
          raw[ci].push(x);
       }
       let cells=raw.map((rr,j)=>{
          rr.sort((a,b)=>b.y-a.y||a.x-b.x);
          let ss=rr.map(x=>x.s), rawText=ss.join('\n');
          if(weekly){
            // Weekly splits are printed in two miniature columns, read each top-to-bottom.
            let times=rr.filter(x=>/^\d{1,2}:\d{2}$/.test(x.s));
            if(times.length===4&&Math.max(...times.map(x=>x.cx))-Math.min(...times.map(x=>x.cx))>gap*0.25){
              times.sort((a,b)=>Math.abs(a.cx-b.cx)>gap*0.12?a.cx-b.cx:b.y-a.y);
              ss=times.map(x=>x.s).concat(rr.filter(x=>!times.includes(x)).map(x=>x.s));
              rawText=ss.join('\n');
            }
          }
          if(weekly){
            // Printed hour totals at bottom are not punches. Keep absence code, never invent a shift from a total.
            let times=ss.filter(s=>/\b\d{1,2}:\d{2}\b/.test(s)),summary=ss.filter(s=>/^\d+(?:[.,]\d+)?(?:\s*\([A-Za-z0-9, ]+\))?$/.test(s)),others=ss.filter(s=>!summary.includes(s));
            if(summary.length&&times.length){ss=others.concat(summary.flatMap(s=>s.match(/\([A-Za-z0-9, ]+\)/g)||[]));}
            else if(summary.length){ss=others.concat(summary.map(s=>s.replace(/^\d+(?:[.,]\d+)?\s*(?=\()/,'').trim()));}
          }
          let clean=ss.join('\n'),c=P.parseCell(clean);
          // Keep the PDF source text available even when printed hour totals are stripped.
          c.pdfRaw=rawText;c.pdfPage=pageNumber;
          if(weekly&&c.kind==='work'){
            const totals=rr.filter(x=>/^\d+(?:[.,]\d+)?$/.test(x.s)).map(x=>Number(x.s.replace(',','.')));
            const actual=c.parts.reduce((n,[a,b])=>n+(b-a)/4,0);
            if(totals.length===1&&Math.abs(totals[0]-actual)>0.01)c={...c,kind:'unknown',parts:[],locked:true,bad:'El total impreso no coincide con los tramos'};
          }
          // Empty printed cells are protected but not inferred as rest; deliberately keep ambiguity visible.
          if(!clean)c={raw:'',kind:'blank',parts:[],locked:true,dl:false,bad:'Sin horario impreso'};
          if(c.kind==='unknown'||c.bad)notes.push({page:pageNumber,id:id.s,date:dates[j].key,raw:rawText});
          return c;
       });
       let p=people.get(id.s);
       if(!p){p={id:id.s,name,extended:P.allowed.has(P.signature(name)),limit:P.limitFor(name),map:new Map()};people.set(id.s,p);}else if(P.signature(p.name)!==P.signature(name))throw Error('Identidad no coincide entre páginas.');
       dates.forEach((d,i)=>{if(p.map.has(d.key))throw Error('Nómina y fecha repetidas entre tablas; no se puede elegir automáticamente.');p.map.set(d.key,cells[i]);});
     }
     // Ensure every schedule token in the table has a row; a dropped punch is not silently allowed.
     const bottom=Math.min(...boxes.map(b=>b.bot)),top=Math.max(...boxes.map(b=>b.top));
     for(const x of t.filter(x=>x.cx>=left&&x.cx<right&&x.cy>=bottom&&x.cy<=top&&/^(?:\d{1,2}:\d{2}|DL|\([A-Z0-9]+\))$/i.test(x.s))){
       if(!boxes.some(b=>x.cy>b.bot&&x.cy<=b.top))throw Error('Página '+pageNumber+': hay horarios fuera de las filas identificadas.');
     }
   }
 }
 const dates=[...allDates.values()].sort((a,b)=>a.serial-b.serial).map((d,i)=>({...d,col:i+2}));
 if(!people.size||!dates.length)throw Error('No se han extraído turnos.');
 if(dates.some((d,i)=>i&&d.serial!==dates[i-1].serial+1))throw Error('El PDF contiene periodos no consecutivos; importa cada periodo por separado.');
 const employees=[...people.values()].map((p,i)=>{let {map,...e}=p;return {...e,row:i+2,sheet:'Cuadrante PDF',cells:dates.map(d=>map.get(d.key)||{raw:'',kind:'unknown',parts:[],locked:true,dl:false,bad:'Fecha no presente para esta nómina'})}});
 return {filename,sheet:'Cuadrante PDF',title:'Calendario '+months[new Date(dates[0].serial*86400000).getUTCMonth()]+' '+dates[0].key.slice(0,4),dates,employees,isFD:fdTypes.size===1&&fdTypes.has('fd'),pdf:true,pdfNotes:notes,pdfPages:pages.length};
}
async function loadPages(pdfjs,data){
 const task=pdfjs.getDocument({data:new Uint8Array(data),disableFontFace:true,useSystemFonts:false,isEvalSupported:false,enableXfa:false,stopAtErrors:true});
 let doc;
 try{doc=await task.promise;let out=[];
 if(doc.numPages>80)throw Error('PDF demasiado grande: divide el archivo por colectivos o periodos.');
 for(let pageNumber=1;pageNumber<=doc.numPages;pageNumber++){const page=await doc.getPage(pageNumber);const tc=await page.getTextContent(),op=await page.getOperatorList();const rects=[];let matrix=[1,0,0,1,0,0],stack=[];
 function mult(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];}
 for(let i=0;i<op.fnArray.length;i++){let f=op.fnArray[i],a=op.argsArray[i];if(f===pdfjs.OPS.save)stack.push(matrix.slice());else if(f===pdfjs.OPS.restore)matrix=stack.pop()||[1,0,0,1,0,0];else if(f===pdfjs.OPS.transform&&a?.length===6)matrix=mult(matrix,a);else if(f===pdfjs.OPS.constructPath&&a?.[2]){let [x0,y0,x1,y1]=Array.from(a[2]),pts=[[x0,y0],[x0,y1],[x1,y0],[x1,y1]].map(([x,y])=>[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]]);rects.push([Math.min(...pts.map(p=>p[0])),Math.min(...pts.map(p=>p[1])),Math.max(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[1]))]);}}out.push({items:tc.items,rects,pageNumber});}
 return out;
 }finally{if(doc)await doc.destroy();else await task.destroy();}
}
const api={parsePages,loadPages};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CTAPDF=api;
})(typeof self!=='undefined'?self:globalThis);
/* CTA pruebas: read published schedules directly from the existing Drive folders.
   No persistent roster, no uploads, no writes to shared change service. */
(function(root){
'use strict';
const DAY=86400000,monthNames=['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
const MONTH_TTL=120000;
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
const num=s=>String(s??'').trim().replace(/\.0+$/,'').replace(/^0+(?=\d)/,'');
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const prev=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()-1);
const monthKey=d=>iso(d).slice(0,7);
const format=t=>String(Math.floor(((t%96)+96)%96/4)).padStart(2,'0')+':'+String(((t%4)+4)%4*15).padStart(2,'0');
const safeName=s=>typeof s==='string'&&s.length>2&&s.length<150&&/^[\p{L}\p{M}\s,.'’\-]+$/u.test(s);
function category(source,input){
 const n=norm(source.name),sector=source.sector==='PAX'?'PAX':'Rampa';
 let contract=source.contract==='FIJIS'?'FIJIS':source.contract==='FTP'?'FTP':'FD/Eventuales';
 if(source.contract==='FD'&&/\bFTP\b/.test(n)&&!/\bFD\b|\bFDS\b|EVENTUAL/.test(n))contract='FTP · Cambios';
 let role=/SUPERVIS|\bSUP\b/.test(n)?'Supervisores':/AGT(?:ES?)?\.?\s*JEFE|AGENTES?\s*JEFE/.test(n)?'Agentes jefe':/JEFES?\s+DE\s+SERVICIO|\bJS\b/.test(n)?'Jefes de servicio':/OPERARI|AGSAS/.test(n)?'Operarios':/AGENTES?|ADMVOS|ADMINISTRATIVOS/.test(n)?'Agentes':'';
 return sector+' · '+contract+(role?' · '+role:'');
}
function toTurno(cell){
 if(!cell)return {state:'unknown',reason:'Dato no publicado'};
 if(cell.kind==='dl'||cell.kind==='absence'||cell.kind==='flag')return {state:'ok',turn:{tipo:'libre',e1:'',s1:'',e2:'',s2:'',ausencia:true}};
 if(cell.kind==='blank')return {state:'ok',turn:{tipo:'libre',e1:'',s1:'',e2:'',s2:'',ausencia:true},blank:true};
 if(cell.bad||cell.kind==='unknown')return {state:'unknown',reason:'Horario o código no inequívoco'};
 let p=cell.parts||[];
 if(cell.kind==='flag'&&!p.length)return {state:'unknown',reason:'Marcación sin horas confirmadas'};
 // Dates/times are read from the PDF itself, not the filename or upload date.
 if(!p.length||p.length>2||p.some(([a,b])=>!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<=a||a>=96&&p[0][0]>=96||b>152)||p.length===2&&p[1][0]<p[0][1])return {state:'unknown',reason:'Tramos no interpretables'};
 let raw=String(cell.raw||'');
 let t={tipo:'trabajado',e1:format(p[0][0]),s1:format(p[0][1]),e2:p[1]?format(p[1][0]):'',s2:p[1]?format(p[1][1]):'',disponibilidadNoConfirmada:raw.includes('!'),noVieneInterrogacion:raw.includes('?')};
 // No reason for leave is published from the PDF, only the operational availability.
 return {state:'ok',turn:t};
}
const turnKey=t=>JSON.stringify([t.tipo,t.e1,t.s1,t.e2,t.s2,!!t.disponibilidadNoConfirmada,!!t.noVieneInterrogacion]);
function dayRecords(results,key){
 let map=new Map(),countFiles=0,groups=new Set(),mismatches=0;
 for(const f of results){
   const input=f.input;if(!input)continue;
   const d=input.dates.findIndex(x=>x.key===key);if(d<0)continue;
   countFiles++;groups.add(f.source.sector+' '+f.source.contract);
   for(const e of input.employees){
     if(!safeName(e.name)||!/^\d{4,9}$/.test(e.id)){mismatches++;continue;}
     const id=num(e.id),v=toTurno(e.cells[d]);
     const cell=e.cells[d]||{};const item={id,nomina:e.id,official:e.name,category:category(f.source,input),source:f.source,state:v.state,turn:v.turn,reason:v.reason,date:key,page:cell.pdfPage||null,printedTimes:(String(cell.pdfRaw||cell.raw||'').match(/\b\d{1,2}:\d{2}\b/g)||[]),references:[{source:f.source,page:cell.pdfPage||null}]};
     if(!map.has(id)){map.set(id,item);continue;}
     const old=map.get(id);
     if(norm(old.official)!==norm(item.official)){map.set(id,{...old,state:'unknown',turn:null,reason:'Identidad no coincide',identityConflict:true,references:[...old.references,...item.references]});continue;}
     if(old.identityConflict){map.set(id,{...old,references:[...old.references,...item.references]});continue;}
     if(old.state==='ok'&&item.state==='ok'&&turnKey(old.turn)===turnKey(item.turn))continue;
     // Distinct revisions in the same sector/contract: use the last published
     // schedule only when it is a later file covering the exact same date.
     // Different groups or equal timestamps are ambiguous, not guessed.
     const ot=Date.parse(old.source.modifiedTime||''),nt=Date.parse(item.source.modifiedTime||'');
     if(old.source.sector===item.source.sector&&old.source.contract===item.source.contract&&old.category===item.category&&Number.isFinite(ot)&&Number.isFinite(nt)&&ot!==nt){
       if(nt>ot)map.set(id,item);
       continue;
     }
     map.set(id,{...old,state:'unknown',turn:null,reason:'Distintos PDF con datos incompatibles',references:[...old.references,...item.references]});
   }
 }
 return {map,files:countFiles,groups:[...groups],mismatches};
}
function documentHint(source){
 const y=source.folderYear,m=source.folderMonth;
 if(!y||!m)return 'Fecha por verificar en el original';
 const months=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
 const n=norm(source.name),abbr=months[m-1].slice(0,3).toUpperCase();
 const found=n.match(/(?:^|[^0-9])([0-3]?\d)\s*(?:-|AL|A)\s*([0-3]?\d)\s*(?:DE\s+)?([A-Z]+)/);
 if(found&&found[3].startsWith(abbr)&&+found[1]>=1&&+found[2]>=+found[1]&&+found[2]<=new Date(y,m,0).getDate())return 'Nombre indica '+found[1]+'–'+found[2]+' '+months[m-1]+' '+y+' (sin verificar)';
 return 'Carpeta '+months[m-1]+' '+y+' · días por verificar';
}
function manualDocumentKey(source){return JSON.stringify([source.id,source.modifiedTime||'']);}
function makeManualRecord(source,values){
 const date=String(values.date||''),nomina=String(values.nomina||'').trim(),name=String(values.name||'').trim(),turn=reviewTurn(values.values,values.off===true);
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||!/^\d{4,9}$/.test(nomina)||!safeName(name)||!turn)return null;
 return {id:num(nomina),nomina,official:name,category:category(source,null),source,state:'ok',turn,date,page:null,reviewed:true,manuallyRead:true,references:[{source,page:null}]};
}
function applyManualRecords(day,docs,byDoc,date){
 if(!day)return day;const map=new Map(day.map);
 for(const d of docs||[]){if(d.input)continue;for(const value of byDoc[manualDocumentKey(d.source)]||[]){if(value.date!==date)continue;const r=makeManualRecord(d.source,value);if(!r)continue;const old=map.get(r.id);if(!old)map.set(r.id,r);else if(old.state!=='ok'&&!old.identityConflict&&norm(old.official)===norm(r.official))map.set(r.id,r);}}
 return {...day,map};
}
function reviewKey(r){
 return JSON.stringify([r.date,r.id,(r.references||[]).map(x=>[x.source.id,x.source.modifiedTime||'']).sort((a,b)=>a[0].localeCompare(b[0]))]);
}
function reviewTurn(values,off){
 if(off)return {tipo:'libre',e1:'',s1:'',e2:'',s2:'',ausencia:true};
 const v=(values||[]).map(s=>String(s||'').trim());
 if(v.length!==4||!v[0]||!v[1]||Boolean(v[2])!==Boolean(v[3])||v.filter(Boolean).some(x=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(x)))return null;
 const n=s=>+s.slice(0,2)*60 + +s.slice(3);let a=n(v[0]),b=n(v[1]);if(b<a)b+=1440;if(b===a)return null;
 if(v[2]){let c=n(v[2]),d=n(v[3]);if(c<a)c+=1440;if(d<c)d+=1440;if(c<b||d<=c||d>2280||d-a>1440)return null;}
 return {tipo:'trabajado',e1:v[0],s1:v[1],e2:v[2],s2:v[3]};
}
function applyReviews(day,reviews){
 if(!day)return day;const map=new Map(day.map);
 for(const [id,r] of map){if(r.identityConflict||r.state!=='unknown')continue;const saved=reviews[reviewKey(r)];if(!saved)continue;
 const t=reviewTurn(saved.values,saved.off===true);if(t)map.set(id,{...r,state:'ok',turn:t,reviewed:true,originalState:r.state});}
 return {...day,map};
}
function createMap(day,oldDay,target,formatName){
 let map={},entries=new Map(),todayKey=monthNames[target.getMonth()],yesterday=prev(target),yesterdayKey=monthNames[yesterday.getMonth()];
 for(const [which,record,date] of [[1,day,target],[0,oldDay,yesterday]]){
  if(!record)continue;
  for(const [id,r] of record.map){
    let x=entries.get(id);
    if(!x){x={nomina:r.nomina,nombre:formatName(r.official),nombreOficial:r.official,categoria:r.category,meses:{},_pdf:true,esFIJI:r.category.includes('FIJIS')};x.meses[todayKey]={};if(yesterdayKey!==todayKey)x.meses[yesterdayKey]={};entries.set(id,x);}
    if(which){x.categoria=r.category;x.nombreOficial=r.official;}
    if(r.state==='ok')x.meses[monthNames[date.getMonth()]][date.getDate()]=r.turn;
    else if(r.state==='unknown')x.meses[monthNames[date.getMonth()]][date.getDate()]={tipo:'sin_dato',e1:'',s1:'',e2:'',s2:'',disponibilidadNoConfirmada:true};
  }
 }
 let count={};for(const x of entries.values()){let k=norm(x.nombre);count[k]=(count[k]||0)+1;}
 for(const [id,x] of entries){x._pdfAlias=x.nombre;x._pdfUniqueDisplay=count[norm(x.nombre)]===1;if(!x._pdfUniqueDisplay){let a=x.nombreOficial.split(',');x.nombre=a.length===2?a[1].trim()+' '+a[0].trim():x.nombreOficial;}map[id]=x;}
 return map;
}
function findChange(byDate,emp){
 if(!byDate||!emp)return null;
 const match=Object.keys(byDate).filter(k=>k.startsWith('NOMINA:')&&num(k.slice(7))===num(emp.nomina));
 const unique=a=>[...new Set(a)];
 let hits=unique(match.map(k=>byDate[k]));
 if(hits.length===1)return hits[0];if(hits.length>1)return null;
 const name=emp.nombreOficial||'',p=name.split(','),full=p.length===2?p[1].trim()+' '+p[0].trim():name;
 const allowed=new Set([norm(name),norm(full),norm(emp.nombre)].filter(Boolean));
 if(emp._pdfUniqueDisplay&&emp._pdfAlias)allowed.add(norm(emp._pdfAlias));
 const candidates=Object.keys(byDate).filter(k=>k.startsWith('NOMBRE:')&&allowed.has(norm(k.slice(7)))).map(k=>byDate[k]).filter(c=>!c.nomina||!/^\d+$/.test(num(c.nomina))||num(c.nomina)===num(emp.nomina));
 hits=unique(candidates);return hits.length===1?hits[0]:null;
}
const SNAPSHOT_MAX_AGE=48*60*60*1000;
// Parsed data must match the current interpretation of absent codes.
const PARSER_REVISION='20270101-LF-DT-D0';
function minimalSnapshot(value){
 return {parserRevision:PARSER_REVISION,checked:value.checked,errors:[],sources:value.sources,results:value.results.map(r=>({
  source:Object.fromEntries(['id','name','mimeType','modifiedTime','folderYear','folderMonth','sector','contract'].map(k=>[k,r.source[k]])),
  input:r.input?{dates:r.input.dates.map(d=>({key:d.key,day:d.day,serial:d.serial})),employees:r.input.employees.map(e=>({id:e.id,name:e.name,cells:e.cells.map(c=>c?{kind:c.kind,parts:c.parts||[],bad:c.bad||'',pdfPage:c.pdfPage||null,pdfRaw:(String(c.pdfRaw||c.raw||'').match(/\b\d{1,2}:\d{2}\b/g)||[]).join(' ')}:null)}))}:null
 }))};
}
function validSnapshot(v,key,now=Date.now()){
 return !!(v&&v.parserRevision===PARSER_REVISION&&Number.isFinite(v.checked)&&v.checked<=now+60000&&now-v.checked<SNAPSHOT_MAX_AGE&&Array.isArray(v.results)&&v.results.length&&v.results.every(r=>r?.source?.id&&r.input&&Array.isArray(r.input.dates)&&Array.isArray(r.input.employees))&&v.results.some(r=>r.input.dates.some(d=>d.key.slice(0,7)===key)));
}
function validateImportedSnapshot(v,key){
 if(!validSnapshot(v,key)||v.results.length>200||v.results.length!==v.sources)return false;
 const ids=new Set(),safeName=s=>typeof s==='string'&&s.length>0&&s.length<=250&&!/[<>\u0000-\u001f]/.test(s);
 for(const r of v.results){
  const s=r.source,i=r.input;
  if(!/^[A-Za-z0-9_-]{10,100}$/.test(s.id)||ids.has(s.id)||!safeName(s.name)||!Number.isFinite(Date.parse(s.modifiedTime))||!['Rampa','PAX'].includes(s.sector)||!['FIJIS','FTP','FD'].includes(s.contract)||s.mimeType!=='application/pdf')return false;
  ids.add(s.id);
  if(!i.dates.length||i.dates.length>65||i.dates.some(d=>!/^20\d\d-\d\d-\d\d$/.test(d.key)||!Number.isFinite(d.day)||!Number.isFinite(d.serial))||i.employees.length>2000)return false;
  for(const e of i.employees){
   if(!/^\d{1,15}$/.test(String(e.id))||!safeName(e.name)||!/^[\p{L}\p{M}\p{N} .,'’()\-]+$/u.test(e.name)||!Array.isArray(e.cells)||e.cells.length!==i.dates.length)return false;
   for(const c of e.cells){if(!c)continue;if(!['work','split','unknown','locked','free','off','blank','absence','dl','continuous','protected','libre','flag'].includes(c.kind)||!Array.isArray(c.parts)||c.parts.length>2||c.parts.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||p[0]<0||p[1]>192||p[0]>=p[1])||!safeName(c.bad||' ')||typeof c.pdfRaw!=='string'||!/^[\d: ]*$/.test(c.pdfRaw))return false;}
  }
 }
 return true;
}
function buildLoader({list,read,parse,rootId,monthIndex,yearIndex,persistent=null,remote=null,hasRemote=()=>false,onProgress=()=>{}}){
 let cache=new Map(),filesCache=new Map(),requests=new Map(),fileRequests=new Map(),hydrating=new Map(),progress=new Map(),account='',generation=0;
 let downloadBlockedUntil=0; const BLOCK_MS=300000;
 const mark=(key,value,g)=>{if(g===generation){progress.set(key,value);try{onProgress(key,value);}catch(e){}}};
 const stampOf=s=>s.id+'|'+(s.modifiedTime||'');
 function clear(){generation++;downloadBlockedUntil=0;cache.clear();filesCache.clear();requests.clear();fileRequests.clear();hydrating.clear();progress.clear();}
 function useAccount(next){next=String(next||'');if(next===account)return;const previous=account;clear();account=next;if(previous&&!next&&persistent?.removeAccount)Promise.resolve(persistent.removeAccount(previous)).catch(()=>{});}
 async function hydrate(target){const k=monthKey(target);if(cache.has(k)||!persistent||!account)return day(target);if(hydrating.has(k))return hydrating.get(k);const g=generation,a=account;const p=(async()=>{try{const v=await persistent.load(a,k);if(g!==generation||!validSnapshot(v,k)||cache.has(k)||(v.privateCache&&!hasRemote()))return day(target);cache.set(k,{...v,cached:true});for(const r of v.results)if(r.source.modifiedTime)filesCache.set(stampOf(r.source),r.input);return day(target);}catch(e){return day(target);}})();hydrating.set(k,p);try{return await p;}finally{if(hydrating.get(k)===p)hydrating.delete(k);}}
 const listWithTimeout=(...args)=>{let timer;return Promise.race([list(...args),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Tiempo agotado consultando carpeta')),15000);})]).finally(()=>clearTimeout(timer));};
 async function month(target,force=false){
   const k=monthKey(target),g=generation,a=account;let old=cache.get(k);
   if(requests.has(k))return requests.get(k);
   const remoteActive=!!(remote&&hasRemote()&&k>='2027-01');
   if(!remoteActive&&old?.privateCache){cache.delete(k);for(const r of old.results)filesCache.delete(stampOf(r.source));old=null;}
   if(old&&old.privateCache&&remoteActive&&!old.cached&&!old.stale&&!force&&Date.now()-(old.retrieved||0)<MONTH_TTL)return old;
   if(!remoteActive&&old&&old.errors?.length&&Date.now()<downloadBlockedUntil)return old;
   if(!remoteActive&&old&&!old.privateCache&&!old.cached&&!old.stale&&!old.errors?.length&&!force&&Date.now()-old.checked<MONTH_TTL)return old;
   const req=(async()=>{
    if(remoteActive){
      mark(k,{phase:'private',done:0,total:0},g);
      try{
       const reply=await remote(k,a);
       if(g!==generation)return null;
       if(reply&&reply.ok&&validateImportedSnapshot(reply.snapshot,k)&&!reply.stale){
        const value={...minimalSnapshot(reply.snapshot),privateCache:true,retrieved:Date.now(),cached:false,stale:false};
        cache.set(k,value);for(const r of value.results)filesCache.set(stampOf(r.source),r.input);
        mark(k,{phase:'done',done:value.results.length,total:value.results.length},g);
        if(persistent&&a)try{await persistent.save(a,k,{...minimalSnapshot(value),privateCache:true});}catch(e){}
        return value;
       }
       if(reply&&reply.ok)throw Error('La copia privada requiere renovación.');
      }catch(e){
       if(g!==generation)return null;
       if(old&&old.privateCache&&hasRemote()&&Date.now()-old.checked<SNAPSHOT_MAX_AGE){const v={...old,cached:true,stale:true,errors:['Servicio privado no disponible'],retryAfter:0};cache.set(k,v);return v;}
      }
    }
    if(g!==generation)return null;
    let errors=[],sources=[];mark(k,{phase:'folders',done:0,total:0},g);
    try{
     const roots=await listWithTimeout(rootId,'application/vnd.google-apps.folder');
     const collect=async(sector,hint)=>{
       const group=roots.find(x=>norm(x.name).includes(hint));if(!group){errors.push(sector+': carpeta no encontrada');return;}
       const types=await listWithTimeout(group.id,'application/vnd.google-apps.folder');
       await Promise.all(['FIJIS','FTP','FD'].map(async contract=>{
        try{
         const folder=types.find(x=>contract==='FD'?/\bFD\b|EVENTUAL/.test(norm(x.name)):norm(x.name)===contract);
         if(!folder){errors.push(sector+' '+contract+': carpeta no encontrada');return;}
         const top=await listWithTimeout(folder.id);
         const nearby=contract==='FD'?[-1,0,1].map(n=>new Date(target.getFullYear(),target.getMonth()+n,1)).filter(d=>d.getFullYear()>=2027||d.getFullYear()===target.getFullYear()):[new Date(target.getFullYear(),target.getMonth(),1)];
         const years=top.filter(x=>x.mimeType==='application/vnd.google-apps.folder'&&nearby.some(d=>String(x.name).trim()===String(d.getFullYear())));
         let pdfs=[];
         for(const y of years){let children=await listWithTimeout(y.id);let months=children.filter(x=>x.mimeType==='application/vnd.google-apps.folder'&&nearby.some(d=>String(y.name).trim()===String(d.getFullYear())&&monthIndex(x.name)===d.getMonth()+1));for(const m of months)pdfs.push(...(await listWithTimeout(m.id,'application/pdf')).map(f=>({...f,folderYear:Number(y.name),folderMonth:monthIndex(m.name)})));
           pdfs.push(...children.filter(x=>x.mimeType==='application/pdf').map(f=>({...f,folderYear:Number(y.name),folderMonth:monthIndex(f.name)||null}))); // Direct year PDFs may use abbreviated names; actual dates decide.
         }
         pdfs.push(...top.filter(x=>x.mimeType==='application/pdf'&&(!yearIndex(x.name)||nearby.some(d=>yearIndex(x.name)===d.getFullYear()))));
         const seen=new Set();for(const f of pdfs){if(f.mimeType!=='application/pdf'||seen.has(f.id))continue;seen.add(f.id);sources.push({...f,sector,contract});}
        }catch(e){errors.push(sector+' '+contract+': no se pudo consultar la carpeta');}
       }));
     };
     await Promise.all([collect('Rampa','RAMPA'),collect('PAX','ADMINISTRATIV')]);
    }catch(e){errors.push('No se pudo consultar Drive');}
    if(g!==generation)return null;
    let results=[],idx=0,done=0,blocked=Date.now()<downloadBlockedUntil;mark(k,{phase:'pdf',done,total:sources.length},g);
    async function worker(){for(;;){let i=idx++;if(i>=sources.length||g!==generation)return;let source=sources[i];try{let stamp=stampOf(source);let input=filesCache.get(stamp);if(!input){if(blocked||Date.now()<downloadBlockedUntil)throw Error('Drive: descarga aplazada por rechazo temporal');if(!fileRequests.has(stamp))fileRequests.set(stamp,(async()=>{const data=await read(source);let timer;try{const v=await Promise.race([parse(data,source),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Tiempo agotado leyendo PDF')),25000);})]);if(g===generation)filesCache.set(stamp,v);return v;}finally{clearTimeout(timer);}})().finally(()=>{if(g===generation)fileRequests.delete(stamp);}));input=await fileRequests.get(stamp);}
        results[i]={source,input};
      }catch(e){if(e?.driveBlocked){blocked=true;downloadBlockedUntil=Date.now()+BLOCK_MS;}if(!source.folderMonth||source.folderYear===target.getFullYear()&&source.folderMonth===target.getMonth()+1)errors.push(source.sector+' '+source.contract+': '+source.name+' (PDF no interpretable)');results[i]={source,input:null,error:String(e?.message||'No interpretable').slice(0,200)};}finally{done++;mark(k,{phase:'pdf',done,total:sources.length},g);}
    }}
    await worker(); // Serial downloads avoid overloading Google's media endpoint; stop on a common rejection.
    const relevant=results.filter(r=>r.input?r.input.dates.some(d=>d.key.slice(0,7)===k):!r.source.folderMonth||r.source.folderYear===target.getFullYear()&&r.source.folderMonth===target.getMonth()+1);
    if(g!==generation)return null;
    const value={checked:Date.now(),results:relevant,errors,sources:relevant.length,cached:false,stale:false,retryAfter:blocked?downloadBlockedUntil:0};
    // Keep a previously verified snapshot when a transient error prevents complete revalidation.
    // It is explicitly shown as cached/stale, not as newly verified data.
    if(errors.length&&old&&old.results.length&&(old.cached||!old.errors?.length)&&Date.now()-old.checked<SNAPSHOT_MAX_AGE&&old.results.every(r=>r.input)){const fallback={...old,cached:true,stale:true,errors:[...errors],lastAttempt:Date.now(),retryAfter:blocked?downloadBlockedUntil:0};cache.set(k,fallback);mark(k,{phase:'error',done,total:sources.length},g);return fallback;}
    cache.set(k,value);mark(k,{phase:errors.length?'error':'done',done,total:sources.length},g);
    if(persistent&&a&&!errors.length&&relevant.length&&relevant.every(r=>r.input))try{await persistent.save(a,k,minimalSnapshot(value));}catch(e){}
    if(g!==generation)return null;
    // Bound the in-memory working window.
    if(cache.size>5){for(const key of cache.keys())if(key!==k&&cache.size>5)cache.delete(key);}
    if(filesCache.size>100){const retained=new Set([...cache.values()].flatMap(x=>x.results.map(r=>r.source.id+'|'+(r.source.modifiedTime||''))));for(const key of filesCache.keys())if(!retained.has(key))filesCache.delete(key);}
    return value;
   })();requests.set(k,req);try{return await req;}finally{if(requests.get(k)===req)requests.delete(k);}
 }
 async function seed(target,v){
 const k=monthKey(target);
 if(!account||!validateImportedSnapshot(v,k))throw Error('Copia de turnos inválida o caducada.');
 const d=day(target),actual=d?.documents||[];
 if(!actual.length||actual.length!==v.results.length)throw Error('No coincide con el listado actual de PDF publicados.');
 const expected=new Map(actual.map(r=>[r.source.id,r.source]));
 for(const r of v.results){const s=expected.get(r.source.id);if(!s||Date.parse(s.modifiedTime)!==Date.parse(r.source.modifiedTime)||s.sector!==r.source.sector||s.contract!==r.source.contract)throw Error('Los PDF han cambiado desde que se preparó la copia.');}
 const a=account;clear();const value=minimalSnapshot(v);cache.set(k,{...value,cached:true,stale:false});
 for(const r of value.results){filesCache.set(stampOf(expected.get(r.source.id)),r.input);}
 if(persistent)await persistent.save(a,k,value);return day(target);
 }
 function day(target){const x=cache.get(monthKey(target));return x&&(!x.privateCache||hasRemote())?{...dayRecords(x.results,iso(target)),errors:x.errors,checked:x.checked,sources:x.sources,documents:x.results,cached:!!x.cached,stale:!!x.stale,lastAttempt:x.lastAttempt,retryAfter:x.retryAfter||0,privateCache:!!x.privateCache}:null;}
 async function ensure(target,force=false,includePrior=true){let y=prev(target);await month(target,force);if(includePrior&&monthKey(y)!==monthKey(target))await month(y,force);return day(target);}
 async function ensurePrior(target,force=false){const y=prev(target);if(monthKey(y)!==monthKey(target)&&(Date.now()>=downloadBlockedUntil||(hasRemote()&&monthKey(y)>='2027-01')))await month(y,force);return day(y);}
 return {ensure,ensurePrior,day,hydrate,seed,useAccount,progress:d=>progress.get(monthKey(d)),loading:d=>requests.has(monthKey(d)),clear};
}
const api={category,toTurno,dayRecords,createMap,findChange,createLoader:buildLoader,iso,prev,monthKey,reviewKey,reviewTurn,applyReviews,documentHint,manualDocumentKey,makeManualRecord,applyManualRecords,minimalSnapshot,validSnapshot};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CTAPublishedRoster=api;
})(typeof self!=='undefined'?self:globalThis);
/* Bridge to CTA's existing read-only document API and shared-change overlay.
   The original import and personal calendar remain untouched. */
(function(root){
'use strict';
const base=new URL('./',document.currentScript.src),R=root.CTAPublishedRoster;
function makePersistentStore(){
 let dbPromise=null;
 function open(){if(!root.indexedDB)return Promise.reject(Error('Cache no disponible'));if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{let r=root.indexedDB.open('cta-published-roster-v10',1);r.onupgradeneeded=()=>{let db=r.result;if(!db.objectStoreNames.contains('months'))db.createObjectStore('months',{keyPath:'key'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Cache bloqueada'));}).catch(e=>{dbPromise=null;throw e;});return dbPromise;}
 const key=(a,k)=>a+'|'+k;
 const bounded=p=>{let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Cache no disponible')),1500);})]).finally(()=>clearTimeout(timer));};
 async function run(mode,fn){let db=await open();return new Promise((resolve,reject)=>{let tx=db.transaction('months',mode),store=tx.objectStore('months'),result;try{fn(store,x=>result=x);}catch(e){reject(e);return;}tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
 return {
  load:(a,k)=>bounded(run('readonly',(s,set)=>{let r=s.get(key(a,k));r.onsuccess=()=>set(r.result?.value||null);})),
  save:(a,k,value)=>bounded(run('readwrite',s=>{s.put({key:key(a,k),account:a,month:k,checked:value.checked,value});let req=s.getAll();req.onsuccess=()=>{let rows=req.result.filter(x=>x.account===a).sort((a,b)=>b.checked-a.checked);rows.forEach((row,n)=>{if(n>=3||Date.now()-row.checked>48*3600000)s.delete(row.key);});};})),
  removeAccount:a=>bounded(run('readwrite',s=>{let req=s.getAll();req.onsuccess=()=>{for(const r of req.result)if(r.account===a)s.delete(r.key);};}))
 };
}
function init(){
const PRIVATE_ENDPOINT = 'https://script.google.com/macros/s/AKfycbwLvJGnyrwTUa9g9v2uaTJcmxhx6VX0U1iz3QPW7AL4MydgIPvYqYuWPxobC1Gedve7Aw/exec';
const TOKEN_KEY='cta_roster_private_token_v1', BUTTON_STATE='cta-roster-private-v1';
function currentEmail(){try{return String(_ctaSession()?.email||'').trim().toLowerCase();}catch(e){return '';}}
function clearGrant(){try{localStorage.removeItem(TOKEN_KEY);}catch(e){}}
function getGrant(){try{const x=JSON.parse(localStorage.getItem(TOKEN_KEY)||'null'),email=currentEmail();if(!x||!email||x.email!==email||!x.token||x.until<=Date.now()){if(x)clearGrant();return null;}return x;}catch(e){return null;}}
async function postPrivate(body){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),18000);
 try{const r=await fetch(PRIVATE_ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(body),cache:'no-store',signal:ctrl.signal});if(!r.ok)throw Error('Servicio privado no disponible');return await r.json();}finally{clearTimeout(timer);}
}
async function privateRead(month,account){
 const grant=getGrant();if(!grant||grant.email!==String(account).toLowerCase())return null;
 const r=await postPrivate({action:'read',token:grant.token,month});
 if(r.code==='AUTH'){clearGrant();return null;}if(!r.ok&&r.code!=='NOT_PUBLISHED')throw Error('Servicio privado no disponible');return r;
}
let engine;
function getEngine(){return engine??=(async()=>{
  const lib=await import(new URL('pdf.min.mjs',base).href);
  lib.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;
  return lib;
})().catch(err=>{engine=null;throw err;});}
let loader=R.createLoader({
 rootId:ROOT_ID,persistent:makePersistentStore(),remote:privateRead,hasRemote:()=>!!getGrant(),onProgress:(key,value)=>{if(!isOpen()||manual)return;const d=targetDate(root._grupoOffsetDias||0);if(R.monthKey(d)===key&&!loader.day(d))updateBar(d,true);},
 list:(id,mime)=>turnoChildren(id,mime),
 monthIndex:turnoMonthIndex,yearIndex:turnoYear,
 read:async source=>{
   const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),30000);
   try{let r;try{r=await fetch(DRIVE_API+'/files/'+encodeURIComponent(source.id)+'?alt=media&key='+encodeURIComponent(API_KEY),{cache:'default',signal:ctrl.signal});}catch(cause){const e=Error('Drive no entregó la descarga (red o acceso bloqueado)');e.driveBlocked=true;throw e;}if(!r.ok){const e=Error('HTTP '+r.status);e.driveBlocked=[401,403,429,500,502,503,504].includes(r.status);throw e;}const data=await r.arrayBuffer();if(data.byteLength>15000000)throw Error('PDF demasiado grande');const head=new Uint8Array(data.slice(0,5));if(String.fromCharCode(...head)!=='%PDF-')throw Error('Archivo no PDF');return data;}finally{clearTimeout(timeout);}
 },
 parse:async (data,source)=>CTAPDF.parsePages(await CTAPDF.loadPages(await getEngine(),data),CTAParser,source.name)
});
let manual=false,loadSeq=0,busy=false,activeSession='',reviewScope='day',reviewEditing=false,reviewContext='',prewarmed='';
function permittedSession(){
 let session;try{session=_ctaSession();}catch(e){session=null;}
 const email=session&&session.email&&!session.modoPrueba&&session.email!=='prueba@cta.local'?String(session.email):'';
 if(email!==activeSession){if(activeSession&&email!==activeSession)clearGrant();if(loader.useAccount)loader.useAccount(email);else loader.clear();activeSession=email;prewarmed='';}
 return !!email;
}
function reviewStorage(){return 'cta_pdf_review_v1:'+encodeURIComponent(activeSession);}
function loadReviews(){try{return JSON.parse(localStorage.getItem(reviewStorage())||'{}')||{};}catch(e){return {};}}
function storeReview(key,value){if(!permittedSession())return false;try{const rows=loadReviews();if(value)rows[key]=value;else delete rows[key];localStorage.setItem(reviewStorage(),JSON.stringify(rows));return true;}catch(e){return false;}}
function manualStorage(){return 'cta_pdf_manual_v1:'+encodeURIComponent(activeSession);}
function loadManual(){try{return JSON.parse(localStorage.getItem(manualStorage())||'{}')||{};}catch(e){return {};}}
function storeManual(key,rows){if(!permittedSession())return false;try{const all=loadManual();if(rows.length)all[key]=rows;else delete all[key];localStorage.setItem(manualStorage(),JSON.stringify(all));return true;}catch(e){return false;}}
function effectiveDay(d,target){return R.applyManualRecords(R.applyReviews(d,loadReviews()),d?.documents,loadManual(),R.iso(target));}
function targetDate(offset){const now=new Date();now.setDate(now.getDate()+(Number(offset)||0));return now;}
function isOpen(){const panel=document.getElementById('calc-panel');return panel&&panel.classList.contains('show');}
function make(tag,text,css){
 const x=document.createElement(tag);if(text!=null)x.textContent=text;if(css)x.style.cssText=css;return x;
}
function makeButton(text,fn){
 const b=make('button',text,'font-size:11px;padding:5px 8px;line-height:1.25;white-space:normal');b.type='button';b.className='calc-small-btn';b.addEventListener('click',fn);return b;
}
const prettyDate=k=>k.split('-').reverse().join('/');
function matchingSector(r){return typeof _ctaCompSector==='undefined'||_ctaCompSector==='AMBOS'||r.source.sector.toUpperCase()===_ctaCompSector;}
function sourceLink(r){
 const a=make('a','Abrir PDF · '+r.source.name+(r.page?' (pág. '+r.page+')':''),'display:block;color:#93c5fd;overflow-wrap:anywhere;line-height:1.4;margin:3px 0');
 a.href='https://drive.google.com/file/d/'+encodeURIComponent(r.source.id)+'/view'+(r.page?'#page='+r.page:'');a.target='_blank';a.rel='noopener noreferrer';return a;
}
function showReviewEditor(card,r,target){
 if(!permittedSession()||r.identityConflict||card.querySelector('form'))return;
 reviewEditing=true;
 const form=make('form',null,'border:1px solid rgba(148,163,184,.35);padding:8px;margin-top:8px;border-radius:8px');
 let fields=[];const rows=make('div',null,'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px');
 const saved=loadReviews()[R.reviewKey(r)];
 ['Entrada 1','Salida 1','Entrada 2','Salida 2'].forEach((label,i)=>{
   const wrap=make('label',label,'display:flex;flex-direction:column;gap:3px');const field=make('input',null,'width:100%;min-width:0;background:#17243a;color:white;border:1px solid #53667c;padding:5px;border-radius:5px');field.type='time';field.value=(saved?.values||r.printedTimes||[])[i]||'';wrap.appendChild(field);rows.appendChild(wrap);fields.push(field);
 });
 form.appendChild(rows);const box=make('label',' Confirmo que no hay turno de trabajo','display:block;margin:7px 0');const cb=make('input');cb.type='checkbox';cb.checked=saved?.off===true;box.prepend(cb);form.appendChild(box);
 const msg=make('div','Comprueba el PDF antes de guardar. La corrección solo se aplica en este navegador; no modifica el turno oficial ni los cambios compartidos.','color:#fbbf24;font-size:11px;margin:6px 0');form.appendChild(msg);
 const b=make('button','Guardar corrección local','font-size:11px;padding:6px 8px');b.type='submit';b.className='calc-small-btn';form.appendChild(b);
 form.appendChild(makeButton('Cancelar',()=>{reviewEditing=false;form.remove();}));
 form.addEventListener('submit',e=>{e.preventDefault();const values=fields.map(f=>f.value);if(!R.reviewTurn(values,cb.checked)){msg.textContent='Introduce dos horas válidas, o cuatro sin solapamientos, o confirma que no hay turno.';return;}if(!storeReview(R.reviewKey(r),{values,off:cb.checked})){msg.textContent='No se ha podido guardar la corrección local.';return;}reviewEditing=false;updateBar(target);renderCurrent(root._grupoOffsetDias||0);});
 card.appendChild(form);
}
function manualDocReview(container,f,target){
 const key=R.manualDocumentKey(f.source),existing=loadManual()[key]||[];
 const label=make('div',R.documentHint(f.source),'color:#fbbf24;font-size:10px');container.appendChild(label);
 if(f.error){const http=String(f.error).match(/HTTP (\d{3})/);const reason=http?'Drive no ha entregado el PDF (HTTP '+http[1]+'). Puedes abrir el original y reintentar.':/Drive no entregó|descarga aplazada/i.test(f.error)?'Drive ha rechazado o aplazado la descarga automática; el original se puede consultar desde el enlace.':/abort|tiempo agotado|failed to fetch|network/i.test(f.error)?'No se pudo completar la descarga o lectura a tiempo.':'No se pudo interpretar con seguridad.';container.appendChild(make('div',f.error.includes('escaneada')?'No se ha encontrado texto legible en el cuadrante.':reason,'color:#fbbf24'));}
 for(const v of existing){
   const line=make('div',prettyDate(v.date)+' · '+v.name+' · '+(v.off?'Sin turno':v.values.filter(Boolean).join(' – ')), 'margin:5px 0;color:#a7f3d0');
   line.appendChild(makeButton('Quitar corrección local',()=>{if(storeManual(key,existing.filter(x=>x!==v))){reviewEditing=false;updateBar(target);renderCurrent(root._grupoOffsetDias||0);}}));container.appendChild(line);
 }
 container.appendChild(makeButton('Añadir horario verificado del PDF',()=>{
   if(!permittedSession()||container.querySelector('form'))return;reviewEditing=true;
   const form=make('form',null,'border:1px solid rgba(148,163,184,.35);padding:8px;margin-top:8px;border-radius:8px');
   const input=(name,type,value='')=>{let label=make('label',name,'display:block;margin:4px 0');const el=make('input',null,'display:block;width:100%;min-width:0;background:#17243a;color:white;border:1px solid #53667c;padding:5px;border-radius:5px');el.type=type;el.value=value;label.appendChild(el);form.appendChild(label);return el;};
   const date=input('Fecha real impresa','date',R.iso(target)),nomina=input('Nómina tal como figura en PDF','text'),name=input('Nombre completo impreso','text');
   nomina.inputMode='numeric';
   const times=['Entrada 1','Salida 1','Entrada 2','Salida 2'].map(n=>input(n,'time'));
   const lb=make('label',' Confirmo que no hay turno de trabajo','display:block;margin:5px 0');const cb=make('input');cb.type='checkbox';lb.prepend(cb);form.appendChild(lb);
   const msg=make('div','Comprueba el PDF original. Solo se añade a este navegador, no al cuadrante oficial ni a turnos compartidos.','color:#fbbf24;margin:6px 0');form.appendChild(msg);
   const save=make('button','Guardar horario local','font-size:11px;padding:6px');save.type='submit';save.className='calc-small-btn';form.appendChild(save);form.appendChild(makeButton('Cancelar',()=>{reviewEditing=false;form.remove();}));
   form.addEventListener('submit',e=>{e.preventDefault();const record={date:date.value,nomina:nomina.value.trim(),name:name.value.trim(),values:times.map(x=>x.value),off:cb.checked};const v=R.makeManualRecord(f.source,record);if(!v){msg.textContent='Verifica fecha, nómina, nombre y horas antes de guardar.';return;}if(v.date.slice(0,7)!==R.monthKey(target)){msg.textContent='Navega al mes exacto de la fecha para introducirla.';return;}const orig=loader.day(new Date(v.date+'T12:00:00'))?.map.get(v.id);if(orig&&(orig.identityConflict||orig.state==='ok'||orig.official.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase()!==v.official.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase())){msg.textContent='Ya existe un registro identificado. Usa una incidencia concreta; no se sustituye un turno confirmado.';return;}const rows=loadManual()[key]||[];if(!storeManual(key,[...rows.filter(x=>!(x.date===record.date&&x.nomina.replace(/^0+(?=\d)/,'')===v.id)),record])){msg.textContent='No se ha podido guardar.';return;}reviewEditing=false;updateBar(target);renderCurrent(root._grupoOffsetDias||0);});
   container.appendChild(form);
 }));
}
function updateBar(target,pending=false){
 const el=document.getElementById('cta-pdf-roster-status'),badge=document.getElementById('cta-pdf-roster-badge'),toggle=document.getElementById('cta-pdf-roster-mode'),refresh=document.getElementById('cta-pdf-roster-refresh'),errors=document.getElementById('cta-pdf-roster-errors');
 if(!el)return;
 const badgeSet=(text,color,title)=>{if(badge){badge.textContent=text;badge.style.color=color;badge.title=title||text;}};
 toggle.textContent=manual?'📄 Usar PDF automáticos':'📥 Usar Excel manual';
 refresh.disabled=manual||pending||((loader.day(target)?.retryAfter||0)>Date.now());toggle.setAttribute('aria-pressed',String(manual));
 if(manual){errors.hidden=true;errors.textContent='';el.textContent='Excel importado manualmente · conserva la información local';el.style.color='var(--gray)';badgeSet('Excel','var(--gray)','Modo Excel manual');return;}
 const d=loader.day(target);
 if(!d){errors.hidden=true;errors.textContent='';const p=loader.progress?.(target);el.textContent=p?.phase==='private'?'Cargando turnos privados…':p?.phase==='pdf'&&p.total?'Leyendo '+p.done+'/'+p.total+' PDF publicados…':pending?'Buscando PDF publicados en Drive…':'Buscando PDF para la fecha seleccionada…';el.style.color='var(--gray)';badgeSet(p?.total?'PDF '+p.done+'/'+p.total:'PDF…','var(--gray)',el.textContent);return;}
 const context=R.iso(target)+'|'+(typeof _ctaCompSector!=='undefined'?_ctaCompSector:'AMBOS');if(context!==reviewContext){reviewEditing=false;reviewContext=context;}
 const reviews=loadReviews(),effective=effectiveDay(d,target),vals=[...effective.map.values()],verified=vals.filter(x=>x.state==='ok').length,doubts=vals.filter(x=>x.state==='unknown').length;
 const todayGroups=d.groups.length;
 const planned=sector=>vals.filter(x=>x.source.sector===sector&&x.state==='ok'&&x.turn?.e1&&!x.turn.disponibilidadNoConfirmada&&!x.turn.noVieneInterrogacion).length;
 let parts=[prettyDate(R.iso(target)),...(d.privateCache?['Turnos privados']:[]),d.files+' PDF del día · '+todayGroups+'/6 colectivos',planned('Rampa')+' con horario Rampa · '+planned('PAX')+' con horario PAX'];
 if(doubts+d.mismatches)parts.push((doubts+d.mismatches)+' por revisar');
 const localCount=vals.filter(x=>x.reviewed).length;if(localCount)parts.push(localCount+' corregidos localmente');
 if(d.errors.length)parts.push(d.errors.length+' PDF/carpetas sin leer');
 if(d.retryAfter>Date.now())parts.push('Drive no permite descargar ahora · reintento desde '+new Date(d.retryAfter).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}));
 if(R.monthKey(R.prev(target))!==R.monthKey(target)&&!loader.day(R.prev(target)))parts.push('madrugada anterior pendiente');
 if(d.cached)parts.push('Guardado '+new Date(d.checked).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'})+(d.stale?' · no se pudo actualizar':d.privateCache?' · verificando servicio privado':' · verificando Drive'));else if(d.privateCache)parts.push('Copia comprobada '+new Date(d.checked).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'}));
 if(pending&&!d.cached&&!(d.retryAfter>Date.now()))parts.push('actualizando…');
 el.textContent=parts.join(' · ');el.style.color=d.errors.length||doubts||d.mismatches||todayGroups<6?'#fbbf24':'#4ade80';
 const pdfRead=d.documents.filter(x=>x.input).length,pdfTotal=d.documents.length,issueCount=doubts+d.mismatches+d.errors.length;
 if(d.stale)badgeSet('⚠ Guardado','#fbbf24',el.textContent);else if(d.cached)badgeSet('↻ Guardado','#93c5fd',el.textContent);else if(d.errors.length&&!pdfRead)badgeSet(getGrant()?'⚠ Reintentar':'🔒 Vincular','#fbbf24',el.textContent);else badgeSet((issueCount?'⚠ ':'✓ ')+pdfRead+'/'+pdfTotal+' PDF'+(issueCount?' · '+issueCount:''),el.style.color,el.textContent);
 if(reviewEditing)return;
 let open=errors.open,docsOpen=errors.querySelector('details')?.open||false;errors.textContent='';errors.hidden=false;errors.open=open;
 const summary=make('summary','Comprobar documentos e incidencias','cursor:pointer;font-size:11px;padding:5px 0;color:#93c5fd');errors.appendChild(summary);
 const detail=make('div',null,'font-size:11px;line-height:1.35;padding:3px;color:#cbd5e1');
 const docDetails=make('details');docDetails.open=docsOpen;docDetails.appendChild(make('summary','PDF leídos ('+d.documents.filter(x=>x.input).length+'/'+d.documents.length+')','cursor:pointer;color:#a5b4fc;margin:3px 0'));
 for(const f of d.documents){if(!matchingSector(f))continue;const line=make('div',null,'padding:4px 0;border-bottom:1px solid rgba(148,163,184,.15)');line.appendChild(sourceLink({source:f.source}));if(f.input){const ds=f.input.dates;line.appendChild(make('div',prettyDate(ds[0].key)+' a '+prettyDate(ds.at(-1).key)+' · '+f.input.employees.length+' empleados'+(ds.some(x=>x.key===R.iso(target))?' · incluye este día':'')));}else manualDocReview(line,f,target);docDetails.appendChild(line);}
 detail.appendChild(docDetails);
 detail.appendChild(make('div','Los recuentos anteriores son horarios del PDF antes de aplicar cambios de turno y filtros. Las celdas vacías son no operativas; las incidencias tampoco cuentan como presencia.','font-size:10px;color:var(--gray);margin:5px 0'));
 let scope=make('div',null,'display:flex;gap:5px;margin:5px 0');for(const [v,label] of [['day','Este día'],['month','Todo el mes']]){let b=makeButton(label,()=>{reviewScope=v;updateBar(target);});b.classList.toggle('active',reviewScope===v);scope.appendChild(b);}detail.appendChild(scope);
 let rows=[];
 const dates=reviewScope==='month'?Array.from({length:new Date(target.getFullYear(),target.getMonth()+1,0).getDate()},(_,i)=>new Date(target.getFullYear(),target.getMonth(),i+1)):[target];
 for(let date of dates){const day=loader.day(date);if(!day)continue;for(let r of day.map.values()){if(r.state==='unknown'&&matchingSector(r))rows.push(r);}}
 let pendingRows=rows.filter(r=>!reviews[R.reviewKey(r)]).length;
 detail.appendChild(make('div',rows.length?pendingRows+' incidencias pendientes · '+(rows.length-pendingRows)+' revisadas':d.errors.length?'Hay PDF sin leer; aún no se pueden evaluar todas las celdas':'Sin incidencias en este alcance','font-weight:600;margin:6px 0;color:'+(pendingRows||d.errors.length?'#fbbf24':'#4ade80')));
 if(d.errors.length){const folderErrors=d.errors.filter(x=>!String(x).includes('(PDF no interpretable)'));for(const err of folderErrors)detail.appendChild(make('div',err,'color:#fbbf24'));if(d.documents.some(x=>!x.input))detail.appendChild(make('div','Hay archivos no interpretados: comprueba la lista PDF leídos. No se asignan fechas inventadas.','color:#fbbf24'));}
 const list=make('div',null,'max-height:360px;overflow:auto;overscroll-behavior:contain');
 for(const r of rows){
   const key=R.reviewKey(r),saved=reviews[key],card=make('div',null,'padding:7px;border-radius:8px;margin:4px 0;background:rgba(148,163,184,.08);border:1px solid rgba(148,163,184,.15)');
   card.appendChild(make('div',prettyDate(r.date)+' · '+r.category,'font-size:10px;color:#93c5fd'));
   card.appendChild(make('div',r.official,'font-size:12px;font-weight:600'));
   card.appendChild(make('div',saved?'✓ Revisado en este dispositivo':r.reason||'Horario sin confirmar','color:'+(saved?'#4ade80':'#fbbf24')));
   if(r.printedTimes?.length)card.appendChild(make('div','Horas impresas: '+r.printedTimes.join(' · ')));
   for(const ref of r.references||[])card.appendChild(sourceLink(ref));
   if(r.date!==R.iso(target))card.appendChild(makeButton('Ir a este día',()=>{reviewEditing=false;reviewScope='day';let x=new Date(r.date+'T12:00:00');root._grupoOffsetDias=Math.round((x-new Date(new Date().getFullYear(),new Date().getMonth(),new Date().getDate(),12))/86400000);refrescarCompanerosPanel(root._grupoOffsetDias,false);}));
   if(!r.identityConflict){card.appendChild(makeButton(saved?'Editar corrección local':'Revisar / corregir',()=>showReviewEditor(card,r,target)));if(saved)card.appendChild(makeButton('Deshacer',()=>{if(storeReview(key,null)){reviewEditing=false;updateBar(target);renderCurrent(root._grupoOffsetDias||0);}}));}
   list.appendChild(card);
 }
 detail.appendChild(list);errors.appendChild(detail);
}
function renderCurrent(offset){
 if(!isOpen()||Number(root._grupoOffsetDias||0)!==Number(offset||0))return;
 if(root._grupoVistaHoras)renderCompanerosTimeline(offset,false);else renderCompanerosDia(offset,false);
}
async function syncOffset(offset,force=false){
 const target=targetDate(offset);
 if(reviewEditing&&force)reviewEditing=false;
 if(manual){updateBar(target);return;}
 if(!isOpen())return;
 // No new reads on the sign-in screen; use the existing authorised CTA session.
 if(!permittedSession()){const el=document.getElementById('cta-pdf-roster-status'),b=document.getElementById('cta-pdf-roster-badge');if(el)el.textContent='Inicia sesión para consultar turnos publicados.';if(b){b.textContent='Inicia sesión';b.style.color='#fbbf24';}return;}
 const seq=++loadSeq;busy=true;updateBar(target,true);
 try{
  // Existing shared changes always remain the final overlay; no writes here.
  const prior=R.prev(target);
  if(loader.hydrate){await Promise.all([loader.hydrate(target),...(R.monthKey(prior)!==R.monthKey(target)?[loader.hydrate(prior)]:[])]);if(seq===loadSeq&&Number(root._grupoOffsetDias||0)===Number(offset||0)){updateBar(target,true);renderCurrent(offset);}}
  if(typeof cargarCambiosTurnosCompartidos==='function'){cargarCambiosTurnosCompartidos(target.getFullYear(),false);if(prior.getFullYear()!==target.getFullYear())cargarCambiosTurnosCompartidos(prior.getFullYear(),false);}
  await loader.ensure(target,force,false);
  if(seq===loadSeq&&Number(root._grupoOffsetDias||0)===Number(offset||0)){updateBar(target);renderCurrent(offset);}
  if(R.monthKey(prior)!==R.monthKey(target)){await loader.ensurePrior(target,force);}
 }catch(e){console.warn('Lectura de PDF de CTA no disponible');}
 finally{if(seq===loadSeq){busy=false;if(Number(root._grupoOffsetDias||0)===Number(offset||0)){updateBar(target);renderCurrent(offset);}}}
}
root._ctaPdfMapParaDia=function(target,identity=false){
 if(manual)return null;
 if(!permittedSession())return identity?null:{};
 let day=effectiveDay(loader.day(target),target),old=effectiveDay(loader.day(R.prev(target)),R.prev(target));
 // For the view, never silently pull a different year's month from the legacy import.
 if(!day)return identity?null:{}; // Never show only yesterday's overnight shift while today's PDFs are loading.
 if(identity&&!(day?.map.size||old?.map.size))return null;
 return R.createMap(day,old,target,formatNombre);
};
root._ctaPdfSyncForOffset=syncOffset;
root._ctaPdfUsaManual=()=>manual;
root._ctaPdfToggleManual=function(){reviewEditing=false;manual=!manual;let o=root._grupoOffsetDias||0;loadSeq++;busy=false;updateBar(targetDate(o));renderCurrent(o);if(!manual)syncOffset(o,false);};
let linkButton=null,authBox=null,authStatus=null,googleHolder=null;
 function refreshLink(){if(linkButton)linkButton.textContent=getGrant()?'🔒 Turnos privados conectados':'🔒 Vincular turnos privados';}
 function openPrivate(){
  if(!permittedSession()||!authBox)return;
  ctaCompToggleExtras(true);authBox.hidden=false;
  if(getGrant()){authStatus.textContent='Conectado. Se consultará la copia privada actualizada.';return;}
  authStatus.textContent='Confirma tu cuenta Google una sola vez en este dispositivo.';
  let tries=0;
  function showGoogle(){
   if(root.google?.accounts?.id&&typeof initGoogle==='function'){
    initGoogle();googleHolder.replaceChildren();root.google.accounts.id.renderButton(googleHolder,{theme:'outline',size:'medium',text:'signin_with',width:230,state:BUTTON_STATE});
   }else if(++tries<30)setTimeout(showGoogle,200);else authStatus.textContent='Google no está disponible. Recarga la página y vuelve a intentarlo.';
  }
  showGoogle();
 }
 root._ctaPrivateRosterCredential=function(response){
  if(response?.state!==BUTTON_STATE)return false;
  (async()=>{
   if(!permittedSession()||!response.credential)return;
   try{
    authStatus.textContent='Verificando acceso privado…';
    const result=await postPrivate({action:'authorize',credential:response.credential});
    if(!result.ok||!result.token||String(result.email||'').toLowerCase()!==currentEmail())throw Error('Cuenta no autorizada para las pruebas.');
    localStorage.setItem(TOKEN_KEY,JSON.stringify({email:currentEmail(),token:result.token,until:Date.now()+Math.min(Number(result.expiresIn)||0,604800)*1000-60000}));
    refreshLink();authBox.hidden=true;loader.clear();loadSeq++;busy=false;manual=false;prewarmed='';syncOffset(root._grupoOffsetDias||0,true);
   }catch(e){authStatus.textContent='No se ha podido vincular. Comprueba que has elegido la cuenta autorizada.';}
  })();
  return true;
 };
 root._ctaPrivateRosterClear=function(){clearGrant();loader.useAccount('');};
 root._ctaPdfForceRefresh=function(){const d=loader.day(targetDate(root._grupoOffsetDias||0));if(!getGrant()&&d&&d.errors.length&&!d.files){openPrivate();return;}syncOffset(root._grupoOffsetDias||0,true);};
 const extra=document.querySelector('#cta-comp-extras .cta-comp-extra-grid');
 if(extra){
  linkButton=makeButton('🔒 Vincular turnos privados',openPrivate);linkButton.id='cta-private-connect';extra.appendChild(linkButton);
  authBox=make('div',null,'padding:6px;border:1px solid rgba(148,163,184,.3);border-radius:8px;margin:6px 0');authBox.hidden=true;
  authStatus=make('div','Confirma tu cuenta Google.','font-size:11px;color:#93c5fd;margin-bottom:5px');authBox.appendChild(authStatus);googleHolder=make('div');authBox.appendChild(googleHolder);
  authBox.appendChild(makeButton('Cerrar',()=>{authBox.hidden=true;}));extra.after(authBox);refreshLink();
 }
root._ctaPdfFindCambio=R.findChange;
root._ctaPdfEmptyMessage=function(){if(manual)return '📋 Importa el Excel del grupo primero';const date=targetDate(root._grupoOffsetDias||0),d=loader.day(date);if(d&&d.errors.length&&!d.files)return !getGrant()?'⚠ Drive no ha entregado los PDF. Pulsa Reintentar y vincula los turnos privados con Google (solo una vez).':'⚠ No se han podido actualizar los turnos. Consulta Más.';if(d&&!d.files)return '📄 No hay PDF publicados para esta fecha.';return '📄 Cargando turnos publicados. Se mostrarán en cuanto estén leídos.';};
async function prewarm(){if(manual||!permittedSession())return;const date=targetDate(0),key=activeSession+'|'+R.monthKey(date);if(prewarmed===key)return;prewarmed=key;try{if(loader.hydrate)await loader.hydrate(date);await loader.ensure(date,false,false);if(isOpen()&&Number(root._grupoOffsetDias||0)===0){updateBar(date);renderCurrent(0);}}catch(e){}}
 setTimeout(prewarm,100);setInterval(prewarm,15000);
 setInterval(()=>{if(isOpen()&&!manual&&!busy&&!reviewEditing)syncOffset(root._grupoOffsetDias||0,false);},120000);
}
let attempts=0,started=false,timer=null;
function start(){if(started)return;if(root.__ctaStorageBooted&&typeof ROOT_ID!=='undefined'&&typeof turnoChildren==='function'){started=true;init();if(document.getElementById('calc-panel')?.classList.contains('show'))root._ctaPdfSyncForOffset(root._grupoOffsetDias||0,false);return;}if(++attempts<600){if(!timer)timer=setTimeout(()=>{timer=null;start();},100);}else{const el=document.getElementById('cta-pdf-roster-status'),b=document.getElementById('cta-pdf-roster-badge');if(el)el.textContent='No se ha podido iniciar la lectura automática. Pulsa Reintentar.';if(b){b.textContent='⚠ Reintentar';b.style.color='#fbbf24';}}}
root._ctaPdfForceRefresh=()=>{attempts=0;start();};start();
})(window);


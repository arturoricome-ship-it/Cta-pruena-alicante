/* CTA: vacaciones por ejercicio de devengo; los días siguen siendo "vacaciones".
   El abono de arrastre es separado del trabajo y configurable por el empleado. */
(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.CTAVac=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  var months=['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
  function integer(v,min,max,fallback){return typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max?v:fallback;}
  function origin(day,year){
    return day&&day.tipo==='vacaciones'?integer(day.vacOriginYear,1900,year,year):year;
  }
  function isCarry(day,year){return !!day&&day.tipo==='vacaciones'&&origin(day,year)<year;}
  function duration(e,s){
    var a=/^(\d{1,2}):([0-5]\d)$/.exec(e||''),b=/^(\d{1,2}):([0-5]\d)$/.exec(s||'');
    if(!a||!b||+a[1]>23||+b[1]>23)return 0;
    var n=+b[1]*60+ +b[2]-(+a[1]*60+ +a[2]);return n<0?n+1440:n;
  }
  function dayMinutes(day){if(!day)return 0;var m=duration(day.e1,day.s1)+duration(day.e2,day.s2);return m>0?m:Math.max(0,Math.round((Number(day.total)||0)*60));}
  function settings(value,year){
    var cfg={annualDays:30,carry:{}},raw=value;
    if(typeof value==='string'){try{raw=JSON.parse(value);}catch(e){raw=null;}}
    if(!raw||typeof raw!=='object')return cfg;
    cfg.annualDays=integer(raw.annualDays,0,366,30);
    Object.keys(raw.carry||{}).forEach(function(y){
      var rec=raw.carry[y],n=Number(y);if(!rec||!Number.isInteger(n)||n<1900||n>=year)return;
      cfg.carry[n]={days:integer(rec.days,0,366,0),fallbackMinutes:integer(rec.fallbackMinutes,0,1440,480)};
    });
    return cfg;
  }
  function credit(day,year,cfg){
    if(!isCarry(day,year))return 0;
    var manual=integer(day.vacCreditMinutes,0,1440,null);
    if(manual!==null)return manual;
    var actual=dayMinutes(day);if(actual>0)return actual;
    var rec=(cfg&&cfg.carry||{})[origin(day,year)];
    return rec?rec.fallbackMinutes:0; // sin horas ni saldo configurado, no inventar horas
  }
  function summary(data,year,cfg,override){
    cfg=settings(cfg,year);var current=0,carry={},creditedMinutes=0,unknown=0;
    Object.keys(cfg.carry).forEach(function(y){carry[y]={days:cfg.carry[y].days,used:0,remaining:cfg.carry[y].days,credit:0};});
    months.forEach(function(m,i){
      var md=(data||{})[m]||{};var max=new Date(year,i+1,0).getDate();
      Object.keys(md).forEach(function(d){
        var n=Number(d),day=md[d];if(!Number.isInteger(n)||n<1||n>max||!day||day.tipo!=='vacaciones')return;
        if(!isCarry(day,year)){current++;return;}
        var y=origin(day,year),v=carry[y]||(carry[y]={days:null,used:0,remaining:null,credit:0}),c=credit(day,year,cfg);
        v.used++;v.credit+=c;creditedMinutes+=c;
        if(v.days!==null)v.remaining=v.days-v.used;
        if(!cfg.carry[y]&&integer(day.vacCreditMinutes,0,1440,null)===null&&!dayMinutes(day))unknown++;
      });
    });
    var manual=override!==null&&override!==undefined&&String(override).trim()!==''?Number(override):null;
    var used=integer(manual,0,366,current);
    return {annualDays:cfg.annualDays,autoUsed:current,used:used,remaining:Math.max(0,cfg.annualDays-used),carry:carry,creditedMinutes:creditedMinutes,unknown:unknown};
  }
  function setOrigin(day,year,source,manual){
    var out=Object.assign({},day);
    delete out.vacOriginYear;delete out.vacCreditMinutes;
    if(out.tipo==='vacaciones'&&Number.isInteger(source)&&source>=1900&&source<year){
      out.vacOriginYear=source;
      if(integer(manual,0,1440,null)!==null)out.vacCreditMinutes=manual;
    }
    return out;
  }
  function preserve(previous,next,year){
    if(isCarry(previous,year)&&next&&next.tipo==='vacaciones')return setOrigin(next,year,origin(previous,year),previous.vacCreditMinutes);
    return next;
  }
  function parseHours(text){
    if(text===null||text===undefined||String(text).trim()==='')return null;
    var s=String(text).trim().replace(',','.'),m=/^(\d{1,2}):([0-5]\d)$/.exec(s);
    var n=m?+m[1]*60+ +m[2]:/^\d{1,2}(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*60):NaN;
    return Number.isInteger(n)&&n>=0&&n<=1440?n:NaN;
  }
  function formatMinutes(n){return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');}
  return {months:months,origin:origin,isCarry:isCarry,dayMinutes:dayMinutes,settings:settings,credit:credit,summary:summary,setOrigin:setOrigin,preserve:preserve,parseHours:parseHours,formatMinutes:formatMinutes};
});

/* CTA: vacaciones por ejercicio de devengo; los días siguen siendo "vacaciones".
   Solo se separan los días por ejercicio. Ninguna vacación suma al contador. */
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
  function settings(value,year){
    var cfg={annualDays:30,carry:{}},raw=value;
    if(typeof value==='string'){try{raw=JSON.parse(value);}catch(e){raw=null;}}
    if(!raw||typeof raw!=='object')return cfg;
    cfg.annualDays=integer(raw.annualDays,0,366,30);
    Object.keys(raw.carry||{}).forEach(function(y){
      var rec=raw.carry[y],n=Number(y);if(!rec||!Number.isInteger(n)||n<1900||n>=year)return;
      cfg.carry[n]={days:integer(rec.days,0,366,0)};
    });
    return cfg;
  }
  function summary(data,year,cfg,override){
    cfg=settings(cfg,year);var current=0,carry={};
    Object.keys(cfg.carry).forEach(function(y){carry[y]={days:cfg.carry[y].days,used:0,remaining:cfg.carry[y].days};});
    months.forEach(function(m,i){
      var md=(data||{})[m]||{};var max=new Date(year,i+1,0).getDate();
      Object.keys(md).forEach(function(d){
        var n=Number(d),day=md[d];if(!Number.isInteger(n)||n<1||n>max||!day||day.tipo!=='vacaciones')return;
        if(!isCarry(day,year)){current++;return;}
        var y=origin(day,year),v=carry[y]||(carry[y]={days:null,used:0,remaining:null});
        v.used++;
        if(v.days!==null)v.remaining=v.days-v.used;
      });
    });
    var manual=override!==null&&override!==undefined&&String(override).trim()!==''?Number(override):null;
    var used=integer(manual,0,366,current);
    return {annualDays:cfg.annualDays,autoUsed:current,used:used,remaining:Math.max(0,cfg.annualDays-used),carry:carry};
  }
  function setOrigin(day,year,source){
    var out=Object.assign({},day);
    delete out.vacOriginYear;delete out.vacCreditMinutes;
    if(out.tipo==='vacaciones'&&Number.isInteger(source)&&source>=1900&&source<year){
      out.vacOriginYear=source;
    }
    return out;
  }
  function preserve(previous,next,year){
    if(isCarry(previous,year)&&next&&next.tipo==='vacaciones')return setOrigin(next,year,origin(previous,year));
    return next;
  }
  return {months:months,origin:origin,isCarry:isCarry,settings:settings,summary:summary,setOrigin:setOrigin,preserve:preserve};
});

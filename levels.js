(function(){
'use strict';
var X=window.SIG;
if(!X||!X.idxResolved||!X.ld||!$id('tHome'))return;
function $id(i){return document.getElementById(i)}
var $=$id,f2=X.f2,esc=X.esc,ld=X.ld,sv=X.sv;
function sleep(ms){return new Promise(function(r){setTimeout(r,ms)})}
function sc(){return typeof window.SIG_DELAY==='number'?window.SIG_DELAY/450:1}
function mins(t){return (+t.slice(0,2))*60+(+t.slice(3))}

/* ================= pure maths (test kiya hua) ================= */
function pivots(H,L,C){var P=(H+L+C)/3;return {P:P,R1:2*P-L,S1:2*P-H,R2:P+(H-L),S2:P-(H-L),R3:H+2*(P-L),S3:L-2*(H-P),BC:(H+L)/2,TC:2*P-(H+L)/2}}
function dayOf(cs){var H=-1e18,L=1e18;cs.forEach(function(c){H=Math.max(H,c.h);L=Math.min(L,c.l)});return {H:H,L:L,C:cs[cs.length-1].c,O:cs[0].o}}
function roundStep(p){return p>40000?500:(p>15000?100:(p>5000?50:10))}
function levelsFrom(prev){
 var pv=pivots(prev.H,prev.L,prev.C),out=[],st=roundStep(prev.C);
 [['P',pv.P],['R1',pv.R1],['R2',pv.R2],['R3',pv.R3],['S1',pv.S1],['S2',pv.S2],['S3',pv.S3],['TC',pv.TC],['BC',pv.BC],['PDH',prev.H],['PDL',prev.L],['PDC',prev.C]].forEach(function(a){out.push({k:a[0],y:a[1]})});
 var base=Math.round(prev.C/st)*st;
 for(var i=-3;i<=3;i++)out.push({k:'Round',y:base+i*st});
 return out;
}
/* level par pehla "chhuna": upar se aaya to support (bounce = upar), neeche se aaya to resistance (bounce = neeche) */
function react(cs,L,tol,move,look){
 for(var i=1;i<cs.length;i++){
  var pc=cs[i-1].c,above=pc>L;
  if(Math.abs(pc-L)/L<tol)continue;
  var touched=above?cs[i].l<=L*(1+tol):cs[i].h>=L*(1-tol);
  if(!touched)continue;
  var dir=above?1:-1,okT=L*(1+dir*move),badT=L*(1-dir*move),res='none',fav=0;
  /* chhune wali candle ki apni high/low "pehle" ki ho sakti hai, isliye usse bounce nahi ginte; sirf uska close dekhte hain */
  if(dir>0?cs[i].c<=badT:cs[i].c>=badT)res='break';
  for(var j=i+1;j<cs.length&&j<=i+look;j++){
   var f=dir>0?(cs[j].h-L)/L:(L-cs[j].l)/L;if(f>fav)fav=f;
   if(res==='none'){
    if(dir>0){if(cs[j].l<=badT)res='break';else if(cs[j].h>=okT)res='bounce'}
    else{if(cs[j].h>=badT)res='break';else if(cs[j].l<=okT)res='bounce'}
   }
  }
  return {i:i,side:above?'support':'resistance',res:res,fav:fav*100};
 }
 return null;
}
var TOL=0.0006,MOVE=0.002,LOOK=12;
function typeStats(days){
 var st={},ctrl={n:0,b:0,k:0,fav:0};
 for(var d=1;d<days.length;d++){
  var prev=dayOf(days[d-1]),lv=levelsFrom(prev);
  lv.forEach(function(l){
   var s=st[l.k]=st[l.k]||{n:0,b:0,k:0,fav:0,cb:0,ck:0};
   var r=react(days[d],l.y,TOL,MOVE,LOOK);
   if(r){s.n++;s.fav+=r.fav;if(r.res==='bounce')s.b++;else if(r.res==='break')s.k++}
   [-0.0015,0.0015].forEach(function(o){var q=react(days[d],l.y*(1+o),TOL,MOVE,LOOK);if(!q)return;ctrl.n++;ctrl.fav+=q.fav;if(q.res==='bounce'){ctrl.b++;s.cb++}else if(q.res==='break'){ctrl.k++;s.ck++}});
  });
 }
 return {st:st,ctrl:ctrl};
}
function rate(s){return s&&(s.b+s.k)>0?s.b/(s.b+s.k)*100:null}
function crate(s){return s&&(s.cb+s.ck)>0?s.cb/(s.cb+s.ck)*100:null}
/* paas-paas ke levels ko ek zone me jodo; jitne alag tarah ke level milte hain utna mazboot */
function cluster(levels,tolPct){
 var a=levels.slice().sort(function(p,q){return p.y-q.y}),zones=[];
 a.forEach(function(l){
  var z=zones[zones.length-1];
  if(z&&Math.abs(l.y-z.y)/z.y*100<=tolPct){z.items.push(l);z.y=z.items.reduce(function(s,q){return s+q.y},0)/z.items.length}
  else zones.push({y:l.y,items:[l]});
 });
 return zones.map(function(z){var tags=[];z.items.forEach(function(q){if(tags.indexOf(q.k)<0)tags.push(q.k)});return {y:z.y,tags:tags,n:tags.length}});
}

/* ================= data (rate-limit samajhdaar) ================= */
var BASE='https://apiconnect.angelbroking.com',RL={gap:600,last:0};
function hdrs(){return {'Content-Type':'application/json','Accept':'application/json','X-UserType':'USER','X-SourceID':'WEB','X-ClientLocalIP':'127.0.0.1','X-ClientPublicIP':X.S.pubIp||'127.0.0.1','X-MACAddress':'00:00:00:00:00:00','X-PrivateKey':ld('sig_key',''),'Authorization':'Bearer '+X.S.jwt}}
async function post(body){
 var url=BASE+'/rest/secure/angelbroking/historical/v1/getCandleData',cap=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.CapacitorHttp;
 if(cap&&cap.request){var r=await cap.request({url:url,method:'POST',headers:hdrs(),data:body}),d=r.data,raw='';if(typeof d==='string'){raw=d;try{d=JSON.parse(d)}catch(e){d=null}}return {status:r.status,json:(d&&typeof d==='object')?d:null,raw:raw}}
 var res=await fetch(url,{method:'POST',headers:hdrs(),body:JSON.stringify(body)}),tx='',j=null;try{tx=await res.text();j=JSON.parse(tx)}catch(e){}
 return {status:res.status,json:j,raw:tx};
}
async function req(token,from,to){
 var err=null;
 for(var k=0;k<7;k++){
  var w=RL.last+RL.gap*sc()-Date.now();if(w>0)await sleep(w);RL.last=Date.now();
  var r=await post({exchange:'NSE',symboltoken:String(token),interval:'FIVE_MINUTE',fromdate:from+' 09:15',todate:to+' 15:30'}),j=r.json;
  if(j&&(j.status===true||j.success===true))return j.data||[];
  var msg=((j&&j.message)||'')+' '+((j&&(j.errorcode||j.errorCode))||'')+' '+(j?'':String(r.raw||'').slice(0,100));
  err=new Error(msg.trim()||('HTTP '+r.status));
  if(r.status===429||r.status===403||/access rate|exceeding|rate limit|too many|AB1004/i.test(msg)){RL.gap=Math.min(2500,Math.max(RL.gap,800)*1.5);await sleep(Math.min(20000,2500*Math.pow(1.7,k))*sc());continue}
  throw err;
 }
 throw err;
}
function parse(rows){return rows.map(function(r){return {d:String(r[0]).slice(0,10),t:String(r[0]).slice(11,16),o:+r[1],h:+r[2],l:+r[3],c:+r[4],v:+r[5]}})}
function idbOpen(){return new Promise(function(res,rej){var r=indexedDB.open('sig_lv',1);r.onupgradeneeded=function(){r.result.createObjectStore('c')};r.onsuccess=function(){res(r.result)};r.onerror=function(){rej(r.error)}})}
async function cget(k){try{var d=await idbOpen();return await new Promise(function(r){var q=d.transaction('c').objectStore('c').get(k);q.onsuccess=function(){r(q.result)};q.onerror=function(){r(null)}})}catch(e){return null}}
async function cset(k,v){try{var d=await idbOpen();await new Promise(function(r){var tx=d.transaction('c','readwrite');tx.objectStore('c').put(v,k);tx.oncomplete=r;tx.onerror=r})}catch(e){}}
async function loadDays(token,nDays){
 var td=X.ymd(X.istNow()),from=X.addDays(td,-Math.round(nDays*1.5+6)),all=[],a=from;
 while(a<=td){
  var b=X.addDays(a,29);if(b>td)b=td;
  var key='lv|'+token+'|'+a+'|'+b,rows=b<td?await cget(key):null;
  if(!rows){rows=await req(token,a,b);if(b<td&&rows.length)await cset(key,rows)}
  all=all.concat(parse(rows));a=X.addDays(b,1);
 }
 var by={};all.forEach(function(c){(by[c.d]=by[c.d]||[]).push(c)});
 var nowT=X.hm(X.istNow()),ds=Object.keys(by).sort();
 ds.forEach(function(d){by[d].sort(function(p,q){return p.t<q.t?-1:1});if(d===td)by[d]=by[d].filter(function(c){return X.addMin(c.t,5)<=nowT})});
 return ds.filter(function(d){return by[d].length>=(d===td?1:40)}).slice(-nDays).map(function(d){return by[d]});
}
/* kal ke dino ke swing high/low (6 candle dono taraf se bade) */
function swings(days){
 var out=[],cs=[];days.forEach(function(d){cs=cs.concat(d)});
 for(var i=6;i<cs.length-6;i++){
  var hi=true,lo=true;for(var j=1;j<=6;j++){if(cs[i].h<cs[i-j].h||cs[i].h<=cs[i+j].h)hi=false;if(cs[i].l>cs[i-j].l||cs[i].l>=cs[i+j].l)lo=false}
  if(hi)out.push({k:'Swing',y:cs[i].h});if(lo)out.push({k:'Swing',y:cs[i].l});
 }
 return out;
}

/* ================= UI ================= */
var host=$('tHome'),card=document.createElement('div');card.className='card';card.id='lvCard';
card.innerHTML='<b>📍 Support / Resistance</b><div class="chips" id="lvIt" style="margin-top:6px"></div><button id="lvGo" style="margin-top:8px">Levels nikalo</button><div id="lvSt" class="mu"></div><div id="lvOut"></div>';
var after=host.querySelector('#hFeed');after=after&&after.parentNode&&after.parentNode.parentNode?after.parentNode:null;
if(after&&after.parentNode)after.parentNode.insertBefore(card,after);else host.appendChild(card);
var cur=null;
function chips(){
 var h='';X.idxResolved().filter(function(x){return x.sym!=='India VIX'}).forEach(function(x){h+='<button class="chip'+(cur&&cur.sym===x.sym?' on':'')+'" data-li="'+esc(x.sym)+'">'+esc(x.sym)+'</button>'});
 $('lvIt').innerHTML=h;
 Array.prototype.forEach.call($('lvIt').querySelectorAll('[data-li]'),function(b){b.onclick=function(){cur=X.idxResolved().filter(function(q){return q.sym===b.getAttribute('data-li')})[0];chips();run()}});
}
function fmtRate(tags,ts){
 var parts=[];tags.forEach(function(t){var s=ts.st[t];if(!s||s.b+s.k<10)return;parts.push(t+' '+f2(rate(s))+'% (n='+(s.b+s.k)+')')});
 return parts.join(', ');
}
async function run(){
 if(!cur){cur=X.idxResolved().filter(function(x){return x.sym==='Nifty 50'})[0]||X.idxResolved()[0]}
 var st=$('lvSt'),out=$('lvOut');if(!cur){st.textContent='Settings me index ke token dhundo.';return}
 if(!X.S.jwt){st.textContent='Pehle login karo (Settings tab).';return}
 $('lvGo').disabled=true;chips();out.innerHTML='';
 try{
  st.textContent='Pichle ~70 din ka data aa raha hai (pehli baar kuch minute, baad me jaldi)...';
  var days=await loadDays(cur.token,70);
  if(days.length<12)throw new Error('Kaafi din ka data nahi mila ('+days.length+' din).');
  var td=X.ymd(X.istNow()),todayDay=days[days.length-1],isToday=todayDay[0].d===td,hist=isToday?days.slice(0,-1):days,prevD=hist[hist.length-1],prev=dayOf(prevD);
  var price=(isToday?todayDay:prevD)[(isToday?todayDay:prevD).length-1].c;
  var ts=typeStats(hist);
  var lv=levelsFrom(prev).concat(swings(hist.slice(-8)));
  var wk=hist.slice(-5),wkH=-1e18,wkL=1e18;wk.forEach(function(d){var q=dayOf(d);wkH=Math.max(wkH,q.H);wkL=Math.min(wkL,q.L)});lv.push({k:'WeekH',y:wkH},{k:'WeekL',y:wkL});
  if(isToday){var o=dayOf(todayDay);lv.push({k:'TodayH',y:o.H},{k:'TodayL',y:o.L},{k:'Open',y:o.O});if(todayDay.length>=3){var oh=-1e18,ol=1e18;for(var i=0;i<3;i++){oh=Math.max(oh,todayDay[i].h);ol=Math.min(ol,todayDay[i].l)}lv.push({k:'ORH',y:oh},{k:'ORL',y:ol})}}
  var zones=cluster(lv,0.09);
  var sup=zones.filter(function(z){return z.y<price}).sort(function(a,b){return b.y-a.y}),res=zones.filter(function(z){return z.y>price}).sort(function(a,b){return a.y-b.y});
  function pick(a){var strong=a.filter(function(z){return z.n>=2}).slice(0,4);return strong.length>=2?strong:a.slice(0,4)}
  var S=pick(sup),R=pick(res).reverse();
  var c=ts.ctrl;
  function row(z,isS){
   var d=Math.abs(z.y-price),fr=fmtRate(z.tags,ts),stars='★'.repeat(Math.min(5,z.n))+'☆'.repeat(Math.max(0,5-z.n));
   return '<div style="padding:7px 0;border-bottom:1px solid var(--line)"><div class="row" style="align-items:center"><div><b style="font-size:16px" class="'+(isS?'g':'r')+'">'+f2(z.y)+'</b> <span class="mu">'+(isS?'support':'resistance')+'</span></div><div style="text-align:right" class="mu">'+f2(d)+' pt ('+f2(d/price*100)+'%) '+(isS?'neeche':'upar')+'</div></div><div class="mu">'+stars+'  '+z.tags.join(' + ')+'</div>'+(fr?'<div class="mu">Pichle din: '+esc(fr)+'</div>':'')+'</div>';
  }
  var h='<div class="box"><div class="mu">'+esc(cur.sym)+' abhi</div><div style="font-size:24px;font-weight:800">'+f2(price)+'</div><div class="mu">'+(isToday?'Aaj ka bhav':'Aakhri band bhav ('+prevD[0].d+')')+'</div></div>';
  h+='<div class="mu" style="margin:6px 0"><b>Resistance (upar)</b></div>'+(R.map(function(z){return row(z,false)}).join('')||'<div class="mu">Koi nahi mila.</div>');
  h+='<div class="mu" style="margin:10px 0 6px"><b>Support (neeche)</b></div>'+(S.map(function(z){return row(z,true)}).join('')||'<div class="mu">Koi nahi mila.</div>');
  // honest table: har type ka bounce rate vs random jagah
  var rows=Object.keys(ts.st).sort(function(a,b){return (rate(ts.st[b])||0)-(rate(ts.st[a])||0)}).filter(function(k){return ts.st[k].b+ts.st[k].k>=10});
  h+='<div class="box"><b>Kaun sa level kitna kaam kiya? (pichle '+hist.length+' din)</b><div class="mu">"Bounce" = level chhune ke baad 1 ghante (12 candle) me bhav 0.2% sahi taraf gaya, uske pehle 0.2% ulta nahi gaya. Control = usi level se thoda hat ke (±0.15%) wahi test, yaani koi khaas nahi jagah. Fark jitna bada aur 30+ baar ho, utna level ka asar saaf.</div><table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:6px"><tr class="mu"><td>Level</td><td>Baar</td><td>Bounce</td><td>Control</td><td>Fark</td></tr>';
  rows.forEach(function(k){var s=ts.st[k],r=rate(s),cc=crate(s),n=s.b+s.k,diff=cc!=null?r-cc:0,good=n>=30&&(s.cb+s.ck)>=30&&diff>=8;h+='<tr style="border-top:1px solid var(--line)"><td>'+k+'</td><td>'+n+'</td><td>'+f2(r)+'%</td><td class="mu">'+(cc!=null?f2(cc)+'%':'-')+'</td><td class="'+(good?'g':(diff<0?'r':'mu'))+'">'+(diff>=0?'+':'')+f2(diff)+(good?' ✓':'')+'</td></tr>'});
  h+='</table>';
  var winners=rows.filter(function(k){var s=ts.st[k],n=s.b+s.k,cc=crate(s);return n>=30&&(s.cb+s.ck)>=30&&cc!=null&&rate(s)-cc>=8});
  h+='<div class="mu" style="margin-top:6px">'+(winners.length?'<b>'+winners.join(', ')+'</b> par control se kaafi zyada bounce mila (✓). Phir bhi ye pichla record hai, aage ki guarantee nahi.':'Kisi bhi level type par apne control se saaf aur bharose layak fark nahi dikha (30+ baar aur +8 point chahiye). Matlab ye levels "jaadui" nahi hain, inhe sirf ek reference ki tarah dekho.')+'</div></div>';
  h+='<div class="warn">Ye sirf zone hain, kisi ke upar jaane ki guarantee nahi. Zone par bhav aaye to wahan <b>hari candle ya rejection ka intezaar</b> karo, aur zone ke <b>neeche band</b> hone par maan lo ki support toot gaya.</div>';
  out.innerHTML=h;st.textContent=X.hm(X.istNow())+' par update ('+hist.length+' din ka record).';
  window.HLV=S.map(function(z){return {y:z.y,t:'S '+f2(z.y),c:'#3ddc84'}}).concat(R.map(function(z){return {y:z.y,t:'R '+f2(z.y),c:'#ff5252'}}));
  if(window.HOME&&HOME.draw)HOME.draw();
 }catch(e){st.textContent='Rukk gaya: '+e.message}
 $('lvGo').disabled=false;
}
$('lvGo').onclick=run;chips();

/* ================= Signal ka mod ================= */
var MODES={strict:{name:'Strict (kam par pakke)',orb:{minScore:5,minVol:1.5},fib:{minScore:4,minVol:1}},balanced:{name:'Balanced',orb:{minScore:4,minVol:1.2},fib:{minScore:3.5,minVol:0.9}},loose:{name:'Loose (zyada signal, kam bharosa)',orb:{minScore:3,minVol:0.8},fib:{minScore:3,minVol:0.7}}};
function curMode(){var c=X.cfg(),f=ld('sig_fib',{});for(var k in MODES){var m=MODES[k];if(+c.minScore===m.orb.minScore&&+c.minVol===m.orb.minVol)return k}return 'custom'}
function setMode(k){
 var m=MODES[k];if(!m)return;
 var c=ld('sig_cfg',{});c.minScore=m.orb.minScore;c.minVol=m.orb.minVol;sv('sig_cfg',c);
 var f=ld('sig_fib',{});f.minScore=m.fib.minScore;f.minVol=m.fib.minVol;sv('sig_fib',f);
 [['minScore',m.orb.minScore],['minVol',m.orb.minVol],['fSc',m.fib.minScore],['fVo',m.fib.minVol]].forEach(function(a){var e=$(a[0]);if(e)e.value=a[1]});
 renderMode();
}
var mc=document.createElement('div');mc.className='card';mc.id='mdCard';
(card.parentNode||host).insertBefore(mc,card);
function renderMode(){
 var cm=curMode();
 mc.innerHTML='<b>⚙️ Signal ka mod</b><div class="chips" style="margin-top:6px">'+Object.keys(MODES).map(function(k){return '<button class="chip'+(cm===k?' on':'')+'" data-md="'+k+'">'+MODES[k].name+'</button>'}).join('')+'</div><div class="mu" style="margin-top:6px">Abhi: <b>'+(cm==='custom'?'apni setting':MODES[cm].name)+'</b>. Strict me signal kam par behtar, Loose me zyada aate hain par unme galat nikalne ki sambhavna badh jaati hai. <b>Loose ko sirf paper trade (Game tab) ya dekhne ke liye use karo, asli paise se nahi.</b> Market ki disha, VWAP aur stop-loss ke niyam har mod me waise hi rehte hain.</div>';
 Array.prototype.forEach.call(mc.querySelectorAll('[data-md]'),function(b){b.onclick=function(){setMode(b.getAttribute('data-md'))}});
}
renderMode();
window.LEVELS={pivots:pivots,react:react,levelsFrom:levelsFrom,cluster:cluster,typeStats:typeStats,rate:rate,dayOf:dayOf,run:run,setMode:setMode,curMode:curMode,swings:swings};
})();

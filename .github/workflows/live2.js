(function(){
'use strict';
var X=window.SIG;
if(!X||!X.firstBreak||!X.makeSignal||!X.refreshMarket||!X.stocksNow||!X.pickCandidates)return;
var f2=X.f2,esc=X.esc,ld=X.ld,sv=X.sv,M=X.M;
var $=function(id){return document.getElementById(id)};
function sleep(ms){return new Promise(function(r){setTimeout(r,ms)})}
function sc(){return typeof window.SIG_DELAY==='number'?window.SIG_DELAY/450:1}
var BASE='https://apiconnect.angelbroking.com';
var LATE=7;                       /* breakout itne candle (35 min) tak purana ho tab bhi signal (agar bhav entry ke paas ho) */
var RL={gap:550,hits:0,last:0};   /* candle API ki raftaar: rate-limit lage to apne aap dheemi, theek chale to tez */

/* ---------- rate-limit samajhdaar candle request ---------- */
function hdrs(){return {'Content-Type':'application/json','Accept':'application/json','X-UserType':'USER','X-SourceID':'WEB','X-ClientLocalIP':'127.0.0.1','X-ClientPublicIP':X.S.pubIp||'127.0.0.1','X-MACAddress':'00:00:00:00:00:00','X-PrivateKey':ld('sig_key',''),'Authorization':'Bearer '+X.S.jwt}}
async function post(path,body){
 var url=BASE+path,cap=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.CapacitorHttp;
 if(cap&&cap.request){var r=await cap.request({url:url,method:'POST',headers:hdrs(),data:body}),d=r.data,raw='';if(typeof d==='string'){raw=d;try{d=JSON.parse(d)}catch(e){d=null}}return {status:r.status,json:(d&&typeof d==='object')?d:null,raw:raw}}
 var res=await fetch(url,{method:'POST',headers:hdrs(),body:JSON.stringify(body)}),tx='',j=null;
 try{tx=await res.text();j=JSON.parse(tx)}catch(e){}
 return {status:res.status,json:j,raw:tx};
}
function isRate(msg,st){return st===429||st===403||/access rate|exceeding|rate limit|too many|AB1004/i.test(msg||'')}
async function candleReq(token,from,to){
 var lastErr=null;
 for(var k=0;k<7;k++){
  var w=RL.last+RL.gap*sc()-Date.now();if(w>0)await sleep(w);RL.last=Date.now();
  var r=await post('/rest/secure/angelbroking/historical/v1/getCandleData',{exchange:'NSE',symboltoken:String(token),interval:'FIVE_MINUTE',fromdate:from+' 09:15',todate:to+' 15:30'}),j=r.json;
  if(j&&(j.status===true||j.success===true)){RL.gap=Math.max(550,RL.gap*0.96);return j.data||[]}
  var msg=((j&&j.message)||'')+' '+((j&&(j.errorcode||j.errorCode))||'')+' '+(j?'':String(r.raw||'').slice(0,100));
  lastErr=new Error(msg.trim()||('HTTP '+r.status));
  if(isRate(msg,r.status)){RL.hits++;RL.gap=Math.min(2500,Math.max(RL.gap,700)*1.5);lastErr.rate=true;await sleep(Math.min(20000,2500*Math.pow(1.7,k))*sc());continue}
  throw lastErr;
 }
 throw lastErr;
}
function parse(rows){return rows.map(function(r){return {d:String(r[0]).slice(0,10),t:String(r[0]).slice(11,16),o:+r[1],h:+r[2],l:+r[3],c:+r[4],v:+r[5]}})}
async function profileOf(token,td){
 var store=ld('sig_prof',null);if(!store||store.d!==td){store={d:td,m:{}};}
 if(store.m[token]!==undefined)return store.m[token];
 var rows=parse(await candleReq(token,X.addDays(td,-20),X.addDays(td,-1))),by=X.byDay(rows),ds=Object.keys(by).sort().slice(-10),p=ds.length>=3?X.volProfile(ds.map(function(d){return by[d]})):null;
 store.m[token]=p;sv('sig_prof',store);return p;
}

/* ---------- candidates: poore market me se, snapshot ke aadhar par ---------- */
function snapCands(c){
 var out=[];
 X.stocksNow().forEach(function(x){
  if(!X.liquid(x,c)||X.circuitNear(x)||!(x.h>0)||!(x.l>0))return;
  var up=x.pct>=0.3&&x.vw>0&&x.ltp>=x.vw&&(x.h-x.ltp)/x.ltp*100<=0.5,dn=x.pct<=-0.3&&x.vw>0&&x.ltp<=x.vw&&(x.ltp-x.l)/x.ltp*100<=0.5;
  if(up||dn)out.push({sym:x.n,token:x.t,idx:false,rank:Math.abs(x.pct)});
 });
 out.sort(function(a,b){return b.rank-a.rank});
 return out.slice(0,100);
}
function orCands(c){
 var o=ld('sig_or',null),td=X.ymd(X.istNow()),out=[];if(!o||o.d!==td)return out;
 X.stocksNow().forEach(function(x){
  var r=o.m[x.t];if(!r||!X.liquid(x,c)||X.circuitNear(x))return;
  var up=x.ltp>r[0],dn=x.ltp<r[1];if(!up&&!dn)return;
  var d=up?(x.ltp-r[0])/r[0]*100:(r[1]-x.ltp)/r[1]*100;if(d>2)return;
  out.push({sym:x.n,token:x.t,idx:false,rank:3-d});
 });
 out.sort(function(a,b){return b.rank-a.rank});return out.slice(0,60);
}
function allCands(P){
 var seen={},out=[];
 function add(x){if(!seen[x.token]){seen[x.token]=1;out.push(x)}}
 snapCands(P).forEach(add);orCands(P).forEach(add);
 X.idxResolved().filter(function(x){return x.sym!=='India VIX'&&M.snap[x.token]}).forEach(function(x){add({sym:x.sym,token:x.token,idx:true,rank:9})});
 return out.slice(0,130);
}

/* ---------- ek stock ki jaanch (aur agar signal na bane to wajah) ---------- */
function idxP(P){return Object.assign({},P,{minRange:0.12,maxRange:1.2,minRisk:0.08,maxRisk:0.8,minVol:0})}
function catOf(w){
 if(/^volume/.test(w))return 'volume kam';if(/^poora market/.test(w))return 'market ki disha ulta';if(/purana/.test(w))return 'breakout purana';
 if(/^score/.test(w))return 'score kam';if(/^opening range/.test(w))return 'opening range ka size theek nahi';if(/^VWAP/.test(w))return 'VWAP ke ulta';
 if(/toot gaya/.test(w))return 'stop-loss toot gaya';if(/^stop-loss/.test(w))return 'stop-loss ka size theek nahi';if(/door nikal/.test(w))return 'bhav entry se door nikal gaya';return w;
}
function judge(x,cs,prof,P,br,nowT){
 var done=cs.filter(function(c){return X.addMin(c.t,5)<=nowT}),Pi=x.idx?idxP(P):P;
 if(done.length<Pi.orMin/5+1)return {st:'few'};
 var tr=X.firstBreak(done,Pi,function(){return br},prof);
 if(!tr){
  var n=Pi.orMin/5,hi=-1e18,lo=1e18;for(var i=0;i<n;i++){hi=Math.max(hi,done[i].h);lo=Math.min(lo,done[i].l)}
  var last=done[done.length-1],d=Math.min((hi-last.c)/last.c*100,(last.c-lo)/last.c*100);
  return {st:'inside',dist:d,dir:(hi-last.c)<(last.c-lo)?'upar':'neeche',inRange:last.c<=hi&&last.c>=lo};
 }
 var sl=tr.dir>0?tr.orL:tr.orH,R=Math.abs(tr.close-sl),last2=done[done.length-1],age=done.length-1-tr.i,rp=R/tr.close*100,why=[];
 if(!tr.okV)why.push('VWAP ke '+(tr.dir>0?'neeche':'upar')+' (ulta)');
 if(!tr.okB)why.push('poora market ulta ('+f2(tr.br)+'%)');
 if(!tr.okR)why.push('opening range '+f2(tr.rng)+'% ('+Pi.minRange+'-'+Pi.maxRange+' chahiye)');
 if(!x.idx&&tr.vr<Pi.minVol)why.push('volume '+f2(tr.vr)+'x (chahiye '+Pi.minVol+'x)');
 if(tr.score<Pi.minScore)why.push('score '+f2(tr.score)+' (chahiye '+Pi.minScore+')');
 if(rp>Pi.maxRisk||rp<Pi.minRisk)why.push('stop-loss '+f2(rp)+'% ('+Pi.minRisk+'-'+Pi.maxRisk+' chahiye)');
 if(age>LATE)why.push('breakout '+age*5+' min purana');
 else if(Math.abs(last2.c-tr.close)>0.5*R)why.push('bhav entry se door nikal gaya');
 if((tr.dir>0&&last2.c<=sl)||(tr.dir<0&&last2.c>=sl))why.push('stop-loss toot gaya');
 return {st:'broke',tr:tr,sl:sl,R:R,age:age,why:why,pass:why.length===0,vr:tr.vr,score:tr.score};
}

/* ---------- alarm + render ---------- */
function alarm(s){
 var old=$('lAlarm');if(old)old.remove();
 var buy=s.dir>0,lab=s.idx?(buy?'BUY CALL ':'BUY PUT '):(buy?'BUY ':'SELL '),el=document.createElement('div');
 el.id='lAlarm';el.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;z-index:99;display:flex;align-items:center;justify-content:center;padding:20px;color:#fff;background:'+(buy?'#0d5c2e':'#7a1414');
 el.innerHTML='<div style="max-width:420px;margin:auto;text-align:center"><div>🔔 ORB SIGNAL'+(s.late?' (der se mila)':'')+'</div><div style="font-size:30px;font-weight:900;margin:8px 0">'+lab+esc(s.sym)+'</div><div style="font-size:16px;line-height:1.7">Entry '+f2(s.entry)+'<br>Stop-loss '+f2(s.sl)+'<br>Target '+f2(s.tgt)+(s.idx?'':'<br>Quantity '+s.qty)+'</div><button id="lAlOk" style="margin-top:16px;font-size:17px;padding:14px 26px;background:#fff;color:#111">Dekh liya</button></div>';
 document.body.appendChild(el);$('lAlOk').onclick=function(){el.remove()};
 try{navigator.vibrate&&navigator.vibrate([250,120,250])}catch(e){}
}
function renderSigs(T,near){
 var h='';
 T.sigs.forEach(function(s){
  var buy=s.dir>0;
  h+='<div class="box '+(buy?'buy':'sell')+'"><b>'+(s.idx?(buy?'BUY CALL':'BUY PUT'):(buy?'BUY (Long)':'SELL (Short)'))+' '+esc(s.sym)+'</b> <span class="pill po">ORB | Score '+f2(s.score)+'/10</span>'+(s.late?' <span class="pill pr">der se mila</span>':'')+'<br><span class="mu">Trigger '+s.t+' ke candle par'+(s.late?' ('+s.ageMin+' min pehle)':'')+'</span><pre>Entry (abhi ke aas-paas): '+f2(s.entry)+'\nStop-loss: '+f2(s.sl)+'\nTarget (2x): '+f2(s.tgt)+'\nRisk: '+f2(s.R)+(s.idx?' points':' per share\nQuantity: '+s.qty+'  (risk ₹'+Math.round(s.qty*s.R)+')')+'\nKaaran: '+esc((s.reasons||[]).join(', '))+'</pre><div class="mu">Broker app me <b>'+esc(s.sym)+'</b> ka bhav check karo. Alag dikhe to trade mat lo.</div>'+(s.taken===null||s.taken===undefined?'<button data-lt="'+s.id+'">Maine liya</button><button class="s" data-ls="'+s.id+'">Chhod diya</button>':'<span class="mu">'+(s.taken?'Liya hua':'Chhoda')+'</span>')+'</div>';
 });
 if(!T.sigs.length)h='<div class="mu">Abhi koi signal nahi. (Aaj 0/'+X.cfg().maxSig+')</div>';
 var el=$('sigs');if(!el)return;el.innerHTML=h;
 Array.prototype.forEach.call(el.querySelectorAll('[data-lt],[data-ls]'),function(b){b.onclick=function(){
  var id=b.getAttribute('data-lt')||b.getAttribute('data-ls'),t=X.today();t.sigs.forEach(function(s){if(s.id===id)s.taken=!!b.getAttribute('data-lt')});sv('sig_today',t);
  var j=ld('sig_journal',[]);j.forEach(function(s){if(s.id===id)s.taken=!!b.getAttribute('data-lt')});sv('sig_journal',j);renderSigs(t,near);
 }});
}

/* ---------- ek cycle ---------- */
var RUN=false,LAST={};
function setSt(t){var e=$('liveSt');if(e)e.textContent=t}
async function cycle(){
 var P=X.cfg(),now=X.istNow(),nowT=X.hm(now),dow=now.getDay(),T=X.today();
 if(dow===0||dow===6){setSt('Aaj chhutti hai, market band.');return}
 if(nowT<'09:35'){setSt('Scan 9:35 ke baad shuru hota hai (pehle 15 min ki range banni chahiye). Ab '+nowT+' hai.');return}
 if(nowT>'15:20'){setSt('Market band ho gaya. Natija Journal me dekho.');renderSigs(T,[]);return}
 if(T.sigs.length>=P.maxSig){setSt('Aaj ke '+P.maxSig+' signal ho gaye. Ab naya signal nahi aayega.');renderSigs(T,[]);return}
 setSt(nowT+' par poore market ka bhav le raha hoon...');
 await X.refreshMarket();if(!RUN)return;
 var total=X.stocksNow().length,liquid=X.stocksNow().filter(function(x){return X.liquid(x,P)}).length,br=X.breadth().avg;
 var cand=allCands(P),t0=Date.now(),st={total:total,liquid:liquid,cands:cand.length,ok:0,fail:0,failRate:0,broke:0,pass:0,why:{},near:[],rows:[]};
 for(var i=0;i<cand.length&&RUN;i++){
  var x=cand[i];setSt('Jaanch '+(i+1)+'/'+cand.length+': '+x.sym+'  (data aaya '+st.ok+', nahi aaya '+st.fail+')');
  if(Date.now()-t0>170000*sc()&&sc()===1){st.cut=cand.length-i;break}
  try{
   var cs=parse(await candleReq(x.token,T.date,T.date));if(!cs.length){st.fail++;continue}
   var prof=null;if(!x.idx){try{prof=await profileOf(x.token,T.date)}catch(e2){}}
   var r=judge(x,cs,prof,P,br,nowT);st.ok++;
   if(r.st==='inside'&&r.inRange&&r.dist<0.6)st.near.push({sym:x.sym,d:r.dist,dir:r.dir});
   if(r.st==='broke'){st.broke++;if(r.pass){st.pass++;st.rows.push({x:x,r:r,cs:cs})}else{r.why.forEach(function(w){var k=catOf(w);st.why[k]=(st.why[k]||0)+1});if(r.score>=Math.max(3,P.minScore-1.5))st.miss=(st.miss||[]).concat([{sym:x.sym,t:r.tr.t,dir:r.tr.dir,why:r.why.slice(0,2).join('; ')}])}}
  }catch(e){st.fail++;if(e.rate)st.failRate++;LAST.err=e.message}
 }
 st.rows.sort(function(a,b){return b.r.score-a.r.score});
 var made=0,td=X.today();
 for(var k=0;k<st.rows.length&&td.sigs.length<P.maxSig;k++){
  var q=st.rows[k];if(td.emitted.indexOf(q.x.sym)>=0)continue;
  var s=X.makeSignal({sym:q.x.sym,tr:q.r.tr,sl:q.r.sl,R:q.r.R,idx:q.x.idx},q.x.token,P);
  s.late=q.r.age>2;s.ageMin=q.r.age*5;
  td.sigs.push(s);td.emitted.push(s.sym);made++;
  var j=ld('sig_journal',[]);j.push(s);sv('sig_journal',j);
  alarm(s);
  try{if(window.XT&&XT.notify)XT.notify('ORB signal: '+(s.idx?(s.dir>0?'BUY CALL ':'BUY PUT '):(s.dir>0?'BUY ':'SELL '))+s.sym,'Entry '+f2(s.entry)+'  SL '+f2(s.sl)+'  Target '+f2(s.tgt)+(s.idx?'':'  Qty '+s.qty),s.id)}catch(e){}
 }
 sv('sig_today',td);
 st.near.sort(function(a,b){return a.d-b.d});
 renderSigs(td,st.near);
 var w=$('watch');if(w)w.innerHTML=(st.near.length?'<b>Nazar me (range ke andar, breakout ke paas):</b> '+st.near.slice(0,6).map(function(n){return esc(n.sym)+' ('+n.dir+' '+f2(n.d)+'%)'}).join(', ')+'<br>':'')+(st.miss&&st.miss.length?'<b>Breakout hua par signal nahi bana:</b> '+st.miss.slice(0,6).map(function(m){return esc(m.sym)+' '+m.t+' ('+m.why+')'}).join(' | '):'');
 var wy=Object.keys(st.why).sort(function(a,b){return st.why[b]-st.why[a]}).slice(0,4).map(function(k){return k+': '+st.why[k]}).join(', ');
 LAST=st;window.LIVE2_LAST=st;
 setSt(X.hm(X.istNow())+' tak scan hua.\n• '+total+' stock ka bhav dekha, '+liquid+' liquid, '+st.cands+' candidate (din ki high/low ke paas).\n• Candle data aaya: '+st.ok+', nahi aaya: '+st.fail+(st.failRate?' (rate-limit se '+st.failRate+', app apne aap dheemi ho gayi)':'')+(st.cut?', samay khatam hone se '+st.cut+' baaki':'')+'.\n• Breakout bane: '+st.broke+', signal ke layak: '+st.pass+(wy?'\n• Roke gaye ki wajah: '+wy:'')+'\n• Aaj '+td.sigs.length+'/'+P.maxSig+' signal.');
}
async function loop(){
 while(RUN){
  try{await cycle()}catch(e){setSt('Dikkat: '+e.message)}
  var n=X.istNow(),wait=(5-(n.getMinutes()%5))*60-n.getSeconds()+10;
  for(var k=0;k<wait&&RUN;k++)await sleep(1000*Math.max(sc(),0.001));
 }
 var b=$('bStart');if(b)b.disabled=false;X.S.run=false;
}
function start(){
 if(RUN)return;
 if(!X.S.jwt){setSt('Pehle login karo (Settings tab).');return}
 try{window.Notification&&Notification.requestPermission&&Notification.requestPermission()}catch(e){}
 RUN=true;X.S.run=true;var b=$('bStart');if(b)b.disabled=true;loop();
}
function stop(){RUN=false;X.S.run=false;setSt('Scan roka.');var b=$('bStart');if(b)b.disabled=false}
/* purane scan ke button hata ke naye scan ko lagao */
var bs=$('bStart'),bp=$('bStop');
if(bs)bs.onclick=start;if(bp)bp.onclick=stop;
window.LIVE2={cycle:cycle,start:start,stop:stop,judge:judge,allCands:allCands,RL:RL,last:function(){return LAST}};
})();

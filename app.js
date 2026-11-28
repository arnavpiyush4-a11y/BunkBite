const $=s=>document.querySelector(s), val=f=>Object.fromEntries(new FormData(f)), esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
let data,key='',favs=new Set(JSON.parse(localStorage.favs||'[]'))
const prefs=$('#prefs'),filters=$('#filters'), dialog=$('dialog')
for(const [k,v] of Object.entries(JSON.parse(localStorage.prefs||'{}')))if(prefs.elements[k]){
 let value=v
 if(k==='start' && /^Ladies Hostel \d+$/.test(v))value='LH Campus'
 if(k==='start' && /^Boys Hostel \d+$/.test(v))value=v==='Boys Hostel 7'?'BH7':'BH Campus'
 prefs.elements[k].value=value
}
function openNow(o,at=Date.now()){
 const date=new Date(at+19800000),day=date.getUTCDay(),iso=date.toISOString(),time=iso.slice(11,16)
 if(o.lastOrder&&time>o.lastOrder)return false
 const keys=[iso.slice(0,10),['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day],day===0||day===6?'weekend':'weekday','daily']
 for(const k of keys){
  const rule=(o.schedule||'').split(/\r?\n/).map(line=>line.trim().split(/\s+/)).find(([key])=>key===k)
  if(rule)return rule[1]!=='closed'&&rule[1].split(',').some(span=>{const [start,end]=span.split('-');return time>=start&&time<=end})
 }
 if(!o.open||!o.close)return false
 return o.open<=o.close?time>=o.open&&time<=o.close:time>=o.open||time<=o.close
}
function nextClass(text,now=Date.now()){
 const local=new Date(now+19800000),day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][local.getUTCDay()]
 const minutes=local.getUTCHours()*60+local.getUTCMinutes()
 const starts=(text||'').split(/\r?\n/).map(s=>s.trim().match(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) ([01]\d|2[0-3]):([0-5]\d)$/)).filter(m=>m&&m[1]===day).map(m=>Number(m[2])*60+Number(m[3])-minutes).filter(n=>n>0)
 return starts.length?Math.min(...starts):0
}
if(!prefs.start.value)prefs.start.selectedIndex=0
function crowdDetails(o){return [o.conflict?'Reports disagree on crowd level.':'',o.errorMargin?'Past prediction error allowance: '+o.errorMargin+' min.':'',...(o.dayTypes||[]).map(g=>g.label+' history: '+g.mean+' min'),...(o.breakSamples||[]).map(g=>g.label+' break history: '+g.mean+' min'),o.later?'Later today: '+o.later.slot+' historically averaged '+o.later.mean+' min.':'',...Object.entries(o.metrics||{}).map(([k,v])=>k+' '+v),...(o.patterns||[]).map(p=>'Historical '+p.slot+' IST: '+p.mean+' min average over '+p.days+' days'+(p.rate?' · observed rate '+p.rate+'/min':'')+' · heavy reports '+p.heavy+'/'+p.count)].filter(Boolean).join(' · ')}
function timing(o){if(o.wait==null)return 'Live data unavailable';return (o.low===o.high?'about '+o.wait:(o.low??o.wait)+'–'+(o.high??o.wait))+' min · '+(o.count?o.confidence+' confidence':'planning assumption')}
function exampleMeal(p){
 const samples=[
  ['Chicken rice bowl','nonveg','Meal',120,10],['Chicken sandwich','nonveg','Snack',65,6],
  ['Dal rice','veg','Meal',60,6],['Masala dosa','veg','Breakfast',45,5],
  ['Vegetable sandwich','veg','Snack',40,5],['Lime soda','veg','Drink',20,2],
  ['Egg roll','egg','Snack',50,5],['Egg curry and rice','egg','Meal',75,8],['Omelette with toast','egg','Breakfast',45,5]
 ]
 const options=samples.filter(([,diet,cat])=>(!p.diet||diet===p.diet)&&(!p.category||cat===p.category))
 const seat=p.seating==='needed'?Number(p.seatTime):0
 const heading='<small>ILLUSTRATIVE MEAL · SAMPLE PRICES AND TIMES</small>'
 if(!options.length)return heading+'<p>No example for this diet and category. Try another category to preview a meal.</p>'
 if(p.seating==='needed'&&!String(p.seatTime??'').trim())return heading+'<p>Enter a seating allowance to calculate a sample trip.</p>'
 // Fixed scenario assumptions, independent of campus geography or reported queues.
 const meals=options.map(([title,diet,cat,price,prep])=>{
  const eat=cat==='Drink'?3:8
  return {title,price,prep,eat,total:5+4+prep+eat+5+seat+2}
 })
 const fit=meals.find(m=>m.price<=p.budget&&m.total<=p.minutes)
 const m=fit||meals.sort((a,b)=>Math.max(0,a.price-p.budget)-Math.max(0,b.price-p.budget)||a.total-b.total)[0]
 const difference=fit?(p.minutes-m.total)+' min spare in this example.':
  [m.price>p.budget?'₹'+(m.price-p.budget)+' over budget':'',m.total>p.minutes?(m.total-p.minutes)+' min beyond your break':''].filter(Boolean).join(' · ')
 return heading+'<h3>'+m.title+'</h3><p>₹'+m.price+' · about '+m.total+' min · '+difference+'</p><p>'+esc(p.start)+' → sample counter → '+esc(p.destination||p.start)+'</p><p>Assume 5 min each way including floor access, 4 min in line, '+m.prep+' min preparation, '+m.eat+' min to eat, '+seat+' min seating and a 2 min buffer.</p><p>Current campus price, stock and route timings are unconfirmed.</p>'
}
function render(){
 if(!data)return
 const p=val(prefs),f=val(filters),choices=[],reasons=new Set()
 const scheduled=p.mode?nextClass(p.mode==='classes'?p.classes:data.cohorts?.[p.section]):0
 const manualFallback=Boolean(p.mode&&!scheduled)
 if(scheduled)p.minutes=scheduled
 for(const o of data.outlets){
 if(p.seating==='needed'&&(o.metrics?.seating==null||o.metrics.seating>=100||p.seatTime===''||p.seatTime==null)){reasons.add('A free-seat observation and seating allowance are required for '+o.name);continue}
 if(!openNow(o)){reasons.add(o.open||o.schedule?'Counter closed':'Hours unconfirmed');continue}
 const items=data.items.filter(i=>i.outlet===o.id&&i.price!=null&&['Available','Running low'].includes(i.status)&&(i.evidence==='Verified'||o.source==='Demonstration')&&i.studentStock!=='Sold out'&&(!i.schedule||openNow(i))&&(!p.diet||i.diet===p.diet))
 if(!items.length)reasons.add('No dish with confirmed stock, matching diet and serving time at '+o.name)
 for(const i of items){
 const combos=[[i],...(i.category!=='Drink'?items.filter(j=>j.category==='Drink').map(j=>[i,j]):[])]
 for(const combo of combos){const price=combo.reduce((s,j)=>s+j.price,0),walk=o.walks?.[p.start]??null,floor=o.floorTime??null,prep=Math.max(...combo.map(j=>j.prep)),eat=i.category==='Drink'?3:6,back=o.walks?.[p.destination||p.start]??null,service=o.complete?Math.max(o.high??o.wait,prep):((o.high??o.wait)+prep),seat=p.seating==='needed'?Number(p.seatTime):0,total=walk+back+floor*2+service+eat+seat+2
 if(o.wait==null){reasons.add('Live wait unavailable for '+o.name);continue}
 if(combo.some(i=>i.prep==null)){reasons.add('Preparation time unconfirmed for '+i.title);continue}
 if(walk===null||back===null||floor===null){reasons.add('Walking or floor time missing for '+o.name);continue}
 const orderAt=Date.now()+(walk+floor)*60000
 if(!openNow(o,orderAt)||combo.some(i=>i.schedule&&!openNow(i,orderAt))){reasons.add('Service ends before arrival');continue}
 choices.push({o,combo,price,walk,back,service,seat,floor,prep,eat,total,main:i.category!=='Drink'})}
 }}
 choices.sort((a,b)=>Number(b.total<=p.minutes)-Number(a.total<=p.minutes)||Number(b.main)-Number(a.main)||a.total-b.total||(a.o.headingHere||0)-(b.o.headingHere||0)||b.combo.length-a.combo.length||a.price-b.price)
 const category=x=>!p.category||x.combo[0].category===p.category
 const within=x=>x.price<=+p.budget&&x.total<=+p.minutes
 const c=choices.find(x=>category(x)&&within(x))
 $('#results').innerHTML=!prefs.checkValidity()?'Enter a positive budget and break duration.':!c?'No exact match. '+esc([...reasons].join('. ')):'<small>'+ (c.total<=p.minutes?'FITS YOUR BREAK':'TIME WARNING')+'</small><h3>'+c.combo.map(i=>esc(i.title)).join(' + ')+'</h3><p>'+esc(c.o.name)+' · '+esc(c.o.source)+' · ₹'+c.price+' · '+c.total+' min round trip</p><p>'+c.o.level+' · Queue '+timing(c.o)+'</p><p>'+c.walk+' min outward + '+c.back+' min return + '+c.floor+' min floor access each way + '+c.service+' min service including preparation + '+c.eat+' min to eat + '+c.seat+' min seating allowance + 2 min buffer.</p><p>'+ (c.total<=p.minutes?(p.minutes-c.total)+' min spare before class.':'Allow '+(c.total-p.minutes)+' extra minutes.')+'</p>'
 if(c){
 $('#results').innerHTML+='<button data-intent="'+c.o.id+'">I’m heading here</button><p>'+ (c.o.headingHere||0)+' recent check-ins for this counter.</p>'
 const alternative=choices.find(a=>a.o.id!==c.o.id&&category(a)&&within(a)&&a.o.level!=='Heavy')
 if(alternative)$('#results').innerHTML+='<hr><p>Also within your break: '+esc(alternative.combo.map(i=>i.title).join(' + '))+' at '+esc(alternative.o.name)+' · ₹'+alternative.price+' · '+alternative.total+' min · '+alternative.o.level+'.</p>'
 }
 if(!c&&prefs.checkValidity()){
 const other=choices.find(within)
 if(other)$('#results').innerHTML+='<p>Within both limits: '+esc(other.combo.map(i=>i.title).join(' + '))+' at '+esc(other.o.name)+' · ₹'+other.price+' · '+other.total+' min.</p><button data-adjust="category" data-value="'+other.combo[0].category+'">Try '+other.combo[0].category+'</button>'
 const near=choices.filter(category).sort((a,b)=>Math.max(0,a.price-p.budget)-Math.max(0,b.price-p.budget)||a.total-b.total)[0]
 if(near){$('#results').innerHTML+='<p>'+esc(near.combo.map(i=>i.title).join(' + '))+' at '+esc(near.o.name)+' needs ₹'+near.price+' and '+near.total+' min.</p>'
 for(const [field,value,label] of [['budget',near.price,'₹'],['minutes',near.total,'min']])if(value>+p[field])$('#results').innerHTML+='<button data-adjust="'+field+'" data-value="'+value+'">Add '+(value-p[field])+' '+label+'</button>'
 }else if(p.category)$('#results').innerHTML+='<p>No eligible '+esc(p.category.toLowerCase())+' for this diet and route.</p><button data-adjust="category" data-value="">Show all categories</button>'
 }
 if(!c&&prefs.checkValidity())$('#results').innerHTML=exampleMeal(p)+'<hr>'+$('#results').innerHTML
 if(manualFallback&&prefs.checkValidity())$('#results').innerHTML='<p>No upcoming class found. Using your entered '+Number(p.minutes)+'-minute break.</p>'+$('#results').innerHTML
 $('#crowds').innerHTML=data.outlets.map(o=>'<article class="row"><div><h3>'+esc(o.name)+'</h3><p>'+esc(o.source)+' · '+esc(o.location||'Location unconfirmed')+' · '+(o.floor==null?'Floor unconfirmed':'Floor '+o.floor)+'</p><p>'+o.level+' · '+(o.count?o.count+' recent observation(s), latest '+Math.floor((Date.now()-o.updated)/60000)+' min ago':(o.last?'Previous report expired':'Awaiting observations'))+' · '+o.staffCount+' staff reports · '+o.nearbyCount+' device proximity checks'+(o.latestQueue==null?'':' · Latest queue: '+o.latestQueue)+(o.latestWait==null?'':' · Reported wait: '+o.latestWait+' min')+'</p><p>'+esc(crowdDetails(o))+'</p><p>Wait '+timing(o)+'</p></div><button data-report="'+o.id+'">Report crowd ↗</button></article>').join('')
 $('#menu').innerHTML=data.outlets.map(o=>{
 const rows=data.items.filter(i=>i.outlet===o.id&&(!f.query||(i.title+' '+o.name).toLowerCase().includes(f.query.toLowerCase()))&&(!f.price||i.price!=null&&i.price<=Number(f.price))&&(!f.category||i.category===f.category)&&(!f.status||i.status===f.status)&&(!f.diet||i.diet===f.diet)&&(!f.saved||favs.has('i'+i.id)||favs.has('o'+o.id)))
 if(!data.items.some(i=>i.outlet===o.id)&&!f.category&&!f.status&&!f.diet&&!f.price&&(!f.saved||favs.has('o'+o.id))&&(!f.query||o.name.toLowerCase().includes(f.query.toLowerCase())))return '<article class="row"><div><h3>'+esc(o.name)+'</h3><p>'+esc(o.location)+' · '+esc(o.source)+'</p><p>Menu awaiting confirmation.</p></div>'+fav('o'+o.id,o.name)+'</article>'
 return rows.length?'<article><div class="row"><div><h3>'+esc(o.name)+'</h3><p>'+esc(o.source)+' · '+esc(o.location||'Location unconfirmed')+' · '+(o.floor==null?'Floor unconfirmed':'Floor '+o.floor)+'</p><p>'+ (o.open||o.schedule?(openNow(o)?'Within scheduled hours':'Outside scheduled hours'):'Hours unconfirmed')+' · '+esc(o.schedule||(o.open?o.open+'–'+o.close:'Hours pending'))+' IST</p>'+(o.hasPhoto?'<a target="_blank" href="/board/'+o.id+'">View menu board ↗</a>':'')+'</div>'+fav('o'+o.id,o.name)+'</div>'+rows.map(i=>'<div class="row"><div>'+esc(i.title)+'<p>'+i.category+' · '+(i.diet==='veg'?'Vegetarian':i.diet==='egg'?'Egg-based':i.diet==='nonveg'?'Non-vegetarian':'Diet unconfirmed')+' · '+esc(i.status)+(i.studentStock?' · student report: '+esc(i.studentStock):'')+(i.stockAt&&i.status!=='Unknown'?' · staff update':'')+' · '+esc(i.evidence||'Unknown')+' menu evidence'+(i.checked?' · '+esc(i.checked):'')+'</p><p>'+[i.reference,i.period,i.portion,i.customization,i.schedule].filter(Boolean).map(esc).join(' · ')+'</p></div><div><strong>'+(i.price==null?'Price unknown':'₹'+i.price)+'</strong> &nbsp; '+fav('i'+i.id,i.title)+'</div></div>').join('')+'</article>':''}).join('')||'<p>No matching dishes. Adjust your filters.</p>'
}
function fav(id,name){return '<button class="fav" aria-label="Favourite '+esc(name)+'" aria-pressed="'+favs.has(id)+'" data-fav="'+id+'">'+(favs.has(id)?'♥':'♡')+'</button>'}
prefs.oninput=()=>{localStorage.prefs=JSON.stringify(val(prefs));render()};filters.oninput=render
prefs.onsubmit=filters.onsubmit=e=>e.preventDefault()
const events=new EventSource('/events')
events.onmessage=e=>{const snapshot=JSON.parse(e.data);if(snapshot.schemaVersion!==2){data=null;$('#connected').textContent='Server update required';$('#results').textContent='Restart the BunkBite server to load verified campus data.';$('#menu').textContent='Waiting for the updated server.';$('#crowds').textContent='Live data unavailable.';return}data=snapshot;for(const o of data.outlets){o.source??='Demonstration';o.staffCount??=0;o.nearbyCount??=0}$('#connected').textContent='Connected';render()}
events.onerror=()=>{$('#connected').textContent='Reconnecting…';$('#results').textContent='Waiting for a current campus update…';$('#crowds').textContent='Crowd feed disconnected.'}
function panel(html){$('#panel').innerHTML=html;$('#feedback').textContent='';if(!dialog.open)dialog.showModal()}
$('#close').onclick=()=>dialog.close()
async function post(route,body){const r=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body)});const msg=await r.json();if(!r.ok)throw Error(msg)}
function formSave(fn){$('#panel form').onsubmit=async e=>{e.preventDefault();const btn=e.target.querySelector('button[type=submit]');if(btn)btn.disabled=true;try{await fn(val(e.target));}catch(err){$('#feedback').textContent=err.message}finally{if(btn)btn.disabled=false}}}
function report(id){let position=null;const outlet=data.outlets.find(x=>x.id===id);panel('<h3>Report the queue</h3><p>'+esc(data.outlets.find(x=>x.id===id).name)+'</p><form><label>How busy is it?<select name="level"><option>Light</option><option>Moderate</option><option>Heavy</option></select></label><label>People in line (optional)<input type="number" min="0" max="180" name="queue"></label><label>Arrival to food collection, minutes (optional)<input type="number" min="0" max="180" name="wait"></label>'+(Number.isFinite(outlet.lat)&&Number.isFinite(outlet.lon)?'<button type="button" id="locate">Check my proximity (optional)</button>':'')+'<details><summary>More observations</summary><label>Dish observed<select name="stockId"><option value="">Skip</option>'+data.items.filter(i=>i.outlet===id).map(i=>'<option value="'+i.id+'">'+esc(i.title)+'</option>').join('')+'</select></label><label>Observed stock<select name="seenStock"><option>Available</option><option>Running low</option><option>Sold out</option></select></label>'+Object.entries({billing:'Billing queue',ordering:'Ordering queue',collection:'Collection queue',seating:'Occupied seats (%)',active:'Active counters',rate:'People served per minute (total)',delay:'Extra prep delay (minutes)'}).map(([k,label])=>'<label>'+label+'<input type="number" min="0" max="'+(k==='seating'?100:300)+'" name="'+k+'"></label>').join('')+'</details><button type="submit">Submit observation</button></form>');formSave(async d=>{await post('/report',{...Object.fromEntries(Object.entries(d).map(([k,v])=>[k,['level','seenStock'].includes(k)?v:v===''?null:Number(v)])),position,outlet:id,wait:d.wait===''?null:+d.wait,queue:d.queue===''?null:+d.queue});panel('<h3>Observation saved.</h3><p>Your update is now included in this counter’s crowd estimate.</p>')});if($('#locate'))$('#locate').onclick=()=>{if(!navigator.geolocation){$('#feedback').textContent='Location unavailable here.';return}navigator.geolocation.getCurrentPosition(p=>{position={lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy};$('#feedback').textContent='Location ready for proximity check.'},()=>$('#feedback').textContent='Location unavailable. You can still report.')}}
document.onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.intent!==undefined){post('/intent',{outlet:+b.dataset.intent}).then(()=>{b.textContent='Check-in saved'}).catch(()=>{b.textContent='Could not save. Try again.'});return}if(b.dataset.adjust){prefs.elements[b.dataset.adjust].value=b.dataset.value;prefs.oninput()}if(b.dataset.report!==undefined)report(+b.dataset.report);if(b.dataset.fav){const id=b.dataset.fav;favs.has(id)?favs.delete(id):favs.add(id);localStorage.favs=JSON.stringify([...favs]);render()}}
$('#staff').onclick=()=>{if(!data)return panel('<p>Waiting for campus data. Please try again.</p>');if(key)return manage();panel('<h3>Operator access</h3><form><label>Operator key<input type="password" name="key" required></label><button type="submit">Open counter desk</button></form>');formSave(async d=>{key=d.key;try{await post('/login',{});manage()}catch(err){key='';throw err}})}
function options(values,current){return values.map(v=>'<option '+(v===current?'selected':'')+'>'+esc(v)+'</option>').join('')}
function manage(id=data.outlets[0]?.id,itemId=null){if(id==null)return counterForm();const o=data.outlets.find(x=>x.id===id),items=data.items.filter(i=>i.outlet===id),i=items.find(i=>i.id===itemId)||{}
 panel('<h3>Counter desk</h3><button id="configure">Edit counter</button> <button id="addCounter">Add counter</button> <button id="importMenu">Bulk menu & photo</button><label>Outlet<select id="which">'+data.outlets.map(x=>'<option value="'+x.id+'" '+(x.id===id?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label><p>'+o.level+' · '+(o.peak===null?'More observations needed to identify a busy hour.':'Repeated heavy reports around '+o.peak+':00 IST.')+'</p><p>'+items.filter(x=>x.status==='Running low').map(x=>'Check remaining portions of '+esc(x.title)+'.').join(' ')+'</p><button data-report="'+id+'">Update crowd</button> <button id="hours">Edit hours & capacity</button><button id="sectionDesk">Section timetable</button><button id="calendar">Service calendar</button><hr><label>Menu item<select id="item"><option value="">Add a dish</option>'+items.map(x=>'<option value="'+x.id+'" '+(x.id===itemId?'selected':'')+'>'+esc(x.title)+'</option>').join('')+'</select></label><form><label>Dish name<input name="title" required maxlength="70" value="'+esc(i.title||'')+'"></label><div class="fields"><label>Price (₹)<input name="price" type="number" min="1" max="2000" value="'+(i.price||'')+'"></label><label>Prep (min)<input name="prep" type="number" min="0" max="90" value="'+(i.prep??'')+'"></label></div><label>Category<select name="category">'+options(['Other','Meal','Snack','Breakfast','Drink'],i.category)+'</select></label><label>Diet<select name="diet">'+options(['unknown','veg','egg','nonveg'],i.diet)+'</select></label><label>Availability<select name="status">'+options(['Unknown','Available','Running low','Sold out'],i.status)+'</select></label><label><input type="checkbox" name="confirmStock">I checked stock now (valid for 20 minutes)</label><details open><summary>Menu evidence and serving times</summary><label>Evidence<select name="evidence">'+options(['Unknown','Verified','Historical','Estimated'],i.evidence)+'</select></label>'+['reference','checked','portion','customization','period'].map(k=>'<label>'+({reference:'Source or board reference',checked:'Date checked',portion:'Portion / meal combination',customization:'Customizations',period:'Meal period'}[k])+'<input name="'+k+'" type="'+(k==='checked'?'date':'text')+'" value="'+esc(i[k]||'')+'"></label>').join('')+scheduleField(i.schedule)+'</details><button type="submit">Save menu item</button></form>' +(i.id!=null?'<button id="retire">Archive selected dish</button>':'')+'<details><summary>Data quality and changes</summary><p>'+items.filter(x=>x.evidence!=='Verified'||x.status==='Unknown'||!x.checked||Date.now()-Date.parse(x.checked)>30*86400000).length+' dishes have missing evidence, unknown stock or a check older than 30 days.</p><p>'+(i.priceHistory||[]).map(h=>'Previous ₹'+h.price+' · '+esc(h.checked||'date unknown')+' · '+esc(h.evidence)).join('<br>')+'</p><p>'+esc(crowdDetails(o)||'Insufficient crowd history.')+'</p>'+ (o.changes||[]).slice(-8).reverse().map(c=>'<p>'+esc(new Date(c.time).toLocaleString())+' · '+esc(c.action)+' '+esc(c.detail)+'</p>').join('')+'</details><button id="logout">Lock desk</button>')
 if($('#retire'))$('#retire').onclick=async()=>{if(confirm('Archive this dish?')){try{await post('/manage',{type:'archiveItem',outlet:id,id:i.id});await reloadDesk(id)}catch(e){$('#feedback').textContent=e.message}}}
 $('#sectionDesk').onclick=()=>{panel('<h3>Section timetable</h3><p>'+Object.keys(data.cohorts||{}).map(esc).join(' · ')+'</p><form><label>Batch and section<input name="section" required maxlength="60"></label><label>Weekly class starts in IST<textarea name="classes" placeholder="Mon 14:00"></textarea></label><label>Weekly break windows (optional, one per line)<textarea name="breaks" placeholder="Mon 12:00-12:30"></textarea></label><button type="submit">Save timetable</button></form>');$('#panel input').onchange=e=>{$('#panel textarea').value=data.cohorts?.[e.target.value]||'';$('#panel textarea[name=breaks]').value=data.breaks?.[e.target.value]||''};formSave(async d=>{await post('/manage',{...d,type:'cohort',outlet:id});await reloadDesk(id)})}
 $('#calendar').onclick=()=>{panel('<h3>Service calendar</h3><p>Use the end of each window for last orders. Date entries override weekly hours for holidays, exams, closures or events.</p><form>'+scheduleField(o.schedule)+'<label>Daily last order (IST, optional)<input name="lastOrder" type="time" value="'+esc(o.lastOrder||'')+'"></label><button type="submit">Save calendar</button></form>');formSave(async d=>{await post('/manage',{...d,type:'schedule',outlet:id});await reloadDesk(id)})}
 $('#configure').onclick=()=>counterForm(o);$('#addCounter').onclick=()=>counterForm();$('#importMenu').onclick=()=>importForm(o);
 $('#which').onchange=e=>manage(+e.target.value);$('#item').onchange=e=>manage(id,e.target.value===''?null:+e.target.value)
 $('#logout').onclick=()=>{key='';dialog.close()}
 formSave(async d=>{await post('/manage',{...d,id:itemId,outlet:id,prep:d.prep===''?null:+d.prep,price:d.price===''?null:+d.price});data=await(await fetch('/api')).json();manage(id,itemId);$('#feedback').textContent='Menu saved.'})
 $('#hours').onclick=()=>{panel('<h3>Service settings</h3><form><label>Opens (IST)<input name="open" type="time" required value="'+o.open+'"></label><label>Closes (IST)<input name="close" type="time" required value="'+o.close+'"></label><label>People served per minute<input type="number" name="capacity" min="1" max="50" required value="'+o.capacity+'"></label><button type="submit">Save settings</button></form>');formSave(async d=>{await post('/manage',{...d,outlet:id,type:'hours',capacity:+d.capacity});dialog.close()})}}
const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('reveal');observer.unobserve(e.target)}}))
document.querySelectorAll('main section').forEach(s=>observer.observe(s))
async function reloadDesk(id){data=await(await fetch('/api')).json();render();manage(id);$('#feedback').textContent='Changes saved.'}
function counterForm(o={}){
 const stops=[...prefs.start.options].map(x=>x.value)
 const number=(name,label,value)=>'<label>'+esc(label)+'<input name="'+esc(name)+'" type="number" min="0" max="120" value="'+(value??'')+'"></label>'
 panel('<h3>Campus counter</h3><form><label>Counter name<input required maxlength="100" name="name" value="'+esc(o.name||'')+'"></label><label>Building / location<input name="location" maxlength="180" placeholder="Building or campus landmark" value="'+esc(o.location||'')+'"></label><label>Record status<select name="source">'+options(['Campus contributor','Pending verification','Demonstration','Checked on campus'],o.source)+'</select></label>'+['lat','lon'].map(k=>'<label>Counter '+(k==='lat'?'latitude':'longitude')+' (optional)<input type="number" step="any" name="'+k+'" value="'+(o[k]??'')+'"></label>').join('')+number('floor','Floor (ground = 0)',o.floor)+number('floorTime','Entrance to counter, minutes one way',o.floorTime)+'<p>Walking minutes to building entrance. Leave unknown routes blank.</p><div class="fields">'+stops.map((s,i)=>number('w'+i,s,o.walks?.[s])).join('')+'</div><button type="submit">Save counter</button></form>'+(o.id!=null?'<button id="archive">Remove from directory</button>':''))
 formSave(async d=>{const n=v=>v===''?null:Number(v);await post('/manage',{type:'counter',outlet:o.id,name:d.name,location:d.location,source:d.source,lat:n(d.lat),lon:n(d.lon),floor:n(d.floor),floorTime:n(d.floorTime),walks:Object.fromEntries(stops.map((s,i)=>[s,n(d['w'+i])]))});await reloadDesk(o.id)})
 if($('#archive'))$('#archive').onclick=async()=>{if(confirm('Hide this counter and its menu? Stored records will be retained.'))try{await post('/manage',{type:'archive',outlet:o.id});await reloadDesk()}catch(e){$('#feedback').textContent=e.message}}
}
function importForm(o){
 panel('<h3>'+esc(o.name)+'</h3><form><label>One dish per line<textarea rows="6" name="rows" placeholder="Dish | rupees | veg or nonveg | Meal, Snack, Breakfast or Drink | prep minutes"></textarea></label><p>Format: dish | price or ? | veg, egg, nonveg or unknown | category | prep minutes or ?. Use Other for an unconfirmed category.</p><button type="submit">Import dishes</button></form><label>Upload menu board (up to 1 MB)<input type="file" id="board" accept="image/jpeg,image/png,image/webp"></label>')
 formSave(async d=>{await post('/manage',{type:'bulk',outlet:o.id,rows:d.rows.trim().split(/\r?\n/)});await reloadDesk(o.id)})
 if(o.hasPhoto){const btn=document.createElement('button');btn.textContent='Extract board text for review';$('#panel').append(btn);btn.onclick=async()=>{btn.disabled=true;try{const r=await fetch('/manage',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({type:'extract',outlet:o.id})});const raw=await r.json();if(!r.ok)throw Error(raw);const field=$('#panel textarea');if(field.value.trim()){const output=document.createElement('pre');output.textContent=raw;$('#panel').append(output)}else field.value=raw.split(/\r?\n/).filter(l=>l.trim()).map(line=>{const m=line.trim().match(/^(.+?)\s+(?:₹|Rs\.?\s*)?(\d{1,4})(?:\.00)?\s*(?:\/-)?$/i);return m?m[1]+' | '+m[2]+' | unknown | Other | ?':line}).join('\n');$('#feedback').textContent='Review the extracted text. Format each row before importing. Imported dishes start unverified.'}catch(e){$('#feedback').textContent=e.message}finally{btn.disabled=false}}}
 $('#board').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>1000000)throw Error('Choose a photo under 1 MB.');const reader=new FileReader();const photo=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)});await post('/manage',{type:'photo',outlet:o.id,photo});await reloadDesk(o.id)}catch(err){$('#feedback').textContent=err.message}}
}

function scheduleField(value){return '<label>Service windows (IST)<textarea rows="4" name="schedule" placeholder="weekday 08:00-10:00,12:00-14:00&#10;weekend closed&#10;2026-12-01 closed">'+esc(value||'')+'</textarea></label><small>One rule per line: daily, weekday, weekend, Mon–Sun or a date. Split overnight windows at midnight.</small>'}

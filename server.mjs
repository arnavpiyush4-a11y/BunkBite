import { summarize,metricLabels } from './crowd.mjs'
import {execFile} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import http from 'node:http'
import fs from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
const file = process.env.BUNKBITE_DATA || 'bunkbite-data.json'
const key = process.env.BUNKBITE_OPERATOR_KEY || randomBytes(15).toString('hex')
const existing = fs.existsSync(file)
const state = existing ? JSON.parse(fs.readFileSync(file)) : {outlets:[],items:[],reports:[]}
if(!state.campusRevision){
 if(existing)fs.copyFileSync(file,file+'.before-campus-'+randomUUID()+'.json',fs.constants.COPYFILE_EXCL)
 const examples=['Courtyard Canteen','Library Kiosk','Hostel Kitchen']
 for(const outlet of state.outlets){
  if((examples.includes(outlet.name)&&(!outlet.source||outlet.source==='Demonstration'))||outlet.name.trim().toLowerCase()==='central canteen')outlet.archived=true
  if(outlet.walks){delete outlet.walks['S Block'];delete outlet.walks.Hostel}
 }
 if(!state.outlets.some(o=>o.name.toLowerCase()==="anna's cafe and restaurant")){
  state.outlets.push({id:Math.max(-1,...state.outlets.map(o=>o.id))+1,name:"Anna's Cafe and Restaurant",location:"Inside ITER Campus 1",source:"Campus contributor",open:"",close:"",walks:{},floor:null,floorTime:null,capacity:null})
 }
 state.campusRevision=1
 fs.writeFileSync(file+'.tmp',JSON.stringify(state));fs.renameSync(file+'.tmp',file)
}
const clients=new Set()
function validSchedule(text=''){
 const clock='(?:[01]\\d|2[0-3]):[0-5]\\d'
 const span=clock+'-'+clock
 const rule=new RegExp('^(?:daily|weekday|weekend|Mon|Tue|Wed|Thu|Fri|Sat|Sun|\\d{4}-\\d{2}-\\d{2}) (?:closed|'+span+'(?:,'+span+')*)$')
 return typeof text==='string'&&text.length<=3000&&text.split(/\r?\n/).every(line=>!line.trim()||rule.test(line.trim()))
}
function snapshot(){
 const now=Date.now()
 return {schemaVersion:2,cohorts:state.cohorts||{},breaks:state.breaks||{},items:state.items.filter(i=>!i.archived).map(i=>({...i,studentStock:state.reports.filter(r=>r.outlet===i.outlet&&r.stockId===i.id&&now-r.time<20*60000).at(-1)?.seenStock,status:(i.stockAt&&now-i.stockAt<20*60000)||state.outlets.find(o=>o.id===i.outlet)?.source==='Demonstration'?i.status:'Unknown'})).filter(i=>state.outlets.some(o=>o.id===i.outlet&&!o.archived)),outlets:state.outlets.filter(o=>!o.archived).map(o=>{
 const reports=state.reports.filter(r=>r.outlet===o.id && now-r.time<1200000)
 const weights=reports.map(r=>(1-(now-r.time)/1200000)*(r.staff?2:1))
 const sum=weights.reduce((a,b)=>a+b,0)
 const avg=fn=>reports.reduce((n,r,i)=>n+fn(r)*weights[i],0)/(sum||1)
 const levels=['Light','Moderate','Heavy']
 const level=levels[Math.round(avg(r=>levels.indexOf(r.level)))]
 const history=state.reports.filter(r=>r.outlet===o.id)
 const hours=Array(24).fill(0)
 history.forEach(r=>{if(r.level==='Heavy')hours[new Date(r.time+19800000).getUTCHours()]++})
 const {photo,...details}=o
 const summary=summarize(history,o,now,state.breaks)
 return {...details,...summary,headingHere:(state.intents||[]).filter(x=>x.outlet===o.id&&now-x.time<600000).length,hasPhoto:!!photo,source:o.source||'Demonstration',last:history.at(-1)?.time,nearbyCount:reports.filter(r=>r.nearby).length,staffCount:reports.filter(r=>r.staff).length,latestQueue:reports.filter(r=>r.queue!=null).at(-1)?.queue,latestWait:reports.filter(r=>r.wait!=null).at(-1)?.wait,peak:Math.max(...hours)>=3?hours.indexOf(Math.max(...hours)):null,count:reports.length,level:sum?level:'No recent reports',updated:reports.length?Math.max(...reports.map(r=>r.time)):null,confidence:reports.length>=3 && reports.every(r=>r.level===level)?'Higher':'Limited'}
 })}
}
function broadcast(){const data='data: '+JSON.stringify(snapshot())+'\n\n';for(const c of clients)c.write(data)}
setInterval(broadcast,15000).unref()
const server=http.createServer(async(req,res)=>{
 const send=(code,msg)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(msg))}
 try{
 req.url=new URL(req.url,'http://localhost').pathname
 if(req.method==='GET' && req.url==='/events'){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});clients.add(res);broadcast();res.on('close',()=>clients.delete(res));return}
 if(req.method==='GET' && /^\/board\/\d+$/.test(req.url)){const photo=state.outlets.find(o=>!o.archived&&o.id===Number(req.url.slice(7)))?.photo;if(!photo)return send(404,'No board');res.setHeader('Content-Type',photo.slice(5,photo.indexOf(';')));return res.end(Buffer.from(photo.split(',')[1],'base64'))}
 if(req.method==='GET' && req.url==='/api')return send(200,snapshot())
 if(req.method==='GET' && ['/','/app.js','/style.css'].includes(req.url)){const path=req.url==='/'?'index.html':req.url.slice(1);res.setHeader('Content-Type',{'index.html':'text/html; charset=utf-8','app.js':'text/javascript','style.css':'text/css'}[path]);return res.end(fs.readFileSync(new URL(path,import.meta.url)))}
 if(req.method!=='POST'||!['/intent','/report','/manage','/login'].includes(req.url))return send(404,'Missing route')
 if(!req.headers['content-type']?.startsWith('application/json'))return send(415,'JSON required')
 let body='';for await(const chunk of req){body+=chunk;if(body.length>(req.url==='/manage'&&req.headers.authorization==='Bearer '+key?1500000:8000))return send(413,'Too large')}
 const d=JSON.parse(body), staff=req.headers.authorization==='Bearer '+key
 if(req.url==='/login')return send(staff?200:403,staff?'OK':'Incorrect operator key')
 const o=state.outlets.find(o=>o.id===d.outlet)
 if(req.url==='/intent'){if(!o||o.archived)return send(400,'Unknown counter');const who=req.headers.cookie?.match(/(?:^|; )bb=([\w-]{36})(?:;|$)/)?.[1]||randomUUID();res.setHeader('Set-Cookie','bb='+who+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000');state.intents=(state.intents||[]).filter(x=>x.who!==who&&Date.now()-x.time<600000);state.intents.push({who,outlet:o.id,time:Date.now()});broadcast();return send(200,'Recorded')}
 if(req.url==='/manage'&&d.type==='extract'){
 if(!staff||!o)return send(403,'Operator access required')
 const image=o.photo?.split(',')[1];if(!image)return send(400,'Upload a board first')
 const path=join(tmpdir(),'bb-'+randomUUID()+'.img')
 try{fs.writeFileSync(path,Buffer.from(image,'base64'));const raw=await new Promise((resolve,reject)=>execFile(process.env.TESSERACT_BIN||'tesseract',[path,'stdout','--psm','6'],{timeout:25000,maxBuffer:150000},(e,out)=>e?reject(e):resolve(out)));return send(200,raw)}
 catch{return send(422,'OCR unavailable. Configure TESSERACT_BIN or transcribe the board below.')}
 finally{fs.rmSync(path,{force:true})}
 }
 if(req.url==='/manage' && ['counter','archive','bulk','photo'].includes(d.type)){
 if(!staff)return send(403,'Operator access required')
 if(d.type==='counter'){
 if(typeof d.name!=='string'||!d.name.trim()||d.name.length>100||typeof d.location!=='string'||d.location.length>180||!['Campus contributor','Demonstration','Pending verification','Checked on campus'].includes(d.source)||![d.floor,d.floorTime,...Object.values(d.walks)].every(n=>n===null||Number.isInteger(n)&&n>=0&&n<=120))return send(400,'Check counter details')
 if(![d.lat,d.lon].every((v,i)=>v==null||Number.isFinite(v)&&Math.abs(v)<=(i?180:90)))return send(400,'Invalid coordinates')
 const counter=o||{id:Math.max(-1,...state.outlets.map(x=>x.id))+1,open:'',close:'',capacity:null}
 Object.assign(counter,{lat:d.lat??null,lon:d.lon??null,name:d.name,location:d.location,floor:d.floor,floorTime:d.floorTime,walks:{...o?.walks,...d.walks},source:d.source})
 if(!o)state.outlets.push(counter)
 }else if(!o)return send(400,'Unknown counter')
 else if(d.type==='archive')o.archived=true
 else if(d.type==='photo'){
 if(typeof d.photo!=='string'||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d.photo))return send(400,'Choose a JPG, PNG or WebP')
 o.photo=d.photo
 }else{
 if(!Array.isArray(d.rows)||!d.rows.length||d.rows.length>150)return send(400,'Enter 1–150 dishes')
 const rows=d.rows.map(line=>line.split('|').map(v=>v.trim()))
 if(rows.some(([name,price,diet,category,prep,...extra])=>extra.length||!name||name.length>70||(price!=='?'&&(!/^\d+$/.test(price)||+price<1||+price>2000))||!['veg','nonveg','egg','unknown'].includes(diet)||!['Breakfast','Meal','Snack','Drink','Other'].includes(category)||(prep!=='?'&&(!/^\d+$/.test(prep)||+prep>90))))return send(400,'Check every row. No dishes imported.')
 const names=new Set(state.items.filter(i=>i.outlet===o.id&&!i.archived).map(i=>i.title.trim().toLowerCase()))
 for(const [name] of rows){const normalized=name.toLowerCase();if(names.has(normalized))return send(409,'Duplicate dish: '+name+'. Edit the existing dish or remove the repeated row.');names.add(normalized)}
 let id=Math.max(-1,...state.items.map(i=>i.id))+1
 for(const [title,price,diet,category,prep] of rows)state.items.push({title,price:price==='?'?null:+price,diet,category,prep:prep==='?'?null:+prep,id:id++,outlet:o.id,status:'Unknown',evidence:'Unknown'})
 }
 }else{
 if(!o||o.archived)return send(400,'Choose an outlet')
 if(req.url==='/report'){
 if(!['Light','Moderate','Heavy'].includes(d.level)||![d.queue,d.wait].every(v=>v==null||Number.isInteger(v)&&v>=0&&v<=180))return send(400,'Invalid observation')
 const metrics={}
 for(const k of Object.keys(metricLabels)){if(d[k]!=null){if(!Number.isFinite(d[k])||d[k]<0||d[k]>(k==='seating'?100:300))return send(400,'Invalid crowd metric');metrics[k]=d[k]}}
 if(d.stockId!=null&&(!state.items.some(i=>!i.archived&&i.id===d.stockId&&i.outlet===o.id)||!['Available','Sold out','Running low'].includes(d.seenStock)))return send(400,'Invalid item observation')
 const who=staff?'staff':req.headers.cookie?.match(/(?:^|; )bb=([\w-]{36})(?:;|$)/)?.[1]||randomUUID()
 if(!staff)res.setHeader('Set-Cookie','bb='+who+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000')
 state.reports=state.reports.filter(r=>Date.now()-r.time<30*86400000 && !(r.outlet===o.id && r.who===who && Date.now()-r.time<1200000))
 const pos=d.position
 const nearby=Number.isFinite(o.lat)&&Number.isFinite(o.lon)&&pos&&[pos.lat,pos.lon,pos.accuracy].every(Number.isFinite)&&pos.accuracy>=0&&pos.accuracy<=60&&Math.hypot((pos.lat-o.lat)*111320,(pos.lon-o.lon)*111320*Math.cos(o.lat*Math.PI/180))+pos.accuracy<=150
 const prediction=summarize(state.reports.filter(r=>r.outlet===o.id),o)
 state.reports.push({stockId:d.stockId,seenStock:d.seenStock,priorWait:prediction.complete?prediction.wait:null,...metrics,nearby:!!nearby,who,outlet:o.id,time:Date.now(),level:d.level,wait:d.wait,queue:d.queue,staff})
 }else{
 if(!staff)return send(403,'Operator access required')
 if(d.type==='cohort'){
 if(typeof d.section!=='string'||!d.section.trim()||d.section.length>60||['__proto__','constructor','prototype'].includes(d.section)||typeof d.classes!=='string'||d.classes.length>2000||d.classes.split(/\r?\n/).some(l=>l.trim()&&!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([01]\d|2[0-3]):[0-5]\d$/.test(l.trim())))return send(400,'Provide a section and weekday class start times')
 if(d.breaks&&!validSchedule(d.breaks))return send(400,'Invalid break window')
 state.breaks={...state.breaks,[d.section]:d.breaks||''}
 state.cohorts={...state.cohorts,[d.section]:d.classes}
 }else if(d.type==='schedule'){
 if((d.lastOrder&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.lastOrder))||!validSchedule(d.schedule))return send(400,'Check schedule format')
 o.schedule=d.schedule;o.lastOrder=d.lastOrder||''
 }else if(d.type==='archiveItem'){
 const i=state.items.find(i=>i.id===d.id&&i.outlet===o.id);if(!i)return send(400,'Unknown dish');i.archived=true
 }else if(d.type==='hours'){
 if(![d.open,d.close].every(v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v))||!Number.isInteger(d.capacity)||d.capacity<1||d.capacity>50)return send(400,'Check hours and serving capacity')
 Object.assign(o,{open:d.open,close:d.close,capacity:d.capacity})
 }else{
 if(!validSchedule(d.schedule)||!['Verified','Historical','Estimated','Unknown'].includes(d.evidence||'Unknown')||['reference','portion','customization','period'].some(k=>d[k]!=null&&(typeof d[k]!=='string'||d[k].length>300)))return send(400,'Check evidence or serving window')
 if(d.evidence==='Verified'&&(!d.reference?.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(d.checked||'')||d.checked>new Date().toISOString().slice(0,10)))return send(400,'Verified dishes need a source and past or current date')
 if(typeof d.title!=='string'||!d.title.trim()||d.title.length>70||(d.price!=null&&(!Number.isInteger(d.price)||d.price<1||d.price>2000))||!['Unknown','Available','Running low','Sold out'].includes(d.status)||!['veg','nonveg','egg','unknown'].includes(d.diet)||!['Breakfast','Snack','Meal','Drink','Other'].includes(d.category)||(d.prep!=null&&(!Number.isInteger(d.prep)||d.prep<0||d.prep>90)))return send(400,'Check menu fields')
 let item=state.items.find(i=>i.id===d.id && i.outlet===o.id)
 if(!item){if(d.id!=null)return send(400,'Unknown item');item={id:Math.max(-1,...state.items.map(i=>i.id))+1,outlet:o.id};state.items.push(item)}
 if(item.evidence==='Verified'&&d.evidence!=='Verified')return send(409,'Recheck the source before editing a verified dish')
 const previous=item.price
 if(previous!=null&&previous!==d.price)item.priceHistory=[...(item.priceHistory||[]),{price:previous,reference:item.reference||'',checked:item.checked||'',evidence:item.evidence||'Unknown',replaced:Date.now()}]
 Object.assign(item,{stockAt:d.confirmStock?Date.now():(item.status===d.status?item.stockAt:null),evidence:d.evidence||'Unknown',checked:d.checked||'',reference:d.reference||'',schedule:d.schedule||'',portion:d.portion||'',customization:d.customization||'',period:d.period||''})
 Object.assign(item,Object.fromEntries(['title','price','status','diet','prep','category'].map(k=>[k,d[k]])))
 }}
 }
 if(req.url==='/manage'){o&&(o.changes=[...(o.changes||[]),{time:Date.now(),action:d.type||'menu edit',detail:d.title||d.name||''}].slice(-50))}
 fs.writeFileSync(file+'.tmp',JSON.stringify(state));fs.renameSync(file+'.tmp',file);broadcast();send(200,'Saved')
 }catch{send(400,'Request could not be saved')}
})
server.listen(process.env.PORT||3001,'0.0.0.0',()=>console.log('BunkBite on port '+server.address().port+' | Operator key: '+key))
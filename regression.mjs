import {summarize} from './crowd.mjs'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunkbite-test-'))
process.env.BUNKBITE_DATA=path.join(dir,'state.json')
process.env.BUNKBITE_OPERATOR_KEY='test'
const initial = [['Courtyard Canteen','Masala dosa',45,'Breakfast','veg'],['Courtyard Canteen','Filter coffee',15,'Drink','veg'],['Library Kiosk','Grilled sandwich',40,'Snack','veg'],['Library Kiosk','Lime soda',20,'Drink','veg'],['Hostel Kitchen','Chicken rice bowl',65,'Meal','nonveg'],['Hostel Kitchen','Dal rice',50,'Meal','veg']]
const fixture = {
 outlets:[...new Set(initial.map(r=>r[0]))].map((name,i)=>({id:i,name,open:'00:00',close:'23:59',capacity:2})),
 items:initial.map(([name,title,price,category,diet],i)=>({id:i,outlet:Math.floor(i/2),title,price,category,diet,status:'Available',prep:[5,1,4,1,3,3][i]})),reports:[]}
fixture.campusRevision=1
for(const o of fixture.outlets){o.source='Demonstration';o.walks={'C Block':2,'BH Campus':4,'LH Campus':7,'BH7':5,'Central Library':3};o.floorTime=0}
fs.writeFileSync(process.env.BUNKBITE_DATA,JSON.stringify(fixture))
let handler
http.createServer=fn=>(handler=fn,{listen(){}})
await import('./server.mjs')
async function call(url,body,headers={}){
 let status=200,result,cookie
 await handler({url,method:body?'POST':'GET',headers:{'content-type':'application/json',...headers},async *[Symbol.asyncIterator](){yield JSON.stringify(body)}},{writeHead(n){status=n},setHeader(k,v){if(k==='Set-Cookie')cookie=v},end(x){result=x}})
 return {status,result,cookie}
}
const admin={authorization:'Bearer test'}
try{
 assert.match(String((await call('/?campus=iter')).result),/BunkBite/)
 const report={outlet:0,level:'Heavy',queue:7,wait:12}
 const first=await call('/report',report)
 await call('/report',report,{cookie:first.cookie})
 const get=async()=>JSON.parse((await call('/api')).result)
 assert.equal((await get()).outlets[0].count,1)
 const bulk={type:'bulk',outlet:1,rows:['Toast | 20 | veg | Snack | 2']}
 assert.equal((await call('/manage',bulk)).status,403)
 assert.equal((await call('/manage',bulk,admin)).status,200)
 assert.equal((await get()).items.at(-1).title,'Toast')
 await call('/report',{outlet:1,level:'Light',wait:2})
 const data=await get(),nodes={}
 const p={budget:70,minutes:25,start:'C Block',diet:'',category:''}
 const $=key=>nodes[key]??=(key==='#prefs'?{checkValidity:()=>true}:{})
 const src=fs.readFileSync(new URL('./app.js',import.meta.url),'utf8')
 const code=src.slice(src.indexOf('function openNow'),src.indexOf('prefs.oninput=')).replace(/if\(!prefs.start.value\).*\n/,'')
 const sandbox={data,$,prefs:$('#prefs'),filters:{},esc:String,favs:new Set(),val:f=>f===nodes['#prefs']?p:{}}
 vm.runInNewContext(code,sandbox)
 let cases=0
 for(const budget of [1,20,45,70,100])for(const minutes of [3,20,25,60])for(const start of ['C Block','BH Campus','LH Campus','BH7','Central Library'])for(const diet of ['','veg','nonveg'])for(const category of ['','Breakfast','Meal','Snack','Drink']){
 Object.assign(p,{budget,minutes,start,diet,category});sandbox.render()
 const html=$('#results').innerHTML
 assert.ok(html.length>20&&!html.includes('NaN'))
 if(html.includes('FITS YOUR BREAK')){
 const found=html.match(/₹(\d+) · (\d+) min round trip/)
 assert.ok(found&&+found[1]<=budget&&+found[2]<=minutes)
 const titles=html.match(/<h3>(.*?)<\/h3>/)[1].split(' + ')
 const items=titles.map(t=>data.items.find(i=>i.title===t))
 assert.ok(items.every(i=>!diet||i.diet===diet))
 assert.ok(!category||items[0].category===category)
 }
 cases++
 }
 Object.assign(p,{budget:100,minutes:60,diet:'veg',category:'Snack'});sandbox.render();assert.match($('#results').innerHTML,/FITS YOUR BREAK/)
 const saturday=Date.parse('2026-11-28T12:15:00+05:30')
 const scheduled={schedule:'weekday 09:00-18:00\nweekend 12:00-13:00'}
 assert.equal(sandbox.openNow(scheduled,saturday),true)
 assert.equal(sandbox.openNow({...scheduled,schedule:scheduled.schedule+'\n2026-11-28 closed'},saturday),false)
 assert.equal(sandbox.openNow({schedule:'daily 08:00-10:00'},saturday),false)
 assert.equal(sandbox.nextClass('Sat 12:45',saturday),30)
 const samples=[{time:saturday-1000,level:'Light',wait:6},{time:saturday-2000,level:'Heavy',wait:12}]
 const live=summarize(samples,{capacity:2},saturday)
 assert.equal(live.conflict,true);assert.equal(live.low,6);assert.equal(live.high,12)
 assert.equal(summarize(samples,{},saturday+1200000).wait,null)
 assert.equal(summarize([{time:saturday,queue:12,rate:3,active:2}],{},saturday).wait,4)
 assert.equal(summarize([{time:saturday,queue:12}],{},saturday).wait,null)
 Object.assign(p,{minutes:60,start:'C Block',destination:'LH Campus'});sandbox.render();assert.match($('#results').innerHTML,/2 min outward \+ 7 min return/)
 const chosen=data.items.find(i=>i.title==='Grilled sandwich')
 chosen.schedule='daily closed';sandbox.render();assert.doesNotMatch($('#results').innerHTML,/<h3>Grilled sandwich/)
 data.outlets[1].schedule='daily closed';sandbox.render();assert.doesNotMatch($('#results').innerHTML,/FITS YOUR BREAK/)
 assert.equal((await call('/manage',{outlet:1,type:'schedule',schedule:'weekend closed'},admin)).status,200)
 assert.equal((await call('/manage',{outlet:1,type:'schedule',schedule:'weekend 99:00-10:00'},admin)).status,400)
 assert.equal((await call('/manage',bulk,admin)).status,409)
 const saved={outlet:1,title:'Test omelette',price:35,category:'Breakfast',diet:'egg',prep:3,status:'Available',confirmStock:true,evidence:'Verified',reference:'Test operator inspection',checked:'2026-01-01',schedule:'weekday 08:00-10:00'}
 assert.equal((await call('/manage',saved,admin)).status,200)
 let dish=(await get()).items.find(i=>i.title===saved.title)
 assert.equal(dish.evidence,'Verified');assert.equal(dish.status,'Available')
 assert.equal((await call('/manage',{...saved,id:dish.id,evidence:'Historical'},admin)).status,409)
 assert.equal((await call('/manage',{...saved,id:dish.id,price:40},admin)).status,200)
 assert.equal((await get()).items.find(i=>i.id===dish.id).priceHistory[0].price,35)
 assert.equal((await call('/report',{outlet:1,level:'Heavy',stockId:dish.id,seenStock:'Sold out',seating:100})).status,200)
 assert.equal((await get()).items.find(i=>i.id===dish.id).studentStock,'Sold out')
 const history=[7,14,21].map((days,i)=>({time:saturday-days*86400000,level:'Moderate',wait:6+i,rate:2}))
 const historyOnly=summarize(history,{},saturday,{Section1:'Sat 12:00-12:30'})
 assert.equal(historyOnly.wait,null);assert.equal(historyOnly.patterns[0].mean,7)
 assert.equal(historyOnly.breakSamples[0].days,3)
 assert.equal(sandbox.openNow({schedule:'daily 08:00-18:00',lastOrder:'12:00'},saturday),false)
 Object.assign(p,{budget:700,minutes:60,start:'D Block',destination:'Bansuri Guru Auditorium',mode:'classes',classes:'',diet:'nonveg',category:''})
 data.outlets=[];sandbox.render()
 for(const expected of ['60-minute break','ILLUSTRATIVE MEAL','Chicken rice bowl','₹120','about 34 min','26 min spare','Bansuri Guru Auditorium'])assert.ok($('#results').innerHTML.includes(expected),expected)
 Object.assign(p,{budget:10,minutes:2,diet:'egg'});sandbox.render();assert.match($('#results').innerHTML,/over budget/);assert.doesNotMatch($('#results').innerHTML,/Chicken/)
 console.log('Schedule, expiry, conflict, wait, duplicate import, closure and return-location checks passed.')
 console.log(cases+' planner cases and route, report, bulk import and access checks passed.')
}finally{fs.rmSync(dir,{recursive:true,force:true})}

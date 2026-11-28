const minute=60000
export const metricLabels={billing:'Billing queue (people)',ordering:'Ordering queue (people)',collection:'Collection queue (people)',seating:'Occupied seats (%)',active:'Active service counters',rate:'People served per minute, all counters',delay:'Extra preparation delay (min)'}
export function summarize(history,outlet,now=Date.now(),breaks={}){
 const recent=history.filter(r=>r.time<=now&&now-r.time<20*minute)
 const timed=[]
 const metrics={}
 for(const r of recent){
  for(const k of Object.keys(metricLabels))if(r[k]!=null)metrics[k]=r[k]
  // Experienced waits cover arrival through collection. Never add stage queues to that interval.
  const rate=r.rate||outlet.capacity
  if(r.wait!=null)timed.push({value:r.wait,complete:true,r})
  else if(r.queue!=null&&rate>0)timed.push({value:r.queue/rate,complete:false,r})
 }
 const complete=timed.some(x=>x.complete)
 const sample=timed.filter(x=>x.complete===complete).sort((a,b)=>a.value-b.value)
 function quantile(q){
  const weights=sample.map(({r})=>(1-(now-r.time)/(20*minute))*(r.staff?2:1)*(r.nearby?1.25:1))
  let target=weights.reduce((a,b)=>a+b,0)*q
  for(const [i,x] of sample.entries()){target-=weights[i];if(target<=0)return x.value}
 }
 const low=sample.length?Math.floor(quantile(.1)):null
 const high=sample.length?Math.ceil(quantile(.9)):null
 const matched=history.filter(r=>r.wait!=null&&r.priorWait!=null&&now-r.time<30*86400000)
 const errorMargin=matched.length>=5?Math.ceil(matched.reduce((s,r)=>s+Math.abs(r.wait-r.priorWait),0)/matched.length):0
 const conflict=new Set(recent.map(r=>r.level)).has('Heavy')&&recent.some(r=>r.level==='Light')
 const buckets=new Map(),breakSamples=new Map(),dayTypes=new Map()
 for(const r of history){
  if(now-r.time<20*minute||now-r.time>30*86400000)continue
  const date=new Date(r.time+19800000),key=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][date.getUTCDay()]+' '+date.getUTCHours()+':00'
  const bucket=buckets.get(key)||{slot:key,day:date.getUTCDay(),hour:date.getUTCHours(),days:new Set(),sum:0,n:0,rates:[],heavy:0,count:0}
  const dayStamp=date.toISOString().slice(0,10)
  bucket.days.add(dayStamp);bucket.count++;if(r.level==='Heavy')bucket.heavy++
  if(r.rate>0)bucket.rates.push(r.rate)
  if(r.wait!=null){bucket.sum+=r.wait;bucket.n++
   const dayName=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][date.getUTCDay()],time=date.toISOString().slice(11,16)
   const type=[0,6].includes(date.getUTCDay())?'Weekend':'Weekday'
   const groups=[[dayTypes,type]]
   for(const [section,windows] of Object.entries(breaks)){
    if(windows.split(/\r?\n/).some(l=>{const [d,w]=l.trim().split(' ');return d===dayName&&w&&time>=w.slice(0,5)&&time<w.slice(6)}))groups.push([breakSamples,section])
   }
   for(const [map,k] of groups){const g=map.get(k)||{days:new Set(),sum:0,n:0};g.days.add(dayStamp);g.sum+=r.wait;g.n++;map.set(k,g)}
  }
  buckets.set(key,bucket)
 }
 const patterns=[...buckets.values()].filter(b=>b.days.size>=3&&b.n>=3).map(b=>({slot:b.slot,day:b.day,hour:b.hour,heavy:b.heavy,count:b.count,rate:b.rates.length>=3?Math.round(b.rates.reduce((a,v)=>a+v,0)/b.rates.length*10)/10:null,days:b.days.size,mean:Math.round(b.sum/b.n),samples:b.n}))
 const local=new Date(now+19800000)
 const later=patterns.filter(p=>p.day===local.getUTCDay()&&p.hour>local.getUTCHours()).sort((a,b)=>a.mean-b.mean)[0]
 const means=map=>[...map].filter(([,g])=>g.days.size>=3).map(([label,g])=>({label,mean:Math.round(g.sum/g.n),days:g.days.size}))
 return {later,dayTypes:means(dayTypes),breakSamples:means(breakSamples),errorMargin,low:low==null?null:Math.max(0,low-errorMargin),high:high==null?null:high+errorMargin,wait:sample.length?Math.round(quantile(.5)):null,complete,conflict,metrics,patterns,waitSamples:sample.length}
}

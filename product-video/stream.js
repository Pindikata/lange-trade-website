
'use strict'
// This worker is scoped exclusively to /product-video/ and only handles media ranges.
// Signed links are returned by the current player and are never stored on disk.
const PART=4194304, pool=new Map()
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
async function sessionFor(key,clientId){
 const tab=clientId&&await self.clients.get(clientId)
 const targets=tab?[tab]:await self.clients.matchAll({type:'window'})
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Player closed')),5000)
  for(const target of targets){
   if(!target.url.startsWith(self.registration.scope+'player.html'))continue
   const {port1,port2}=new MessageChannel()
   port1.onmessage=e=>{
    if(e.data?.key!==key)return
    clearTimeout(timer);port1.close();resolve(e.data)
   }
   target.postMessage(key,[port2])
  }
 })
}
function validate({media:m,urls}){
 if(!m||!Array.isArray(urls)||!Number.isSafeInteger(m.size)||m.size<=0||m.size>536870912||!['video/mp4','video/webm'].includes(m.type)||!/^[a-f0-9-]{36}$/.test(m.id)||urls.length!==Math.ceil(m.size/PART))return false
 return urls.every((url,i)=>{
  const u=new URL(url)
  return u.origin==='https://jekreqfctldkiugeenza.supabase.co'&&u.pathname==='/storage/v1/object/sign/lange-site-assets/video/'+m.id+'/'+i+'.'+m.type.slice(6)&&u.searchParams.has('token')
 })
}
function chunk(url,expected){
 if(!pool.has(url)){
  const job=fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'}).then(async response=>{
   if(!response.ok)throw Error('Video unavailable')
   const buffer=await response.arrayBuffer()
   if(buffer.byteLength!==expected)throw Error('Incomplete video')
   return new Uint8Array(buffer)
  })
  job.catch(()=>pool.delete(url))
  pool.set(url,job)
  if(pool.size>3)pool.delete(pool.keys().next().value)
 }
 return pool.get(url)
}
async function serve(session,request){
 if(!validate(session))return new Response(null,{status:403})
 const {media:{size,type},urls}=session
 const range=request.headers.get('range')
 let start=0,end=size-1
 if(range){
  const match=/^bytes=(\d*)-(\d*)$/i.exec(range)
  if(!match||(!match[1]&&!match[2]))start=size
  else if(!match[1])start=Math.max(0,size-Number(match[2]))
  else{start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]))}
  if(start>end||start>=size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
 }
 const headers={'Accept-Ranges':'bytes','Content-Type':type,'Content-Length':String(end-start+1),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
 if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+size
 let offset=start,stopped=false
 const stream=request.method==='HEAD'?null:new ReadableStream({
   async pull(controller){
    if(stopped)return
    const i=Math.floor(offset/PART),pos=i*PART
    const data=await chunk(urls[i],Math.min(PART,size-pos))
    if(stopped)return
    const next=Math.min(pos+data.length,end+1)
    controller.enqueue(data.slice(offset-pos,next-pos));offset=next
    if(offset>end)controller.close()
   },
   cancel(){stopped=true}
 },{highWaterMark:0})
 return new Response(stream,{status:range?206:200,headers})
}
self.addEventListener('fetch',event=>{
 const url=event.request.url,base=self.registration.scope+'play/'
 if(!url.startsWith(base)||!['GET','HEAD'].includes(event.request.method))return
 const key=url.slice(base.length)
 if(!/^[0-9a-f-]{36}$/.test(key))return
 event.respondWith(sessionFor(key,event.clientId).then(session=>serve(session,event.request)).catch(()=>new Response(null,{status:503})))
})


// The WebView owns the UI. Scriptable serializes the HTTP calls.
let nextId=0,take=null
const pending=new Map(),outbox=[]
function flush(){
  if(!take||!outbox.length)return
  const send=take
  take=null
  send(JSON.stringify(outbox.shift()))
}
window.denonNext=completion=>{take=completion;flush()}
window.denonReply=(id,reply)=>{
  const task=pending.get(id)
  if(!task)return
  pending.delete(id)
  if(reply.error)task.reject(Error(reply.error))
  else task.resolve(reply.value)
}
function phoneIO(payload){
  return new Promise((resolve,reject)=>{
    const id=++nextId
    pending.set(id,{resolve,reject})
    outbox.push({id,payload})
    flush()
  })
}
const phoneSettings=__LOCAL_SETTINGS__

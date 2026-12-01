/* Independent local archive; never deletes or replaces the legacy library. */
(function(root){
"use strict";
function validate(raw){
 const items=JSON.parse(raw===null?"[]":raw);
 const valid=x=>x&&typeof x.title==="string"&&typeof x.kind==="string"&&typeof x.body==="string";
 if(!Array.isArray(items)||!items.every(x=>valid(x)&&typeof x.id==="string"&&Array.isArray(x.versions)&&x.versions.every(v=>valid(v)&&typeof v.at==="string")))throw Error("旧资料格式异常，未迁移");
 if(new Set(items.map(x=>x.id)).size!==items.length)throw Error("资料编号重复");
 return items;
}
function open(){return new Promise((resolve,reject)=>{
 if(!root.indexedDB){reject(Error("IndexedDB 不可用"));return}
 const r=root.indexedDB.open("creative-studio-archive",1);
 r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains("snapshots"))r.result.createObjectStore("snapshots",{keyPath:"id"})};
 r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error("数据库被其他标签页阻塞"));r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result)};
})}
async function archive(raw){
 const items=validate(raw),db=await open(),record={id:root.crypto.randomUUID(),at:new Date().toISOString(),raw:raw===null?"[]":raw,count:items.length};
 try{
 await new Promise((resolve,reject)=>{const tx=db.transaction("snapshots","readwrite");tx.objectStore("snapshots").add(record);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error("写入中断"));tx.onerror=()=>reject(tx.error)});
 const verified=await new Promise((resolve,reject)=>{const tx=db.transaction("snapshots","readonly"),r=tx.objectStore("snapshots").get(record.id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 if(!verified||verified.raw!==record.raw)throw Error("读回校验失败");
 return {id:record.id,count:record.count,at:record.at};
 }finally{db.close()}
}
async function list(){
 const db=await open();try{return await new Promise((resolve,reject)=>{const r=db.transaction("snapshots","readonly").objectStore("snapshots").getAll();r.onsuccess=()=>resolve(r.result.sort((a,b)=>b.at.localeCompare(a.at)));r.onerror=()=>reject(r.error)})}finally{db.close()}
}
root.StudioArchive={validate,archive,list};
})(globalThis);

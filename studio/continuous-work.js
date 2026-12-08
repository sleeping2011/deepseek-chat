/* Durable continuous creation. No model calls for storage or duplicate detection. */
(function(root){
"use strict";
const CHECKPOINT=1000,WINDOW=50000;
const INSTRUCTION="请将创作作品暂存区中的全部正文视为已经完成的作品内容。在遵循原始创作主指令及各项创作元素参考用途的基础上，紧接已经完成的正文，继续创作接下来的3章内容。";
const copy=x=>JSON.parse(JSON.stringify(x));
const chars=x=>Array.from(x);
const count=x=>chars(x).length;
function composeContinuation(work){
 const body=chars(work.text).slice(-WINDOW).join("");
 const materials=work.materials.filter(r=>typeof r.创作元素==="string"&&r.创作元素.trim()).map(r=>({模块:r.模块,参考用途:r.参考用途,...(r.资源说明?{资源说明:r.资源说明}:{}),创作元素:r.创作元素}));
 return "【原始创作主指令】\n"+work.mainInstruction+"\n【创作元素及参考用途】\n"+JSON.stringify(materials,null,2)+"\n【创作作品暂存区正文"+(count(work.text)>WINDOW?"（最近50000字符）":"")+"】\n"+body+"\n【正文结束】\n\n"+INSTRUCTION;
}
function createWorkArchive(indexedDB){
 const open=new Promise((resolve,reject)=>{
  let r;
  try{r=indexedDB.open("creative-studio-works-v1",1)}catch(e){reject(e);return}
  r.onupgradeneeded=()=>{
   const db=r.result;
   db.createObjectStore("works",{keyPath:"id"}).createIndex("createdAt","createdAt");
   db.createObjectStore("rounds",{keyPath:["workId","number"]}).createIndex("workId","workId");
  };
  r.onerror=()=>reject(r.error||Error("无法打开作品数据库"));
  r.onblocked=()=>reject(Error("作品数据库被其他网页占用"));
  r.onsuccess=()=>resolve(r.result);
 });
 // Attach a rejection handler immediately, even before the first call.
 void open.catch(()=>{});
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 const finished=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error("作品保存失败"))});
 return {
  async save(work,round){
   const db=await open,tx=db.transaction(["works","rounds"],"readwrite"),done=finished(tx);
   tx.objectStore("works").put(work);
   if(round)tx.objectStore("rounds").put(round);
   await done;
  },
  async latest(){
   const db=await open,tx=db.transaction(["works"],"readonly");
   const cursor=await request(tx.objectStore("works").index("createdAt").openCursor(null,"prev"));
   return cursor?.value||null;
  },
  async rounds(id){
   const db=await open,tx=db.transaction(["rounds"],"readonly");
   const rows=await request(tx.objectStore("rounds").index("workId").getAll(id));
   return rows.sort((a,b)=>a.number-b.number);
  }
 };
}
function createContinuousWriter(archive,notify,{delay=ms=>new Promise(resolve=>root.setTimeout(resolve,ms)),getTransport=()=>null}={}){
 let work=null,round=null,history=[],active=false,enabled=false,failed=false,reserved=false,restoring=false,revision=0,queue=Promise.resolve(),requestNext=null;
 const announce=(message="")=>{try{notify({work:work?copy(work):null,active,enabled,message,storageFailed:failed})}catch(e){console.error(e)}};
 function fail(e){failed=true;enabled=false;announce("作品本地保存失败，已停止后续自动请求："+String(e?.message||e));}
 function save(includeRound=false){
  const w=copy(work),r=includeRound&&round?copy(round):null;
  const task=queue.then(()=>archive.save(w,r));
  queue=task.catch(()=>{});
  return task;
 }
 async function persist(includeRound=false){
  try{await save(includeRound);return true}catch(e){fail(e);return false}
 }
 function appendThrough(text){
  const length=count(text);
  if(length<=round.appendedCharacters)return;
  const addition=chars(text).slice(round.appendedCharacters).join("");
  if(!round.appendedCharacters&&work.text)work.text+="\n\n";
  work.text+=addition;
  round.appendedCharacters=length;
 }
 // Before an answer diverges from every earlier answer, its prefix is ambiguous.
 // Save it durably as a raw round, but do not pollute the editable manuscript.
 function candidate(text){return history.some(old=>old.startsWith(text))}
 async function checkpoint(text,terminal=false){
  round.text=text;
  if(terminal?!history.includes(text):!candidate(text))appendThrough(text);
  work.updatedAt=Date.now();
  const ok=await persist(true);
  if(ok)announce();
  return ok;
 }
 async function startRound(){
  round={workId:work.id,number:work.roundCount+1,text:"",status:"streaming",appendedCharacters:0,createdAt:Date.now()};
  work.roundCount=round.number;
  work.status="writing";
  if(!await persist(true))throw Error("无法创建正文备份");
  announce("正在创作第 "+round.number+" 轮");
  let output="",saved=0,ended=false;
  return {
   async onText(part){
    if(ended||typeof part!=="string")return;
    output+=part;
    const points=chars(output);
    while(points.length-saved>=CHECKPOINT){
     saved+=CHECKPOINT;
     await checkpoint(points.slice(0,saved).join(""));
    }
   },
   async skip(){
    ended=true;round.status="not-sent";work.roundCount--;work.status="paused";await persist(true);
   },
   async finish(status,resultText){
    if(ended)return;ended=true;
    if(typeof resultText==="string"&&(!output||resultText.startsWith(output)))output=resultText;
    const points=chars(output);
    while(points.length-saved>=CHECKPOINT){
     saved+=CHECKPOINT;await checkpoint(points.slice(0,saved).join(""));
    }
    const duplicate=history.includes(output);
    work.repeatCount=history.length&&history[history.length-1]===output?work.repeatCount+1:1;
    round.status=status;round.duplicate=duplicate;round.finishedAt=Date.now();
    work.status=status;
    await checkpoint(output,true);
    history.push(output);
    if(work.repeatCount>=3){enabled=false;work.status="repeat-stop";await persist();announce("连续3次相同回答，已停止自动续写");}
    else if(!failed)announce(duplicate?"重复回答已独立备份，未追加正文":"第 "+round.number+" 轮已保存");
   }
  };
 }
 async function loop(){
  try{
   while(enabled&&!failed){
    // Delay ordinary errors as well as empty outputs to avoid a hot request loop.
    await delay(work.status==="complete"||work.status==="truncated"?750:3000);
    if(!enabled||failed)break;
    const prompt=composeContinuation(work);
    const current=await startRound();
    if(!enabled||failed){await current.skip();break}
    let result,status="interrupted";
    try{
     result=await requestNext(prompt,new AbortController().signal,current.onText);
     status=typeof result==="string"?"complete":result?.status||"interrupted";
    }catch(e){status="interrupted"}
    await current.finish(status,typeof result==="string"?result:result?.text);
   }
  }catch(e){fail(e)}
  finally{active=false;requestNext=null;announce(failed?"备份异常，自动续写已停止":work?.status==="repeat-stop"?"连续3次相同回答，已停止":"当前回答已保存，不再发起下一轮");}
 }
 return {
  isActive:()=>active,
  reserve(value){reserved=!!value;if(reserved)revision++},
  setEnabled(value){
   enabled=!!value&&!failed;
   if(enabled&&!active&&!reserved&&!restoring&&work){
    const transport=getTransport();
    if(!transport){enabled=false;announce("尚未具备续写请求条件，请确认 API Key 和聊天页面已就绪");return}
    if(work.status==="repeat-stop")work.repeatCount=0;
    active=true;requestNext=transport;announce("已启用当前作品续写");
    void loop();return;
   }
   announce(enabled?"自动续写已勾选；当前或下一次双阶段创作结束后开始续写":"已取消续写；当前回答结束后不再发送");
  },
  async restore(){
   restoring=true;const token=revision;
   try{
    const saved=await archive.latest();
    if(!saved||active||token!==revision)return;
    const rows=await archive.rounds(saved.id);
    if(active||token!==revision)return;
    work=saved;
    history=rows.filter(r=>r.status!=="streaming"&&r.status!=="not-sent").map(r=>r.text);
    const pending=rows.find(r=>r.status==="streaming");
    if(pending){
     round=pending;round.status="interrupted";round.duplicate=history.includes(round.text);
     if(!round.duplicate)appendThrough(round.text);
     work.repeatCount=history.length&&history.at(-1)===round.text?work.repeatCount+1:1;
     history.push(round.text);work.status="interrupted";
     await persist(true);
    }
    announce("已恢复最近的本地作品；自动续写默认关闭");
   }catch(e){fail(e)}finally{restoring=false;announce()}
  },
  async edit(text){
   if(!work)return;
   work.text=String(text);work.updatedAt=Date.now();
   await persist();
   announce();
  },
  async begin(context,extract,launch){
   if(active)return false;
   revision++;active=true;failed=false;requestNext=extract;history=[];round=null;
   work={id:context.id,createdAt:Date.now(),updatedAt:Date.now(),mainInstruction:context.mainInstruction,materials:copy(context.results),text:"",roundCount:0,repeatCount:0,status:"ready"};
   announce("准备首次正文创作");
   try{
    if(!await persist())throw Error("无法保存作品任务");
    const first=await startRound();
    let settled=false;
    const onDone=async status=>{
     if(settled)return;settled=true;
     try{await first.finish(status);await loop()}catch(e){fail(e);active=false;announce()}
    };
    if(!launch(first.onText,onDone)){
     enabled=false;
     await onDone("failed");return false;
    }
    return true;
   }catch(e){fail(e);active=false;announce();return false}
  }
 };
}
root.StudioContinuous={CHECKPOINT,WINDOW,INSTRUCTION,composeContinuation,createWorkArchive,createContinuousWriter};
if(typeof document==="undefined"||document.getElementById("studio-work-panel"))return;
const panel=document.createElement("details");panel.id="studio-work-panel";
panel.innerHTML='<summary>创作作品暂存区 <span id="sw-summary">尚无作品</span></summary><div class="sw-body"><label class="sw-toggle"><input id="sw-auto" type="checkbox"> 自动继续创作（每次续写3章）</label><p id="sw-status" role="status">仅双阶段创作启用本功能，默认不自动续写。已有作品时，勾选即续写当前作品；新任务可在提取期间勾选。</p><textarea id="sw-text" aria-label="创作作品暂存区正文" placeholder="正文将每1000字符保存，支持直接编辑、复制或删除。"></textarea><p class="sw-note">完整作品与每轮原始回答独立保存在本浏览器；续写只读取最近5万字符。疑似重复的流式前缀先保存在原始回答中，确认非重复后追加。关闭网页不会继续运行。</p></div>';
document.body.append(panel);
const toggle=panel.querySelector("#sw-auto"),area=panel.querySelector("#sw-text"),status=panel.querySelector("#sw-status"),summary=panel.querySelector("#sw-summary");
let lastId="",editing=false;
const writer=createContinuousWriter(createWorkArchive(root.indexedDB),e=>{
 toggle.checked=e.enabled;toggle.disabled=e.storageFailed;
 area.disabled=!e.work;
 if(e.work){
  if(lastId!==e.work.id){lastId=e.work.id;panel.open=true;}
  if(area.value!==e.work.text&&!editing){
   const focused=document.activeElement===area,start=area.selectionStart,end=area.selectionEnd,scroll=area.scrollTop,atEnd=area.scrollHeight-area.scrollTop-area.clientHeight<30;
   area.value=e.work.text;
   if(focused)area.setSelectionRange(Math.min(start,area.value.length),Math.min(end,area.value.length));
   area.scrollTop=!focused&&atEnd?area.scrollHeight:scroll;
  }
  summary.textContent=count(e.work.text).toLocaleString()+" 字符 · 第"+e.work.roundCount+"轮 · 重复 "+e.work.repeatCount+"/3"+(e.active?" · 进行中":"");
 }
 if(e.message)status.textContent=e.message;
},{getTransport:()=>root.StudioWorkTransport?.()||null});
area.disabled=true;toggle.disabled=true;
toggle.onchange=()=>writer.setEnabled(toggle.checked);
area.oninput=()=>{editing=true;void writer.edit(area.value);editing=false};
root.StudioWorks=writer;
void writer.restore();
})(globalThis);

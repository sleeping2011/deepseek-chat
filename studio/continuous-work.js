/* Durable continuous creation. No model calls for storage or duplicate detection. */
(function(root){
"use strict";
const CHECKPOINT=500,WINDOW=30000;
const INSTRUCTION="请遵循创作主指令及各项创作元素参考用途，紧接已经完成的正文，继续创作接下来的3章内容。";
const copy=x=>JSON.parse(JSON.stringify(x));
const chars=x=>Array.from(x);
const count=x=>chars(x).length;
function baseMessage(work){
 if(typeof work.baseMessage==="string")return work.baseMessage;
 if(root.StudioReferenceConfig)return root.StudioReferenceConfig.composeExtractedMessage(work.mainInstruction,work.materials);
 const materials=work.materials.filter(r=>typeof r.创作元素==="string"&&r.创作元素.trim());
 return work.mainInstruction+(materials.length?"\n\n【Creative Studio 已提取创作元素】\n"+JSON.stringify(materials,null,2)+"\n【创作元素结束】":"");
}
function composeContinuation(work,requirement=""){
 // Rebuild from the frozen original, not the previous edited version. A paragraph
 // ends at the first blank line (with original separators retained).
 const main=work.mainInstruction,original=baseMessage(work);
 const first=main.split(/\r?\n[ \t]*\r?\n/,1)[0];
 if(!original.startsWith(main))throw Error("原始创作指令与初始消息不匹配");
 const replacement=INSTRUCTION+main.slice(first.length);
 const points=chars(work.text),body=points.slice(-WINDOW).join("");
 return replacement+original.slice(main.length)+"\n\n【创作作品暂存区正文"+(points.length>WINDOW?"（最近30000字符）":"")+"】\n"+body+"\n【正文结束】"+(requirement.trim()?"\n\n【本轮新增创作要求】\n以下要求为本轮续写必须优先落实的创作任务，与原有创作要求冲突时，以本轮新增要求为准。\n在不改写已完成正文的前提下，调整后续剧情，将以下要求融入本轮续写：\n"+requirement:"");
}
function isLengthLimit(error){
 const message=String(error?.message||error||"");
 return error?.status===413||/context[_ -]?length|context window|maximum context|(?:input|prompt|request|message).{0,60}(?:too long|too large|exceed|length limit|maximum length)|too many (?:input )?tokens|(?:maximum|max).{0,40}(?:input|context).{0,30}tokens|上下文.{0,30}(?:超|限|过长)|(?:输入|提问|请求|消息).{0,30}(?:过长|超出|超过|字数限制)/i.test(message);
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
function createContinuousWriter(archive,notify,{delay=ms=>new Promise(resolve=>root.setTimeout(resolve,ms)),getTransport=()=>null,initialRequirement="",saveRequirement=()=>{}}={}){
 let work=null,round=null,history=[],active=false,enabled=false,failed=false,reserved=false,restoring=false,revision=0,queue=Promise.resolve(),requestNext=null,recording=false;
 let requirement=String(initialRequirement),requirementRevision=0;
 function setRequirement(value){requirement=String(value);requirementRevision++;try{saveRequirement(requirement)}catch(e){console.error(e)}announce()}
 const announce=(message="")=>{try{notify({work:work?copy(work):null,active,enabled,requirement,message,storageFailed:failed})}catch(e){console.error(e)}};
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
 function bind(value){
  if(!value||typeof value.sessionId!=="string"||typeof value.messageId!=="string")return;
  work.binding=copy(value);void persist();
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
    if(status==="input-limit"||status==="unavailable"){
     enabled=false;await persist();announce(status==="input-limit"?"提问长度或模型上下文超限，已停止续写，全部正文保留":"无法编辑原创作消息，请打开对应会话并确认原问题版本仍可见；已停止续写");
    }else if(work.repeatCount>=3){enabled=false;work.status="repeat-stop";await persist();announce("连续3次相同回答，已停止自动续写");}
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
    const current=await startRound();
    if(!enabled||failed){await current.skip();break}
    const pending=requirement, prompt=composeContinuation(work,pending);
    if(pending.trim())setRequirement("");
    const consumedRevision=requirementRevision;
    let result,status="interrupted";
    try{
     result=await requestNext(prompt,new AbortController().signal,current.onText,work.binding||null,bind,baseMessage(work));
     status=typeof result==="string"?"complete":result?.status||"interrupted";
    }catch(e){status=isLengthLimit(e)?"input-limit":"interrupted"}
    if(pending.trim()&&requirementRevision===consumedRevision&&!["complete","truncated"].includes(status))setRequirement(pending);
    await current.finish(status,typeof result==="string"?result:result?.text);
   }
  }catch(e){fail(e)}
  finally{active=false;requestNext=null;announce(failed?"备份异常，自动续写已停止":work?.status==="repeat-stop"?"连续3次相同回答，已停止":work?.status==="input-limit"?"提问长度或模型上下文超限，已停止续写":work?.status==="unavailable"?"无法编辑原创作消息，已停止续写":"当前回答已保存，不再发起下一轮");}
 }
 return {
  isActive:()=>active,
  setRequirement,
  setRecording(value){recording=!!value},
  async capture(binding,content){
   if(!recording||active||restoring||reserved||failed)return null;
   active=true;revision++;
   try{
    if(!work||work.binding?.sessionId!==binding.sessionId){history=[];work={id:"record-"+Date.now()+"-"+Math.random().toString(36).slice(2),createdAt:Date.now(),updatedAt:Date.now(),mainInstruction:content,baseMessage:content,materials:[],text:"",roundCount:0,repeatCount:0,status:"ready"};}
    bind(binding);const current=await startRound();
    return {onText:current.onText,async finish(status){try{await current.finish(status);if(enabled){requestNext=getTransport();if(requestNext){void loop();return}}}catch(e){fail(e)}active=false;announce()}};
   }catch(e){fail(e);active=false;return null}
  },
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
   work={id:context.id,createdAt:Date.now(),updatedAt:Date.now(),mainInstruction:context.mainInstruction,materials:copy(context.results),...(typeof context.baseMessage==="string"?{baseMessage:context.baseMessage}:{}),text:"",roundCount:0,repeatCount:0,status:"ready"};
   announce("准备首次正文创作");
   try{
    if(!await persist())throw Error("无法保存作品任务");
    const first=await startRound();
    let settled=false;
    const onDone=async status=>{
     if(settled)return;settled=true;
     try{await first.finish(status);await loop()}catch(e){fail(e);active=false;announce()}
    };
    if(!launch(first.onText,onDone,bind)){
     enabled=false;
     await onDone("failed");return false;
    }
    return true;
   }catch(e){fail(e);active=false;announce();return false}
  }
 };
}
root.StudioContinuous={CHECKPOINT,WINDOW,INSTRUCTION,composeContinuation,isLengthLimit,createWorkArchive,createContinuousWriter};
if(typeof document==="undefined"||document.getElementById("studio-work-panel"))return;
const panel=document.createElement("details");panel.id="studio-work-panel";
panel.innerHTML='<summary>创作作品暂存区 <span id="sw-summary">尚无作品</span></summary><div class="sw-body"><label class="sw-toggle"><input id="sw-auto" type="checkbox"> 自动继续创作（每次续写3章）</label> <label class="sw-toggle"><input id="sw-record" type="checkbox"> 记录</label><label style="display:block;margin-top:8px" for="sw-next">下次续写添加要求（仅下一轮生效）</label><textarea id="sw-next" rows="3" style="width:100%;box-sizing:border-box;height:auto;min-height:64px" placeholder="填写下次续写需要优先落实的创作要求"></textarea><p id="sw-status" role="status">仅双阶段创作启用本功能，默认不自动续写。已有作品时，勾选即续写当前作品；新任务可在提取期间勾选。</p><textarea id="sw-text" aria-label="创作作品暂存区正文" placeholder="正文将每500字符保存，支持直接编辑、复制或删除。"></textarea><p class="sw-note">完整作品与每轮原始回答独立保存在本浏览器；续写通过原生编辑消息功能提交最近30000字符正文；完整作品仍在本地保存，提问或上下文超限时停止。疑似重复的流式前缀先保存在原始回答中，确认非重复后追加。关闭网页不会继续运行。</p></div>';
document.body.append(panel);
const toggle=panel.querySelector("#sw-auto"),area=panel.querySelector("#sw-text"),status=panel.querySelector("#sw-status"),summary=panel.querySelector("#sw-summary");
const next=panel.querySelector("#sw-next"),draftKey="studio-next-continuation-v1";
let draft="";try{draft=root.localStorage.getItem(draftKey)||""}catch(e){console.error(e)}
next.value=draft;
let lastId="",editing=false;
const writer=createContinuousWriter(createWorkArchive(root.indexedDB),e=>{
 if(next.value!==e.requirement)next.value=e.requirement;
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
},{initialRequirement:draft,saveRequirement:value=>root.localStorage.setItem(draftKey,value),getTransport:()=>typeof root.StudioWorkTransport==="function"?(prompt,signal,emit,binding,onBound,original)=>root.StudioWorkTransport(binding,prompt,emit,onBound,original):null});
area.disabled=true;toggle.disabled=true;
toggle.onchange=()=>writer.setEnabled(toggle.checked);
const record=panel.querySelector("#sw-record");record.onchange=()=>writer.setRecording(record.checked);
next.oninput=()=>writer.setRequirement(next.value);
area.oninput=()=>{editing=true;void writer.edit(area.value);editing=false};
root.StudioWorks=writer;
void writer.restore();
})(globalThis);

/* Reference configuration and explicit one-shot bridge to the native chat sender. */
(function(root){
"use strict";
function position(rect,w,h){
 const width=rect?Math.min(Math.max(rect.width,260),Math.max(w-24,120),840):Math.min(440,Math.max(w-24,120));
 if(rect&&rect.top>=100){return {width,left:Math.max(12,Math.min(rect.left,w-width-12)),bottom:Math.max(12,h-rect.top+6),top:null,maxHeight:Math.max(38,Math.min(h*.45,rect.top-18))}}
 return {width,left:Math.max(12,w-width-12),top:62,bottom:null,maxHeight:Math.max(38,Math.min(h*.45,h-75))};
}
root.StudioPanelLayout={position};
if(typeof document==="undefined")return;
if(!root.StudioReferenceConfig||document.getElementById("studio-reference-panel"))return;
const panel=document.createElement("details");
panel.id="studio-reference-panel";
panel.innerHTML='<summary class="sr-heading">参考材料配置 <span>本地 · 未启用</span></summary><div class="sr-body"><p class="sr-note">主指令仍在原聊天框输入。独立任务流先执行各模块提取，再用本次可用结果创作；自动补充模式沿用原来的单次请求。</p><div id="slots"></div><p id="total"></p><label>创作模式<select id="sr-mode"><option value="two-stage">V3 独立任务流 · Pro + 深度思考</option><option value="supplement">V3 自动补充</option></select></label><button type="button" id="sr-show-results">查看素材提取结果</button><label class="sr-send-toggle"><input type="checkbox" id="sr-include" disabled> 启用参考材料创作</label><p class="sr-note" id="sr-send-status" role="status">请先添加参考材料。</p><div class="sr-actions"><button type="button" id="export">导出材料配置</button><button type="button" id="clear">清空配置</button></div><label>导入材料配置 JSON<input id="import" type="file" accept=".json,application/json"></label><p id="feedback" role="status"></p><p class="sr-note">开关默认关闭，成功提交创作后自动关闭。双阶段模式会产生多次 API 调用及相应费用；每累计 300 个输出字符自动备份，模块结束时保存尾部；各模块结束后自动开始创作。长材料可能超过模型上下文限制。</p></div>';
document.body.append(panel);
const include=panel.querySelector("#sr-include"),status=panel.querySelector("#sr-send-status"),heading=panel.querySelector(".sr-heading span");
const mode=panel.querySelector("#sr-mode");
let configured=0,busy=false;
function updateStatus(){
 heading.textContent=include.checked?"下次聊天已启用":"本地 · 未启用";
 if(!busy)status.textContent=!configured?"请先添加参考材料。":include.checked?(mode.value==="two-stage"?"已启用：下一条新消息先提取后创作。":"已启用：下一条新消息将包含当前参考材料。"):"未启用：下一条新消息不会附加当前配置。";
}
const controller=root.StudioReferenceConfig.mount(panel,(count)=>{
 configured=count;include.disabled=busy||!count;if(!count&&!busy)include.checked=false;updateStatus();
});
include.addEventListener("change",updateStatus);
mode.addEventListener("change",updateStatus);
const supplement=root.StudioReferenceConfig.createChatBridge(controller.getConfig,()=>include.checked,(sent)=>{
 include.checked=false;updateStatus();
 if(sent)status.textContent="参考材料已加入本次消息，开关已自动关闭。";
});
const results=document.createElement("aside");
results.id="studio-extraction-results";
results.hidden=true;
results.innerHTML='<div class="sr-results-header"><strong>创作元素 · 独立提取</strong><button type="button" id="sr-results-close" aria-label="关闭素材结果">关闭</button></div><p id="sr-results-status" role="status">尚未提取</p><label class="sr-archive-label">提取批次<select id="sr-archive-select" aria-label="提取批次"><option value="">尚无备份</option></select></label><button type="button" id="sr-cancel-extraction" disabled>取消提取</button><button type="button" id="sr-reuse" disabled>使用新指令重新创作</button><p id="sr-reuse-hint" class="sr-note" role="status"></p><div id="sr-result-slots"></div>';
document.body.append(results);
const resultSlots=new Map(),resultStatus=results.querySelector("#sr-results-status"),cancel=results.querySelector("#sr-cancel-extraction"),archiveSelect=results.querySelector("#sr-archive-select");
const legacyArchive=root.StudioReferenceConfig.createExtractionArchive({
 get length(){return root.localStorage.length},
 key:i=>root.localStorage.key(i),
 getItem:key=>root.localStorage.getItem(key),
 setItem:(key,value)=>root.localStorage.setItem(key,value)
});
const archive=root.StudioReferenceConfig.createBrowserExtractionArchive(root,legacyArchive);
const reuse=results.querySelector("#sr-reuse"),reuseHint=results.querySelector("#sr-reuse-hint");
let displayedId="",retryId="",archiveRevision=0,shownTask=null,editQueue=Promise.resolve();
const chosen=()=>shownTask?shownTask.results.filter(r=>resultSlots.get(r.模块)?.use.checked&&r.创作元素.trim()).map(r=>({...r})):[];
function editResult(name,value){if(busy||!shownTask)return;const task=shownTask;const r=task.results.find(r=>r.模块===name);if(!r)return;r.创作元素=value;r.editedAt=Date.now();const snapshot=JSON.parse(JSON.stringify(task));editQueue=editQueue.catch(()=>{}).then(()=>archive.save(snapshot)).catch(e=>{resultStatus.textContent="编辑保存失败："+e.message;throw e});void editQueue.catch(()=>{});}
function updateUse(){if(chosen().length){mode.value="two-stage";}include.disabled=busy||!configured;}
function updateReuse(){
 reuse.disabled=busy||!displayedId;
 reuse.textContent=retryId?"取消重新创作":"使用新指令重新创作";
 reuseHint.textContent=retryId?"已选定当前备份批次。请在原聊天框输入新指令并发送；不会重新提取。":"选择历史批次后可使用其已保存素材重新创作。";
}
function disarmRetry(){retryId="";updateReuse()}
reuse.onclick=()=>{if(busy)return;if(retryId){disarmRetry();return}if(!displayedId)return;retryId=displayedId;include.checked=false;updateStatus();updateReuse();status.textContent="已选定历史素材；请在聊天框输入新指令并发送。"};
include.addEventListener("change",()=>{if(include.checked)disarmRetry()});
async function refreshArchive(id){
 const revision=++archiveRevision;
 try{
  const tasks=await archive.list();
  if(revision!==archiveRevision)return null;
  archiveSelect.replaceChildren();
  if(!tasks.length){const option=document.createElement("option");option.value="";option.textContent="尚无备份";archiveSelect.append(option);return null}
  for(const task of tasks){
   const option=document.createElement("option");option.value=task.id;
   option.textContent=new Date(task.createdAt).toLocaleString()+" · "+task.results.filter(r=>r.status!=="streaming").length+"/"+task.modules.length+" 模块结束"+(task.sourceTaskId?" · 重新创作":"")+(task.status.startsWith("creation-")?" · "+(creationStatus[task.status.slice(9)]||task.status):"");
   archiveSelect.append(option);
  }
  const task=tasks.find(t=>t.id===id)||tasks[0];archiveSelect.value=task.id;return task;
 }catch(error){resultStatus.textContent="无法读取本地备份："+String(error?.message||error);return null}
}
const creationStatus={complete:"正文完成",truncated:"正文达到输出上限",interrupted:"正文中断",failed:"正文失败",refused:"正文请求被拒绝",cancelled:"正文已停止","input-limit":"提问长度或上下文超限"};
const extractionStatus={streaming:"提取中（临时检查点）",complete:"提取完成",empty:"无可用内容",truncated:"达到输出上限",interrupted:"提取中断",refused:"接口拒绝",cancelled:"已取消"};
function renderBackup(slot,saved){
 const text=saved?.创作元素||"";
 if(slot.output.value!==text)slot.output.value=text;
 slot.output.disabled=busy||!saved||shownTask?.status==="submitted";slot.use.disabled=busy||!saved;
 const length=Array.from(text).length;
 slot.backupState.textContent=saved?(saved.status==="streaming"?"已保存检查点 · ":"已保存 · ")+length+" 字符":"尚未保存";
 if(saved?.status==="refused")slot.backupState.textContent+="（接口拒绝；已保存的非空内容仍作为正文参考）";
}
function renderTask(task,restored=false,persisted=null){
 if(!task)return;
 if(displayedId!==task.id)for(const slot of resultSlots.values())slot.use.checked=false;
 displayedId=task.id;shownTask=JSON.parse(JSON.stringify(restored?task:(persisted||task)));
 const archived=restored?task:persisted;
 for(const [name,slot] of resultSlots){
  const module=task.modules.find(m=>m.模块===name),saved=task.results.find(m=>m.模块===name);
  slot.purpose.textContent=module?module.参考用途+(module.资源说明?"｜"+module.资源说明:""):"";
  const currentStatus=restored&&saved?.status==="streaming"?"上次提取中断，已保存检查点":extractionStatus[saved?.status];
  slot.state.textContent=saved?((currentStatus||(saved.创作元素.trim()?"提取完成":"无可用内容"))+" · "+Array.from(saved.创作元素).length+" 字符"):module?(task.status==="extracting"&&!restored?"等待提取":"未完成"):"未配置";
  const durable=archived?.results.find(m=>m.模块===name);
  renderBackup(slot,durable);
  slot.live.textContent="";slot.liveBox.hidden=true;
  if(!restored&&saved&&saved.创作元素!==durable?.创作元素){slot.live.textContent=saved.创作元素;slot.liveBox.hidden=false;slot.liveTitle.textContent="尚未持久化的内存结果"}
  slot.state.title=saved?.error||"";
 }
 if(restored)resultStatus.textContent="已恢复本地批次 · "+task.results.filter(r=>r.status!=="streaming").length+"/"+task.modules.length+" 模块结束"+(task.status.startsWith("creation-")?"；"+(creationStatus[task.status.slice(9)]||task.status):task.status==="submitted"?"；正文曾提交，未确认最终状态":"；不会自动重新发送");
 updateReuse();updateUse();
}
archiveSelect.onchange=async()=>{if(!busy&&archiveSelect.value){disarmRetry();++archiveRevision;const id=archiveSelect.value;try{const task=await archive.read(id);if(!busy&&archiveSelect.value===id)renderTask(task,true)}catch(error){resultStatus.textContent=String(error?.message||error)}}};
for(const [id,name] of root.StudioReferenceConfig.TYPES){
 const box=document.createElement("section"),title=document.createElement("h3"),state=document.createElement("small"),purpose=document.createElement("p"),output=document.createElement("textarea");purpose.className="sr-purpose";
 const backupBox=document.createElement("div"),backupTitle=document.createElement("h4"),backupState=document.createElement("small");
 backupBox.className="sr-backup-box";backupTitle.textContent="已保存的创作元素";backupState.textContent="尚未保存";const use=document.createElement("input");use.type="checkbox";use.disabled=true;const useLabel=document.createElement("label");useLabel.append(use," 运用");use.onchange=()=>{disarmRetry();updateUse()};output.rows=8;output.disabled=true;output.oninput=()=>editResult(name,output.value);backupBox.append(backupTitle,backupState,useLabel,output);
 const liveBox=document.createElement("details"),liveTitle=document.createElement("summary"),live=document.createElement("pre");
 liveBox.className="sr-live-box";liveBox.hidden=true;liveTitle.textContent="AI 实时输出（临时）";liveBox.append(liveTitle,live);
 title.textContent=name;title.title=({"人物底色":"提取所选女角色的初始身份、身份职能、内核底色、性格缺陷、生活兴趣、外貌特征及核心动机，作为新作品人物设定参考。","人物轨迹":"提取所选女角色的发展弧线及4个关键转折、高光或冲击节点，作为新作品人物发展参考。","情节结构":"提炼所选情节的事件场面、意外变化、冲突交互，作为新作品的情节结构参考。","特定事件场景":"仅作最小必要适配修饰，分别嵌入到创作作品中的合适位置","自定义资源":"根据资源说明和主指令使用此项资料。"})[name]||"";state.textContent="未配置";output.textContent="";
 box.append(title,state,purpose,backupBox,liveBox);results.querySelector("#sr-result-slots").append(box);resultSlots.set(name,{box,state,purpose,output,use,backupState,liveBox,liveTitle,live});
}
function showResults(show){
 results.hidden=!show;document.body.classList.toggle("studio-extraction-open",show);schedule();
}
panel.querySelector("#sr-show-results").onclick=async()=>{showResults(true);if(!busy){const task=await refreshArchive(displayedId);if(!busy)renderTask(task,true)}};
results.querySelector("#sr-results-close").onclick=()=>showResults(false);
const extraction=root.StudioReferenceConfig.createTwoStageBridge(()=>include.checked?controller.getConfig():{version:1,instruction:"",references:root.StudioReferenceConfig.defaults()},event=>{
 const slot=resultSlots.get(event.module);
 if(event.type==="start"||event.type==="retry-start"){
  busy=true;showResults(true);cancel.disabled=false;include.disabled=true;mode.disabled=true;archiveSelect.disabled=true;
  for(const slot of resultSlots.values()){slot.live.textContent="";slot.liveBox.hidden=true;slot.liveTitle.textContent="AI 实时输出（临时）"}
  void refreshArchive(event.task.id);renderTask(event.task,false,event.persisted);
  if(event.type==="retry-start"){cancel.disabled=true;resultStatus.textContent="复用已保存的素材，不重新提取";status.textContent="正在提交新的创作主指令。"}else{disarmRetry();resultStatus.textContent="阶段一：逐模块提取（每 300 字符备份）";status.textContent="正在独立提取素材；主指令已固定。"}
  if(event.warning)resultStatus.textContent+="；"+event.warning;
 }else if(event.type==="module"){
  slot.live.textContent="";slot.liveBox.hidden=false;slot.liveTitle.textContent="AI 实时输出（临时）";slot.state.textContent="正在提取";resultStatus.textContent="正在提取："+event.module;
 }else if(event.type==="delta"){
  slot.live.textContent+=event.text;
 }else if(event.type==="checkpoint"){
  slot.state.textContent="提取中 · "+(event.saved?"已写入临时检查点 ":"仅内存保留 ")+event.characters+" 字符";
  if(event.saved&&event.backup)renderBackup(slot,event.backup);
  if(event.warning)resultStatus.textContent=event.warning;
 }else if(event.type==="done"){
  renderTask(event.task,false,event.persisted);void refreshArchive(event.task.id);resultStatus.textContent=event.module+" "+(extractionStatus[event.status]||"已结束")+" · "+event.task.results.length+"/"+event.task.modules.length+(event.warning?"；"+event.warning:"");
 }else if(event.type==="ready"){
  renderTask(event.task,false,event.persisted);resultStatus.textContent="素材准备完毕，正在提交第二阶段"+(event.warning?"；"+event.warning:"");
 }else if(event.type==="submitted"){
  include.checked=false;disarmRetry();renderTask(event.task,false,event.persisted);resultStatus.textContent="阶段二：已使用本次可用素材提交创作请求，请查看原聊天区"+(event.warning?"；"+event.warning:"");status.textContent="本次可用创作元素及用途已加入消息。";
 }else if(event.type==="settled"){
  if(displayedId===event.task.id){renderTask(event.task,false,event.persisted);resultStatus.textContent=creationStatus[event.creationStatus]||event.creationStatus;if(event.warning)resultStatus.textContent+="；"+event.warning}
  if(!busy)void refreshArchive(displayedId);
 }else if(event.type==="failed"||event.type==="cancelled"){
  if(event.task){renderTask(event.task,false,event.persisted);void refreshArchive(event.task.id)}
  if(slot&&!event.task?.results.some(m=>m.模块===event.module)){slot.state.textContent=event.type==="failed"?"提取失败（未备份）":"已取消（未备份）";slot.live.textContent="";slot.liveBox.hidden=true;}
  resultStatus.textContent=event.message+(event.warning?"；"+event.warning:"");status.textContent=event.message;
 }else if(event.type==="idle"){
  busy=false;for(const [name,slot] of resultSlots){const saved=shownTask?.results.find(r=>r.模块===name);slot.output.disabled=!saved||shownTask?.status==="submitted";slot.use.disabled=!saved;slot.use.checked=false;}cancel.disabled=true;include.disabled=!configured;mode.disabled=false;archiveSelect.disabled=false;updateReuse();void refreshArchive(displayedId);
  if(!configured)include.checked=false;
  heading.textContent=include.checked?"下次聊天已启用":"本地 · 未启用";
 }
},archive);
cancel.onclick=()=>extraction.cancel();
root.StudioChatReferences={
 consume:supplement.consume,
 shouldExtract:()=>!!retryId||chosen().length>0||(include.checked&&mode.value==="two-stage"),
 isBusy:()=>extraction.isBusy()||!!(root.StudioWorks?.isActive()&&(retryId||chosen().length>0||(include.checked&&mode.value==="two-stage"))),
 run:async(text,extract,commit)=>{
  root.StudioWorks?.reserve(true);
  const submit=(content,settled,context)=>root.StudioWorks?root.StudioWorks.begin({...context,baseMessage:content},(prompt,signal,emit,binding,onBound,original)=>root.StudioWorkTransport?root.StudioWorkTransport(binding,prompt,emit,onBound,original):Promise.resolve({status:"unavailable"}),(onText,onDone,onBound)=>commit(content,status=>{settled(status);void onDone(status)},onText,onBound)):commit(content,settled);
  try{await editQueue;const selected=chosen();return await (retryId?extraction.retry(retryId,text,submit):extraction.run(text,extract,submit,selected))}finally{root.StudioWorks?.reserve(false)}
 }
};
function findComposer(){return Array.from(document.querySelectorAll('textarea,[contenteditable="true"][role="textbox"]')).filter(e=>!panel.contains(e)&&!results.contains(e)&&!e.closest("#studio-work-panel")&&e.getClientRects().length>0&&e.getBoundingClientRect().width>=200).map(e=>e.getBoundingClientRect()).filter(r=>r.top>=0&&r.bottom<=innerHeight+2).sort((a,b)=>b.bottom-a.bottom)[0]||null}
let pending=false;
function layout(){pending=false;const p=position(findComposer(),innerWidth,innerHeight);Object.assign(panel.style,{width:p.width+"px",left:p.left+"px",top:p.top===null?"auto":p.top+"px",bottom:p.bottom===null?"auto":p.bottom+"px",maxHeight:p.maxHeight+"px"})}
function schedule(){if(!pending){pending=true;requestAnimationFrame(layout)}}
new MutationObserver(records=>{if(records.some(r=>!panel.contains(r.target)&&!results.contains(r.target)))schedule()}).observe(document.body,{childList:true,subtree:true});
window.addEventListener("resize",schedule);window.addEventListener("scroll",schedule,true);panel.addEventListener("toggle",schedule);document.addEventListener("focusin",schedule);
layout();
void refreshArchive("").then(restored=>{if(restored&&!busy&&!displayedId){renderTask(restored,true);if(innerWidth>=1200)showResults(true)}});
})(globalThis);
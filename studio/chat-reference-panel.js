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
panel.innerHTML='<summary class="sr-heading">参考材料配置 <span>本地 · 未启用</span></summary><div class="sr-body"><p class="sr-note">主指令仍在原聊天框输入。双阶段模式先独立提取各模块素材，再用提取结果创作；自动补充模式沿用原来的单次请求。</p><div id="slots"></div><p id="total"></p><label>创作模式<select id="sr-mode"><option value="two-stage">V3 双阶段创作 · Pro + 深度思考</option><option value="supplement">V3 自动补充</option></select></label><button type="button" id="sr-show-results">查看素材提取结果</button><label class="sr-send-toggle"><input type="checkbox" id="sr-include" disabled> 将参考材料加入下一条聊天消息</label><p class="sr-note" id="sr-send-status" role="status">请先添加参考材料。</p><div class="sr-actions"><button type="button" id="export">导出材料配置</button><button type="button" id="clear">清空配置</button></div><label>导入材料配置 JSON<input id="import" type="file" accept=".json,application/json"></label><p id="feedback" role="status"></p><p class="sr-note">开关默认关闭，成功提交创作后自动关闭。双阶段模式会产生多次 API 调用及相应费用；每个模块完成即自动保存到本浏览器，可在右侧查看历史批次或导出。长材料可能超过模型上下文限制。</p></div>';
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
results.innerHTML='<div class="sr-results-header"><strong>创作元素 · 独立提取</strong><button type="button" id="sr-results-close" aria-label="关闭素材结果">关闭</button></div><label>素材备份批次 <select id="sr-archive-batch" aria-label="素材备份批次"></select></label><button type="button" id="sr-archive-export" disabled>导出本批素材 JSON</button><p id="sr-results-status" role="status">尚未提取</p><button type="button" id="sr-cancel-extraction" disabled>取消提取</button><div id="sr-result-slots"></div>';
document.body.append(results);
const resultSlots=new Map(),resultStatus=results.querySelector("#sr-results-status"),cancel=results.querySelector("#sr-cancel-extraction");
for(const [id,name] of root.StudioReferenceConfig.TYPES){
 const box=document.createElement("section"),title=document.createElement("h3"),state=document.createElement("small"),output=document.createElement("pre");
 title.textContent=name;state.textContent="未配置";output.textContent="";
 box.append(title,state,output);results.querySelector("#sr-result-slots").append(box);resultSlots.set(name,{box,state,output});
}
const archive=root.StudioReferenceConfig.createExtractionArchive({
 getItem:key=>root.localStorage.getItem(key),
 setItem:(key,value)=>root.localStorage.setItem(key,value),
 get length(){return root.localStorage.length},
 key:index=>root.localStorage.key(index)
});
const batchSelect=results.querySelector("#sr-archive-batch"),exportBatch=results.querySelector("#sr-archive-export");
let viewedBatch=null;
function refreshBatches(selected=viewedBatch){
 try{
  const batches=archive.list();
  batchSelect.textContent="";
  for(const batch of batches){
   const option=document.createElement("option");
   option.value=batch.id;
   option.textContent=new Date(batch.createdAt).toLocaleString()+" · "+batch.results.length+"/"+batch.modules.length+" 已备份";
   batchSelect.append(option);
  }
  viewedBatch=batches.some(b=>b.id===selected)?selected:batches[0]?.id||null;
  if(viewedBatch)batchSelect.value=viewedBatch;
  exportBatch.disabled=!viewedBatch;
 }catch(error){resultStatus.textContent="无法读取本地素材备份："+error.message;exportBatch.disabled=true;}
}
function renderBatch(){
 if(!viewedBatch)return;
 try{
  const batch=archive.read(viewedBatch);
  for(const [name,slot] of resultSlots){
   const entry=batch.results.find(x=>x.模块===name),metadata=batch.modules.find(x=>x.模块===name);
   slot.state.textContent=entry?entry.完成状态+" · 已备份":metadata?"尚未完成":"未配置";
   slot.output.textContent=entry?"用途："+entry.参考用途+(entry.资源说明?"\n资源说明："+entry.资源说明:"")+"\n\n"+(entry.创作元素||"（空结果）"):"";
  }
  resultStatus.textContent="本地备份： "+batch.results.length+"/"+batch.modules.length+" 个模块";
 }catch(error){resultStatus.textContent="无法读取素材备份："+error.message}
}
batchSelect.onchange=()=>{if(!busy){viewedBatch=batchSelect.value;renderBatch()}};
exportBatch.onclick=()=>{
 try{
  const batch=archive.read(viewedBatch),url=URL.createObjectURL(new Blob([JSON.stringify(batch,null,2)],{type:"application/json"})),a=document.createElement("a");
  a.href=url;a.download="creative-studio-elements-"+batch.id+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(error){resultStatus.textContent="导出失败："+error.message}
};
function showResults(show){
 results.hidden=!show;document.body.classList.toggle("studio-extraction-open",show);schedule();
}
panel.querySelector("#sr-show-results").onclick=()=>{if(!busy){refreshBatches();renderBatch()}showResults(true)};
results.querySelector("#sr-results-close").onclick=()=>showResults(false);
const extraction=root.StudioReferenceConfig.createTwoStageBridge(controller.getConfig,event=>{
 const slot=resultSlots.get(event.module);
 if(event.type==="start"){
  busy=true;viewedBatch=event.batchId;refreshBatches(viewedBatch);batchSelect.disabled=true;showResults(true);cancel.disabled=false;include.disabled=true;mode.disabled=true;
  for(const [name,s] of resultSlots){s.state.textContent=event.modules.includes(name)?"等待提取":"未配置";s.output.textContent="";}
  resultStatus.textContent="阶段一：逐模块提取（Pro + 深度思考）";status.textContent="正在独立提取素材，请保持当前会话和主指令不变。";
 }else if(event.type==="module"){
  slot.state.textContent="正在提取";resultStatus.textContent="正在提取："+event.module;
 }else if(event.type==="delta"){
  slot.output.textContent+=event.text;
 }else if(event.type==="done"){
  refreshBatches(event.batchId);slot.state.textContent=event.entry.完成状态+" · 已备份";slot.output.textContent="用途："+event.entry.参考用途+(event.entry.资源说明?"\n资源说明："+event.entry.资源说明:"")+"\n\n"+(event.text||"（空结果）");
 }else if(event.type==="ready"){
  resultStatus.textContent="素材已提取，正在提交阶段二创作请求";
 }else if(event.type==="submitted"){
  include.checked=false;resultStatus.textContent="阶段二：创作请求已提交，请查看原聊天区";status.textContent="创作元素已加入本次消息。";
 }else if(event.type==="failed"||event.type==="cancelled"){
  if(slot){slot.state.textContent=event.type==="failed"?"提取失败":"已取消";slot.output.textContent="";}
  resultStatus.textContent=event.message;status.textContent=event.message;
 }else if(event.type==="idle"){
  busy=false;cancel.disabled=true;include.disabled=!configured;mode.disabled=false;batchSelect.disabled=false;
  if(!configured)include.checked=false;
  heading.textContent=include.checked?"下次聊天已启用":"本地 · 未启用";
 }
},archive);
cancel.onclick=()=>extraction.cancel();
root.StudioChatReferences={
 consume:supplement.consume,
 shouldExtract:()=>include.checked&&mode.value==="two-stage",
 isBusy:extraction.isBusy,
 run:extraction.run
};
function findComposer(){return Array.from(document.querySelectorAll('textarea,[contenteditable="true"][role="textbox"]')).filter(e=>!panel.contains(e)&&!results.contains(e)&&e.getClientRects().length>0&&e.getBoundingClientRect().width>=200).map(e=>e.getBoundingClientRect()).filter(r=>r.top>=0&&r.bottom<=innerHeight+2).sort((a,b)=>b.bottom-a.bottom)[0]||null}
let pending=false;
function layout(){pending=false;const p=position(findComposer(),innerWidth,innerHeight);Object.assign(panel.style,{width:p.width+"px",left:p.left+"px",top:p.top===null?"auto":p.top+"px",bottom:p.bottom===null?"auto":p.bottom+"px",maxHeight:p.maxHeight+"px"})}
function schedule(){if(!pending){pending=true;requestAnimationFrame(layout)}}
new MutationObserver(records=>{if(records.some(r=>!panel.contains(r.target)&&!results.contains(r.target)))schedule()}).observe(document.body,{childList:true,subtree:true});
window.addEventListener("resize",schedule);window.addEventListener("scroll",schedule,true);panel.addEventListener("toggle",schedule);document.addEventListener("focusin",schedule);
layout();
refreshBatches();renderBatch();
})(globalThis);
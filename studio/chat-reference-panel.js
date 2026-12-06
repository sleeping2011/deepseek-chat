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
panel.innerHTML='<summary class="sr-heading">参考材料配置 <span>本地 · 未启用</span></summary><div class="sr-body"><p class="sr-note">主指令仍在原聊天框输入。双阶段模式先独立提取各模块素材，再用提取结果创作；自动补充模式沿用原来的单次请求。</p><div id="slots"></div><p id="total"></p><label>创作模式<select id="sr-mode"><option value="two-stage">V3 双阶段创作 · Pro + 深度思考</option><option value="supplement">V3 自动补充</option></select></label><button type="button" id="sr-show-results">查看素材提取结果</button><label class="sr-send-toggle"><input type="checkbox" id="sr-include" disabled> 将参考材料加入下一条聊天消息</label><p class="sr-note" id="sr-send-status" role="status">请先添加参考材料。</p><div class="sr-actions"><button type="button" id="export">导出材料配置</button><button type="button" id="clear">清空配置</button></div><label>导入材料配置 JSON<input id="import" type="file" accept=".json,application/json"></label><p id="feedback" role="status"></p><p class="sr-note">开关默认关闭，成功提交创作后自动关闭。双阶段模式会产生多次 API 调用及相应费用；正常结束的提取结果自动保存在此浏览器，材料与参数一致时可复用；流式预览不作为已完成素材。长材料可能超过模型上下文限制。</p></div>';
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
results.innerHTML='<div class="sr-results-header"><strong>创作元素 · 独立提取</strong><button type="button" id="sr-results-close" aria-label="关闭素材结果">关闭</button></div><p id="sr-results-status" role="status">尚未提取</p><button type="button" id="sr-cancel-extraction" disabled>取消提取</button><label class="sr-cache-option"><input type="checkbox" id="sr-reuse-completed" checked> 复用匹配的已完成素材</label><button type="button" id="sr-clear-checkpoints">清除已保存素材</button><p class="sr-cache-note">仅备份正常完成的模块；未确认的流式输出不会保存。修改材料或参数后会重新提取。</p><div id="sr-result-slots"></div>';
document.body.append(results);
const resultSlots=new Map(),resultStatus=results.querySelector("#sr-results-status"),cancel=results.querySelector("#sr-cancel-extraction"),reuse=results.querySelector("#sr-reuse-completed"),clearCheckpoints=results.querySelector("#sr-clear-checkpoints");
let storage=null;
try{storage=root.localStorage}catch{}
const checkpoints=root.StudioReferenceConfig.createExtractionCheckpointStore(storage);
function displaySaved(name,slot,label){
 const saved=checkpoints.read(name);
 slot.state.textContent=saved?label+(saved.persisted?" · 已备份":" · 仅本页"):"未提取";
 slot.output.textContent=saved?.text||"";
 return !!saved;
}
for(const [id,name] of root.StudioReferenceConfig.TYPES){
 const box=document.createElement("section"),title=document.createElement("h3"),state=document.createElement("small"),output=document.createElement("pre");
 title.textContent=name;state.textContent="未配置";output.textContent="";
 box.append(title,state,output);results.querySelector("#sr-result-slots").append(box);const slot={box,state,output};resultSlots.set(name,slot);displaySaved(name,slot,"上次已完成");
}
if([...resultSlots.keys()].some(name=>checkpoints.read(name)))resultStatus.textContent="已恢复本地备份；发送时核对当前材料和参数。";
clearCheckpoints.onclick=()=>{
 if(busy||!root.confirm("清除本浏览器保存的创作元素备份？不会删除聊天历史或原始参考材料。"))return;
 const ok=checkpoints.clear();
 for(const [name,slot] of resultSlots)displaySaved(name,slot,"上次已完成");
 resultStatus.textContent=ok?"已清除创作元素备份。":"部分备份无法清除，请检查浏览器存储权限。";
};
function showResults(show){
 results.hidden=!show;document.body.classList.toggle("studio-extraction-open",show);schedule();
}
panel.querySelector("#sr-show-results").onclick=()=>showResults(true);
results.querySelector("#sr-results-close").onclick=()=>showResults(false);
const extraction=root.StudioReferenceConfig.createTwoStageBridge(controller.getConfig,event=>{
 const slot=resultSlots.get(event.module);
 if(event.type==="start"){
  busy=true;showResults(true);cancel.disabled=false;include.disabled=true;mode.disabled=true;reuse.disabled=true;clearCheckpoints.disabled=true;
  for(const [name,s] of resultSlots){
   const hasSaved=displaySaved(name,s,event.modules.includes(name)?"上次已完成 · 待核对":"上次已完成 · 本轮未配置");
   if(!hasSaved)s.state.textContent=event.modules.includes(name)?"等待提取":"未配置";
  }
  resultStatus.textContent="阶段一：逐模块提取（Pro + 深度思考）";status.textContent="正在独立提取素材，请保持当前会话和主指令不变。";
 }else if(event.type==="module"){
  slot.state.textContent="正在提取 · 未确认";slot.output.textContent="";resultStatus.textContent="正在提取："+event.module;
 }else if(event.type==="delta"){
  slot.output.textContent+=event.text;
 }else if(event.type==="done"||event.type==="reused"){
  slot.state.textContent=(event.type==="reused"?"已复用":"提取完成")+(event.persisted?" · 已备份":" · 仅本页");
  slot.output.textContent=event.text;
 }else if(event.type==="ready"){
  resultStatus.textContent="素材已提取，正在提交阶段二创作请求";
 }else if(event.type==="submitted"){
  include.checked=false;resultStatus.textContent="阶段二：创作请求已提交，请查看原聊天区";status.textContent="创作元素已加入本次消息。";
 }else if(event.type==="failed"||event.type==="cancelled"){
  if(slot){const label=event.type==="failed"?"本次失败":"本次取消";if(!displaySaved(event.module,slot,label+" · 上次已完成（未用于本次创作）"))slot.state.textContent=label;}
  resultStatus.textContent=event.message;status.textContent=event.message;
 }else if(event.type==="idle"){
  busy=false;cancel.disabled=true;include.disabled=!configured;mode.disabled=false;reuse.disabled=false;clearCheckpoints.disabled=false;
  if(!configured)include.checked=false;
  heading.textContent=include.checked?"下次聊天已启用":"本地 · 未启用";
 }
},{store:checkpoints,reuse:()=>reuse.checked});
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
})(globalThis);
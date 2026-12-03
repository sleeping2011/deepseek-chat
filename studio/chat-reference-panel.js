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
panel.innerHTML='<summary class="sr-heading">参考材料配置 <span>本地 · 未启用</span></summary><div class="sr-body"><p class="sr-note">主指令仍在原聊天框输入。启用后，非空参考材料及选择参数将随下一条新消息发送给当前 API 服务，并保存在该条聊天记录中。</p><div id="slots"></div><p id="total"></p><label class="sr-send-toggle"><input type="checkbox" id="sr-include" disabled> 将参考材料加入下一条聊天消息</label><p class="sr-note" id="sr-send-status" role="status">请先添加参考材料。</p><div class="sr-actions"><button type="button" id="export">导出材料配置</button><button type="button" id="clear">清空配置</button></div><label>导入材料配置 JSON<input id="import" type="file" accept=".json,application/json"></label><p id="feedback" role="status"></p><p class="sr-note">开关默认关闭，发送后自动关闭；此前已发送的资料仍属于原会话上下文。长材料可能超过模型上下文限制。</p></div>';
document.body.append(panel);
const include=panel.querySelector("#sr-include"),status=panel.querySelector("#sr-send-status"),heading=panel.querySelector(".sr-heading span");
let configured=0;
function updateStatus(){
 heading.textContent=include.checked?"下次聊天已启用":"本地 · 未启用";
 status.textContent=!configured?"请先添加参考材料。":include.checked?"已启用：下一条新消息将包含当前参考材料。":"未启用：下一条新消息不会附加当前配置。";
}
const controller=root.StudioReferenceConfig.mount(panel,(count)=>{
 configured=count;include.disabled=!count;if(!count)include.checked=false;updateStatus();
});
include.addEventListener("change",updateStatus);
root.StudioChatReferences=root.StudioReferenceConfig.createChatBridge(controller.getConfig,()=>include.checked,(sent)=>{
 include.checked=false;updateStatus();
 if(sent)status.textContent="参考材料已加入本次消息，开关已自动关闭。";
});
function findComposer(){return Array.from(document.querySelectorAll('textarea,[contenteditable="true"][role="textbox"]')).filter(e=>!panel.contains(e)&&e.getClientRects().length>0&&e.getBoundingClientRect().width>=200).map(e=>e.getBoundingClientRect()).filter(r=>r.top>=0&&r.bottom<=innerHeight+2).sort((a,b)=>b.bottom-a.bottom)[0]||null}
let pending=false;
function layout(){pending=false;const p=position(findComposer(),innerWidth,innerHeight);Object.assign(panel.style,{width:p.width+"px",left:p.left+"px",top:p.top===null?"auto":p.top+"px",bottom:p.bottom===null?"auto":p.bottom+"px",maxHeight:p.maxHeight+"px"})}
function schedule(){if(!pending){pending=true;requestAnimationFrame(layout)}}
new MutationObserver(records=>{if(records.some(r=>!panel.contains(r.target)))schedule()}).observe(document.body,{childList:true,subtree:true});
window.addEventListener("resize",schedule);window.addEventListener("scroll",schedule,true);panel.addEventListener("toggle",schedule);document.addEventListener("focusin",schedule);
layout();
})(globalThis);
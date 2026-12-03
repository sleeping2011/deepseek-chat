/* Local reference configuration UI only. Does not interact with API or messages. */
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
panel.innerHTML='<summary class="sr-heading">参考材料配置 <span>本地 · 尚未接入生成</span></summary><div class="sr-body"><p class="sr-note">配置仅保留在本页，不会加入聊天请求。主指令仍在原聊天框输入。</p><div id="slots"></div><p id="total"></p><div class="sr-actions"><button type="button" id="export">导出材料配置</button><button type="button" id="clear">清空配置</button></div><label>导入材料配置 JSON<input id="import" type="file" accept=".json,application/json"></label><p id="feedback" role="status"></p><p class="sr-note">规则状态：普通小说 E1–E4 / U1–U4 已内置供查看，未接入生成。</p></div>';
document.body.append(panel);
root.StudioReferenceConfig.mount(panel);
function findComposer(){return Array.from(document.querySelectorAll('textarea,[contenteditable="true"][role="textbox"]')).filter(e=>!panel.contains(e)&&e.getClientRects().length>0&&e.getBoundingClientRect().width>=200).map(e=>e.getBoundingClientRect()).filter(r=>r.top>=0&&r.bottom<=innerHeight+2).sort((a,b)=>b.bottom-a.bottom)[0]||null}
let pending=false;
function layout(){pending=false;const p=position(findComposer(),innerWidth,innerHeight);Object.assign(panel.style,{width:p.width+"px",left:p.left+"px",top:p.top===null?"auto":p.top+"px",bottom:p.bottom===null?"auto":p.bottom+"px",maxHeight:p.maxHeight+"px"})}
function schedule(){if(!pending){pending=true;requestAnimationFrame(layout)}}
new MutationObserver(records=>{if(records.some(r=>!panel.contains(r.target)))schedule()}).observe(document.body,{childList:true,subtree:true});
window.addEventListener("resize",schedule);window.addEventListener("scroll",schedule,true);panel.addEventListener("toggle",schedule);document.addEventListener("focusin",schedule);
layout();
})(globalThis);
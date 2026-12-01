"use strict";
const $=id=>document.getElementById(id), key="creative-studio-library-v1";
let data=[],active=null,dirty=false,lastRaw=null;
function note(s){$("status").textContent=s}
try{lastRaw=localStorage.getItem(key);const parsed=JSON.parse(lastRaw||"[]"); if(Array.isArray(parsed))data=parsed;}catch{note("读取本地资料失败，请导入备份。")}
function store(next){try{if(localStorage.getItem(key)!==lastRaw){note("另一标签页已更新资料。请先复制未保存正文，再刷新页面。");return false}const raw=JSON.stringify(next);localStorage.setItem(key,raw);lastRaw=raw;data=next;return true}catch{note("保存失败：浏览器存储不足或不可用。请立即导出备份。");return false}}
function current(){return data.find(x=>x.id===active)}
function snapshot(){return {title:$("title").value.trim()||"未命名",kind:$("kind").value,body:$("body").value}}
function count(){ $("count").textContent="字符数："+Array.from($("body").value).length; $("left").textContent=$("body").value }
function allow(){return !dirty||confirm("有未保存修改，是否继续？")}
function openItem(id){if(!allow())return;active=id;const x=current();$("title").value=x?.title||"";$("kind").value=x?.kind||"写作笔记";$("body").value=x?.body||"";dirty=false;render();count()}
function option(sel,value,label){const o=document.createElement("option");o.value=value;o.textContent=label;sel.append(o)}
function render(){$("metrics").textContent="稿件 "+data.filter(x=>x.kind==="稿件").length+" 份；当前资料总字符 "+data.reduce((n,x)=>n+Array.from(x.body).length,0)+"；历史版本 "+data.reduce((n,x)=>n+x.versions.length,0)+" 个";const q=$("search").value.toLowerCase(),list=$("list");list.replaceChildren();for(const x of data.filter(x=>(!$("filter").value||x.kind===$("filter").value)&&(x.title+" "+x.body).toLowerCase().includes(q))){const b=document.createElement("button");b.textContent=x.kind+" · "+x.title;b.setAttribute("aria-current",String(x.id===active));b.onclick=()=>openItem(x.id);list.append(b)}
$("summary").textContent="共 "+data.length+" 份资料 · "+data.reduce((n,x)=>n+x.versions.length,0)+" 个版本";const v=$("versions");v.replaceChildren();option(v,"","选择版本");(current()?.versions||[]).forEach((x,i)=>option(v,String(i),new Date(x.at).toLocaleString()+" · "+x.title));const c=$("compare"),prior=c.value;c.replaceChildren();option(c,"","请选择");data.forEach(x=>option(c,x.id,x.title));if(data.some(x=>x.id===prior))c.value=prior;showCompare()}
function showCompare(){$("right").textContent=data.find(x=>x.id===$("compare").value)?.body||""}
function download(name,content,type){const u=URL.createObjectURL(new Blob([content],{type})),a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
$("new").onclick=()=>openItem(null);$("search").oninput=render;$("filter").onchange=render;$("compare").onchange=showCompare;
for(const id of ["title","kind","body"])$(id).oninput=()=>{dirty=true;count()};
$("save").onclick=()=>{const s=snapshot(),old=current(),at=new Date().toISOString(),id=old?.id||crypto.randomUUID(),entry={id,...s,updated:at,versions:[{...s,at},...(old?.versions||[])]};if(store([entry,...data.filter(x=>x.id!==id)])){active=id;dirty=false;render();note("已保存新版本。")}};
$("restore").onclick=()=>{const v=$("versions").value;if(v==="")return;const x=current()?.versions[Number(v)];if(!x||!allow())return;$("title").value=x.title;$("kind").value=x.kind;$("body").value=x.body;dirty=true;count();note("已载入旧版本，点击保存可另存新版本。")};
$("remove").onclick=()=>{if(!current()||!confirm("删除此资料及全部版本？"))return;if(store(data.filter(x=>x.id!==active))){dirty=false;openItem(null);note("已删除。")}};
$("copy").onclick=async()=>{try{await navigator.clipboard.writeText($("body").value);note("已复制。")}catch{note("复制失败，请手动选择正文。")}};
$("txt").onclick=()=>download(snapshot().title.replace(/[\\/:*?"<>|]/g,"_")+".txt",$("body").value,"text/plain;charset=utf-8");
$("backup").onclick=()=>download("creative-studio-backup.json",JSON.stringify({version:1,items:data},null,2),"application/json");
$("import").onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>20000000)throw Error("文件过大");const x=JSON.parse(await f.text());const valid=v=>v&&typeof v.title==="string"&&typeof v.body==="string"&&["写作笔记","故事构思","稿件","编辑规范"].includes(v.kind);if(x.version!==1||!Array.isArray(x.items)||!x.items.every(v=>valid(v)&&Array.isArray(v.versions)&&v.versions.every(w=>valid(w)&&typeof w.at==="string")))throw Error("备份格式错误");if(!confirm("导入为新资料，保留当前资料？"))return;const items=x.items.map(v=>({id:crypto.randomUUID(),title:v.title,kind:v.kind,body:v.body,updated:new Date().toISOString(),versions:v.versions.map(w=>({title:w.title,kind:w.kind,body:w.body,at:w.at}))}));if(store([...items,...data])){render();note("导入成功。")}}catch(err){note("导入失败："+err.message)}finally{e.target.value=""}};
window.addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue=""}});openItem(data[0]?.id||null);
$("md").onclick=()=>download("draft.md","# "+snapshot().title+"\n\n"+$("body").value,"text/markdown;charset=utf-8");
$("duplicate").onclick=()=>{const s=snapshot();if(!allow())return;active=null;$("title").value=s.title+"（副本）";$("kind").value=s.kind;$("body").value=s.body;dirty=true;render();count();note("已创建副本草稿，点击保存版本完成。")};
$("health").onclick=async()=>{let lines=[];try{const r=await fetch("/health",{cache:"no-store"});lines.push("服务器："+(r.ok&&(await r.text()).trim()==="ok"?"正常":"异常（"+r.status+"）"))}catch{lines.push("服务器：连接失败")}try{const k=key+"-probe";localStorage.setItem(k,"1");if(localStorage.getItem(k)!=="1")throw Error();localStorage.removeItem(k);lines.push("浏览器存储：可读写")}catch{lines.push("浏览器存储：不可用")}lines.push("资料备份大小："+new Blob([JSON.stringify(data)]).size+" 字节");lines.push("此检查不调用模型，不读取密钥，不代表 API 生成成功。");$("healthResult").textContent=lines.join("\n")};

$("word").onclick=()=>{try{const s=snapshot();download(s.title.replace(/[\\/:*?"<>|]/g,"_")+".docx",StudioDocx.create(s.title,s.body),"application/vnd.openxmlformats-officedocument.wordprocessingml.document");note("已生成 Word 文档。")}catch{note("Word 导出失败，请尝试 TXT 或 Markdown。")}};

$("pasteDraft").onclick=async()=>{if(!allow())return;try{const body=await navigator.clipboard.readText();if(!body.trim()){note("剪贴板没有文本。");return}if(!confirm("将剪贴板文字载入为新稿件？"))return;active=null;$("title").value="导入稿件 "+new Date().toLocaleDateString();$("kind").value="稿件";$("body").value=body;dirty=true;render();count();note("已载入新稿件，确认内容后保存。")}catch{note("无法读取剪贴板，请新建稿件并按 Ctrl+V 粘贴。")}};
window.addEventListener("storage",e=>{if(e.key===key||e.key===null)note("其他标签页的资料发生变化。请保存未提交的正文副本，再刷新。")});

let archived=[];
async function refreshArchives(){
 archived=await StudioArchive.list();
 const sel=$("archiveSelect");sel.replaceChildren();
 option(sel,"","选择数据库快照");
 for(const x of archived)option(sel,x.id,new Date(x.at).toLocaleString()+" · "+x.count+" 份资料");
 $("archiveStatus").textContent="共 "+archived.length+" 个本地数据库快照";
}
$("archiveSave").onclick=async()=>{const btn=$("archiveSave");btn.disabled=true;try{const raw=localStorage.getItem(key);if(raw!==lastRaw)throw Error("其他标签页已有更新，请刷新后再备份");const result=await StudioArchive.archive(raw);await refreshArchives();$("archiveSelect").value=result.id;$("archiveStatus").textContent="已写入并校验 "+result.count+" 份资料；原数据未删除。"}catch(e){$("archiveStatus").textContent="备份失败："+e.message}finally{btn.disabled=false}};
$("archiveList").onclick=async()=>{try{await refreshArchives()}catch(e){$("archiveStatus").textContent="读取失败："+e.message}};
$("archiveExport").onclick=()=>{try{const x=archived.find(a=>a.id===$("archiveSelect").value);if(!x)throw Error("请先选择快照");download("studio-snapshot-"+x.at.replace(/[:.]/g,"-")+".json",JSON.stringify({version:1,items:StudioArchive.validate(x.raw)},null,2),"application/json");$("archiveStatus").textContent="已生成恢复备份，可通过原 JSON 导入功能恢复。"}catch(e){$("archiveStatus").textContent=e.message}};

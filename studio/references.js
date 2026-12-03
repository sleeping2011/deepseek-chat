"use strict";
(function(root){
const LIMIT=100000;
const TYPES=[["character","人物底色","个角色",2],["trajectory","人物轨迹","条轨迹",2],["plot","情节结构","个情节",2],["scene","特定事件场景","组场景",5],["custom","自定义资源","项资源",1]];

// Read-only reference guidance for ordinary, non-explicit fiction.
// This catalog is displayed locally; it is never injected into chat requests.
const RULES=Object.freeze([
 {e:"按指定条件选取 __ 个角色，记录其初始身份、身份职能、内核底色、性格缺陷、生活兴趣、外貌特征及核心动机。",u:"以所选人物特征为参考，形成新作品中等数量角色的初始配置。",choices:[["第","个登场的角色"],["最令人","的角色"],["戏份第","多的角色"],["具有","特征的角色"],["与主角具有","关系的角色"],["",""]]},
 {e:"选取 1 个角色的发展弧线，记录 4 个关键转折、高光或冲击节点，形成人物弧线。",u:"以所选人物弧线为参考，设置新作品中相应角色的发展节点。",choices:[["第","个登场的角色"],["经历","变化的角色"],["人物发展最","的角色"],["在第","章发生重要变化的角色"],["",""]]},
 {e:"按指定条件选取 __ 个普通情节，提炼其事件场面、意外变化、冲突交互。",u:"以提取的情节结构为参考，替换新作品中等数量的背景事件。",choices:[["第","个重要情节"],["最令人","的情节"],["涉及","的情节"],["故事约","字处的情节"],["以","为核心冲突的情节"],["",""]]},
 {e:"选取 __ 个 __ 普通非露骨场景，将完整描写过程作为正文相应段落的参考。",u:"正文出现相应普通事件时，可按顺序参考场景组织与表现方式；仅对原创、公版或获授权素材直接使用或迁移。",choices:[]}
]);
const count=s=>Array.from(s).length;
function defaults(){return TYPES.map(([id,name,unit,n])=>({id,name,n:id==="trajectory"?1:null,mode:"specified",location:"",custom:"",material:"",selector:null,selectorValue:""}))}
function validate(value){
 if(!value||value.version!==1||typeof value.instruction!=="string"||!Array.isArray(value.references)||value.references.length!==5)throw Error("配置格式不正确");
 const refs=defaults().map((base,i)=>{
 const x=value.references[i];
 if(!x||x.id!==base.id||(x.n!==null&&(!Number.isInteger(x.n)||x.n<1||x.n>100))||!["random","specified"].includes(x.mode)||["location","custom","material"].some(k=>typeof x[k]!=="string"))throw Error("参考区域配置不正确："+base.name);
 if(count(x.material)>LIMIT)throw Error(base.name+"超过十万字符");
 const choices=RULES[i]?.choices||[];
 const selector=Number.isInteger(x.selector)&&x.selector>=0&&x.selector<choices.length?x.selector:null;
 return {...base,n:i===1?1:x.n,mode:x.mode,location:x.location,custom:x.custom,material:x.material,selector,selectorValue:typeof x.selectorValue==="string"?x.selectorValue:""};
 });
 return {version:1,references:refs,instruction:value.instruction};
}
function mount(host){
const $=id=>host.querySelector("#"+id), state=defaults();
const fields=[];
function el(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
function labeled(parent,text,input){const l=el("label",text);l.append(input);parent.append(l);return input}
function refresh(){let sum=0;state.forEach((s,i)=>{const n=count(s.material);sum+=n;fields[i].summary.textContent=(n?n.toLocaleString()+" 字符":"未添加材料")+" · "+(s.n===null?"未填数量":s.n+TYPES[i][2]);fields[i].counter.textContent=n.toLocaleString()+" / 100,000";fields[i].locationBox.hidden=s.mode!=="specified"});$("total").textContent="已配置 "+state.filter(s=>s.material.trim()).length+"/5 个区域；参考材料合计 "+sum.toLocaleString()+" 字符。"}
function note(s){$("feedback").textContent=s}
for(const [i,s] of state.entries()){
 const d=el("details"),summary=el("summary",s.name+"　"),info=el("small");summary.append(info);d.append(summary);
 const material=el("textarea");material.rows=6;material.placeholder="粘贴参考文本（最多10万字符）";
 let custom=null;
 if(i>=3){custom=el("textarea");custom.rows=2;labeled(d,i===3?"事件场景类型":"资源名称、类型及用途",custom);custom.oninput=()=>s.custom=custom.value}
 labeled(d,"参考材料",material);const counter=el("div");counter.className="count";d.append(counter);
 material.oninput=()=>{if(count(material.value)>LIMIT){material.value=s.material;note(s.name+"：超出字符上限，本次修改未保留。")}else{s.material=material.value}refresh()};
 const file=el("input");file.type="file";file.accept=".txt,.md,text/plain,text/markdown";labeled(d,"上传 TXT / Markdown",file);
 file.onchange=async()=>{try{const f=file.files[0];if(!f)return;if(f.size>2000000)throw Error("文件过大");const t=await f.text();if(count(t)>LIMIT)throw Error("超过十万字符，原材料未改变");if(s.material&&!confirm("替换当前参考材料？"))return;s.material=t;material.value=t;refresh();note("已载入 "+f.name)}catch(e){note(e.message)}finally{file.value=""}};
 const controls=el("div");controls.className="slot-fields";d.append(controls);
 const n=el("input");n.type="number";n.min="1";n.max="100";n.step="1";n.value=s.n??"";n.placeholder="填写阿拉伯数字";if(i===1)n.readOnly=true;labeled(controls,"数量（"+TYPES[i][2]+"）",n);n.onchange=()=>{s.n=i===1?1:n.value===""?null:Math.max(1,Math.min(100,Math.floor(Number(n.value)||1)));n.value=s.n??"";refresh()};
 const mode=el("select");for(const [v,t] of [["random","随机"],["specified","人为指定"]]){const o=el("option",t);o.value=v;mode.append(o)}labeled(controls,"选择方式",mode);mode.value=s.mode;mode.onchange=()=>{s.mode=mode.value;refresh()};
 const locationBox=el("div"),location=el("textarea");location.rows=2;location.placeholder="人物名、事件、章节或文字位置";labeled(locationBox,"指定对象或位置",location);d.append(locationBox);location.oninput=()=>s.location=location.value;
 let selector=null,selectorValue=null;
 const rule=RULES[i];
 if(rule){
  const guidance=el("details"),heading=el("summary","内置参考规则（普通小说）");
  guidance.append(heading,el("p","E"+(i+1)+"："+rule.e),el("p","U"+(i+1)+"："+rule.u));d.append(guidance);
  if(rule.choices.length){
   selector=el("select");const empty=el("option","选择定位句式");empty.value="";selector.append(empty);
   for(const [j,pair] of rule.choices.entries()){const o=el("option",pair[0]||pair[1]?pair[0]+"____"+pair[1]:"完全自定义");o.value=String(j);selector.append(o)}
   labeled(locationBox,"预设定位句式",selector);
   selectorValue=el("input");selectorValue.type="text";selectorValue.placeholder="填写句式中的数字或词语";labeled(locationBox,"句式变量",selectorValue);
   function updateLocation(){const pair=rule.choices[s.selector];if(pair){s.location=pair[0]+s.selectorValue+pair[1];location.value=s.location}}
   selector.onchange=()=>{s.selector=selector.value===""?null:Number(selector.value);updateLocation()};
   selectorValue.oninput=()=>{s.selectorValue=selectorValue.value;updateLocation()};
  }
 }
 fields.push({summary:info,counter,locationBox,location,material,n,mode,custom,selector,selectorValue});$("slots").append(d);
}
function current(){return validate({version:1,references:state,instruction:$("instruction")?.value||""})}
function apply(config){config.references.forEach((x,i)=>{Object.assign(state[i],x);const f=fields[i];f.material.value=x.material;f.n.value=x.n??"";f.mode.value=x.mode;f.location.value=x.location;if(f.custom)f.custom.value=x.custom;if(f.selector)f.selector.value=x.selector===null?"":String(x.selector);if(f.selectorValue)f.selectorValue.value=x.selectorValue});if($("instruction"))$("instruction").value=config.instruction;refresh()}
$("export").onclick=()=>{try{const url=URL.createObjectURL(new Blob([JSON.stringify(current(),null,2)],{type:"application/json"})),a=el("a");a.href=url;a.download="creative-studio-reference-config.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);note("配置已导出")}catch(e){note(e.message)}};
$("import").onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>8000000)throw Error("配置文件过大");const value=validate(JSON.parse(await f.text()));if(!confirm("导入配置将替换本页现有内容，是否继续？"))return;apply(value);note(!$("instruction")&&value.instruction?"参考配置已导入；文件中的主指令未写入聊天框。":"配置已导入")}catch(err){note("导入失败："+err.message)}finally{e.target.value=""}};
$("clear").onclick=()=>{if(confirm("清空本页全部配置？")){apply({version:1,references:defaults(),instruction:""});note("已清空")}};
refresh();
}
root.StudioReferenceConfig={LIMIT,TYPES,RULES,defaults,count,validate,mount};
if(typeof document!=="undefined"&&location.pathname==="/studio/references.html")mount(document);
})(globalThis);
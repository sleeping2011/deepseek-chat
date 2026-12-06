import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {patchChatStore} from "../studio/patch-chat-store.mjs";

const context=vm.createContext({AbortController});
new vm.Script(fs.readFileSync(new URL("../studio/references.js",import.meta.url),"utf8")).runInContext(context);
const api=context.StudioReferenceConfig;
const config={version:1,instruction:"unused",references:api.defaults()};
const original="请构思一段日常对话";
assert.equal(api.composeChatMessage(original,config),original);
config.references[0].material="测试角色：林岚。\n她喜欢园艺。";
config.references[0].location="林岚";
config.references[1].material="   ";
config.references[3].material="虚构场景：花园";
config.references[3].mode="random";
config.references[3].n=2;
config.references[3].custom="园艺";
const composed=api.composeChatMessage(original,config);
assert.ok(composed.startsWith(original+"\n\n"));
const opening=original+"\n\n【Creative Studio 创作素材】\n先从参考材料中按要求提取创作素材。\n";
const closing="\n【参考材料结束】\n\n再根据主指令开始创作。";
assert.ok(composed.startsWith(opening));
assert.ok(composed.endsWith(closing));
const data=JSON.parse(composed.slice(opening.length,-closing.length));
assert.equal(data[1].参考用途,"参考所选场景的组织和表现方式。");
assert.ok(!api.RULES[3].u.includes("仅对原创、公版或获授权素材直接使用或迁移"));
assert.equal(data.length,2);
assert.equal(data[0].材料,config.references[0].material);
assert.equal(data[0].指定对象,"林岚");
assert.equal(data[1].数量,2);
assert.equal(data[1].资源说明,"园艺");
assert.ok(!composed.includes("unused"));
assert.equal(config.references[0].material,"测试角色：林岚。\n她喜欢园艺。");
let enabled=false,consumed=0;
const bridge=api.createChatBridge(()=>config,()=>enabled,(sent)=>{assert.equal(sent,true);enabled=false;consumed++});
assert.equal(bridge.consume(original),original);
enabled=true;
assert.equal(bridge.consume(original),composed);
assert.equal(bridge.consume(original),original);
assert.equal(consumed,1);
config.references[0].material="更改后的材料";
assert.ok(composed.includes("测试角色"));
assert.ok(!composed.includes("更改后的材料"));
const source=fs.readFileSync(process.argv[2],"utf8");
const patched=patchChatStore(source);
assert.ok(patched.includes("content: studioPrepared ?? studio?.consume(text) ?? text"));
assert.ok(patched.includes("void studio.run(text"));
assert.ok(patched.includes("reply.thinking = true"));
assert.ok(patched.includes("reply.model = 'deepseek-v4-pro'"));
assert.ok(patched.includes("safety_check: SAFETY_CHECK"));
assert.ok(patched.includes("if (initial.model !== 'deepseek-v4-pro' && !getSession(sessionId)?.title)"));
assert.ok(patched.includes("reply.thinking = path[index].thinking ?? true"));
assert.ok(patched.includes("reply.search = false"));
// Execute the actual patched request object, including the title spread.
const requestStart=patched.indexOf("          {\n            model: initial.model ?? MODEL,");
const requestEnd=patched.indexOf("\n          },\n          controller.signal",requestStart);
assert.ok(requestStart>=0&&requestEnd>requestStart);
const requestObject=patched.slice(requestStart,requestEnd)+"\n          }";
// Execute in the test realm so deepStrictEqual checks data rather than cross-realm prototypes.
const makeBody=vm.runInThisContext("(initial, titled, messages=[]) => { const MODEL='deepseek-flash', SYSTEM_PROMPT='identity', SAFETY_CHECK={level:'high'}, controller={}, titleRequests={has:()=>titled}, serverTools=search=>search?['read_url','web_search']:['read_url']; return ("+requestObject+"); }");
for(const titled of [false,true]){
 for(const search of [false,true]){
  const pro=makeBody({model:'deepseek-v4-pro',thinking:true,search},titled);
  assert.equal(pro.model,'deepseek-v4-pro');
  assert.equal(pro.thinking.type,'enabled');
  assert.equal(pro.safety_check.level,'high');
  assert.equal(pro.tools.length,0);
  assert.equal(Object.hasOwn(pro,'title'),false);
  const flash=makeBody({model:'deepseek-flash',thinking:false,search},titled);
  assert.equal(flash.tools.length,search?2:1);
  assert.equal(Object.hasOwn(flash,'title'),titled);
  assert.equal(flash.safety_check.level,'high');
 }
}
const defaultBody=makeBody({model:null,search:false},true);
assert.equal(defaultBody.model,'deepseek-flash');
assert.equal(defaultBody.title.enabled,true);
// Mixed-model history: old and current reminder markers, signed Flash tool history,
// ordinary conversation text, attachments, and Pro continuation thinking.
const history=[
 {role:'latest_reminder',content:'old metadata'},
 {role:'user',content:'original question'},
 {role:'assistant',content:[{type:'text',text:'previous answer'},{type:'server_tool_use',name:'deepseek_read_url'},{type:'web_fetch_tool_result',signature:'signed'},{type:'web_search_tool_result'}]},
 {role:'latest_reminder',content:'current metadata'},
 {role:'user',content:[{type:'document',source:{type:'file',file_id:'file-1'}},{type:'text',text:'main instruction and extracted elements'}]},
 {role:'assistant',content:[{type:'thinking',thinking:'prefix reasoning',signature:'pro-signature'},{type:'text',text:'continue this'}]}
];
const before=JSON.stringify(history);
const proHistory=makeBody({model:'deepseek-v4-pro',thinking:true,search:true},true,history);
assert.deepEqual(proHistory.messages.map(m=>m.role),['user','assistant','user','assistant']);
assert.deepEqual(proHistory.messages[1].content,[{type:'text',text:'previous answer'}]);
assert.deepEqual(proHistory.messages[2],history[4]);
assert.deepEqual(proHistory.messages[3],history[5]);
assert.equal(proHistory.tools.length,0);
assert.equal(Object.hasOwn(proHistory,'title'),false);
assert.equal(proHistory.safety_check.level,'high');
assert.equal(JSON.stringify(history),before);
const flashHistory=makeBody({model:'deepseek-flash',thinking:true,search:true},true,history);
assert.deepEqual(flashHistory.messages,history);
assert.equal(flashHistory.tools.length,2);
assert.equal(flashHistory.title.enabled,true);
assert.ok(patched.includes("const latestReminder = initial.model === 'deepseek-v4-pro'"));
console.log("PASS: model-specific full request compatibility, mixed history, prefix and unchanged local data");
assert.throws(()=>patchChatStore(patched));
console.log("PASS: opt-in references, one-shot snapshot, selection metadata, ordinary chat, immutable history and pinned upstream patch");

const notices=[],calls=[];
const twoStage=api.createTwoStageBridge(()=>config,e=>notices.push(e));
let finalMessage;
assert.equal(await twoStage.run(original,async(prompt,signal,emit)=>{
 calls.push(prompt);emit("已");emit("提取");
 return "已提取-"+calls.length;
},message=>{finalMessage=message;return true}),true);
assert.equal(calls.length,2);
assert.ok(calls[0].includes("更改后的材料"));
assert.ok(calls[1].includes("虚构场景"));
assert.ok(finalMessage.includes("已提取-1")&&finalMessage.includes("已提取-2"));
assert.ok(!finalMessage.includes("更改后的材料")&&!finalMessage.includes("虚构场景"));
assert.equal(notices.filter(x=>x.type==="done").length,2);
assert.equal(notices.at(-1).type,"idle");
assert.equal(twoStage.isBusy(),false);
let failedCommit=false;
assert.equal(await twoStage.run(original,async()=>{throw Error("mock failure")},()=>{failedCommit=true;return true}),false);
assert.equal(failedCommit,false);
let cancelCommit=false;
assert.equal(await twoStage.run(original,async()=>{twoStage.cancel();return "partial"},()=>{cancelCommit=true;return true}),false);
assert.equal(cancelCommit,false);
assert.ok(notices.some(x=>x.type==="cancelled"));
assert.equal(await twoStage.run(original,async()=>"valid",()=>false),false);
assert.equal(twoStage.isBusy(),false);
assert.equal(await twoStage.run("",async()=>{throw Error("should not call")},()=>true),false);
let release;
const blocked=twoStage.run(original,()=>new Promise(resolve=>{release=resolve}),()=>true);
assert.equal(twoStage.isBusy(),true);
assert.equal(await twoStage.run(original,async()=>"duplicate",()=>true),false);
twoStage.cancel();release("partial");
assert.equal(await blocked,false);
assert.equal(twoStage.isBusy(),false);
console.log("PASS: independent extraction, extracted-only synthesis, fail-stop, cancel, duplicate protection and draft validation");

 
// Durable checkpoint regression: only normally completed results are saved.
const backing=new Map();
const storage={getItem:k=>backing.get(k)??null,setItem:(k,v)=>backing.set(k,v),removeItem:k=>backing.delete(k)};
const cpConfig={version:1,instruction:"",references:api.defaults()};
cpConfig.references[0].material="普通人物背景";
cpConfig.references[1].material="普通人物发展";
const cpStore=api.createExtractionCheckpointStore(storage);
const cpEvents=[];
let cpCalls=0,cpSubmitted=0;
const cpOptions={store:cpStore,keyOf:async p=>"test-key:"+p};
const cpBridge=api.createTwoStageBridge(()=>cpConfig,e=>cpEvents.push(e),cpOptions);
assert.equal(await cpBridge.run("创作主指令",async (prompt,signal,emit)=>{
 cpCalls++;
 if(cpCalls===1)return "正常完成的人物设定";
 emit("未确认的流式预览");
 throw Error("素材提取未正常结束：refusal");
},()=>{cpSubmitted++;return true}),false);
assert.equal(cpSubmitted,0);
assert.equal(cpStore.read("人物底色").text,"正常完成的人物设定");
assert.equal(cpStore.read("人物轨迹"),null);
assert.ok(!JSON.stringify([...backing]).includes("未确认的流式预览"));
assert.equal(backing.size,1);
// Reload in a new store and resume only missing module.
const restored=api.createExtractionCheckpointStore(storage);
assert.equal(restored.read("人物底色").persisted,true);
const resumed=api.createTwoStageBridge(()=>cpConfig,e=>cpEvents.push(e),{...cpOptions,store:restored});
let cpFinal;
assert.equal(await resumed.run("新的创作主指令",async prompt=>{
 cpCalls++;
 assert.ok(prompt.includes("普通人物发展"));
 return "正常完成的人物轨迹";
},message=>{cpFinal=message;cpSubmitted++;return true}),true);
assert.equal(cpCalls,3);
assert.equal(cpSubmitted,1);
assert.ok(cpFinal.includes("正常完成的人物设定"));
assert.ok(cpFinal.includes("正常完成的人物轨迹"));
assert.ok(!cpFinal.includes("未确认的流式预览"));
assert.equal(cpEvents.filter(e=>e.type==="reused").length,1);
assert.equal(backing.size,2);
// Changed selection parameter invalidates only its own cached result.
cpConfig.references[0].location="新人物";
assert.equal(await resumed.run("创作主指令",async prompt=>{
 cpCalls++;
 assert.ok(prompt.includes("新人物"));
 return "新人物的正常结果";
},()=>true),true);
assert.equal(cpCalls,4);
assert.equal(restored.read("人物底色").text,"新人物的正常结果");
// A failed fresh extraction cannot overwrite an earlier accepted checkpoint.
const fresh=api.createTwoStageBridge(()=>cpConfig,()=>{},{...cpOptions,store:restored,reuse:()=>false});
assert.equal(await fresh.run("创作主指令",async (prompt,signal,emit)=>{
 emit("被拒绝的预览");
 throw Error("refusal");
},()=>{throw Error("must not submit")}),false);
assert.equal(restored.read("人物底色").text,"新人物的正常结果");
assert.ok(!JSON.stringify([...backing]).includes("被拒绝的预览"));
// Storage failures keep completed material in memory without claiming persistence.
const unavailable=api.createExtractionCheckpointStore({getItem(){throw Error("blocked")},setItem(){throw Error("quota")},removeItem(){throw Error("blocked")}});
assert.equal(unavailable.save("人物底色","key","正常结果").persisted,false);
assert.equal(unavailable.read("人物底色").text,"正常结果");
assert.equal(unavailable.clear(),false);
assert.equal(restored.clear(),true);
assert.equal(backing.size,0);
assert.equal(restored.read("人物底色"),null);
console.log("PASS: confirmed-only extraction checkpoints, durable restore, exact-config reuse, failure isolation and storage fallback");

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
assert.equal(data[1].参考用途,"仅作最小必要适配修饰，分别嵌入到创作作品中的合适位置");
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
assert.ok(patched.includes("content: studioPrepared?.content ?? studio?.consume(text) ?? text"));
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
 calls.push(prompt);await emit("已");await emit("提取");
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
assert.equal(await twoStage.run(original,async()=>{throw Error("mock failure")},()=>{failedCommit=true;return true}),true);
assert.equal(failedCommit,true);
let cancelCommit=false;
assert.equal(await twoStage.run(original,async()=>{twoStage.cancel();return "partial"},()=>{cancelCommit=true;return true}),false);
assert.equal(cancelCommit,false);
assert.ok(notices.some(x=>x.type==="cancelled"));
assert.equal(await twoStage.run(original,async()=>"valid",()=>false),false);
assert.equal(twoStage.isBusy(),false);
assert.equal(await twoStage.run("",async()=>{throw Error("should not call")},()=>true),false);
let release,markStarted;
const started=new Promise(resolve=>{markStarted=resolve});
const blocked=twoStage.run(original,()=>new Promise(resolve=>{release=resolve;markStarted()}),()=>true);
await started;
assert.equal(twoStage.isBusy(),true);
assert.equal(await twoStage.run(original,async()=>"duplicate",()=>true),false);
twoStage.cancel();release("partial");
assert.equal(await blocked,false);
assert.equal(twoStage.isBusy(),false);
console.log("PASS: independent extraction, extracted-only synthesis, settled errors, cancel, duplicate protection and draft validation");

 // Archive writes must happen before the next extraction, and must survive
 // reconstructing the archive after a page reload. Use real JSON storage semantics.
const backing=new Map();
const storage={get length(){return backing.size},key:i=>Array.from(backing.keys())[i]??null,getItem:key=>backing.get(key)??null,setItem:(key,value)=>backing.set(key,String(value))};
const archive=api.createExtractionArchive(storage);
const archiveEvents=[];
const durable=api.createTwoStageBridge(()=>config,e=>{
 archiveEvents.push(e);
 if(e.type==="done"){
  const saved=archive.read(e.task.id);
  assert.equal(saved.results.at(-1).创作元素,e.text);
  assert.equal(saved.results.at(-1).模块,e.module);
 }
},archive);
let extractionCount=0,submissionCount=0,archiveMessage;
assert.equal(await durable.run(original,async()=>{
 extractionCount++;
 const saved=archive.list()[0];
 assert.equal(saved.results.length,extractionCount-1);
 return extractionCount===1?"第一模块的完整素材":"";
},message=>{submissionCount++;archiveMessage=message;return true}),true);
assert.equal(submissionCount,1);
const firstTask=archive.list()[0];
assert.equal(firstTask.status,"submitted");
assert.equal(firstTask.results.length,2);
assert.equal(firstTask.results[1].创作元素,"");
assert.ok(firstTask.results[0].参考用途.includes("人物设定"));
assert.equal(firstTask.results[1].资源说明,"园艺");
assert.ok(archiveMessage.includes("第一模块的完整素材"));
assert.ok(archiveMessage.includes(firstTask.results[0].参考用途));
assert.ok(!archiveMessage.includes("园艺"));
assert.ok(!archiveMessage.includes("更改后的材料"));
assert.ok(!archiveMessage.includes("虚构场景"));
assert.equal(JSON.parse(storage.getItem(Array.from(backing.keys())[0])).id,firstTask.id);
const reopened=api.createExtractionArchive(storage);
assert.equal(reopened.read(firstTask.id).results[0].创作元素,"第一模块的完整素材");
let secondTaskId,attempt=0;
assert.equal(await durable.run(original,async()=>{
 attempt++;
 if(attempt===2)throw Error("network failure");
 return "已完成的部分素材";
},()=>{submissionCount++;return true}),true);
secondTaskId=archiveEvents.filter(e=>e.type==="start").at(-1).task.id;
assert.equal(reopened.read(secondTaskId).status,"submitted");
assert.equal(reopened.read(secondTaskId).results.length,2);
assert.equal(reopened.read(secondTaskId).results[1].status,"interrupted");
assert.equal(reopened.read(secondTaskId).results[0].创作元素,"已完成的部分素材");
assert.equal(reopened.read(firstTask.id).results[0].创作元素,"第一模块的完整素材");
assert.equal(reopened.list().length,2);
let writes=0,blockedSubmit=false;
const broken=api.createExtractionArchive({...storage,getItem:storage.getItem,setItem(key,value){if(++writes>1)throw Error("quota");storage.setItem(key,value)}});
const noSpace=api.createTwoStageBridge(()=>config,()=>{},broken);
assert.equal(await noSpace.run(original,async()=>"cannot persist",()=>{blockedSubmit=true;return true}),true);
assert.equal(blockedSubmit,true);
console.log("PASS: immediate per-module durable snapshots, reload, purpose transfer, empty result handoff, independent task settlement and storage fallback");

const checkpoints=[],states=[];
let phaseTwo,checkpointTask,attempted=0;
const checkpointBridge=api.createTwoStageBridge(()=>config,e=>{
 if(e.type==="checkpoint"){
  checkpoints.push(e.characters);
  const saved=archive.read(e.task.id);
  assert.equal(Array.from(saved.results.at(-1).创作元素).length,e.characters);
  assert.equal(saved.results.at(-1).status,"streaming");
 }
 if(e.type==="start")checkpointTask=e.task.id;
 if(e.type==="done")states.push(e.status);
},archive);
assert.equal(await checkpointBridge.run(original,async(prompt,signal,emit)=>{
 attempted++;
 if(attempted===1){
  await emit("甲".repeat(299));assert.equal(checkpoints.length,0);
  await emit("🌱");assert.equal(checkpoints[0],300);
  await emit("乙".repeat(750));assert.equal(checkpoints[1],600);
  assert.equal(Array.from(archive.read(checkpointTask).results[0].创作元素).length,900);
  throw Error("simulated interrupted stream");
 }
 await emit("丙".repeat(550));return {text:"丙".repeat(550),status:"truncated"};
},message=>{phaseTwo=message;return true}),true);
assert.equal(attempted,2);
assert.deepEqual(checkpoints,[300,600,900,300]);
assert.deepEqual(states,["interrupted","truncated"]);
const recovered=archive.read(checkpointTask);
assert.equal(Array.from(recovered.results[0].创作元素).length,1050);
assert.equal(recovered.results[1].创作元素.length,550);
assert.ok(phaseTwo.includes("乙".repeat(750)));
assert.ok(phaseTwo.includes("丙".repeat(550)));
let refusedTask,refusedMessage,refusedCalls=0;
const refusals=api.createTwoStageBridge(()=>config,e=>{if(e.type==="start")refusedTask=e.task.id},archive);
assert.equal(await refusals.run(original,async(prompt,signal,emit)=>{
 if(++refusedCalls===1){await emit("provisional".repeat(60));return {text:"",status:"refused"}}
 return "";
},message=>{refusedMessage=message;return true}),true);
assert.equal(archive.read(refusedTask).results[0].创作元素,"provisional".repeat(60));
assert.equal(archive.read(refusedTask).results[0].status,"refused");
assert.ok(refusedMessage.includes("provisional".repeat(60)));
assert.ok(refusedMessage.includes("人物底色"));
assert.ok(refusedMessage.includes("refused"));
assert.ok(!refusedMessage.includes("特定事件场景"));
assert.equal(refusedCalls,2);
assert.ok(patched.includes("event.delta.stop_reason === 'max_tokens'"));
assert.ok(patched.includes("event.delta.stop_reason === 'refusal'"));
assert.ok(patched.includes("draft: prepared, history: originalHistory"));
assert.ok(patched.includes("studioPrepared?.draft ?? prepareDraftMessage"));
console.log("PASS: Unicode 300-character checkpoints, interrupted tails, truncation, refusal backup inclusion and frozen task handoff");

const separateEvents=[];
let separateId,separateMessage,shortCalls=0;
const separate=api.createTwoStageBridge(()=>config,e=>{separateEvents.push(e);if(e.type==="start")separateId=e.task.id},archive);
assert.equal(await separate.run(original,async(prompt,signal,emit)=>{
 if(++shortCalls===1){
  await emit("甲".repeat(4000));
  return {text:"",status:"complete"};
 }
 await emit("乙".repeat(520));return {text:"乙".repeat(500),status:"truncated"};
},message=>{separateMessage=message;return true}),true);
const separateSaved=archive.read(separateId);
assert.equal(separateSaved.results[0].创作元素.length,4000);
assert.equal(separateSaved.results[1].创作元素.length,520);
assert.ok(separateMessage.includes("甲".repeat(4000)));
assert.ok(separateMessage.includes("乙".repeat(520)));
assert.equal(separateEvents.filter(e=>e.type==="checkpoint"&&e.module==="人物底色").length,13);
assert.equal(separateEvents.filter(e=>e.type==="checkpoint"&&e.module==="人物底色").at(-1).backup.创作元素.length,3900);
assert.equal(archive.read(refusedTask).results[0].创作元素,"provisional".repeat(60));
assert.equal(archive.read(refusedTask).results[0].receivedCharacters,660);
console.log("PASS: 4000-character saved result survives shorter normal terminal payload; refused backup included");

let retryMessage,settleCreation;
assert.equal(await separate.retry(separateId,"新的创作指令",(message,settle)=>{retryMessage=message;settleCreation=settle;return true}),true);
assert.ok(retryMessage.startsWith("新的创作指令\n"));
assert.ok(retryMessage.includes("甲".repeat(4000))&&retryMessage.includes("乙".repeat(520)));
assert.equal(shortCalls,2);
const retryTask=archive.list().find(t=>t.sourceTaskId===separateId);
assert.equal(retryTask.mainInstruction,"新的创作指令");
assert.notEqual(retryTask.id,separateId);
settleCreation("failed");
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(archive.read(retryTask.id).status,"creation-failed");
assert.equal(archive.read(separateId).status,"submitted");
assert.equal(archive.read(separateId).mainInstruction,original);
assert.equal(archive.read(retryTask.id).results[0].创作元素.length,4000);
assert.ok(patched.includes("await onText(event.delta.text)"));
assert.ok(patched.includes("streamingReply.then(studioPrepared.onSettled"));
console.log("PASS: reuse durable source with new instruction, unique retry ID, no extraction, actual terminal status, original archive unchanged");

const statuses=["complete","truncated","interrupted","refused","cancelled","streaming","empty"];
const allSaved=statuses.map((status,i)=>({模块:"模块"+i,参考用途:"用途"+i,创作元素:"已保存素材"+i,status}));
allSaved.push({模块:"空模块",参考用途:"空用途",创作元素:"  \n",status:"empty"});
const allMessage=api.composeExtractedMessage(original,allSaved);
for(const [i,status] of statuses.entries()){
 assert.ok(allMessage.includes("已保存素材"+i));
 assert.ok(allMessage.includes("用途"+i));
}
assert.ok(!allMessage.includes("空模块"));
assert.equal(api.composeExtractedMessage(original,[allSaved.at(-1)]),original);
let retryRefusedMessage;
assert.equal(await refusals.retry(refusedTask,"新的主指令",m=>{retryRefusedMessage=m;return true}),true);
assert.ok(retryRefusedMessage.startsWith("新的主指令"));
assert.ok(retryRefusedMessage.includes("provisional".repeat(60)));
assert.equal(refusedCalls,2);
console.log("PASS: every nonempty saved module is included regardless of status, including archived retry; empty material omitted");

assert.ok(patched.includes("if (!editMessage(sessionId, latestQuestion.id, content, {"));
assert.ok(patched.includes("studioEdit?.onBound({sessionId, messageId: question.id})"));
assert.ok(patched.includes("studioEdit?.onText"));
assert.ok(patched.includes("studioPrepared?.onBound?.({sessionId, messageId: question.id})"));
assert.ok(patched.includes("return 'input-limit'"));
console.log("PASS: native pencil edit path reused, bound message versions, Pro streaming and context-length stop");

const trajectoryConfig={version:1,instruction:"",references:api.defaults()};
trajectoryConfig.references[1].material="测试轨迹";
trajectoryConfig.references[1].n=3;
assert.equal(api.validate(trajectoryConfig).references[1].n,3);
assert.equal(api.buildReferenceItems(trajectoryConfig)[0].数量,3);
assert.ok(api.composeExtractedMessage(original,[{模块:"特定事件场景",参考用途:"旧规则",创作元素:"测试"}]).includes("仅作最小必要适配修饰，分别嵌入到创作作品中的合适位置"));

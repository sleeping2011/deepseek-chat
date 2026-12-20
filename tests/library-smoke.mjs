import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
const code=fs.readFileSync(new URL('../studio/app.js',import.meta.url),'utf8');
const storage=new Map();
function setup(){
 const nodes=new Map();
 function node(){return {value:'',textContent:'',children:[],replaceChildren(){this.children=[];this.value=''},append(x){this.children.push(x)},setAttribute(){},click(){this.onclick?.()}}}
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 const ctx=vm.createContext({document:{getElementById:get,createElement:node},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},crypto:{randomUUID},confirm:()=>true,window:{addEventListener(){}},console});
 new vm.Script(code).runInContext(ctx);
 return get;
}
let get=setup();
get('title').value='Sample';
get('body').value='First draft';
get('save').onclick();
let items=JSON.parse(storage.get('creative-studio-library-v1'));
assert.equal(items.length,1);
assert.equal(items[0].body,'First draft');
get('body').value='Second draft';
get('save').onclick();
items=JSON.parse(storage.get('creative-studio-library-v1'));
assert.equal(items[0].versions.length,2);
get('versions').value='1';
get('restore').onclick();
assert.equal(get('body').value,'First draft');
get('save').onclick();
get=setup();
assert.equal(get('body').value,'First draft');
get('new').onclick();
get('title').value='Another';
get('body').value='Separate draft';
get('save').onclick();
get('compare').value=JSON.parse(storage.get('creative-studio-library-v1'))[1].id;
get('compare').onchange();
assert.equal(get('right').textContent,'First draft');
get('search').value='Another';
get('search').oninput();
assert.equal(get('list').children.length,1);
get('remove').onclick();
assert.equal(JSON.parse(storage.get('creative-studio-library-v1')).length,1);
console.log('PASS: create, save versions, restore, reload, compare, search, delete');

const docContext=vm.createContext({TextEncoder});
new vm.Script(fs.readFileSync(new URL('../studio/docx.js',import.meta.url),'utf8')).runInContext(docContext);
const bytes=Buffer.from(docContext.StudioDocx.create('中文 & test','第一段 <text>\n第二段\t内容'));
assert.equal(bytes.readUInt32LE(0),0x04034b50);
assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
let pos=0;const entries=new Map();
while(bytes.readUInt32LE(pos)===0x04034b50){const size=bytes.readUInt32LE(pos+18),nl=bytes.readUInt16LE(pos+26),el=bytes.readUInt16LE(pos+28),start=pos+30+nl+el;entries.set(bytes.subarray(pos+30,pos+30+nl).toString(),bytes.subarray(start,start+size).toString());pos=start+size}
assert.equal(entries.size,3);
assert.ok(entries.get('word/document.xml').includes('中文 &amp; test'));
assert.ok(entries.get('word/document.xml').includes('第一段 &lt;text&gt;'));
assert.ok(entries.get('word/document.xml').includes('<w:tab/>'));
assert.equal(bytes.readUInt32LE(pos),0x02014b50);
console.log('PASS: DOCX ZIP structure, Unicode, XML escaping and tabs');

get('search').value='';
get('filter').value='稿件';
get('filter').onchange();
assert.equal(get('list').children.length,0);
get('filter').value='';
get('filter').onchange();
assert.equal(get('list').children.length,1);
const first=setup(),second=setup();
first('body').value='Updated elsewhere';
first('save').onclick();
second('body').value='Stale draft';
second('save').onclick();
assert.equal(JSON.parse(storage.get('creative-studio-library-v1'))[0].body,'Updated elsewhere');
assert.ok(second('status').textContent.includes('另一标签页'));
console.log('PASS: category filtering and stale-tab overwrite protection');

const archiveContext=vm.createContext({});
new vm.Script(fs.readFileSync(new URL('../studio/archive.js',import.meta.url),'utf8')).runInContext(archiveContext);
const archive=archiveContext.StudioArchive;
const original=storage.get('creative-studio-library-v1');
assert.equal(JSON.stringify(archive.validate(original)),original);
assert.equal(archive.validate(null).length,0);
assert.throws(()=>archive.validate('{}'));
assert.throws(()=>archive.validate('[{"title":"broken"}]'));
const duplicate=JSON.parse(original);
duplicate.push(duplicate[0]);
assert.throws(()=>archive.validate(JSON.stringify(duplicate)));
await assert.rejects(()=>archive.archive(original),/IndexedDB/);
assert.equal(storage.get('creative-studio-library-v1'),original);
console.log('PASS: archive validation, duplicate rejection, unavailable database and legacy preservation');

const referenceContext=vm.createContext({});
new vm.Script(fs.readFileSync(new URL('../studio/references.js',import.meta.url),'utf8')).runInContext(referenceContext);
const reference=referenceContext.StudioReferenceConfig;
const config={version:1,references:reference.defaults(),instruction:'Sample task'};
assert.equal(config.references.length,5);
config.references[0].material='字'.repeat(100000);
assert.equal(reference.validate(config).references[0].material.length,100000);
config.references[0].material+='字';
assert.throws(()=>reference.validate(config));
config.references[0].material='𠮷'.repeat(100000);
assert.equal(reference.count(config.references[0].material),100000);
assert.equal(reference.validate(config).references[0].material.length,200000);
config.references[1].mode='unknown';
assert.throws(()=>reference.validate(config));
config.references[1].mode='specified';
config.references[1].location='chapter 3';
assert.equal(reference.validate(config).references[1].location,'chapter 3');
config.references[2].n=0;
assert.throws(()=>reference.validate(config));
console.log('PASS: reference config schema, five independent slots, Unicode limit and input validation');

assert.equal(typeof reference.mount,'function');
const panelContext=vm.createContext({});
new vm.Script(fs.readFileSync(new URL('../studio/chat-reference-panel.js',import.meta.url),'utf8')).runInContext(panelContext);
const layout=panelContext.StudioPanelLayout.position;
const desktop=layout({width:680,left:200,top:480},1200,800);
assert.equal(desktop.width,680);
assert.equal(desktop.left,200);
assert.equal(desktop.bottom,326);
assert.ok(desktop.maxHeight<=480);
const mobile=layout(null,360,700);
assert.equal(mobile.width,336);
assert.equal(mobile.left,12);
assert.ok(mobile.maxHeight<=700);
console.log('PASS: reusable reference component and chat panel geometry');

assert.equal(reference.RULES.length,4);
assert.equal(reference.defaults()[0].n,null);
assert.equal(reference.defaults()[1].n,1);
assert.equal(reference.defaults()[2].n,null);
assert.ok(reference.RULES[2].e.includes("事件场面"));
assert.ok(reference.RULES[3].e.includes("非露骨"));
const locatorConfig={version:1,instruction:"",references:reference.defaults()};
locatorConfig.references[0].selector=0;
locatorConfig.references[0].selectorValue="3";
locatorConfig.references[0].location="第三个登场的角色";
const checkedLocator=reference.validate(locatorConfig);
assert.equal(checkedLocator.references[0].selector,0);
assert.equal(checkedLocator.references[0].selectorValue,"3");
const legacy=JSON.parse(JSON.stringify(locatorConfig));
delete legacy.references[0].selector;
delete legacy.references[0].selectorValue;
legacy.references[0].n=2;
legacy.references[1].n=2;
assert.equal(reference.validate(legacy).references[0].n,2);
assert.equal(reference.validate(legacy).references[1].n,2);
console.log("PASS: local guidance catalog, blank counts, locator configuration and legacy compatibility");

function uiNode(tag="div",text=""){
 return {tag,textContent:text,children:[],value:"",hidden:false,append(...nodes){this.children.push(...nodes)},setAttribute(k,v){this[k]=v}};
}
function flatten(node){return [node,...node.children.flatMap(flatten)]}
const uiNodes=new Map(["slots","total","feedback","export","import","clear"].map(id=>[id,uiNode()]));
const uiContext=vm.createContext({document:{createElement:uiNode},location:{pathname:"/"},confirm:()=>true});
new vm.Script(fs.readFileSync(new URL("../studio/references.js",import.meta.url),"utf8")).runInContext(uiContext);
uiContext.StudioReferenceConfig.mount({querySelector:s=>uiNodes.get(s.slice(1))||null});
const uiSlots=uiNodes.get("slots").children;
assert.equal(uiSlots.length,5);
for(const item of uiSlots){
 const all=flatten(item);
 const labels=all.filter(e=>e.tag==="label").map(e=>e.textContent);
 assert.deepEqual(labels.slice(0,3),["参考材料·文本","参考材料·TXT/Markdown","选择方式"]);
 assert.ok(!all.some(e=>e.textContent==="内置参考规则（普通小说）"));
 const mode=all.find(e=>e.tag==="label"&&e.textContent==="选择方式").children[0];
 const sentences=all.filter(e=>e.className==="reference-sentence");
 assert.equal(sentences.length,2);
 assert.equal(sentences[0].hidden,true);
 assert.equal(sentences[1].hidden,false);
 mode.value="random";mode.onchange();
 assert.equal(sentences[0].hidden,false);
 assert.equal(sentences[1].hidden,true);
 mode.value="specified";mode.onchange();
 assert.equal(sentences[0].hidden,true);
 assert.equal(sentences[1].hidden,false);
}
const trajectoryNumber=flatten(uiSlots[1]).find(e=>e.className==="ref-number");
assert.equal(trajectoryNumber.value,1);
trajectoryNumber.value="3";trajectoryNumber.onchange();
assert.equal(trajectoryNumber.value,3);
const firstSentence=flatten(uiSlots[0]).find(e=>e.className==="reference-sentence");
const inlineMenu=flatten(firstSentence).find(e=>e.className==="ref-template-menu");
const inlineVariable=flatten(firstSentence).find(e=>e.className==="ref-variable");
assert.equal(inlineVariable.type,"number");
inlineMenu.value="1";inlineMenu.onchange();
assert.equal(inlineVariable.type,"text");
assert.equal(inlineVariable.value,"");
console.log("PASS: inline reference sentence layout and mode switches");

for(const i of [0,1]){
 const all=flatten(uiSlots[i]);
 const mode=all.find(e=>e.tag==="label"&&e.textContent==="选择方式").children[0];
 const sentences=all.filter(e=>e.className==="reference-sentence");
 assert.ok(sentences[1].children.at(-1).textContent.startsWith("的女角色"));
 mode.value="random";mode.onchange();
 const menu=flatten(sentences[0]).find(e=>e.className==="ref-template-menu");
 const group=flatten(sentences[0]).find(e=>e.className==="ref-template");
 for(const option of menu.children){
  menu.value=option.value;menu.onchange();
  assert.ok(!option.textContent.includes("的角色"));
  assert.ok(!group.children[2].textContent.endsWith("女角色"));
  assert.ok(sentences[0].children.at(-1).textContent.startsWith("的女角色"));
 }
}
const sceneSentences=flatten(uiSlots[3]).filter(e=>e.className==="reference-sentence");
for(const sentence of sceneSentences){
 assert.equal(sentence.children.at(-1).textContent,"场景，作为正文相应段落的参考。");
}
assert.equal(checkedLocator.references[0].location,"第三个登场的角色");
console.log("PASS: female character and scene wording, template suffixes and existing locator preservation");

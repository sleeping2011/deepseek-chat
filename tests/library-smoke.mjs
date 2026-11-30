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

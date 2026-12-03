import fs from "node:fs";
import {fileURLToPath} from "node:url";

// Patch only the pinned upstream sender. Fail closed if upstream changes.
export function patchChatStore(source){
 const start="export const sendMessage = (targetSessionId: string | null) => {";
 const end="/** 重新生成当前路径上的回答";
 if(source.split(start).length!==2||source.split(end).length!==2)throw Error("Unexpected upstream sendMessage");
 const a=source.indexOf(start),b=source.indexOf(end,a);
 if(b<a)throw Error("Unexpected upstream sender boundary");
 let send=source.slice(a,b);
 const anchor="  const history = getVisibleMessages(current)\n  const question: UserMessage = {";
 if(send.split(anchor).length!==2||send.split("    content: text,").length!==2)throw Error("Unexpected upstream question construction");
 send=send.replace(anchor,`  const history = getVisibleMessages(current)
  // The opt-in bridge snapshots local references into the normal user message.
  const studio = (globalThis as typeof globalThis & {
    StudioChatReferences?: { consume: (text: string) => string }
  }).StudioChatReferences
  const content = studio?.consume(text) ?? text
  const question: UserMessage = {`);
 send=send.replace("    content: text,","    content,");
 return source.slice(0,a)+send+source.slice(b);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const path=process.argv[2];
 if(!path)throw Error("Missing upstream store path");
 fs.writeFileSync(path,patchChatStore(fs.readFileSync(path,"utf8")));
 console.log("Creative Studio: patched native sendMessage");
}

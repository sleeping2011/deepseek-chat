import fs from "node:fs";
import {fileURLToPath} from "node:url";

// Patch the pinned upstream sender and model-specific request options; fail closed on changes.
export function patchChatStore(source){
 const start="export const sendMessage = (targetSessionId: string | null) => {";
 const end="/** 重新生成当前路径上的回答";
 if(source.split(start).length!==2||source.split(end).length!==2)throw Error("Unexpected upstream sendMessage");
 const a=source.indexOf(start),b=source.indexOf(end,a);
 if(b<a)throw Error("Unexpected upstream sender boundary");
 let send=source.slice(a,b);
 const replace=(from,to)=>{if(send.split(from).length!==2)throw Error("Unexpected upstream anchor: "+from);send=send.replace(from,to)};
 replace(start,"export const sendMessage = (targetSessionId: string | null, studioPrepared?: string): boolean => {");
 replace("  const { text, files } = prepared",`  const { text, files } = prepared
  const studio = (globalThis as typeof globalThis & {
    StudioChatReferences?: {
      consume: (text: string) => string
      shouldExtract?: () => boolean
      isBusy?: () => boolean
      run?: (
        text: string,
        extract: (prompt: string, signal: AbortSignal, onText: (part: string) => void) => Promise<{ text: string; completion: 'end_turn' | 'max_tokens' }>,
        commit: (content: string) => boolean
      ) => Promise<boolean>
    }
  }).StudioChatReferences`);
 replace("  if (sessionId === null) {",`  if (studioPrepared === undefined && studio?.isBusy?.()) return false
  if (studioPrepared === undefined && studio?.shouldExtract?.() && studio.run) {
    const apiKey = useSettings.getState().apiKey
    if (!apiKey || get().activeId !== targetSessionId) return false
    const originalSession = targetSessionId === null ? undefined : getSession(targetSessionId)
    const originalPath = originalSession ? getVisibleMessages(originalSession).map(m => m.id).join(',') : ''
    let contextChanged = false
    const unsubscribe = useChatStore.subscribe(state => {
      if (state.activeId !== targetSessionId || state.importingHistory) contextChanged = true
    })
    void studio.run(text, async (prompt, signal, onText) => {
      let output = ''
      let completion: 'end_turn' | 'max_tokens' | undefined
      for await (const event of streamMessage(apiKey, {
        model: 'deepseek-v4-pro',
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: prompt }],
        thinking: { type: 'enabled' },
        safety_check: SAFETY_CHECK,
        tools: [],
      }, signal)) {
        if (event.type === 'content_block_start' && event.content_block.type === 'text') {
          output += event.content_block.text
          onText(event.content_block.text)
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          output += event.delta.text
          onText(event.delta.text)
        } else if (event.type === 'message_delta') {
          if (event.delta.stop_reason !== 'end_turn' && event.delta.stop_reason !== 'max_tokens') throw Error('素材提取未正常结束：' + event.delta.stop_reason)
          completion = event.delta.stop_reason
        }
      }
      if (!completion) throw Error('素材提取未完整结束')
      return { text: output, completion }
    }, (content) => {
      const latest = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
      const currentSession = targetSessionId === null ? undefined : getSession(targetSessionId)
      const currentPath = currentSession ? getVisibleMessages(currentSession).map(m => m.id).join(',') : ''
      if (contextChanged || originalPath !== currentPath || !latest || latest.text !== text || get().activeId !== targetSessionId ||
          get().importingHistory || useSettings.getState().apiKey !== apiKey ||
          JSON.stringify(latest.files.map(f => [f.id, f.serverId])) !== JSON.stringify(files.map(f => [f.id, f.serverId]))) return false
      return sendMessage(targetSessionId, content)
    }).finally(unsubscribe)
    return false
  }
  if (sessionId === null) {`);
 replace("    content: text,","    content: studioPrepared ?? studio?.consume(text) ?? text,");
 replace("  const reply = createReply()",`  const reply = createReply()
  if (studioPrepared !== undefined) {
    reply.model = 'deepseek-v4-pro'
    reply.thinking = true
    reply.search = false
  }`);
 let patched=source.slice(0,a)+send+source.slice(b);
 const replaceOnce=(from,to)=>{if(patched.split(from).length!==2)throw Error("Unexpected upstream request anchor: "+from);patched=patched.replace(from,to)};
 // Pro does not support Flash-only search, link reading or server-generated titles.
 replaceOnce("  if (!getSession(sessionId)?.title) {\n    titleRequests.add(controller)\n  }", "  if (initial.model !== 'deepseek-v4-pro' && !getSession(sessionId)?.title) {\n    titleRequests.add(controller)\n  }");
 replaceOnce("            tools: serverTools(initial.search ?? false),\n            ...(titleRequests.has(controller) ? { title: { enabled: true } } : {}),", "            tools: initial.model === 'deepseek-v4-pro' ? [] : serverTools(initial.search ?? false),\n            ...(initial.model !== 'deepseek-v4-pro' && titleRequests.has(controller) ? { title: { enabled: true } } : {}),");
 // Pro rejects latest_reminder even when it comes from an earlier Flash turn.
 replaceOnce("        const latestReminder = prepared.prefix\n          ? prepared.prefix.latestReminder\n          : createLatestReminder(useSettings.getState())", "        const latestReminder = initial.model === 'deepseek-v4-pro'\n          ? undefined\n          : prepared.prefix\n            ? prepared.prefix.latestReminder\n            : createLatestReminder(useSettings.getState())");
 // Normalize outgoing Pro history only: preserve user content, attachments, assistant text
 // and eligible continuation thinking; never resend Flash-specific tool history or metadata.
 replaceOnce("            messages,\n            thinking: { type: initial.thinking ? 'enabled' : 'disabled' },", "            messages: initial.model === 'deepseek-v4-pro'\n              ? messages.filter(message => message.role !== 'latest_reminder').map(message =>\n                  message.role === 'assistant'\n                    ? { ...message, content: message.content.filter(block => block.type === 'text' || block.type === 'thinking') }\n                    : message)\n              : messages,\n            thinking: { type: initial.thinking ? 'enabled' : 'disabled' },");
 // Retry an existing Pro answer using its original model and extracted user message.
 replaceOnce("  const history = path.slice(0, index - 1)\n  const reply = createReply()", "  const history = path.slice(0, index - 1)\n  const reply = createReply()\n  if (path[index]?.role === 'assistant' && path[index].model === 'deepseek-v4-pro') {\n    reply.model = 'deepseek-v4-pro'\n    reply.thinking = path[index].thinking ?? true\n    reply.search = false\n  }");
 return patched;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const path=process.argv[2];
 if(!path)throw Error("Missing upstream store path");
 fs.writeFileSync(path,patchChatStore(fs.readFileSync(path,"utf8")));
 console.log("Creative Studio: patched native sendMessage");
}

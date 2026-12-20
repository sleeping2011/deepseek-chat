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
 replace(start,"export const sendMessage = (targetSessionId: string | null, studioPrepared?: { content: string; draft: NonNullable<ReturnType<typeof prepareDraftMessage>>; history: Message[]; onSettled?: (status: string) => void; onText?: (part: string) => Promise<void>; onBound?: (binding: {sessionId: string; messageId: string}) => void }): boolean => {");
 replace("  const prepared = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)", "  const prepared = studioPrepared?.draft ?? prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)");
 replace("  const { text, files } = prepared",`  const { text, files } = prepared
  const studio = (globalThis as typeof globalThis & {
    StudioChatReferences?: {
      consume: (text: string) => string
      shouldExtract?: () => boolean
      isBusy?: () => boolean
      run?: (
        text: string,
        extract: (prompt: string, signal: AbortSignal, onText: (part: string) => Promise<void>) => Promise<string | { text: string; status: string }>,
        commit: (content: string, onSettled?: (status: string) => void, onText?: (part: string) => Promise<void>, onBound?: (binding: {sessionId: string; messageId: string}) => void) => boolean
      ) => Promise<boolean>
    }
  }).StudioChatReferences`);
 replace("  if (sessionId === null) {",`  if (studioPrepared === undefined && studio?.isBusy?.()) return false
  if (studioPrepared === undefined && studio?.shouldExtract?.() && studio.run) {
    const apiKey = useSettings.getState().apiKey
    if (!apiKey || get().activeId !== targetSessionId) return false
    const originalSession = targetSessionId === null ? undefined : getSession(targetSessionId)
    const originalHistory = originalSession ? getVisibleMessages(originalSession).slice() : []
    void studio.run(text, studioIndependentRequest(apiKey), (content, onSettled, onText, onBound) => {
      if (get().importingHistory || useSettings.getState().apiKey !== apiKey) return false
      return sendMessage(targetSessionId, { content, draft: prepared, history: originalHistory, onSettled, onText, onBound })
    })
    return false
  }
  if (sessionId === null) {`);
 replace("    content: text,","    content: studioPrepared?.content ?? studio?.consume(text) ?? text,");
 replace("      activeId: session.id,", "      activeId: !studioPrepared || state.activeId === targetSessionId ? session.id : state.activeId,");
 replace("  const history = getVisibleMessages(current)", "  const history = studioPrepared?.history ?? getVisibleMessages(current)\n  if (studioPrepared && history.some(message => !current.messages.some(existing => existing.id === message.id))) return false");
 replace("  clearSentDraft(targetSessionId)", `  if (!studioPrepared) {
    clearSentDraft(targetSessionId)
  } else {
    const latest = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
    if (latest?.text === text && JSON.stringify(latest.files.map(f => f.id)) === JSON.stringify(files.map(f => f.id))) {
      clearSentDraft(targetSessionId)
    }
  }`);
 replace("  const reply = createReply()",`  const reply = createReply()
  if (studioPrepared !== undefined) {
    reply.model = 'deepseek-v4-pro'
    reply.thinking = true
    reply.search = false
  }`);
 replace("  void streamReply(sessionId, reply, { history, question })",`  studioPrepared?.onBound?.({sessionId, messageId: question.id})
  const streamingReply = streamReply(sessionId, reply, { history, question }, studioPrepared?.onText)
  if (studioPrepared?.onSettled) {
    void streamingReply.then(studioPrepared.onSettled, () => studioPrepared.onSettled?.('failed'))
  }`);
 let patched=source.slice(0,a)+`const studioIndependentRequest = (apiKey: string) => async (prompt: string, signal: AbortSignal, onText: (part: string) => Promise<void>) => {
      if (useSettings.getState().apiKey !== apiKey || get().importingHistory) throw Error('Creative Studio: API key or history state changed')
      let output = ''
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
          await onText(event.content_block.text)
        } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          output += event.delta.text
          await onText(event.delta.text)
        } else if (event.type === 'message_delta') {
          if (event.delta.stop_reason === 'refusal') return { text: '', status: 'refused' }
          if (event.delta.stop_reason === 'end_turn') return { text: output, status: 'complete' }
          if (event.delta.stop_reason === 'max_tokens') return { text: output, status: 'truncated' }
          return { text: output, status: 'interrupted' }
        }
      }
      return { text: output, status: 'interrupted' }
    }
type StudioWorkBinding = {sessionId: string; messageId: string}
type StudioWorkEdit = {
  onText: (part: string) => Promise<void>
  onSettled: (status: string) => void
  onBound: (binding: StudioWorkBinding) => void
}
Object.assign(globalThis, {
  StudioWorkTransport: (binding: StudioWorkBinding | null, content: string, onText: StudioWorkEdit['onText'], onBound: StudioWorkEdit['onBound'], original: string) => new Promise<{status: string}>(resolve => {
    const unavailable = () => resolve({status: 'unavailable'})
    const sessionId = binding?.sessionId ?? get().activeId
    if (!sessionId || get().activeId !== sessionId || !get().ready || get().importingHistory || !useSettings.getState().apiKey) return unavailable()
    const session = getSession(sessionId)
    if (!session || getStreamController(sessionId)) return unavailable()
    const path = getVisibleMessages(session)
    const latestQuestion = path.at(-2)
    // Old archives may not contain the native binding. Reattach only if the
    // currently visible original question matches byte-for-byte.
    if (latestQuestion?.role !== 'user' || (binding ? latestQuestion.id !== binding.messageId : latestQuestion.content !== original)) return unavailable()
    if (!editMessage(sessionId, latestQuestion.id, content, {
      onText, onBound, onSettled: status => resolve({status}),
    })) return unavailable()
  })
})

`+send+source.slice(b);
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
 replaceOnce("    persist(sessionId)\n  }\n}", "    persist(sessionId)\n  }\n  if (studioText && reply.status === 'error') {\n    const error = reply.error\n    const checker = (globalThis as typeof globalThis & { StudioContinuous?: {isLengthLimit: (error: {status?: number; message: string}) => boolean} }).StudioContinuous?.isLengthLimit\n    if (checker?.({status: error?.status, message: [error?.message, error?.localMessage].filter(Boolean).join(' ')})) return 'input-limit'\n  }\n  return reply.status === 'done'\n    ? reply.stopReason === 'end_turn' ? 'complete' : reply.stopReason === 'max_tokens' ? 'truncated' : reply.stopReason === 'refusal' ? 'refused' : 'interrupted'\n    : reply.status === 'stopped' ? 'cancelled' : 'failed'\n}");
 replaceOnce("const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request) => {","const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request, studioText?: (part: string) => Promise<void>) => {");
 replaceOnce("          reply = applyEvent(reply, event, Date.now(), blockIndexes)",`          reply = applyEvent(reply, event, Date.now(), blockIndexes)
          if (studioText) {
            if (event.type === 'content_block_start' && event.content_block.type === 'text') await studioText(event.content_block.text)
            else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') await studioText(event.delta.text)
          }`);
 // Automatic continuation invokes the exact same editMessage entry point as the pencil UI.
 const editStart="export const editMessage = (sessionId: string, messageId: string, content: string): boolean => {";
 const editEnd="export const selectMessageVersion";
 const ea=patched.indexOf(editStart),eb=patched.indexOf(editEnd,ea);
 if(ea<0||eb<0)throw Error("Unexpected native editMessage boundary");
 let edit=patched.slice(ea,eb);
 const er=(from,to)=>{if(edit.split(from).length!==2)throw Error("Unexpected editMessage anchor: "+from);edit=edit.replace(from,to)};
 er(editStart,"export const editMessage = (sessionId: string, messageId: string, content: string, studioEdit?: StudioWorkEdit): boolean => {");
 er("  const reply = createReply()", "  const reply = createReply()\\n  if (studioEdit) {\\n    reply.model = 'deepseek-v4-pro'\\n    reply.thinking = true\\n    reply.search = false\\n  }".replaceAll("\\n","\n"));
 er("  void streamReply(sessionId, reply, { history: path.slice(0, index), question })",`  studioEdit?.onBound({sessionId, messageId: question.id})
  const streamingReply = streamReply(sessionId, reply, { history: path.slice(0, index), question }, studioEdit?.onText)
  if (studioEdit) void streamingReply.then(studioEdit.onSettled, () => studioEdit.onSettled('failed'))`);
 patched=patched.slice(0,ea)+edit+patched.slice(eb);
 const streamStart="const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request, studioText?: (part: string) => Promise<void>) => {";
 replaceOnce(streamStart,streamStart+`
  const recorder = !studioText ? await (globalThis as typeof globalThis & { StudioWorks?: {capture: (binding: StudioWorkBinding, content: string) => Promise<{onText: (part: string) => Promise<void>; finish: (status: string) => Promise<void>} | null>} }).StudioWorks?.capture({sessionId, messageId: request.question.id}, request.question.content) : null
  if (recorder) studioText = recorder.onText
 `);
 replaceOnce("  return reply.status === 'done'\n    ? reply.stopReason", "  const studioStatus = reply.status === 'done'\n    ? reply.stopReason");
 replaceOnce("    : reply.status === 'stopped' ? 'cancelled' : 'failed'\n}", "    : reply.status === 'stopped' ? 'cancelled' : 'failed'\n  await recorder?.finish(studioStatus)\n  return studioStatus\n}");
 replaceOnce("if (checker?.({status: error?.status, message: [error?.message, error?.localMessage].filter(Boolean).join(' ')})) return 'input-limit'", "if (checker?.({status: error?.status, message: [error?.message, error?.localMessage].filter(Boolean).join(' ')})) { await recorder?.finish('input-limit'); return 'input-limit' }");
 return patched;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const path=process.argv[2];
 if(!path)throw Error("Missing upstream store path");
 fs.writeFileSync(path,patchChatStore(fs.readFileSync(path,"utf8")));
 console.log("Creative Studio: patched native sendMessage");
}

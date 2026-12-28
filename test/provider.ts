// Offline fixture only. Capture what the model would see and request a real Fabric read.
import { appendFileSync } from 'node:fs'
import { createAssistantMessageEventStream, getCurrentSystemPrompt, getCurrentTools } from '@earendil-works/pi-ai'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'

export default function fixture(pi: ExtensionAPI) {
  const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  pi.registerProvider('fixture', {
    name: 'Offline', api: 'local-fixture', apiKey: 'unused', baseUrl: 'http://127.0.0.1:1',
    models: [{ type: 'chat', id: 'capture', name: 'Capture', reasoning: false, input: ['text'],
      contextWindow: 128000, maxTokens: 512, cost }],
    streamSimple(model, context) {
      const last = context.messages.at(-1)
      const record = { last, system: getCurrentSystemPrompt(context.messages), tools: getCurrentTools(context.messages) }
      appendFileSync(process.env.CAPTURE!, JSON.stringify(record) + '\n')
      const read = last?.role === 'user' && process.env.READ_FIXTURE === 'yes'
      const part = read
        ? { type: 'toolCall' as const, id: 'probe', name: 'fabric_exec',
            arguments: { code: "return await pi.read({path: 'probe.txt'})" } }
        : { type: 'text' as const, text: 'Captured' }
      const message = { role: 'assistant' as const, model: model.id, api: model.api, provider: model.provider,
        content: [part], timestamp: Date.now(), stopReason: read ? 'toolUse' as const : 'stop' as const,
        usage: { ...cost, totalTokens: 0, cost: { ...cost, total: 0 } } }
      const stream = createAssistantMessageEventStream()
      stream.push({ type: 'start', partial: message })
      stream.push({ type: 'done', reason: message.stopReason, message })
      return stream
    }
  })
}

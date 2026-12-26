import { randomUUID } from 'node:crypto';

export const sdk = await import('@earendil-works/pi-coding-agent').catch(e => {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
});
export const deep = 'deepseek/deepseek-flash', neon = 'google-ai-ultra/gemini-4-neon';

export const manualProfile = () => ({ version: 1, state: 'ready', revision: 'fixture-v1', profile: 'Manual', reviewAuthorization: null,
  models: [deep, neon].map(model => ({ model, roles: ['main', 'worker'], thinking: 'auto', tier: 'standard',
    activation: 'auto', maxTokens: 4096, maxRequests: null })) });

export async function root(t, { router = false, providers = [] } = {}) {
  const { InMemoryCredentialStore } = await import('@earendil-works/pi-ai/compat');
  const credentials = new InMemoryCredentialStore();
  await credentials.modify('deepseek', async () => ({ type: 'api_key', key: 'synthetic' }));
  await credentials.modify('google-ai-ultra', async () => ({ type: 'oauth', access: 'synthetic', refresh: 'unused', expires: Date.now() + 86_400_000 }));
  if (router) await credentials.modify('openrouter', async () => ({ type: 'api_key', key: 'synthetic' }));
  for (const [provider, credential] of providers) await credentials.modify(provider, async () => credential);
  const runtime = await sdk.ModelRuntime.create({ credentials, modelsPath: null, allowModelNetwork: false });
  t.after(() => runtime.dispose());
  const registry = new sdk.ModelRegistry(runtime);
  const model = key => registry.find(...key.split('/'));
  return { runtime, registry, model };
}

export function response(body, answer, tokens = 250, finishReason = 'stop') {
  const google = body.generation_config !== undefined;
  const events = body.max_output_tokens ? [
    { type: 'response.created', response: { id: 'fixture', model: body.model } },
    { type: 'response.output_item.added', output_index: 0, item: { id: 'text', type: 'message', role: 'assistant', content: [] } },
    { type: 'response.output_text.delta', output_index: 0, delta: answer },
    { type: 'response.output_item.done', output_index: 0, item: { id: 'text', type: 'message', role: 'assistant',
      content: [{ type: 'output_text', text: answer }] } },
    { type: 'response.completed', response: { id: 'fixture', model: body.model, status: 'completed', output: [],
      usage: { input_tokens: tokens, output_tokens: 8, total_tokens: tokens + 8 } } },
  ] : google ? [
    { event_type: 'step.start', index: 0, step: { type: 'model_output' } },
    { event_type: 'step.delta', index: 0, delta: { type: 'text', text: answer } },
    { event_type: 'step.stop', index: 0 },
    { event_type: 'interaction.completed', interaction: { status: 'completed', id: 'ok', model: body.responseModel } },
  ] : [{ id: 'fixture', model: body.model, object: 'chat.completion.chunk', created: 1,
    choices: [{ index: 0, delta: { role: 'assistant', content: answer }, finish_reason: finishReason }],
    usage: { prompt_tokens: tokens, completion_tokens: 8, total_tokens: tokens + 8 } }, '[DONE]'];
  return new Response(events.map(d => `data: ${typeof d === 'string' ? d : JSON.stringify(d)}\n\n`).join(''),
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

export async function fixture(t, options = {}) {
  const { createWorkerHost } = await import('../skills/fabric-intent/pi/worker-host.mjs');
  const { runtime, registry, model } = await root(t, options);
  const sent = [], notices = [], participants = new Map(), settled = [];
  const ctx = {
    mode: 'tui', hasUI: true, isProjectTrusted: () => true, cwd: '/fixture', sessionManager: { getSessionId: () => 'session' },
    model: model(neon), modelRegistry: registry, scopedModels: [{ model: model(deep) }, { model: model(neon), thinkingLevel: 'xhigh' }],
    ui: { confirm: async () => true, notify: text => notices.push(text) },
  };
  const state = { answer: 'READY_FOR_REVIEW: OK', tokens: 200, profile: 'trusted' };
  const host = createWorkerHost({ readPolicy: options.readPolicy ?? manualProfile, profile: () => state.profile, send: async request => {
    sent.push({ request, body: await request.json() });
    if (state.respond) return state.respond(request);
    return response(sent.at(-1).body, state.answer, state.tokens);
  } });
  t.after(() => host.revoke());
  const control = command => host.command(command, ctx);
  function call() {
    const parentToolCallId = randomUUID();
    host.begin({ toolName: 'fabric_exec', toolCallId: parentToolCallId }, ctx);
    return { parentToolCallId, extensionContext: ctx, signal: new AbortController().signal, participants: {
      register(spec) {
        participants.set(spec.id, spec);
        return { update() {}, settle(result) { settled.push(result); }, dispose() { participants.delete(spec.id); } };
      },
    } };
  }
  const invoke = async (name, args = {}, c = call()) => {
    try { return await host.provider.invoke(name, host.provider.prepareArguments(name, args, c), c); }
    finally { await host.provider.invocationEnded(c.parentToolCallId); }
  };
  const status = () => invoke('workers');
  const args = async options => ({ worker: 'alpha', boundary: 'fixture', task: 'job', revision: 'r1', operation: randomUUID(),
    grant: (await status()).grant, model: deep, thinking: 'max', prompt: 'first marker', ...options });
  const ask = async options => invoke('assign', await args(options));
  return { ctx, sent, notices, state, participants, settled, runtime, model, host, control, invoke, call, status, args, ask };
}

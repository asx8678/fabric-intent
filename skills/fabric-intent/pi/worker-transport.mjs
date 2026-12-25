import { getBuiltinModel } from '@earendil-works/pi-ai/providers/all';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/compat';
import { keyOf, requireWorker } from './worker-policy.mjs';

// Only physical models with a tested serializer. No dynamic endpoint, extension or router.
const routes = [
  ['deepseek', 'deepseek-flash', 'openai-completions', 'https://api.deepseek.com', '/chat/completions'],
  ['google-ai-ultra', 'gemini-4-neon', 'google-interactions', 'https://generativelanguage.googleapis.com/v1beta', '/interactions:createPerUserQuota'],
];

export function catalog(ctx, available = ctx.modelRegistry.getAvailable()) {
  const reg = ctx.modelRegistry;
  return routes.flatMap(([provider, id, api, baseUrl, path]) => {
    const candidates = available.filter(m => m.provider === provider && m.id === id);
    if (candidates.length !== 1 || reg.getRegisteredProviderIds().includes(provider)) return [];
    const candidate = candidates[0];
    const model = getBuiltinModel(provider, id);
    const auth = reg.getProviderAuthStatus(provider);
    if (!model || !auth?.configured || !['stored', 'environment', 'runtime'].includes(auth.source) ||
        [candidate, model, reg.find(provider, id)].some(m => m?.api !== api || m.baseUrl !== baseUrl || m.headers) ||
        Boolean(reg.isUsingOAuth(candidate)) !== (provider === 'google-ai-ultra')) return [];
    const routeEfforts = getSupportedThinkingLevels(model).filter(e => getSupportedThinkingLevels(candidate).includes(e));
    return [{ key: keyOf(model), model, endpoint: baseUrl + path, efforts: routeEfforts }];
  });
}

function verifyBody(body, model, effort) {
  requireWorker(body?.model === model.id && body.stream === true && !body.tools && !body.functions && !body.tool_choice,
    'Unexpected model or tools in worker payload.');
  if (model.provider === 'deepseek') {
    requireWorker(body.thinking?.type === (effort === 'off' ? 'disabled' : 'enabled') &&
      body.reasoning_effort === (effort === 'off' ? undefined : effort), 'DeepSeek effort changed.');
  } else {
    requireWorker(body.generation_config?.thinking_level === effort && !body.generation_config?.tool_choice &&
      body.store === false && !body.previous_interaction_id, 'Unexpected Google route or effort.');
  }
}

// Each stream (including native summaries) gets a single-use sender. Only this function
// sees real credentials. Authentication may await OAuth refresh, so check *again* afterwards.
export function sender(turn, route, send) {
  let used = false;
  return async (input, init) => {
    requireWorker(!used, 'Unexpected transport retry.');
    used = true;
    turn.check();
    const request = new Request(input, { ...init, redirect: 'error' });
    const { model, endpoint } = route;
    requireWorker(request.url === endpoint && request.method === 'POST' && request.headers.get('content-type')?.startsWith('application/json'),
      'Unexpected worker endpoint or request type.');
    const body = await request.json();
    verifyBody(body, model, turn.thinking);
    turn.check();
    const auth = await turn.registry.getApiKeyAndHeaders(model);
    requireWorker(auth.ok && (!auth.baseUrl || auth.baseUrl === model.baseUrl), 'Worker authentication or route unavailable.');
    const token = model.provider === 'deepseek' ? auth.apiKey : new Headers(auth.headers).get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    requireWorker(typeof token === 'string' && /^\S+$/.test(token), 'Missing worker credentials.');
    const signal = AbortSignal.any([turn.signal, request.signal]);
    // Do not forward SDK/config headers, overrides, session selectors, or redirect credentials.
    const outbound = new Request(endpoint, {
      method: 'POST', redirect: 'error', signal, body: JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream', 'content-type': 'application/json' },
    });
    signal.throwIfAborted();
    turn.check();
    // No await or scheduler between the final synchronous check and initiating the send.
    turn.sends++;
    turn.pending = true;
    try { return await send(outbound); }
    finally { turn.pending = false; }
  };
}

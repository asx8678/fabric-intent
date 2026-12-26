import { isDeepStrictEqual } from 'node:util';
import { getBuiltinModel } from '@earendil-works/pi-ai/providers/all';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/compat';
import { keyOf, requireWorker, sameRoute } from './worker-policy.mjs';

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
        !sameRoute(model, { provider, id, api, baseUrl }) || !sameRoute(candidate, model) || !sameRoute(reg.find(provider, id), model) ||
        Boolean(reg.isUsingOAuth(candidate)) !== (provider === 'google-ai-ultra')) return [];
    const supported = getSupportedThinkingLevels(candidate);
    const efforts = getSupportedThinkingLevels(model).filter(e => supported.includes(e));
    return [{ key: keyOf(model), model, endpoint: baseUrl + path, efforts }];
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

// Only copy bounded correlation IDs from known headers. Never retain response bodies,
// SDK exceptions, arbitrary headers, or a credential reflected by the remote service.
function requestId(headers, token) {
  for (const key of ['x-request-id', 'x-goog-request-id', 'x-ds-request-id', 'request-id']) {
    const id = headers.get(key);
    if (id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id) && !id.includes(token) && !/^(sk-|bearer|ya29)/i.test(id)) return id;
  }
}

// The SDK formats a single text block differently on the two supported routes.
// Check the final user message, not an occurrence somewhere in older history.
function verifyBrief(body, model, prompt) {
  const deep = model.provider === 'deepseek';
  const messages = deep ? body.messages : body.input;
  const content = [{ type: 'text', text: prompt }];
  const expected = deep ? { role: 'user', content } : { type: 'user_input', content };
  requireWorker(typeof prompt === 'string' && Array.isArray(messages) && isDeepStrictEqual(messages.at(-1), expected),
    'Worker request does not match the prepared brief.');
}

function httpFailure(status) {
  if (status === 401) return 'authentication';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate_limit';
  if (status === 408 || status === 504) return 'timeout';
  return status >= 500 ? 'provider_error' : 'http_error';
}

async function credentials(turn, model) {
  try {
    const auth = await turn.registry.getApiKeyAndHeaders(model);
    requireWorker(auth.ok && (!auth.baseUrl || auth.baseUrl === model.baseUrl), 'Worker authentication or route unavailable.');
    const token = model.provider === 'deepseek' ? auth.apiKey : new Headers(auth.headers).get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    requireWorker(typeof token === 'string' && /^\S+$/.test(token), 'Missing worker credentials.');
    return token;
  } catch (error) {
    turn.failure ??= 'credentials';
    throw error;
  }
}

// Only this transport sees real credentials. Each stream (including native summaries)
// gets one sender. Authentication may await OAuth refresh, so check *again* afterwards.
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
    if (!turn.compacting) verifyBrief(body, model, turn.prompt);
    turn.check();
    const token = await credentials(turn, model);
    const signal = AbortSignal.any([turn.signal, request.signal]);
    // Do not forward SDK/config headers, overrides, session selectors, or redirect credentials.
    const outbound = new Request(endpoint, {
      method: 'POST', redirect: 'error', signal, body: JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream', 'content-type': 'application/json' },
    });
    signal.throwIfAborted();
    turn.check(true);
    // No await or scheduler between the final synchronous check and initiating the send.
    const attempt = { phase: turn.compacting ? 'summary' : 'primary' };
    turn.requests.push(attempt);
    turn.pending = true;
    try {
      const response = await send(outbound);
      if (response instanceof Response) {
        attempt.httpStatus = response.status;
        const id = requestId(response.headers, token);
        if (id) attempt.requestId = id;
        if (!response.ok) turn.failure ??= httpFailure(response.status);
      }
      return response;
    } catch (error) {
      turn.failure ??= error?.name === 'TimeoutError' ? 'timeout' : 'transport';
      throw error;
    } finally { turn.pending = false; }
  };
}

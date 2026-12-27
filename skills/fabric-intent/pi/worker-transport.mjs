import { isDeepStrictEqual } from 'node:util';
import { getBuiltinModel } from '@earendil-works/pi-ai/providers/all';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai/compat';
import { keyOf, requireWorker, sameRoute, WORKER_LIMITS } from './worker-policy.mjs';

// The profile supplies identities. This layer only knows wire formats: it may
// narrow the scoped, assigned rows, never add a model or substitute a route.
function protocol(model) {
  switch (model.api) {
    case 'google-interactions':
      return { path: '/interactions:createPerUserQuota', oauth: true };
    case 'openai-codex-responses':
      if (model.compat?.supportsMaxOutputTokens === false) return;
      return { path: '/codex/responses', oauth: true };
    case 'mistral-conversations':
      return { path: '/v1/chat/completions', oauth: false };
    case 'openai-completions': {
      const format = model.compat?.thinkingFormat;
      if (format === 'openrouter') {
        if (!/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i.test(model.id) ||
            /^openrouter\/|[-.]latest$/i.test(model.id) || model.compat.openRouterRouting) return;
      } else if (format !== 'deepseek') return;
      return { path: '/chat/completions', oauth: false };
    }
  }
}

export function catalog(ctx, available = ctx.modelRegistry.getAvailable(), excluded) {
  const reg = ctx.modelRegistry;
  const custom = new Set(reg.getRegisteredProviderIds());
  const counts = new Map();
  for (const candidate of available) {
    const key = keyOf(candidate);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return available.flatMap(candidate => {
    const { provider, id } = candidate, key = keyOf(candidate);
    const reject = reason => { excluded?.set(key, reason); return []; };
    if (counts.get(key) !== 1) return reject('ambiguous_model');
    if (custom.has(provider)) return reject('custom_provider');
    const model = getBuiltinModel(provider, id);
    if (!model) return reject('not_builtin');
    if (model.headers || model.provider !== provider || model.id !== id ||
        !model.baseUrl.startsWith('https://') || /[{}]|%7[bd]/i.test(model.baseUrl) || !sameRoute(candidate, model) || !sameRoute(reg.find(provider, id), model)) return reject('route_mismatch');
    if (!isDeepStrictEqual(candidate.compat, model.compat)) return reject('compatibility_override');
    if (!isDeepStrictEqual(candidate.thinkingLevelMap, model.thinkingLevelMap)) return reject('thinking_override');
    const wire = protocol(model);
    if (!wire) return reject('unsupported_protocol');
    const auth = reg.getProviderAuthStatus(provider);
    if (!auth?.configured) return reject('provider_unavailable');
    if (!['stored', 'environment', 'runtime'].includes(auth.source)) return reject('unsupported_auth_source');
    if (Boolean(reg.isUsingOAuth(candidate)) !== wire.oauth) return reject('auth_type_mismatch');
    const levels = getSupportedThinkingLevels(candidate);
    // The SDK can advertise reasoning levels yet omit reasoning_effort on
    // DeepSeek-format routes. Only off can satisfy our exact wire check then.
    const offOnly = model.compat?.thinkingFormat === 'deepseek' && model.compat.supportsReasoningEffort === false;
    const efforts = getSupportedThinkingLevels(model).filter(e => levels.includes(e) && (!offOnly || e === 'off'));
    if (!efforts.length) return reject('unsupported_protocol');
    return [{ key, model: structuredClone(model), endpoint: model.baseUrl.replace(/\/+$/, '') + wire.path, efforts }];
  });
}

// The SDK needs an account-shaped placeholder to serialize a Codex request.
// Only the final, checked sender below may obtain the user's actual OAuth token.
const claim = 'https://api.openai.com/auth';
const accountStub = Buffer.from(JSON.stringify({ [claim]: { chatgpt_account_id: 'unused' } })).toString('base64');
export const sdkPlaceholder = model => model.api === 'openai-codex-responses' ? `unused.${accountStub}.unused` : 'intent-placeholder';

function verifyBody(body, model, effort) {
  requireWorker(body?.model === model.id && body.stream === true && !body.tools && !body.functions && !body.function_call &&
    !body.previous_response_id && !body.conversation, 'Unexpected model or tools in worker payload.');
  const native = model.thinkingLevelMap?.[effort] ?? (effort === 'off' ? 'none' : effort);
  if (model.api === 'openai-codex-responses') {
    // Pi emits auto/parallel defaults even with zero tools. Do not forward them.
    const allowed = ['model', 'stream', 'store', 'input', 'text', 'include', 'reasoning', 'tool_choice', 'parallel_tool_calls', 'max_output_tokens'];
    requireWorker(Object.keys(body).every(k => allowed.includes(k)) && body.store === false &&
      body.tool_choice === 'auto' && body.parallel_tool_calls === true && body.reasoning?.effort === native &&
      Array.isArray(body.input) && body.input.every(i => i.type !== 'configuration_update'), 'Unexpected Responses settings or effort.');
    delete body.tool_choice;
    delete body.parallel_tool_calls;
    return;
  }
  requireWorker(!body.tool_choice && !body.parallel_tool_calls, 'Unexpected worker tool choice.');
  if (model.api === 'mistral-conversations') {
    const map = model.reasoning && model.thinkingLevelMap;
    const expectedEffort = map ? (effort === 'off' ? map.off ?? undefined : map[effort] ?? 'high') : undefined;
    const expectedMode = !map && effort !== 'off' ? 'reasoning' : undefined;
    requireWorker(!body.prompt_cache_key && body.reasoning_effort === expectedEffort && body.prompt_mode === expectedMode,
      'Unexpected Mistral route or effort.');
  } else if (model.api === 'google-interactions') {
    requireWorker(body.generation_config?.thinking_level === native && !body.generation_config?.tool_choice &&
      body.store === false && !body.previous_interaction_id, 'Unexpected Google route or effort.');
  } else if (model.compat?.thinkingFormat === 'openrouter') {
    const allowed = ['model', 'stream', 'messages', 'stream_options', 'store', 'max_tokens', 'max_completion_tokens', 'reasoning'];
    requireWorker(Object.keys(body).every(k => allowed.includes(k)) && body.store === false &&
      isDeepStrictEqual(body.stream_options, { include_usage: true }) &&
      isDeepStrictEqual(body.reasoning, model.reasoning ? { effort: native } : undefined),
      'Unexpected OpenRouter settings, routing override or effort.');
    body.provider = { allow_fallbacks: false, require_parameters: true };
  } else {
    requireWorker(model.compat?.thinkingFormat === 'deepseek' && body.thinking?.type === (effort === 'off' ? 'disabled' : 'enabled') &&
      body.reasoning_effort === (effort === 'off' ? undefined : native), 'Unexpected chat effort.');
  }
}

// Only copy bounded correlation IDs from known headers. Never retain response bodies,
// SDK exceptions, arbitrary headers, or a credential reflected by the remote service.
function requestId(headers, token, account) {
  for (const key of ['x-request-id', 'x-goog-request-id', 'x-ds-request-id', 'request-id']) {
    const id = headers.get(key);
    if (id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id) && !id.includes(token) &&
        !(account && id.includes(account)) && !/^(sk-|bearer|ya29)/i.test(id)) return id;
  }
}

// The SDK formats a single text block differently on each API.
// Check the final user message, not an occurrence somewhere in older history.
function verifyBrief(body, model, prompt) {
  const google = model.api === 'google-interactions', responses = model.api === 'openai-codex-responses';
  const messages = google || responses ? body.input : body.messages;
  const content = [{ type: responses ? 'input_text' : 'text', text: prompt }];
  const expected = google ? { type: 'user_input', content } : { role: 'user', content };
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
    const token = model.api === 'google-interactions'
      ? new Headers(auth.headers).get('authorization')?.match(/^Bearer (\S+)$/i)?.[1] : auth.apiKey;
    requireWorker(typeof token === 'string' && /^\S+$/.test(token), 'Missing worker credentials.');
    const headers = {};
    if (model.api === 'openai-codex-responses') {
      const parts = token.split('.');
      const account = parts.length === 3 && JSON.parse(Buffer.from(parts[1], 'base64url').toString())[claim]?.chatgpt_account_id;
      requireWorker(typeof account === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(account), 'Missing account context.');
      headers['chatgpt-account-id'] = account;
      headers.originator = 'pi';
      headers['openai-beta'] = 'responses=experimental';
    }
    return { token, headers };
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
    const encoding = request.headers.get('content-encoding');
    requireWorker(!encoding || (encoding === 'zstd' && model.api === 'openai-codex-responses'), 'Unexpected worker encoding.');
    const body = encoding ? JSON.parse((await import('node:zlib')).zstdDecompressSync(await request.bytes(),
      { maxOutputLength: 32 * 1024 * 1024 }).toString('utf8')) : await request.json();
    verifyBody(body, model, turn.thinking);
    const ceiling = Math.min(turn.maxTokens, WORKER_LIMITS.maxGenerationTokens);
    const limit = model.api === 'google-interactions' ? body.generation_config?.max_output_tokens
      : model.api === 'openai-codex-responses' ? body.max_output_tokens
      : model.api === 'mistral-conversations' ? body.max_tokens
      : body[model.compat?.maxTokensField ?? 'max_completion_tokens'];
    const limits = [body.max_tokens, body.max_completion_tokens, body.max_output_tokens, body.generation_config?.max_output_tokens];
    requireWorker(Number.isSafeInteger(ceiling) && ceiling > 0 && limits.filter(n => n !== undefined).length === 1 &&
      Number.isSafeInteger(limit) && limit > 0 && limit <= ceiling,
      'Worker generation limit missing or exceeded.');
    if (!turn.compacting) verifyBrief(body, model, turn.prompt);
    turn.check();
    const { token, headers } = await credentials(turn, model);
    const signal = AbortSignal.any([turn.signal, request.signal]);
    // Do not forward SDK/config headers, overrides, session selectors, or redirect credentials.
    const outbound = new Request(endpoint, {
      method: 'POST', redirect: 'error', signal, body: JSON.stringify(body),
      headers: { ...headers, authorization: `Bearer ${token}`, accept: 'text/event-stream', 'content-type': 'application/json' },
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
        const id = requestId(response.headers, token, headers['chatgpt-account-id']);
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

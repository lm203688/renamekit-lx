/* Factory module: gemini-extract — BYOK Gemini vision/text extraction.
   Provider support gated by browser CORS (G1 spike): v1 = Gemini only, no proxy.
   Standard interface: MODULE.init(ctx) attaches ctx.gemini and returns the api. */
export const MODULE = {
  id: 'gemini-extract',
  title: 'AI extract',
  order: 30,
  async init(ctx) {
    const api = makeGeminiExtract(ctx.config.ai);
    ctx.gemini = api;
    return api;
  },
  render(el) {
    el.innerHTML = '<div class="panel narrow"><h2>AI</h2><p class="muted small">AI features use your own key and send requests directly from your browser to the provider you configure. We are not in the middle. Manage your key in Settings.</p></div>';
  }
};

export function makeGeminiExtract(config) {
  const cfg = config || {};
  const categories = cfg.categories || [];
  const GEMINI_URL = cfg.url || 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';

  const PROVIDERS = {
    gemini: { label: 'Gemini', supported: true, reason: '' },
    openai: { label: 'OpenAI', supported: false, reason: 'OpenAI is not supported in the browser (no CORS). We do not proxy — a proxy would turn us into a data relay.' },
    anthropic: { label: 'Anthropic', supported: false, reason: 'Anthropic is not supported in the browser (CORS blocked). We do not proxy — a proxy would turn us into a data relay.' }
  };

  const PROMPT = cfg.prompt ||
    'You are a data extractor. Analyze the input and respond with JSON only. ' +
    'If a field is unreadable or absent, use null. Do not invent values. Return JSON only.';

  const MOCK = cfg.mock || null;

  function stripJson(text) {
    const m = String(text || '').match(/\{[\s\S]*\}/);
    return m ? m[0] : '';
  }

  /* Schema validation hook. Returns { valid, errors, data }. */
  function validateExtraction(obj) {
    if (typeof cfg.validate === 'function') return cfg.validate(obj, categories);
    if (!obj || typeof obj !== 'object') return { valid: false, errors: ['response'], data: null };
    const errors = [];
    for (const f of (cfg.required || [])) if (obj[f] == null || obj[f] === '') errors.push(f);
    return { valid: errors.length === 0, errors, data: obj };
  }

  async function geminiCall(apiKey, parts) {
    const res = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0 } })
    });
    if (!res.ok) {
      let msg = 'Request failed (HTTP ' + res.status + ').';
      try { const b = await res.json(); msg = (b && b.error && b.error.message) || msg; } catch (e) {}
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    const body = await res.json();
    const text = (body && body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts || [])
      .map((p) => p.text || '').join('');
    const json = stripJson(text);
    if (!json) throw new Error('Provider returned no parsable JSON.');
    return JSON.parse(json);
  }

  /* Main entry: extract(input, opts). opts = { mock, apiKey, provider } */
  async function extract(input, opts) {
    opts = opts || {};
    if (opts.mock) return { ok: true, data: MOCK };
    const provider = opts.provider || 'gemini';
    if (!PROVIDERS[provider] || !PROVIDERS[provider].supported) {
      return { ok: false, error: PROVIDERS[provider] ? PROVIDERS[provider].reason : 'Unsupported provider.' };
    }
    if (!opts.apiKey) return { ok: false, error: 'No API key. Add your key in settings.' };
    try {
      /* opts.toParts (array of Gemini parts, e.g. inlineData for images) overrides the
         text-only default; a config-level toParts function is also honoured. This lets
         business modules send vision input without duplicating the call. */
      const parts = (opts && Array.isArray(opts.toParts) && opts.toParts.length
        ? opts.toParts
        : (typeof cfg.toParts === 'function' ? cfg.toParts(input, PROMPT) : null))
        || [{ text: PROMPT + '\n\n' + String(input) }];
      const raw = await geminiCall(opts.apiKey, parts);
      const v = validateExtraction(raw);
      if (!v.valid) return { ok: false, error: 'Extraction did not return valid fields (missing: ' + v.errors.join(', ') + '). Check input quality and try again.' };
      return { ok: true, data: v.data };
    } catch (e) {
      return { ok: false, error: (e && e.message) || 'Extraction failed.' };
    }
  }

  async function testConnection(apiKey) {
    if (!apiKey) return { ok: false, message: 'Enter an API key first.' };
    try {
      const res = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 1 } })
      });
      if (res.ok) return { ok: true, message: 'Connected — key is valid.' };
      let msg = 'Key rejected (HTTP ' + res.status + ').';
      try { const b = await res.json(); msg = (b && b.error && b.error.message) || msg; } catch (e) {}
      return { ok: false, message: msg };
    } catch (e) {
      return { ok: false, message: 'Network error — check your connection.' };
    }
  }

  return { PROVIDERS, MOCK, validateExtraction, extract, testConnection, url: GEMINI_URL };
}

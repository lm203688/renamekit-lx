/* Factory module: settings — AI key session storage + settings panel.
   Key is sessionStorage only (cleared on tab close), never persisted to localStorage.
   Standard interface: MODULE.init(ctx) attaches ctx.settings and returns the api. */
export const MODULE = {
  id: 'settings',
  title: 'Settings',
  order: 99,
  async init(ctx) {
    const api = makeSettings(ctx.config.settings);
    ctx.settings = api;
    return api;
  },
  render(el) {
    const cfg = el.__cfg || {};
    const api = el.__api;
    const providers = cfg.providers || [];
    el.innerHTML =
      '<div class="panel narrow"><h2>Settings</h2>' +
      '<label><span>Provider</span><select data-x="provider">' +
      providers.map((p) => '<option value="' + p.id + '"' + (p.supported ? '' : ' disabled') + '>' + p.label + '</option>').join('') +
      '</select></label>' +
      '<label><span>API key</span><input data-x="key" type="password" placeholder="Paste your API key" /></label>' +
      '<div class="row"><button class="ghost" data-x="test">Test connection</button>' +
      '<button class="ghost" data-x="forget">Forget key</button>' +
      '<label class="inline"><input data-x="mock" type="checkbox" /> Mock mode (offline test)</label></div>' +
      '<p class="muted small" data-x="status"></p>' +
      '<p class="muted small">Your key is stored only for this session and is never sent to our servers. ' +
      'AI requests go directly from your browser to the provider you configure. We are not in the middle.</p>' +
      '</div>';
    const keyInput = el.querySelector('[data-x="key"]');
    keyInput.value = api.getKey();
    el.querySelector('[data-x="forget"]').addEventListener('click', () => { api.forget(); keyInput.value = ''; el.querySelector('[data-x="status"]').textContent = 'Key forgotten.'; });
    el.querySelector('[data-x="test"]').addEventListener('click', async () => {
      const st = el.querySelector('[data-x="status"]');
      api.setKey(keyInput.value.trim());
      if (typeof cfg.test === 'function') {
        st.textContent = 'Testing…';
        const r = await cfg.test(api.getKey());
        st.textContent = r.message;
      } else {
        st.textContent = 'Key saved for this session. Test connection is available from the AI panel.';
      }
    });
    keyInput.addEventListener('change', () => api.setKey(keyInput.value.trim()));
  }
};

export function makeSettings(config) {
  const cfg = config || {};
  const key = cfg.storageKey || 'factory_ai_key';
  function getKey() { try { return window.sessionStorage.getItem(key) || ''; } catch (e) { return ''; } }
  function setKey(v) { try { window.sessionStorage.setItem(key, v); } catch (e) {} }
  function forget() { try { window.sessionStorage.removeItem(key); } catch (e) {} }
  return { getKey, setKey, forget, keyName: key };
}

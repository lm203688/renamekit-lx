/* Factory module: limit — soft monthly limit counter (localStorage).
   Local-only and resettable by clearing storage, so UIs use "up to ~N" wording.
   Standard interface: MODULE.init(ctx) attaches ctx.limit and returns the api. */
export const MODULE = {
  id: 'limit',
  title: 'Limit',
  order: 60,
  async init(ctx) {
    const api = makeLimit(ctx.config.limit);
    ctx.limit = api;
    return api;
  },
  render(el) {
    const api = el.__api;
    el.innerHTML = '<div class="panel narrow"><h2>Limits</h2><p class="muted small">Free plan: up to ' + (api && api.max ? api.max : 20) + ' AI generations per month (soft limit). Manual-entry limits are shown in the main panel.</p></div>';
  }
};

export function makeLimit(config) {
  const cfg = config || {};
  const PREFIX = cfg.prefix || 'factory_ai_';
  const MAX = cfg.max || 20;
  function monthKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function getUsage() {
    try { return parseInt(window.localStorage.getItem(PREFIX + monthKey()) || '0', 10) || 0; }
    catch (e) { return 0; }
  }
  function remaining() { return Math.max(0, MAX - getUsage()); }
  function canUse() { return remaining() > 0; }
  function recordUsage() { try { window.localStorage.setItem(PREFIX + monthKey(), String(getUsage() + 1)); } catch (e) {} }
  function reset() { try { window.localStorage.removeItem(PREFIX + monthKey()); } catch (e) {} }
  return { max: MAX, monthKey, getUsage, remaining, canUse, recordUsage, reset };
}

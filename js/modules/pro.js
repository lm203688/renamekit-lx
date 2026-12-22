/* Pro license flow (client side) — shared snapmark-license Worker /verify.
   Zero credentials; the Worker PLAN_<PRODUCT>_LIFETIME_PRICE env and the Paddle priceId
   are set by the user. buyoutLink is the real Paddle checkout URL with the product priceId. */
const VERIFY_ENDPOINT = 'https://snapmark-license.463102527.workers.dev/verify';

export const MODULE = {
  id: 'pro',
  title: 'Pro',
  order: 5,
  async init(ctx) {
    const c = ctx.config || {};
    const KEY = (c.proKey || 'product') + '_pro_key';
    const api = {
      buyoutLink: c.buyoutLink || '',
      price: c.proPrice || '',
      isPro: () => Boolean(localStorage.getItem(KEY)),
      setPro: (k) => localStorage.setItem(KEY, String(k).trim()),
      clearPro: () => localStorage.removeItem(KEY),
      async verifyLicense(key) {
        const license = String(key || '').trim();
        if (!license) return { valid: false, error: 'Enter a license key.' };
        try {
          const res = await fetch(VERIFY_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ license })
          });
          const data = await res.json();
          if (data.valid) { api.setPro(license); return { valid: true, plan: data.plan, billing: data.billing }; }
          return { valid: false, error: data.error || 'Invalid or expired license.' };
        } catch (e) {
          return { valid: false, error: 'Could not reach the license service: ' + (e.message || e) };
        }
      },
      openCheckout() { if (api.buyoutLink) window.open(api.buyoutLink, '_blank', 'noopener'); }
    };
    ctx.pro = api;
    return api;
  },
  render(el) {
    const app = el.__api;
    el.innerHTML =
      '<div class="panel narrow">' +
        '<h2>Pro</h2>' +
        '<p class="muted small">Unlock Pro — remove the free-tier AI limit and use every feature. One-time payment' + (app.price ? ' $' + app.price : '') + ', no subscription.</p>' +
        '<div class="row"><button class="primary" data-x="buy">Upgrade to Pro</button></div>' +
        '<p class="muted small">After checkout, paste your license key below and verify.</p>' +
        '<div class="row"><input data-x="key" placeholder="License key" /><button class="ghost" data-x="verify">Verify</button></div>' +
        '<p class="muted small" data-x="status"></p>' +
      '</div>';
    const q = (x) => el.querySelector('[data-x="' + x + '"]');
    const show = (t) => { q('status').textContent = t; };
    q('buy').addEventListener('click', () => app.openCheckout());
    q('verify').addEventListener('click', async () => {
      show('Verifying…');
      const r = await app.verifyLicense(q('key').value);
      show(r.valid ? 'Pro is active. License verified.' : (r.error || 'Invalid license.'));
    });
    if (app.isPro()) show('Pro is active.');
  }
};

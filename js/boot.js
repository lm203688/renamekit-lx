/* Factory skeleton boot: loads product config, imports modules, builds nav, renders tabs.
   Module contract: MODULE = { id, title, order, init(ctx), render(el) }.
   The assembler copies selected factory/modules/<id>.js into js/modules/ so relative imports work. */
const cfg = window.PRODUCT_CONFIG || {};
/* Flatten modulesCfg into the top-level config so modules can read ctx.config.<id>. */
const appCfg = Object.assign({}, cfg, cfg.modulesCfg || {});
const mount = document.getElementById('module-mount');
const nav = document.getElementById('nav');
const ctx = { config: appCfg, modules: {} };

async function boot() {
  if (cfg.vendorFsrs) {
    try { ctx.tsfsrs = await import('../vendor/ts-fsrs/index.mjs'); } catch (e) { console.warn('fsrs vendor missing', e); }
  }
  for (const id of (cfg.modules || [])) {
    try {
      const mod = (await import('./modules/' + id + '.js')).MODULE;
      ctx.modules[id] = { mod, api: await mod.init(ctx) };
    } catch (e) { console.error('module load failed: ' + id, e); }
  }
  (cfg.modules || []).forEach((id, i) => {
    const m = ctx.modules[id];
    if (!m) return;
    const btn = document.createElement('button');
    btn.dataset.tab = id;
    btn.textContent = m.mod.title;
    if (i === 0) btn.classList.add('active');
    btn.addEventListener('click', () => switchTab(id));
    nav.appendChild(btn);
  });
  if (cfg.about) {
    const btn = document.createElement('button');
    btn.dataset.tab = '__about';
    btn.textContent = 'About';
    btn.addEventListener('click', () => switchTab('__about'));
    nav.appendChild(btn);
  }
  switchTab(cfg.primaryTab || (cfg.modules || [])[0] || '__about');
}

function switchTab(id) {
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
  mount.innerHTML = '';
  if (id === '__about') { mount.innerHTML = aboutHtml(); return; }
  const m = ctx.modules[id];
  if (!m) return;
  const section = document.createElement('section');
  section.className = 'tab active';
  section.id = 'tab-' + id;
  section.__api = m.api;
  section.__cfg = (cfg.modulesCfg && cfg.modulesCfg[id]) || {};
  mount.appendChild(section);
  m.mod.render(section);
}

function aboutHtml() {
  const a = cfg.about || {};
  return '<div class="panel narrow"><h2>About ' + (a.name || cfg.name || '') + '</h2>' + (a.body || '') + '</div>';
}

boot();

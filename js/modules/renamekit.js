/* RenameKit business module: batch rename with preview, undo, and AI naming suggestions.
   Flow: choose a folder (or list files) -> set a rename rule (sequence, date, custom) ->
   preview every change -> apply -> undo if needed. AI naming suggestions are generated from
   the file names you provide with a bring-your-own-key model; you decide what to apply.
   Free: batch rename rules, preview, and undo, up to ~20 AI naming runs per month (soft limit).
   Pro: unlimited AI naming runs + export of rules and rename checklists.
   RenameKit renames only the files and folders you select in your browser. It does not access
   files outside your selection and does not organize or classify your files on its own.
   Factory module contract: MODULE = { id, title, order, init(ctx), render(el) }. */
import { makeLimit } from './limit.js';

export const MODULE = {
  id: 'renamekit',
  title: 'Rename',
  order: 70,
  async init(ctx) {
    const api = makeRenamekit(ctx.config, ctx);
    ctx.renamekit = api;
    return api;
  },
  render(el) { el.__api.render(el); }
};

const CAPTION = 'AI suggestions are informational only and based on the file names you provide. Always review before applying.';
const SCOPE = 'RenameKit renames only the files and folders you select in your browser. It does not access files outside your selection and does not organize, classify, or sync your files on its own.';
const SENSITIVE = 'File names can contain sensitive information. Check your provider policy before sending names to AI.';

function makeMonthLimit(prefix, max) {
  function monthKey() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function getUsage() { try { return parseInt(window.localStorage.getItem(prefix + monthKey()) || '0', 10) || 0; } catch (e) { return 0; } }
  function remaining() { return Math.max(0, max - getUsage()); }
  function recordUsage() { try { window.localStorage.setItem(prefix + monthKey(), String(getUsage() + 1)); } catch (e) {} }
  return { max, getUsage, remaining, recordUsage };
}

export function makeRenamekit(config, ctx) {
  const cfg = config || {};
  const rk = cfg.renamekit || {};
  const maxItems = rk.maxItems || 200;
  const aiLimit = (ctx && ctx.limit) || makeLimit({ prefix: 'renamekit_ai_', max: 20 });
  const isPro = () => Boolean(ctx && ctx.pro && ctx.pro.isPro && ctx.pro.isPro());
  const apiKey = () => (ctx.settings && ctx.settings.getKey) ? ctx.settings.getKey() : '';
  let entries = []; // { name, isDir, handle? }
  let undoStack = []; // { name, handle, dirHandle, newName }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- data ---------- */
  async function listLogs() { return (await ctx.db.getAll('logs')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 20); }
  async function addLog(rec) { await ctx.db.add('logs', { action: String(rec.action || ''), detail: String(rec.detail || '').slice(0, 200), createdAt: new Date().toISOString() }); return { ok: true }; }

  /* ---------- name rule (Free) ---------- */
  function splitName(name) {
    const dot = name.lastIndexOf('.');
    if (dot <= 0) return { base: name, ext: '' };
    return { base: name.slice(0, dot), ext: name.slice(dot + 1) };
  }
  function applyRule(rule, index, origName) {
    const p = splitName(origName);
    const extPart = rule.keepExt && p.ext ? '.' + p.ext : '';
    const date = rule.date || new Date().toISOString().slice(0, 10);
    const n = String(index + 1).padStart(String(rule.pad || 3).length > 3 ? rule.pad : 3, '0');
    return (rule.prefix || '') + (rule.template || '').replace('{n}', n).replace('{date}', date).replace('{orig}', p.base).replace('{ext}', p.ext) + extPart + (rule.suffix || '');
  }
  function buildPreview(items, rule) {
    return (items || []).slice(0, maxItems).map((it, i) => {
      const to = applyRule(rule, i, it.name);
      return { from: it.name, to, changed: it.name !== to, isDir: !!it.isDir };
    });
  }
  function dedupePreview(preview) {
    const seen = {};
    return preview.map((p) => {
      let to = p.to;
      if (seen[to]) { const e = splitName(to); to = e.base + '-2.' + e.ext; }
      seen[to] = true;
      return Object.assign({}, p, { to, changed: p.from !== to });
    });
  }

  /* ---------- apply + undo (File System Access API, session scope) ---------- */
  async function apply(preview, dirHandle) {
    const changes = (preview || []).filter((p) => p.changed);
    if (!changes.length) return { ok: false, error: 'Preview is empty or nothing changed.' };
    if (!dirHandle) return { ok: false, error: 'Choose a folder in a Chromium browser to rename on disk. In this browser you can export a checklist instead.' };
    const done = [];
    for (const c of changes) {
      try {
        const h = await dirHandle.getFileHandle(c.from);
        await h.move(c.to);
        undoStack.push({ name: c.to, handle: h, dirHandle, newName: c.from });
        done.push(c);
      } catch (e) { /* a subfolder or a locked file: skip and report */ }
    }
    await addLog({ action: 'rename', detail: done.length + ' file(s) renamed in this session' });
    return { ok: true, applied: done.length, total: changes.length, skipped: changes.length - done.length };
  }
  async function undo() {
    const last = undoStack.pop();
    if (!last) return { ok: false, error: 'Nothing to undo in this session.' };
    try {
      await last.handle.move(last.newName);
      await addLog({ action: 'undo', detail: 'Restored ' + last.name });
      return { ok: true, restored: last.name };
    } catch (e) {
      return { ok: false, error: 'Could not undo ' + last.name + ' - the file may have moved or been locked.' };
    }
  }

  /* ---------- export (Pro) ---------- */
  function exportJson(rule) {
    if (!isPro()) return { ok: false, error: 'Export is a Pro feature. Upgrade to Pro to export rules.' };
    const blob = new Blob([JSON.stringify({ app: 'RenameKit', rule, entries: entries.map((e) => e.name), generated: new Date().toISOString() }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'renamekit-rule.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, file: 'renamekit-rule.json' };
  }
  function exportChecklist(preview) {
    if (!isPro()) return { ok: false, error: 'Export is a Pro feature. Upgrade to Pro to export a checklist.' };
    const lines = ['RenameKit rename checklist', 'Review before you rename. You decide what to apply.', '', ...(preview || []).filter((p) => p.changed).map((p) => p.from + '  ->  ' + p.to), '', 'RenameKit renames only the files you select. It does not organize or classify files on its own.'];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'renamekit-checklist.txt';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, file: 'renamekit-checklist.txt' };
  }

  /* ---------- AI naming suggestions (BYOK, Pro) ---------- */
  async function suggest(names, opts) {
    opts = opts || {};
    const list = (names || []).slice(0, 60);
    if (!list.length) return { ok: false, error: 'Choose a folder or list files first.' };
    if (!isPro() && aiLimit.remaining() === 0) {
      return { ok: false, error: 'Free plan AI naming runs are used up this month (up to ~' + aiLimit.max + '). Pro removes the limit.' };
    }
    const r = await ctx.gemini.extract(JSON.stringify({ fileNames: list }), { mock: !!opts.mock, apiKey: apiKey(), provider: 'gemini' });
    if (!r.ok) return { ok: false, error: r.error || 'AI request failed.' };
    if (!isPro()) aiLimit.recordUsage();
    return { ok: true, data: r.data };
  }

  /* ---------- UI ---------- */
  async function render(el) {
    const api = el.__api;
    const logs = await listLogs();
    const monthLeft = aiLimit.remaining();
    const hasFs = typeof window.showDirectoryPicker === 'function';
    el.innerHTML =
      '<div class="panel"><h2>Files</h2>' +
      '<div class="row"><button class="primary" data-x="pickdir">Choose a folder</button>' +
      '<button class="ghost" data-x="pickfiles">Select files</button></div>' +
      '<p class="muted small">' + (hasFs ? 'Chromium browsers can rename files on disk. ' : 'This browser cannot rename files on disk; you can preview and export a checklist. ') + 'RenameKit renames only the files and folders you select in your browser.</p>' +
      '<textarea data-x="manual" rows="4" placeholder="Or paste file names, one per line, to preview a rule without touching your files."></textarea>' +
      '<div class="row"><button class="ghost" data-x="loadmanual">Use the list above</button>' +
      '<button class="ghost" data-x="clear">Clear list</button></div>' +
      '<div class="list" data-x="files"></div>' +
      '<p class="muted small">' + SENSITIVE + '</p>' +
      '</div>' +
      '<div class="panel"><h2>Rule</h2>' +
      '<div class="grid">' +
      '<label><span>Prefix</span><input data-x="prefix" maxlength="30" placeholder="holiday_" /></label>' +
      '<label><span>Template</span><input data-x="template" maxlength="60" placeholder="{n}-{orig}" /></label>' +
      '<label><span>Date</span><input data-x="date" maxlength="12" placeholder="2026-12-22" /></label>' +
      '<label><span>Pad</span><input data-x="pad" type="number" min="1" max="6" value="3" /></label>' +
      '</div>' +
      '<label class="check"><input data-x="keepext" type="checkbox" checked /> Keep the original extension</label>' +
      '<p class="muted small">Use {n} for the sequence number, {date} for the date, {orig} for the original base name, {ext} for the extension. You decide what to apply.</p>' +
      '</div>' +
      '<div class="panel"><h2>Preview</h2>' +
      '<div class="row"><button class="primary" data-x="preview">Build preview</button>' +
      '<button class="ghost" data-x="apply">Apply (needs a chosen folder)</button>' +
      '<button class="ghost" data-x="undo">Undo last rename</button>' +
      '<button class="ghost" data-x="exportrule">Export rule (Pro)</button>' +
      '<button class="ghost" data-x="exportcheck">Export checklist (Pro)</button></div>' +
      '<div class="list" data-x="preview"></div>' +
      '<p class="muted small">Always review the preview before committing. Keep a backup of important files.</p>' +
      '<p class="muted small">' + SCOPE + '</p>' +
      '</div>' +
      '<div class="panel"><h2>AI naming suggestions (bring your own key)</h2>' +
      '<div class="row"><button class="ghost" data-x="suggest">Suggest names</button>' +
      '<button class="ghost" data-x="suggestmock">Offline preview</button></div>' +
      '<div data-x="out-ai" class="small"></div>' +
      '<p class="muted small">Uses your own Gemini key, sent directly from your browser to the provider. We are not in the middle and we do not store the request. ' + (isPro() ? 'Pro: unlimited AI runs.' : 'Free: up to ~' + aiLimit.max + ' AI runs per month, ' + monthLeft + ' left.') + '</p>' +
      '<p class="muted small">' + CAPTION + '</p>' +
      '</div>' +
      '<div class="panel"><h2>Recent actions</h2><div class="list" data-x="logs"></div>' +
      '<p class="muted small">Action log stays on this device.</p>' +
      '</div>';

    function q(s) { return el.querySelector(s); }
    let dirHandle = null;

    function renderFiles() {
      const box = q('[data-x="files"]');
      if (!entries.length) { box.innerHTML = '<p class="muted">No files listed yet. Choose a folder, select files, or paste names.</p>'; return; }
      box.innerHTML = entries.map((e) => '<div class="item"><b>' + esc(e.name) + '</b> <span class="muted small">' + (e.isDir ? 'folder' : 'file') + '</span></div>').join('');
    }
    function renderPreview(preview) {
      const box = q('[data-x="preview"]');
      if (!preview || !preview.length) { box.innerHTML = '<p class="muted">Build a preview to see every change before you apply.</p>'; return; }
      box.innerHTML = preview.map((p) =>
        '<div class="item"><b>' + esc(p.from) + '</b>' + (p.changed ? ' &rarr; <b>' + esc(p.to) + '</b>' : ' <span class="muted small">(unchanged)</span>') + '</div>').join('');
    }
    function renderLogs() {
      const box = q('[data-x="logs"]');
      if (!logs.length) { box.innerHTML = '<p class="muted">No actions recorded yet.</p>'; return; }
      box.innerHTML = logs.map((l) => '<div class="item"><b>' + esc(l.action) + '</b> <span class="muted small">' + esc(String(l.detail || '').slice(0, 70)) + '</span></div>').join('');
    }
    function currentRule() {
      return { prefix: q('[data-x="prefix"]').value, template: q('[data-x="template"]').value || '{n}', date: q('[data-x="date"]').value, pad: parseInt(q('[data-x="pad"]').value, 10) || 3, keepExt: q('[data-x="keepext"]').checked };
    }
    function currentPreview() { return dedupePreview(buildPreview(entries, currentRule())); }

    q('[data-x="pickdir"]').addEventListener('click', async () => {
      if (!hasFs) { q('[data-x="out-ai"]').innerHTML = '<p class="muted small">This browser cannot open a folder picker. Select files or paste names instead, and export a checklist.</p>'; return; }
      try {
        dirHandle = await window.showDirectoryPicker();
        entries = [];
        for await (const [name, h] of dirHandle.entries()) {
          entries.push({ name, isDir: h.kind === 'directory' });
          if (entries.length >= maxItems) break;
        }
        renderFiles();
      } catch (e) { /* user cancelled */ }
    });
    q('[data-x="pickfiles"]').addEventListener('click', () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => { entries = Array.from(i.files || []).slice(0, maxItems).map((f) => ({ name: f.name, isDir: false })); renderFiles(); }; i.click(); });
    q('[data-x="loadmanual"]').addEventListener('click', () => {
      const names = (q('[data-x="manual"]').value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, maxItems);
      if (!names.length) { q('[data-x="out-ai"]').innerHTML = '<p class="muted small">Paste at least one file name.</p>'; return; }
      entries = names.map((name) => ({ name, isDir: false }));
      renderFiles();
    });
    q('[data-x="clear"]').addEventListener('click', () => { entries = []; q('[data-x="manual"]').value = ''; renderFiles(); });
    q('[data-x="preview"]').addEventListener('click', () => renderPreview(currentPreview()));
    q('[data-x="apply"]').addEventListener('click', async () => {
      if (!dirHandle) { q('[data-x="out-ai"]').innerHTML = '<p class="muted small">Choose a folder first (Chromium browsers only). Otherwise export a checklist and rename the files yourself.</p>'; return; }
      const preview = currentPreview();
      const r = await api.apply(preview, dirHandle);
      renderLogs();
      q('[data-x="out-ai"]').innerHTML = r.ok ? '<p>' + r.applied + ' of ' + r.total + ' renamed' + (r.skipped ? ' (' + r.skipped + ' skipped - locked or already moved)' : '') + '. Use Undo to revert.</p>' : '<p class="muted small">' + esc(r.error) + '</p>';
    });
    q('[data-x="undo"]').addEventListener('click', async () => {
      const r = await api.undo();
      renderLogs();
      q('[data-x="out-ai"]').innerHTML = r.ok ? '<p>Restored ' + esc(r.restored) + '.</p>' : '<p class="muted small">' + esc(r.error) + '</p>';
    });
    q('[data-x="exportrule"]').addEventListener('click', () => {
      const r = api.exportJson(currentRule());
      q('[data-x="out-ai"]').innerHTML = r.ok ? '<p>Exported ' + esc(r.file) + '.</p>' : '<p class="muted small">' + esc(r.error) + '</p>';
    });
    q('[data-x="exportcheck"]').addEventListener('click', () => {
      const r = api.exportChecklist(currentPreview());
      q('[data-x="out-ai"]').innerHTML = r.ok ? '<p>Exported ' + esc(r.file) + ' - review it before renaming.</p>' : '<p class="muted small">' + esc(r.error) + '</p>';
    });
    function showAi(r) {
      const box = q('[data-x="out-ai"]');
      if (!r.ok) { box.innerHTML = '<p class="muted small">' + esc(r.error || 'AI request failed.') + '</p>'; return; }
      const d = r.data || {};
      const s = d.suggestions || [];
      box.innerHTML = '<p><b>' + esc(d.summary || 'Done.') + '</b></p>' +
        (s.length ? '<ul>' + s.map((x) => '<li>' + esc(String(x.old || x.from || '')) + ' &rarr; <b>' + esc(String(x.new || x.to || '')) + '</b>' + (x.reason ? ' <span class="muted small">(' + esc(x.reason) + ')</span>' : '') + '</li>').join('') + '</ul>' : '') +
        '<p class="muted small">' + CAPTION + '</p>';
    }
    function runAsync(fn, renderFn) {
      q('[data-x="out-ai"]').innerHTML = '<p class="muted small">Working... keep this tab open.</p>';
      Promise.resolve().then(fn).then(renderFn).catch((e) => q('[data-x="out-ai"]').innerHTML = '<p class="muted small">' + esc((e && e.message) || 'Request failed.') + '</p>');
    }
    q('[data-x="suggest"]').addEventListener('click', () => runAsync(() => api.suggest(entries.map((e) => e.name), { mock: false }), showAi));
    q('[data-x="suggestmock"]').addEventListener('click', () => runAsync(() => api.suggest(entries.map((e) => e.name), { mock: true }), showAi));

    renderFiles();
    renderLogs();
  }

  return {
    listLogs, addLog, splitName, applyRule, buildPreview, dedupePreview, apply, undo, exportJson, exportChecklist, suggest, render
  };
}
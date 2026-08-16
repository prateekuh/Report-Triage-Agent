/* ============================================================
   STATE & CONSTANTS
   ============================================================ */
const MAX = 25 * 1024 * 1024, JSONMAX = 20;
let files = [], runs = [], triage = null, busy = false, analysed = false;
let rawHidden = new Set();
let docsMatchedTexts = new Set();
let clusterHidden = { cat: new Set(), conf: new Set() };
let parseProblems = [];
let knownIssues = {};

const ICO = {
  fail: 'M12 8v5m0 3h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  skip: 'M6 4v16M18 4l-9 8 9 8z',
  root: 'M12 2v6m0 8v6M2 12h6m8 0h6M6.3 6.3l4.2 4.2m3 3 4.2 4.2m0-11.4-4.2 4.2m-3 3-4.2 4.2',
  bug:  'M8 6h8l1 4H7zM6 10h12v6a6 6 0 0 1-12 0zM3 13h3M18 13h3M4.5 18l2.5-1M19.5 18 17 17',
  heal: 'M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 22l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z',
  time: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  block:'M4.9 4.9 19.1 19.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z',
  stop: 'M9 9h6v6H9zM12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  copy: 'M9 9h10v12H9zM5 15V3h10',
  doc: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z'
};

const CAT_ICON = {
  APP_BUG: ICO.bug,
  TEST_ISSUE: 'M14 3v5h5M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM9 13l2 2 4-4',
  ENVIRONMENT: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z',
  TEST_DATA: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'
};

/* ============================================================
   STARTUP
   ============================================================ */
window.addEventListener('DOMContentLoaded', () => {
  const fi = document.getElementById('f'), dz = document.getElementById('dz');
  fi.onchange = () => { addFiles([...fi.files]); fi.value = ''; };
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('hov'); };
  dz.ondragleave = () => dz.classList.remove('hov');
  dz.ondrop = e => {
    e.preventDefault(); dz.classList.remove('hov');
    if (files.length > 0) { toast('Remove the current files first, then drop new ones.'); return; }
    addFiles([...e.dataTransfer.files]);
  };
  checkSaved();
});

function chooseFiles() {
  if (files.length > 0) {
    toast('Remove the current files first, then choose new ones.');
    return;
  }
  document.getElementById('f').click();
}

function checkSaved() {
  fetch('/api/saved/list').then(r => r.json()).then(d => {
    document.getElementById('saved').classList.toggle('hide', !d.available);
  }).catch(() => {});
}

/* ============================================================
   FILE SELECTION & VALIDATION
   ============================================================ */
function ext(n) { const i = n.lastIndexOf('.'); return i < 0 ? '' : n.slice(i + 1).toLowerCase(); }

function kind(n) {
  const e = ext(n);
  return e === 'json' ? 'json' : (e === 'pdf' ? 'pdf' : ((e === 'html' || e === 'htm') ? 'html' : ''));
}

function addFiles(list) {
  for (const f of list) {
    const k = kind(f.name);
    if (!k) { toast('"' + f.name + '" is not supported. Use JSON, PDF or HTML.'); continue; }
    if (f.size > MAX) { toast('"' + f.name + '" is larger than 25 MB.'); continue; }
    if (files.some(x => x.name === f.name && x.size === f.size)) { toast('"' + f.name + '" is already added.'); continue; }
    const has = files.map(x => kind(x.name));
    if (k !== 'json' && files.length > 0) { toast('A ' + k.toUpperCase() + ' report must be analysed on its own.'); continue; }
    if (k === 'json' && has.some(x => x !== 'json')) { toast('Remove the ' + has.find(x => x !== 'json').toUpperCase() + ' file first.'); continue; }
    if (k === 'json' && files.length >= JSONMAX) { toast('Up to ' + JSONMAX + ' JSON reports at a time.'); continue; }
    files.push(f);
  }
  analysed = false;
  drawChips();
}

function drop(i) { files.splice(i, 1); analysed = false; drawChips(); }

function drawChips() {
  document.getElementById('chips').innerHTML = files.map((f, i) => {
    const k = kind(f.name);
    return '<span class="chip"><span class="ic ' + k + '">' + k.toUpperCase() + '</span>'
         + '<b>' + esc(f.name) + '</b><em>' + Math.max(1, Math.round(f.size / 1024)) + ' KB</em>'
         + '<u onclick="drop(' + i + ')" title="Remove">&times;</u></span>';
  }).join('');

  const ready = files.length > 0;
  document.getElementById('runbar').classList.toggle('hide', !ready);
  document.getElementById('go').disabled = !ready || busy || analysed;
  document.getElementById('savedbar').classList.toggle('hide', ready);
}

function fd() { const d = new FormData(); files.forEach(f => d.append('files', f)); return d; }

/* ============================================================
   UI HELPERS
   ============================================================ */
function toast(msg, ok) {
  const d = document.createElement('div');
  d.className = 't' + (ok ? ' ok' : '');
  d.textContent = msg;
  document.getElementById('toast').appendChild(d);
  setTimeout(() => d.remove(), 4500);
}

const REASONING_MESSAGES = [
  'Reasoning about root causes',
  'Detecting failure patterns\u2026',
  'Cross-referencing error signatures\u2026',
  'Weighing confidence levels\u2026',
  'Drafting recommendations\u2026'
];
let reasoningTimer = null;

function startReasoningMessages() {
  stopReasoningTimerOnly();
  const el = document.getElementById('s3text');
  if (!el) return;
  let i = 0;
  el.textContent = REASONING_MESSAGES[0];
  reasoningTimer = setInterval(() => {
    i = (i + 1) % REASONING_MESSAGES.length;
    el.classList.add('fading');
    setTimeout(() => {
      el.textContent = REASONING_MESSAGES[i];
      el.classList.remove('fading');
    }, 200);
  }, 1800);
}

function stopReasoningTimerOnly() {
  if (reasoningTimer) { clearInterval(reasoningTimer); reasoningTimer = null; }
}

function stopReasoningMessages() {
  stopReasoningTimerOnly();
  const el = document.getElementById('s3text');
  if (el) { el.textContent = REASONING_MESSAGES[0]; el.classList.remove('fading'); }
}

function updateRail() {
  const done = document.querySelectorAll('#prog .stp.done').length;
  const el = document.getElementById('railfill');
  if (el) el.style.height = (done / 3 * 100) + '%';
}

function step(id, s) {
  document.getElementById(id).className = 'stp ' + s;
  if (id === 's3') { if (s === 'busy') startReasoningMessages(); else stopReasoningMessages(); }
  updateRail();
}
function fill(p) { document.getElementById('fill').style.width = p + '%'; }
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

function lockChat(off) {
  document.getElementById('chatbox').classList.toggle('off', off);
  document.getElementById('qbox').disabled = off;
  document.getElementById('lock').textContent = off ? 'after analysis' : '';
}

function reset() {
  files = []; runs = []; triage = null; busy = false; analysed = false;
  rawHidden.clear();
  docsMatchedTexts = new Set();
  parseProblems = [];
  document.getElementById('roiBanner').innerHTML = '';
  document.querySelectorAll('.lgbtn').forEach(b => b.classList.remove('off'));
  drawChips();
  ['res', 'raw', 'errors', 'about'].forEach(id => document.getElementById(id).classList.add('hide'));
  document.getElementById('prog').classList.remove('on');
  document.getElementById('pill').classList.add('hide');
  ['chat', 'notes', 'clusters'].forEach(id => document.getElementById(id).innerHTML = '');
  ['s1', 's2', 's3'].forEach(id => step(id, ''));
  fill(0);
  lockChat(true);
  document.getElementById('hfile').textContent = 'Upload execution reports';
  document.getElementById('hsub').textContent = 'JSON, PDF or HTML from any test run';
  document.getElementById('nRaw').disabled = true;
  document.getElementById('nErrors').disabled = true;
  document.getElementById('errCount').classList.add('hide');
  document.getElementById('nNew').disabled = true;
  view('t');
  checkSaved();
}

function view(w) {
  const up = document.getElementById('uploadview');
  const res = document.getElementById('res');
  const raw = document.getElementById('raw');
  const errs = document.getElementById('errors');
  const ab = document.getElementById('about');

  up.classList.add('hide'); res.classList.add('hide');
  raw.classList.add('hide'); errs.classList.add('hide'); ab.classList.add('hide');

  ['nAnalysis', 'nRaw', 'nErrors', 'nAbout'].forEach(id => document.getElementById(id).classList.remove('act'));

  if (w === 'r') {
    raw.classList.remove('hide');
    document.getElementById('nRaw').classList.add('act');
  } else if (w === 'e') {
    errs.classList.remove('hide');
    document.getElementById('nErrors').classList.add('act');
    renderErrors();
  } else if (w === 'a') {
    ab.classList.remove('hide');
    document.getElementById('nAbout').classList.add('act');
  } else {
    up.classList.remove('hide');
    if (runs.length) res.classList.remove('hide');
    document.getElementById('nAnalysis').classList.add('act');
  }
}

function toggleTheme() {
  document.body.classList.toggle('dark');
  const dark = document.body.classList.contains('dark');
  document.getElementById('themeIcon').innerHTML = dark
    ? '<path d="M21 13a8.5 8.5 0 0 1-10-10 8.5 8.5 0 1 0 10 10z"/>'
    : '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19"/>';
}

/* ============================================================
   MAIN FLOW
   ============================================================ */
async function run() {
  busy = true; triage = null;
  ['chat', 'clusters', 'notes'].forEach(id => document.getElementById(id).innerHTML = '');
  document.getElementById('pill').classList.add('hide');
  lockChat(true);
  document.getElementById('go').disabled = true;
  document.getElementById('prog').classList.add('on');
  step('s1', 'busy'); fill(12);

  let p;
  try {
    p = await (await fetch('/api/parse', { method: 'POST', body: fd() })).json();
  } catch (e) { toast('Upload failed: ' + e.message); busy = false; drawChips(); return; }

  (p.problems || []).forEach(x => toast(x));
  parseProblems = p.problems || [];
  runs = p.runs || [];
  if (!runs.length) {
    toast('None of the selected files are readable execution reports.');
    step('s1', ''); fill(0); busy = false; drawChips();
    document.getElementById('prog').classList.remove('on');
    return;
  }

  step('s1', 'done'); step('s2', 'busy'); fill(38);
  drawRaw(); quickStats();
  document.getElementById('res').classList.remove('hide');
  step('s2', 'done'); step('s3', 'busy'); fill(62);

  let t;
  try {
    t = await (await fetch('/api/triage', { method: 'POST', body: fd() })).json();
  } catch (e) {
    toast('Analysis failed: ' + e.message);
    step('s3', ''); busy = false; analysed = false; drawChips(); return;
  }

  fill(100); step('s3', 'done');
  busy = false;
  if (t.error) { toast(String(t.error).slice(0, 200)); analysed = false; drawChips(); return; }
  analysed = true; drawChips();
  triage = t;
  document.getElementById('pill').classList.remove('hide');
  setTimeout(() => { paint(t); lockChat(false); }, 300);
  setTimeout(() => { document.getElementById('prog').classList.remove('on'); checkSaved(); }, 950);
}

async function loadSaved() {
  busy = true; triage = null;
  ['chat', 'clusters', 'notes'].forEach(id => document.getElementById(id).innerHTML = '');
  document.getElementById('pill').classList.add('hide');
  lockChat(true);
  document.getElementById('prog').classList.add('on');
  step('s1', 'busy'); fill(12);

  try {
    const p = await (await fetch('/api/saved/parse')).json();
    if (p.error) {
      toast(p.error);
      document.getElementById('prog').classList.remove('on');
      busy = false; return;
    }
    runs = p.runs || [];

    await wait(500);
    step('s1', 'done'); step('s2', 'busy'); fill(38);
    drawRaw(); quickStats();
    document.getElementById('res').classList.remove('hide');

    await wait(600);
    step('s2', 'done'); step('s3', 'busy'); fill(62);

    const t = await (await fetch('/api/saved/triage')).json();
    await wait(1400);
    fill(100); step('s3', 'done');
    if (t.error) { toast(t.error); busy = false; return; }
    triage = t;
    document.getElementById('pill').classList.remove('hide');
    setTimeout(() => { paint(t); lockChat(false); }, 300);
    setTimeout(() => document.getElementById('prog').classList.remove('on'), 950);
  } catch (e) {
    toast('Could not load saved analysis: ' + e.message);
    document.getElementById('prog').classList.remove('on');
  }
  busy = false;
}

/* ============================================================
   STATS & RUN DETAILS
   ============================================================ */
function steps() {
  const o = [];
  runs.forEach(r => r.steps.forEach(s => o.push({ r, s, key: r.source + '::' + r.testCase + '#' + s.index })));
  return o;
}

function parseAnimVal(v) {
  const s = String(v).trim();
  const m = s.match(/^([\d,]+(?:\.\d+)?)(%?)$/);
  if (!m) return null;
  const num = parseFloat(m[1].replace(/,/g, ''));
  const decimals = (m[1].split('.')[1] || '').length;
  return { num, suffix: m[2], decimals };
}

function tile(v, l, sub, path, tone) {
  const av = parseAnimVal(v);
  const isPlaceholder = v === '\u2013';
  const dataAttr = av ? ' data-target="' + av.num + '" data-suffix="' + av.suffix + '" data-decimals="' + av.decimals + '"' : '';
  const valueHtml = isPlaceholder
    ? '<span class="skel"></span>'
    : '<b' + dataAttr + '>' + (av ? '0' + av.suffix : v) + '</b>';
  return '<div class="st"><div class="sthead">'
       + '<div class="sti ' + tone + '"><svg viewBox="0 0 24 24"><path d="' + path + '"/></svg></div>'
       + '<span class="l">' + l + '</span></div>'
       + valueHtml + '<span class="s">' + sub + '</span></div>';
}

function animateTiles(container, staggerMs) {
  const els = container.querySelectorAll('b[data-target]');
  els.forEach((el, idx) => {
    const target = parseFloat(el.dataset.target);
    const suffix = el.dataset.suffix || '';
    const decimals = parseInt(el.dataset.decimals || '0', 10);
    setTimeout(() => {
      const duration = 550, start = performance.now();
      function frame(now) {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const val = target * eased;
        el.textContent = (decimals ? val.toFixed(decimals) : Math.round(val).toLocaleString()) + suffix;
        if (t < 1) requestAnimationFrame(frame);
        else el.textContent = (decimals ? target.toFixed(decimals) : Math.round(target).toLocaleString()) + suffix;
      }
      requestAnimationFrame(frame);
    }, (staggerMs || 0) * idx);
  });
}

function row(k, v) {
  return '<div class="r"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
}

function roiBannerHtml(f, cl) {
  const failed = f.failedSteps || 0;
  if (!failed) return '';
  const perFailureMin = 4, perFindingMin = 1.5;
  const savedMin = Math.max(0, Math.round(failed * perFailureMin - cl.length * perFindingMin));
  if (!savedMin) return '';
  const weeklyHours = Math.round(savedMin * 7 / 60 * 10) / 10;
  return '<div class="roiban">'
    + '<div class="roiico"><svg viewBox="0 0 24 24"><path d="M12 2v6m0 8v6M2 12h6m8 0h6M6.3 6.3l4.2 4.2m3 3 4.2 4.2m0-11.4-4.2 4.2m-3 3-4.2 4.2"/></svg></div>'
    + '<div class="roihero"><b data-target="' + savedMin + '" data-suffix="" data-decimals="0">0</b>'
    +   '<span>min saved</span></div>'
    + '<div class="roitext">'
    +   '<div class="roimain">' + failed + ' failures condensed into <b>' + cl.length
    +     ' finding' + (cl.length === 1 ? '' : 's') + '</b> this run</div>'
    +   '<div class="roisub">~' + weeklyHours + ' hrs/week if this analysis runs nightly \u00b7 '
    +     'estimate based on ~' + perFailureMin + ' min to manually triage a failure vs ~' + perFindingMin
    +     ' min to review an agent finding</div>'
    + '</div></div>';
}

function accuracyTile() {
  return '<div class="st" id="accTile">'
    + '<div class="sthead"><div class="sti c4"><svg viewBox="0 0 24 24"><path d="M9 12l2 2 4-4m5-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z"/></svg></div>'
    + '<span class="l">Agent accuracy</span></div>'
    + '<b id="accVal">\u2013</b><span class="s" id="accSub">No feedback yet</span></div>';
}

function updateAccuracyTile() {
  fetch('/api/feedback/stats').then(r => r.json()).then(d => {
    const val = document.getElementById('accVal'), sub = document.getElementById('accSub');
    if (!val || !sub) return;
    if (!d.total || d.accuracyPct < 0) { val.textContent = '\u2013'; sub.textContent = 'No feedback yet'; return; }
    val.textContent = d.accuracyPct + '%';
    sub.textContent = 'From ' + d.total + ' verdict' + (d.total === 1 ? '' : 's') + ' rated';
  }).catch(() => {});
}

function submitFeedback(i, vote) {
  const card = document.getElementById('clustercard' + i);
  const up = document.getElementById('fbup' + i), down = document.getElementById('fbdown' + i);
  if (!card || !up || !down) return;
  up.classList.toggle('act', vote === 'up');
  down.classList.toggle('act', vote === 'down');
  up.disabled = true; down.disabled = true;

  fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      signature: card.dataset.sig, vote,
      category: card.dataset.cat, confidence: card.dataset.conf
    })
  })
    .then(r => r.json())
    .then(d => { if (d.ok) updateAccuracyTile(); })
    .catch(() => toast('Could not save feedback.'));
}

function docsTile() {
  return '<div class="st" id="docsCovTile" onclick="view(\'e\')" style="cursor:pointer"'
       +   ' title="Click to see per-error documentation coverage">'
       + '<div class="sthead"><div class="sti c3"><svg viewBox="0 0 24 24"><path d="' + ICO.doc + '"/></svg></div>'
       + '<span class="l">Docs available</span></div>'
       + '<b id="docsCovVal">\u2013</b><span class="s" id="docsCovSub">Checking documentation\u2026</span></div>';
}

function updateDocsCoverage() {
  const all = steps().filter(x => (x.s.status === 'FAIL' || x.s.status === 'TERMINATE') && x.s.error);
  const val = document.getElementById('docsCovVal');
  const sub = document.getElementById('docsCovSub');
  if (!val || !sub) return;

  if (!all.length) {
    val.textContent = '\u2013';
    sub.textContent = 'No failures to check';
    docsMatchedTexts = new Set();
    return;
  }

  fetch('/api/docs/coverage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(all.map(x => x.s.error))
  })
    .then(r => r.json())
    .then(d => {
      val.textContent = d.matched;
      sub.textContent = 'of ' + d.total + ' failures have documentation';
      docsMatchedTexts = new Set((d.results || []).filter(r => r.matched).map(r => r.error));
      const errs = document.getElementById('errors');
      if (errs && !errs.classList.contains('hide')) renderErrors();
    })
    .catch(() => {
      val.textContent = '\u2013';
      sub.textContent = 'Could not check documentation coverage';
    });
}

function quickStats() {
  const all = steps();
  const f = all.filter(x => x.s.status === 'FAIL' || x.s.status === 'TERMINATE').length;
  const p = all.filter(x => x.s.status === 'PASS').length;
  const h = all.filter(x => x.s.status === 'PASS' && x.s.foundBy).length;
  const sk = all.filter(x => x.s.status === 'SKIPPED').length;
  const wastedSec = all.filter(x => x.s.status === 'FAIL' || x.s.status === 'TERMINATE')
    .reduce((sum, x) => sum + (x.s.elapsedSeconds || 0), 0);
  const minLost = Math.round(wastedSec / 60);

  document.getElementById('stats').innerHTML =
      tile(f, 'Failed steps', 'Steps that did not pass', ICO.fail, 'c1')
    + tile(sk, 'Skipped steps', 'Blocked by a failure', ICO.skip, 'c2')
    + tile('\u2013', 'Root causes', 'Identified by the agent', ICO.root, 'c3')
    + tile('\u2013', 'Real bugs', 'Product defects found', ICO.bug, 'c1')
    + tile((p ? Math.round(h * 100 / p) : 0) + '%', 'Via self-heal', 'Passed on an alternative locator', ICO.heal, 'c4')
    + tile(minLost, 'Minutes lost', 'Execution time on failures', ICO.time, 'c5')
    + docsTile()
    + accuracyTile();
  animateTiles(document.getElementById('stats'), 45);
  updateDocsCoverage();
  updateAccuracyTile();

  const r0 = runs[0] || {};
  document.getElementById('kv').innerHTML =
      row('Test cases', runs.length)
    + (r0.project ? row('Project', r0.project) : '')
    + (r0.browser ? row('Browser', r0.browser) : '')
    + (r0.executedThrough ? row('Executed by', r0.executedThrough) : '')
    + (r0.startTime ? row('Started', r0.startTime) : '')
    + (r0.environment ? row('Environment', r0.environment) : '');

  document.getElementById('hfile').textContent =
    runs.length === 1 ? (runs[0].testCase || runs[0].source) : runs.length + ' test cases';
  document.getElementById('hsub').textContent =
    runs.map(r => r.testCase || r.source).join(', ').slice(0, 90);
  document.getElementById('rawmeta').textContent =
    runs.length + ' test case' + (runs.length === 1 ? '' : 's') + ' \u00b7 ' + all.length + ' steps';
  document.getElementById('nRaw').disabled = false;
  document.getElementById('nErrors').disabled = false;
  const errBadge = document.getElementById('errCount');
  const errN = all.filter(x => (x.s.status === 'FAIL' || x.s.status === 'TERMINATE') && x.s.error).length;
  errBadge.textContent = errN;
  errBadge.classList.toggle('hide', errN === 0);
  document.getElementById('nNew').disabled = false;
}

/* ============================================================
   RESULTS RENDERING
   ============================================================ */
function note(cls, icon, title, body) {
  return '<div class="note ' + cls + '">'
       + '<div class="nic"><svg viewBox="0 0 24 24"><path d="' + icon + '"/></svg></div>'
       + '<div><b>' + title + '</b><div class="body">' + esc(body) + '</div></div></div>';
}

function distinguishLabels(rawList) {
  const list = rawList.map(s => s || '');
  if (!list.length) return [];

  function tokens(s) { return s.match(/[A-Za-z]+[-_]\d{2,}/g) || []; }
  const tokenLists = list.map(tokens);
  const maxTokens = Math.max(0, ...tokenLists.map(t => t.length));
  let best = null, bestUnique = 0;
  for (let pos = 0; pos < maxTokens; pos++) {
    const candidate = tokenLists.map(t => t[pos] || null);
    if (candidate.some(v => v === null)) continue;
    const uniq = new Set(candidate).size;
    if (uniq > bestUnique) { best = candidate; bestUnique = uniq; }
  }
  if (best && bestUnique === list.length) return best;

  let prefix = list[0];
  for (let i = 1; i < list.length; i++) {
    while (prefix && !list[i].startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  let cut = prefix.length;
  while (cut > 0 && !/[\s\-_]/.test(prefix[cut - 1])) cut--;

  const labelFor = {}, countFor = {};
  return list.map(raw => {
    if (labelFor[raw] !== undefined) return labelFor[raw];
    let rem = raw.slice(cut).trim();
    if (!rem) rem = raw;
    let label = rem.length > 13 ? rem.slice(0, 12) + '\u2026' : rem;
    if (countFor[label] !== undefined) { countFor[label]++; label = label + ' #' + countFor[label]; }
    else countFor[label] = 1;
    labelFor[raw] = label;
    return label;
  });
}

function pickDifferentiatingField(items) {
  const fields = ['testCase', 'group', 'step'];
  for (const f of fields) {
    const vals = items.map(it => it[f] || '');
    if (new Set(vals).size > 1) return vals;
  }
  return items.map((_, i) => '#' + (i + 1));
}

function errSignature(error) {
  if (!error) return '';
  let s = error.toLowerCase();
  s = s.replace(/'[^']*'/g, "'X'");
  s = s.replace(/\d+/g, 'N');
  s = s.replace(/\s+/g, ' ');
  return s.trim();
}

function loadKnownIssues() {
  return fetch('/api/known-issues').then(r => r.json()).then(list => {
    knownIssues = {};
    (list || []).forEach(k => { knownIssues[k.signature] = k; });
  }).catch(() => { knownIssues = {}; });
}

function markKnownIssue(i, sig, title) {
  const note = prompt('Reference for this known issue (e.g. a JIRA ticket ID):', '');
  if (note === null) return;
  fetch('/api/known-issues', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signature: sig, note: note, title: title })
  })
    .then(r => r.json())
    .then(d => { if (d.ok) { knownIssues[sig] = { signature: sig, note, title }; refreshKnownBadge(i, sig); } })
    .catch(() => toast('Could not save known issue.'));
}

function unmarkKnownIssue(i, sig) {
  fetch('/api/known-issues?signature=' + encodeURIComponent(sig), { method: 'DELETE' })
    .then(r => r.json())
    .then(d => { if (d.ok) { delete knownIssues[sig]; refreshKnownBadge(i, sig); } })
    .catch(() => toast('Could not remove known issue.'));
}

function refreshKnownBadge(i, sig) {
  const el = document.getElementById('knownwrap' + i);
  if (!el) return;
  const k = knownIssues[sig];
  el.innerHTML = k
    ? '<span class="knownbadge">\u2691 Known issue' + (k.note ? ': ' + esc(k.note) : '') + '</span>'
      + '<button class="btn s" data-sig="' + esc(sig) + '" onclick="unmarkKnownIssue(' + i + ',this.dataset.sig)">Unmark</button>'
    : '<button class="btn s" data-sig="' + esc(sig) + '" data-title="' + esc(el.dataset.title || '') + '" '
      + 'onclick="markKnownIssue(' + i + ',this.dataset.sig,this.dataset.title)">Mark as known issue</button>';
}

function toggleMoreLinked(i) {
  const wrap = document.getElementById('morewrap' + i);
  const btn = document.getElementById('morebtn' + i);
  if (!wrap || !btn) return;
  const opening = wrap.classList.contains('hide');
  wrap.classList.toggle('hide');
  if (opening) {
    const n = wrap.querySelectorAll('.rcbadge').length;
    btn.dataset.count = n;
    btn.textContent = 'Show fewer';
  } else {
    btn.textContent = '+' + (btn.dataset.count || '') + ' more';
  }
}

function toggleSimplify(i) {
  const card = document.getElementById('clustercard' + i);
  const btn = document.getElementById('simplebtn' + i);
  const tech = document.getElementById('techtxt' + i);
  const simple = document.getElementById('simpletxt' + i);
  if (!card || !btn || !tech || !simple) return;

  if (!simple.classList.contains('hide')) {
    simple.classList.add('hide');
    tech.classList.remove('hide');
    btn.classList.remove('act');
    return;
  }

  tech.classList.add('hide');
  simple.classList.remove('hide');
  btn.classList.add('act');

  if (simple.dataset.loaded === '1') return;

  simple.textContent = 'Simplifying\u2026';
  fetch('/api/simplify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reasoning: card.dataset.reasoning,
      recommendedAction: card.dataset.action,
      category: card.dataset.cat
    })
  })
    .then(r => r.json())
    .then(d => {
      simple.textContent = d.ok ? d.simplified : ('Could not simplify: ' + (d.error || 'unknown error'));
      simple.dataset.loaded = '1';
    })
    .catch(e => { simple.textContent = 'Could not reach the server: ' + e.message; });
}

function paint(t) {
  const cl = t.clusters || [], f = t.facts || {};
  loadKnownIssues();
  const bugs = cl.filter(c => c.category === 'APP_BUG').length;

  document.getElementById('stats').innerHTML =
      tile(f.failedSteps || 0, 'Failed steps', 'Steps that did not pass', ICO.fail, 'c1')
    + tile(f.skippedSteps || 0, 'Skipped steps', 'Blocked by a failure', ICO.skip, 'c2')
    + tile(cl.length, 'Root causes', 'Identified by the agent', ICO.root, 'c3')
    + tile(bugs, 'Real bugs', 'Product defects found', ICO.bug, 'c1')
    + tile((f.selfHealPercentOfPasses || 0) + '%', 'Via self-heal', 'Passed on an alternative locator', ICO.heal, 'c4')
    + tile(f.minutesLostOnFailures || 0, 'Minutes lost', 'Execution time on failures', ICO.time, 'c5')
    + docsTile()
    + accuracyTile();
  animateTiles(document.getElementById('stats'), 45);
  updateDocsCoverage();
  updateAccuracyTile();
  document.getElementById('roiBanner').innerHTML = roiBannerHtml(f, cl);
  animateTiles(document.getElementById('roiBanner'), 0);

  let n = '';
  if (t.headline) n += note('', ICO.bulb, 'Headline', t.headline);
  if (t.summary) n += note('', ICO.root, 'Summary', t.summary);
  if (t.runBlockerNote) n += note('i', ICO.stop, 'Run blocker', t.runBlockerNote);
  if (t.blockedNote) n += note('i', ICO.block, 'Blocked work', t.blockedNote);
  if (t.selfHealNote) n += note('w', ICO.heal, 'Self-heal', t.selfHealNote);
  if (t.earlyAbortAdvice) n += note('i', ICO.time, 'Early abort', t.earlyAbortAdvice);
  if (parseProblems.length) n += note('w', ICO.fail, 'Parser confidence',
    parseProblems.join(' ') + ' Data from these steps may be incomplete in the analysis above.');
  if (t.runDiff && t.runDiff.hasPrevious) {
    const rd = t.runDiff;
    n += note('i', ICO.root, 'Since your last run',
      rd.newCount + ' new failure' + (rd.newCount === 1 ? '' : 's') + ', '
      + rd.resolvedCount + ' resolved, ' + rd.unchangedCount + ' unchanged.');
  }
  document.getElementById('notes').innerHTML = n;

  const box = document.getElementById('clusters');
  box.innerHTML = '';

  if (!cl.length) {
    box.innerHTML =
        '<div class="clean"><div class="ic"></div>'
      + '<h3>' + esc(t.clean ? 'Nothing to triage' : 'No root causes identified') + '</h3>'
      + '<p>' + esc(t.summary || '') + '</p></div>'
      + '<div style="text-align:center;margin-top:14px">'
      + '<button class="btn s" onclick="copySummary(this)">Copy summary</button></div>';
    return;
  }

  clusterHidden = { cat: new Set(), conf: new Set() };

  box.innerHTML = '<div class="hdr"><h2>'
                + '<svg class="hdri" viewBox="0 0 24 24"><path d="' + ICO.root + '"/></svg>'
                + 'Root causes <em>' + cl.length + ' identified</em></h2>'
                + '<div style="display:flex;gap:8px">'
                + '<button class="btn s" onclick="copySummary(this)">'
                + '<svg viewBox="0 0 24 24" style="width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.9"><path d="' + ICO.copy + '"/></svg>'
                + 'Copy summary</button>'
                + '<button class="btn s" data-tip="Download a formatted PDF with the run stats, all findings and recommended actions" onclick="exportSummaryPdf()">'
                + '<svg viewBox="0 0 24 24" style="width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round"><path d="M12 20V4m-5 5 5-5 5 5"/></svg>'
                + 'Export summary</button></div></div>'
                + '<div class="clfilter">'
                +   '<div class="clfgroup"><span class="clflabel">Category</span>'
                +     ['APP_BUG', 'TEST_ISSUE', 'ENVIRONMENT', 'TEST_DATA'].map(v =>
                        '<button class="lgbtn" data-status="' + v + '" onclick="toggleClusterFilter(\'cat\',\'' + v + '\')">'
                        + v.replace('_', ' ') + '</button>').join('')
                +   '</div>'
                +   '<div class="clfgroup"><span class="clflabel">Confidence</span>'
                +     ['HIGH', 'MEDIUM', 'LOW'].map(v =>
                        '<button class="lgbtn" data-status="' + v + '" onclick="toggleClusterFilter(\'conf\',\'' + v + '\')">'
                        + v.charAt(0) + v.slice(1).toLowerCase() + '</button>').join('')
                +   '</div>'
                +   '<div class="clfgroup"><span class="clflabel">Test case</span>'
                +     '<select id="clTestCaseFilter" onchange="applyClusterFilter()"><option value="">All test cases</option></select>'
                +   '</div>'
                + '</div>';

  const by = {};
  (t.candidates || []).forEach(c => by[c.candidateId] = c);
  const allTestCases = new Set();

  cl.forEach((c, i) => {
    const memberSteps = [];
    (c.candidateIds || []).forEach(id => {
      const cd = by[id];
      if (cd) (cd.steps || []).forEach(s => memberSteps.push(s));
    });
    const keys = memberSteps.map(s => s.stepKey);
    const rootStep = resolveRoot(memberSteps, c.rootCauseStep);
    const linked = memberSteps.filter(s => !rootStep || s.stepKey !== rootStep.stepKey);
    const cat = c.category || '';
    const tcs = [...new Set(memberSteps.map(s => s.testCase).filter(Boolean))];
    tcs.forEach(tc => allTestCases.add(tc));
    const el = document.createElement('div');
    el.className = 'card ' + cat;
    el.dataset.cat = cat;
    el.dataset.conf = c.confidence || '';
    el.dataset.tcs = tcs.join('\u0001');
    el.innerHTML =
        '<div class="ctop">'
      +   '<div class="cico ' + cat + '"><svg viewBox="0 0 24 24"><path d="'
      +     (CAT_ICON[cat] || ICO.root) + '"/></svg></div>'
      +   '<div><h3>' + esc(c.title || 'Root cause') + '</h3>'
      +     '<div class="bdg"><span class="b ' + cat + '">' + cat.replace('_', ' ') + '</span>'
      +     '<span class="b m">' + esc(c.confidence || '') + ' confidence</span>'
      +     '<span class="b m">' + keys.length + ' step' + (keys.length === 1 ? '' : 's') + '</span>'
      +     '</div></div></div>'
      + (c.rootCauseStep
          ? '<div class="lb">Root cause step</div><div class="mono">'
            + '<span class="rcbadge root" style="margin-right:8px">ROOT</span>'
            + esc(c.rootCauseStep) + '</div>'
            + '<button class="btn s" style="margin-top:8px" data-err="'
            + esc((rootStep && rootStep.error) || c.rootCauseStep)
            + '" onclick="openDocsModal(this.dataset.err)">'
            + '<svg viewBox="0 0 24 24" style="width:13px;height:13px;margin-right:2px;fill:none;stroke:currentColor;stroke-width:1.9">'
            + '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/></svg>'
            + 'Explain via docs</button>'
          : '')
      + (linked.length
          ? (() => {
              const linkedLabels = distinguishLabels(pickDifferentiatingField(linked));
              const CAP = 12;
              const badgeHtml = (s, li) => '<span class="rcbadge linked" title="' + esc(s.testCase || '') + '">'
                + esc(linkedLabels[li]) + '</span>';
              const shownBadges = linked.slice(0, CAP).map(badgeHtml).join('');
              const restCount = linked.length - CAP;
              const restBadges = restCount > 0
                ? linked.slice(CAP).map((s, ri) => badgeHtml(s, ri + CAP)).join('') : '';
              const moreBtn = restCount > 0
                ? '<button class="rcbadge more" id="morebtn' + i + '" onclick="toggleMoreLinked(' + i + ')">+'
                  + restCount + ' more</button><span class="hide" id="morewrap' + i + '">' + restBadges + '</span>'
                : '';
              return '<div class="lb">Linked steps <span class="lbsub">(' + linked.length
                + ' \u2014 cascading, not separate issues)</span></div><div class="bdg">'
                + shownBadges + moreBtn
                + '</div>';
            })()
          : '')
      + '<div class="lb">Why the agent thinks so'
      +   '<button class="simplifybtn" onclick="toggleSimplify(' + i + ')" id="simplebtn' + i + '">'
      +     '<svg viewBox="0 0 24 24" style="width:11px;height:11px;margin-right:3px;fill:none;stroke:currentColor;stroke-width:2">'
      +     '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>'
      +     'Simplify</button></div>'
      + '<div id="techtxt' + i + '">'
      +   '<div class="tx">' + esc(c.reasoning || '') + '</div>'
      +   '<div class="lb">Recommended action</div><div class="tx">' + esc(c.recommendedAction || '') + '</div>'
      + '</div>'
      + '<div class="tx simpletxt hide" id="simpletxt' + i + '"></div>'
      + '<div class="lb">Tracking</div>'
      + '<div class="knownwrap" id="knownwrap' + i + '" data-title="' + esc(c.title || '') + '"></div>'
      + '<div class="fbwrap">'
      +   '<span class="fblabel">Was this right?</span>'
      +   '<button class="fbbtn" id="fbup' + i + '" onclick="submitFeedback(' + i + ',\'up\')" title="Correct">\u{1F44D}</button>'
      +   '<button class="fbbtn" id="fbdown' + i + '" onclick="submitFeedback(' + i + ',\'down\')" title="Wrong">\u{1F44E}</button>'
      + '</div>'
      + (c.jiraDraft && c.jiraDraft.title
          ? '<div class="jira"><h4><svg viewBox="0 0 24 24"><path d="' + ICO.bug + '"/></svg>'
            + esc(c.jiraDraft.title) + '</h4>'
            + '<div class="tx">' + esc(c.jiraDraft.description || '') + '</div>'
            + '<button class="btn s" style="margin-top:12px" onclick="cp(' + i + ',this)">Copy ticket</button></div>'
          : '');
    el.id = 'clustercard' + i;
    el.dataset.reasoning = c.reasoning || '';
    el.dataset.action = c.recommendedAction || '';
    el.dataset.sig = errSignature((rootStep && rootStep.error) || c.rootCauseStep || c.title || '');
    box.appendChild(el);
    setTimeout(() => {
      el.classList.add('in');
      markSteps(rootStep, memberSteps);
      refreshKnownBadge(i, el.dataset.sig);
    }, 260 + i * 400);
  });

  const tcSel = document.getElementById('clTestCaseFilter');
  if (tcSel) {
    [...allTestCases].sort().forEach(tc => {
      const o = document.createElement('option');
      o.value = tc; o.textContent = tc.length > 60 ? tc.slice(0, 57) + '...' : tc;
      tcSel.appendChild(o);
    });
  }
}

function toggleClusterFilter(dim, val) {
  const set = clusterHidden[dim];
  if (set.has(val)) set.delete(val); else set.add(val);
  const box = document.getElementById('clusters');
  const btn = box.querySelector('.clfgroup .lgbtn[data-status="' + val + '"][onclick*="' + dim + '"]');
  if (btn) btn.classList.toggle('off', set.has(val));
  applyClusterFilter();
}

function applyClusterFilter() {
  const box = document.getElementById('clusters');
  const tcSel = document.getElementById('clTestCaseFilter');
  const tcVal = tcSel ? tcSel.value : '';
  box.querySelectorAll('.card').forEach(el => {
    const catHidden = clusterHidden.cat.has(el.dataset.cat);
    const confHidden = clusterHidden.conf.has(el.dataset.conf);
    const tcs = (el.dataset.tcs || '').split('\u0001');
    const tcHidden = tcVal && !tcs.includes(tcVal);
    el.classList.toggle('fhide', catHidden || confHidden || tcHidden);
  });
}

/* ============================================================
   RAW REPORT TABLE
   ============================================================ */
function drawRaw() {
  let h = '<thead><tr><th>Group</th><th>Step</th><th>Keyword</th><th>Status</th>'
        + '<th>Details</th><th>Error</th></tr></thead>';
  let sgCounter = 0;
  runs.forEach((r, ri) => {
    const bad = r.steps.filter(s => s.status === 'FAIL' || s.status === 'TERMINATE').length;
    const skp = r.steps.filter(s => s.status === 'SKIPPED').length;
    h += '<tbody class="open" id="tb' + ri + '">'
       + '<tr class="grp" onclick="fold(' + ri + ')"><td colspan="6"><span class="car"></span>'
       + esc(r.testCase || r.source)
       + '<span class="gmeta">' + r.steps.length + ' steps'
       + (bad ? ' &middot; <em>' + bad + ' failed</em>' : '')
       + (skp ? ' &middot; ' + skp + ' skipped' : '')
       + '</span></td></tr>';

    let lastGroup = null, sgId = null;
    r.steps.forEach((s, si) => {
      if ((s.group || '') !== lastGroup) {
        lastGroup = s.group || '';
        if (lastGroup) {
          sgId = 'sg' + (sgCounter++);
          let cnt = 0, sgBad = 0;
          for (let k = si; k < r.steps.length && (r.steps[k].group || '') === lastGroup; k++) {
            cnt++;
            if (r.steps[k].status === 'FAIL' || r.steps[k].status === 'TERMINATE') sgBad++;
          }
          h += '<tr class="subgrp" data-sg="' + sgId + '" onclick="foldSub(this)"><td colspan="6">'
             + '<span class="scar"></span>' + esc(lastGroup)
             + '<span class="gmeta">' + cnt + ' step' + (cnt === 1 ? '' : 's')
             + (sgBad ? ' &middot; <em>' + sgBad + ' failed</em>' : '') + '</span></td></tr>';
        } else {
          sgId = null;
        }
      }
      const cls = (s.status === 'FAIL' || s.status === 'TERMINATE') ? 'f'
                : (s.status === 'SKIPPED' ? 'sk' : '');
      h += '<tr class="row ' + cls + '"' + (sgId ? ' data-sg="' + sgId + '"' : '')
         + ' data-k="' + esc(r.source + '::' + r.testCase + '#' + s.index) + '">'
         + cell(s.group) + cell(s.stepLabel) + cell(s.keyword)
         + '<td><span class="sx ' + s.status + '">' + s.status + '</span></td>'
         + descCell(s.description) + cell(s.error) + '</tr>';
    });
    h += '</tbody>';
  });
  document.getElementById('tbl').innerHTML = h;
  applyRawFilter();
}

function foldSub(el) {
  const sg = el.dataset.sg;
  const closed = el.classList.toggle('closed');
  document.querySelectorAll('tr.row[data-sg="' + sg + '"]').forEach(tr => {
    tr.classList.toggle('sghide', closed);
  });
}

/* ============================================================
   RAW REPORT FILTER (Pass / Fail / Skipped)
   ============================================================ */
function toggleRawFilter(key) {
  if (rawHidden.has(key)) rawHidden.delete(key); else rawHidden.add(key);
  const btn = document.querySelector('.lgbtn[data-status="' + key + '"]');
  if (btn) btn.classList.toggle('off', rawHidden.has(key));
  applyRawFilter();
}

function applyRawFilter() {
  document.querySelectorAll('#tbl tr.row').forEach(tr => {
    let key = 'PASS';
    if (tr.classList.contains('f')) key = 'FAIL';
    else if (tr.classList.contains('sk')) key = 'SKIPPED';
    tr.classList.toggle('fhide', rawHidden.has(key));
  });
}

function fold(i) { document.getElementById('tb' + i).classList.toggle('open'); }
function cell(v) { return '<td>' + esc(v || '') + '</td>'; }
function descCell(v) {
  return '<td>' + esc(v || '').replace(/\*\*\*REDACTED\*\*\*/g, '<b>***REDACTED***</b>') + '</td>';
}

/* ============================================================
   ERROR LOGS SECTION
   ============================================================ */
function renderErrors() {
  const box = document.getElementById('errSearch');
  const q = (box ? box.value : '').toLowerCase();
  const all = steps().filter(x => (x.s.status === 'FAIL' || x.s.status === 'TERMINATE') && x.s.error);
  const filtered = q ? all.filter(x =>
      x.s.error.toLowerCase().includes(q)
   || (x.s.description || '').toLowerCase().includes(q)
   || (x.s.group || '').toLowerCase().includes(q)) : all;

  document.getElementById('errMeta').textContent =
    filtered.length + ' of ' + all.length + ' error' + (all.length === 1 ? '' : 's');

  if (!all.length) {
    document.getElementById('errList').innerHTML =
        '<div class="clean"><div class="ic"></div><h3>No errors in this run</h3>'
      + '<p>Nothing failed with a recorded error message.</p></div>';
    return;
  }

  document.getElementById('errList').innerHTML = filtered.map(x => {
    const inDocs = docsMatchedTexts.has(x.s.error);
    return '<div class="errrow">'
    + '<div class="errtop"><b>' + esc(x.r.testCase || x.r.source) + '</b>'
    +   '<span class="b m">' + esc(x.s.group) + '</span>'
    +   '<span class="b m">' + esc(x.s.stepLabel) + '</span>'
    +   '<span class="doccov ' + (inDocs ? 'yes' : 'no') + '">' + (inDocs ? '\u2713 In docs' : 'Not in docs') + '</span>'
    +   '</div>'
    + '<div class="errmsg">' + esc(x.s.error) + '</div>'
    + (x.s.description ? '<div class="errdesc">' + esc(x.s.description) + '</div>' : '')
    + '<button class="btn s" data-err="' + esc(x.s.error) + '" onclick="openDocsModal(this.dataset.err)">'
    +   '<svg viewBox="0 0 24 24" style="width:13px;height:13px;margin-right:2px;fill:none;stroke:currentColor;stroke-width:1.9">'
    +   '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/></svg>'
    +   'Explain via docs</button></div>';
  }).join('');
}

/* ============================================================
   DOC-GROUNDED EXPLANATION MODAL
   ============================================================ */
function openDocsModal(errorText) {
  if (!errorText) return;
  const modal = document.getElementById('docmodal');
  const body = document.getElementById('docmodalbody');
  const badge = document.getElementById('docmodalbadge');
  document.getElementById('docmodalerr').textContent = errorText;
  document.getElementById('docmodallink').href = 'https://docs.avoautomation.com/avo-assure/error-logs';
  body.textContent = 'Looking this up in Avo\u2019s documentation\u2026';
  badge.className = 'docmodalbadge hide';
  badge.textContent = '';
  modal.classList.remove('hide');

  fetch('/api/docs/explain?error=' + encodeURIComponent(errorText))
    .then(r => r.json())
    .then(d => {
      body.textContent = d.answer || 'No explanation was returned.';
      if (d.docUrl) document.getElementById('docmodallink').href = d.docUrl;
      if (d.source === 'catalog' && d.category) {
        badge.className = 'docmodalbadge ' + d.category.toLowerCase();
        badge.textContent = d.category + ' \u00b7 matched "' + d.matchedError + '"';
      } else {
        badge.className = 'docmodalbadge live';
        badge.textContent = 'Live lookup \u2014 no exact catalog match';
      }
    })
    .catch(e => { body.textContent = 'Could not reach the documentation service: ' + e.message; });
}

function closeDocsModal() {
  document.getElementById('docmodal').classList.add('hide');
}

function resolveRoot(steps, rootCauseText) {
  if (!steps.length) return null;
  const txt = (rootCauseText || '').toLowerCase();
  let best = null, bestScore = -1;
  steps.forEach(s => {
    let score = 0;
    if (s.group && txt.includes(String(s.group).toLowerCase())) score++;
    if (s.step && txt.includes(String(s.step).toLowerCase())) score++;
    if (s.error && s.error.length > 4 && txt.includes(String(s.error).slice(0, 24).toLowerCase())) score += 2;
    if (score > bestScore) { bestScore = score; best = s; }
  });
  if (bestScore > 0) return best;
  return steps.slice().sort((a, b) => {
    const [sa, ia] = a.stepKey.split('#'), [sb, ib] = b.stepKey.split('#');
    return sa !== sb ? sa.localeCompare(sb) : parseInt(ia) - parseInt(ib);
  })[0];
}

function markSteps(rootStep, steps) {
  const rootKey = rootStep ? rootStep.stepKey : null;
  const rootLabel = rootStep ? rootStep.step : '';
  steps.forEach(s => {
    const tr = document.querySelector('tr[data-k="' + s.stepKey.replace(/(["\\])/g, '\\$1') + '"]');
    if (!tr) return;
    const isRoot = s.stepKey === rootKey;
    tr.classList.add(isRoot ? 'rc' : 'c');
    const dcell = tr.children[4];
    if (dcell && !dcell.querySelector('.rcbadge')) {
      const b = document.createElement('span');
      b.className = 'rcbadge ' + (isRoot ? 'root' : 'linked');
      b.textContent = isRoot ? 'ROOT CAUSE' : ('linked \u2192 ' + rootLabel);
      dcell.insertBefore(b, dcell.firstChild);
    }
  });
}

/* ============================================================
   CHAT
   ============================================================ */
async function ask(q) {
  if (!triage || !q || !q.trim()) return;
  const box = document.getElementById('chat');
  document.getElementById('qbox').value = '';
  box.innerHTML += '<div class="msg u">' + esc(q) + '</div>';
  const w = document.createElement('div');
  w.className = 'msg a';
  w.textContent = 'Thinking\u2026';
  box.appendChild(w);
  box.scrollTop = box.scrollHeight;
  try {
    const r = await fetch('/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, context: slim() })
    });
    w.textContent = (await r.json()).answer;
  } catch (e) { w.textContent = 'Could not answer: ' + e.message; }
  box.scrollTop = box.scrollHeight;
}

function slim() {
  const f = triage.facts || {};
  return JSON.stringify({
    headline: triage.headline, summary: triage.summary,
    runBlockerNote: triage.runBlockerNote, blockedNote: triage.blockedNote,
    selfHealNote: triage.selfHealNote, earlyAbortAdvice: triage.earlyAbortAdvice,
    facts: { failedSteps: f.failedSteps, passedSteps: f.passedSteps, totalSteps: f.totalSteps,
             skippedSteps: f.skippedSteps, skippedPercentOfRun: f.skippedPercentOfRun,
             testCasesNeverExecuted: f.testCasesNeverExecuted,
             testCasesAnalysed: f.testCasesAnalysed,
             minutesLostOnFailures: f.minutesLostOnFailures,
             selfHealPercentOfPasses: f.selfHealPercentOfPasses, reportsUploaded: f.reportsUploaded },
    clusters: (triage.clusters || []).map(c => ({
      title: c.title, category: c.category, confidence: c.confidence,
      rootCauseStep: c.rootCauseStep, reasoning: c.reasoning, recommendedAction: c.recommendedAction }))
  });
}

/* ============================================================
   CLIPBOARD
   ============================================================ */
function drawPdfIcon(doc, type, cx, cy, s, color) {
  doc.setDrawColor(...color);
  doc.setFillColor(...color);
  doc.setLineWidth(1.3);
  switch (type) {
    case 'warning':
      doc.triangle(cx, cy - s, cx - s * 0.92, cy + s * 0.75, cx + s * 0.92, cy + s * 0.75, 'S');
      doc.line(cx, cy - s * 0.15, cx, cy + s * 0.3);
      doc.circle(cx, cy + s * 0.52, 0.9, 'F');
      break;
    case 'skip':
      doc.triangle(cx - s * 0.85, cy - s * 0.65, cx - s * 0.85, cy + s * 0.65, cx - s * 0.05, cy, 'F');
      doc.triangle(cx + s * 0.1, cy - s * 0.65, cx + s * 0.1, cy + s * 0.65, cx + s * 0.9, cy, 'F');
      break;
    case 'star': {
      const pts = [];
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? s : s * 0.4;
        const ang = (Math.PI / 4) * i - Math.PI / 2;
        pts.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
      }
      const segs = [];
      for (let i = 1; i < pts.length; i++) segs.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
      segs.push([pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]]);
      doc.lines(segs, pts[0][0], pts[0][1], [1, 1], 'F', true);
      break;
    }
    case 'bug':
      doc.setLineWidth(1.2);
      doc.ellipse(cx, cy + s * 0.15, s * 0.5, s * 0.65, 'S');
      doc.line(cx, cy - s * 0.5, cx, cy + s * 0.8);
      doc.line(cx - s * 0.15, cy - s * 0.75, cx - s * 0.35, cy - s * 1.0);
      doc.line(cx + s * 0.15, cy - s * 0.75, cx + s * 0.35, cy - s * 1.0);
      break;
    case 'heal':
      doc.setLineWidth(1.4);
      doc.circle(cx, cy, s, 'S');
      doc.lines([[s * 0.34, s * 0.34], [s * 0.62, -s * 0.7]], cx - s * 0.5, cy + s * 0.05, [1, 1], 'S', false);
      break;
    case 'clock':
      doc.setLineWidth(1.3);
      doc.circle(cx, cy, s, 'S');
      doc.line(cx, cy, cx, cy - s * 0.62);
      doc.line(cx, cy, cx + s * 0.42, cy + s * 0.12);
      break;
    case 'doc':
      doc.setLineWidth(1.1);
      doc.roundedRect(cx - s * 0.55, cy - s * 0.75, s * 1.1, s * 1.5, 1.2, 1.2, 'S');
      doc.line(cx - s * 0.28, cy - s * 0.3, cx + s * 0.28, cy - s * 0.3);
      doc.line(cx - s * 0.28, cy, cx + s * 0.28, cy);
      doc.line(cx - s * 0.28, cy + s * 0.3, cx + s * 0.02, cy + s * 0.3);
      break;
    case 'target':
      doc.setLineWidth(1.1);
      doc.circle(cx, cy, s, 'S');
      doc.circle(cx, cy, s * 0.55, 'S');
      doc.circle(cx, cy, s * 0.16, 'F');
      break;
  }
}

function exportSummaryPdf() {
  if (!window.jspdf) { toast('PDF library did not load - check your internet connection.'); return; }
  if (!triage) { toast('Nothing to export yet.'); return; }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pw = 595.28, ph = 841.89, mx = 44, mw = pw - mx * 2;
  let y = 0;

  const C = {
    ink: [18, 18, 31], mid: [90, 90, 112], dim: [148, 148, 168], white: [255, 255, 255],
    ac: [91, 63, 212], acD: [74, 50, 184], acL: [242, 239, 254],
    bad: [196, 43, 43], badL: [254, 237, 237],
    warn: [150, 102, 10], warnL: [254, 246, 228],
    info: [21, 96, 168], infoL: [234, 243, 252],
    vio: [109, 59, 189], vioL: [245, 238, 255],
    ok: [14, 138, 82], okL: [231, 247, 239],
    line: [236, 236, 243]
  };
  const CAT = {
    APP_BUG: { bg: C.badL, fg: C.bad }, TEST_ISSUE: { bg: C.warnL, fg: C.warn },
    ENVIRONMENT: { bg: C.infoL, fg: C.info }, TEST_DATA: { bg: C.vioL, fg: C.vio }
  };

  function checkPage(need) { if (y + need > ph - 56) { doc.addPage(); y = 44; } }
  function heading(text, icon) {
    checkPage(30);
    if (icon) drawPdfIcon(doc, icon, mx + 6, y - 4, 6, C.ac);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...C.ink);
    doc.text(text, mx + (icon ? 20 : 0), y); y += 8;
    doc.setDrawColor(...C.line); doc.setLineWidth(1);
    doc.line(mx, y, mx + mw, y); y += 16;
  }
  function label(text, w) {
    checkPage(16);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...C.dim);
    doc.text(text.toUpperCase(), mx + (w || 0), y); y += 11;
  }
  function para(text, size, color, indent, font) {
    if (!text) return;
    const ind = indent || 0;
    doc.setFont(font || 'helvetica', 'normal'); doc.setFontSize(size || 10); doc.setTextColor(...(color || C.mid));
    doc.splitTextToSize(text, mw - ind).forEach(line => {
      checkPage(size ? size * 1.4 : 13); doc.text(line, mx + ind, y); y += (size || 10) * 1.32;
    });
    y += 5;
  }
  function badge(text, colors, x) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    const w = doc.getTextWidth(text) + 16;
    doc.setFillColor(...colors.bg);
    doc.roundedRect(x, y - 9, w, 14, 7, 7, 'F');
    doc.setTextColor(...colors.fg);
    doc.text(text, x + 8, y + 1);
    return x + w + 8;
  }
  function statCard(x, sy, w, h, value, lbl, colors, icon) {
    doc.setFillColor(...colors.bg);
    doc.roundedRect(x, sy, w, h, 7, 7, 'F');
    doc.setFillColor(...colors.fg);
    doc.roundedRect(x, sy, 4, h, 2, 2, 'F');
    if (icon) drawPdfIcon(doc, icon, x + w - 18, sy + 17, 7, colors.fg);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...C.ink);
    doc.text(String(value), x + 14, sy + 28);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...C.mid);
    doc.text(lbl, x + 14, sy + 40);
  }
  function fitText(text, maxWidth) {
    const s = String(text == null || text === '' ? '\u2014' : text);
    if (doc.getTextWidth(s) <= maxWidth) return s;
    let t = s;
    while (t.length > 1 && doc.getTextWidth(t + '\u2026') > maxWidth) t = t.slice(0, -1);
    return t + '\u2026';
  }

  const f = triage.facts || {}, cl = triage.clusters || [];
  const bugs = cl.filter(c => c.category === 'APP_BUG').length;
  const now = new Date();
  const r0 = runs[0] || {};

  // ---- Header band ----
  doc.setFillColor(...C.ac);
  doc.rect(0, 0, pw, 70, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(19); doc.setTextColor(...C.white);
  doc.text('Failure Triage Summary', mx, 34);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(225, 220, 250);
  doc.text('Generated ' + now.toLocaleString(), mx, 52);
  y = 92;

  // ---- Run details: two-column aligned panel ----
  const totalSteps = (f.passedSteps || 0) + (f.failedSteps || 0);
  const passPct = totalSteps ? Math.round((f.passedSteps || 0) * 100 / totalSteps) : 100;
  const panelH = 78;
  checkPage(panelH + 14);
  doc.setFillColor(250, 250, 252);
  doc.setDrawColor(...C.line); doc.setLineWidth(0.75);
  doc.roundedRect(mx, y, mw, panelH, 8, 8, 'FD');
  const py = y + 22, colGap = mx + mw / 2 + 10, valColW = mw / 2 - 100;
  let yy = py;
  function fieldRow(lx, lbl, val, valW) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...C.dim);
    doc.text(lbl, lx, yy);
    if (val !== null) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...C.ink);
      doc.text(fitText(val, valW), lx + 80, yy);
    }
  }
  fieldRow(mx + 16, 'TEST CASES', String(runs.length), valColW);
  fieldRow(colGap, 'PROJECT', r0.project, valColW);
  yy += 20;
  fieldRow(mx + 16, 'BROWSER', r0.browser, valColW);
  fieldRow(colGap, 'EXECUTED BY', r0.executedThrough, valColW);
  yy += 20;
  fieldRow(mx + 16, 'OVERALL', null, 0);
  const overallOk = (f.failedSteps || 0) === 0;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(...(overallOk ? C.ok : C.bad));
  doc.text(overallOk ? 'PASS' : 'FAIL', mx + 16 + 80, yy);

  const barX = colGap, barY = yy - 7, barW = 190, barH = 8;
  doc.setFillColor(...C.line);
  doc.roundedRect(barX, barY, barW, barH, 4, 4, 'F');
  doc.setFillColor(...(passPct >= 90 ? C.ok : passPct >= 70 ? C.warn : C.bad));
  doc.roundedRect(barX, barY, barW * (passPct / 100), barH, 4, 4, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...C.mid);
  doc.text(passPct + '% passed', barX + barW + 8, yy);

  y += panelH + 18;

  // ---- At a glance: colored stat cards ----
  label('At a glance');
  y += 4;
  const cardW = (mw - 24) / 3, cardH = 50, gap = 10;
  const stats = [
    [f.failedSteps || 0, 'Failed steps', CAT.APP_BUG, 'warning'],
    [f.skippedSteps || 0, 'Skipped steps', CAT.TEST_ISSUE, 'skip'],
    [cl.length, 'Root causes', { bg: C.acL, fg: C.ac }, 'star'],
    [bugs, 'Real bugs', CAT.APP_BUG, 'bug'],
    [(f.selfHealPercentOfPasses || 0) + '%', 'Via self-heal', { bg: C.okL, fg: C.ok }, 'heal'],
    [f.minutesLostOnFailures || 0, 'Minutes lost', CAT.ENVIRONMENT, 'clock']
  ];
  checkPage(cardH * 2 + gap + 10);
  stats.forEach((s, idx) => {
    const cx = mx + (idx % 3) * (cardW + gap);
    const cy = y + Math.floor(idx / 3) * (cardH + gap);
    statCard(cx, cy, cardW, cardH, s[0], s[1], s[2], s[3]);
  });
  y += cardH * 2 + gap + 18;

  // ---- Headline callout ----
  if (triage.headline) {
    checkPage(45);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    const lines = doc.splitTextToSize(triage.headline, mw - 24);
    const boxH = lines.length * 14 + 14;
    doc.setFillColor(...C.acL);
    doc.roundedRect(mx, y, mw, boxH, 8, 8, 'F');
    doc.setTextColor(...C.acD);
    lines.forEach((line, i) => doc.text(line, mx + 14, y + 18 + i * 14));
    y += boxH + 14;
  }

  if (triage.summary) { label('Summary'); para(triage.summary, 9.5, C.mid); }

  // ---- Notes ----
  function noteBox(title, text, colors) {
    if (!text) return;
    checkPage(36);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    const lines = doc.splitTextToSize(text, mw - 24);
    const boxH = lines.length * 12.5 + 22;
    checkPage(boxH + 6);
    doc.setFillColor(...colors.bg);
    doc.roundedRect(mx, y, mw, boxH, 7, 7, 'F');
    doc.setFillColor(...colors.fg);
    doc.roundedRect(mx, y, 4, boxH, 2, 2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...colors.fg);
    doc.text(title.toUpperCase(), mx + 14, y + 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...C.mid);
    lines.forEach((line, i) => doc.text(line, mx + 14, y + 27 + i * 12.5));
    y += boxH + 8;
  }
  noteBox('Self-heal', triage.selfHealNote, { bg: C.warnL, fg: C.warn });
  noteBox('Blocked work', triage.blockedNote, { bg: C.infoL, fg: C.info });
  noteBox('Run blocker', triage.runBlockerNote, { bg: C.badL, fg: C.bad });
  if (triage.runDiff && triage.runDiff.hasPrevious) {
    const rd = triage.runDiff;
    noteBox('Since last run', rd.newCount + ' new failure' + (rd.newCount === 1 ? '' : 's') + ', '
      + rd.resolvedCount + ' resolved, ' + rd.unchangedCount + ' unchanged.', { bg: C.acL, fg: C.ac });
  }
  y += 6;

  // ---- Summary table ----
  if (cl.length) {
    checkPage(40);
    heading('Root causes at a glance', 'target');
    doc.autoTable({
      startY: y,
      margin: { left: mx, right: mx },
      head: [['#', 'Finding', 'Category', 'Confidence', 'Steps']],
      body: cl.map((c, i) => [String(i + 1), c.title || '', (c.category || '').replace('_', ' '),
        c.confidence || '', String((c.candidateIds || []).length)]),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.5, textColor: C.mid, lineColor: C.line, lineWidth: 0.75, cellPadding: 6 },
      headStyles: { fillColor: C.ac, textColor: C.white, fontStyle: 'bold', fontSize: 8.5 },
      columnStyles: { 0: { cellWidth: 22, halign: 'center' }, 1: { cellWidth: 260 },
        2: { cellWidth: 100 }, 3: { cellWidth: 75 }, 4: { cellWidth: 46, halign: 'center' } },
      didParseCell: function (data) {
        if (data.section !== 'body') return;
        const c = cl[data.row.index];
        if (data.column.index === 2) {
          const cc = CAT[c.category] || { bg: C.line, fg: C.dim };
          data.cell.styles.fillColor = cc.bg; data.cell.styles.textColor = cc.fg; data.cell.styles.fontStyle = 'bold';
        }
        if (data.column.index === 1) data.cell.styles.textColor = C.ink;
      }
    });
    y = doc.lastAutoTable.finalY + 20;
  }

  // ---- Detailed sections ----
  if (cl.length) {
    heading('Detailed findings', 'doc');
    cl.forEach((c, i) => {
      checkPage(80);
      const pageBefore = doc.internal.getNumberOfPages();
      const startY = y;

      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...C.ink);
      doc.splitTextToSize((i + 1) + '. ' + (c.title || 'Root cause'), mw - 14).forEach(line => {
        checkPage(15); doc.text(line, mx + 14, y); y += 14;
      });
      y += 3;

      let bx = mx + 14;
      const cc = CAT[c.category] || { bg: C.line, fg: C.dim };
      bx = badge((c.category || '').replace('_', ' '), cc, bx);
      badge((c.confidence || '') + ' confidence', { bg: C.line, fg: C.mid }, bx);
      y += 17;

      if (c.rootCauseStep) { label('Root cause step', 14); para(c.rootCauseStep, 8.5, C.ink, 14, 'courier'); }
      label('Reasoning', 14); para(c.reasoning || '', 9, C.mid, 14);
      label('Recommended action', 14); para(c.recommendedAction || '', 9, C.mid, 14);
      if (c.jiraDraft && c.jiraDraft.title) {
        checkPage(36);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...C.dim);
        doc.text('SUGGESTED DEFECT', mx + 14, y); y += 12;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...C.bad);
        doc.splitTextToSize(c.jiraDraft.title, mw - 28).forEach(line => {
          checkPage(13); doc.text(line, mx + 14, y); y += 11.5;
        });
        y += 2;
        para(c.jiraDraft.description || '', 8.5, C.mid, 14);
      }
      y += 6;

      const pageAfter = doc.internal.getNumberOfPages();
      if (pageAfter === pageBefore) {
        doc.setFillColor(...cc.fg);
        doc.roundedRect(mx, startY - 13, 3, y - startY - 2, 1.5, 1.5, 'F');
      }
      checkPage(4);
      doc.setDrawColor(...C.line); doc.setLineWidth(0.75);
      doc.line(mx, y, mx + mw, y); y += 15;
    });
  } else {
    heading('Root causes'); para('No root causes identified in this run.', 10, C.mid);
  }

  // ---- Footer on every page ----
  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...C.dim);
    doc.text('Failure Triage Agent \u2014 generated ' + now.toLocaleDateString(), mx, ph - 28);
    doc.text('Page ' + p + ' of ' + pages, pw - mx, ph - 28, { align: 'right' });
  }

  doc.save('failure-triage-summary-' + now.toISOString().slice(0, 10) + '.pdf');
}

function copySummary(btn) {
  if (!triage) return;
  const f = triage.facts || {}, cl = triage.clusters || [];
  const names = runs.map(r => r.testCase || r.source).join(', ');

  const lines = [];
  lines.push('Failure triage \u2014 ' + names);
  lines.push('');
  lines.push(triage.headline || '');
  lines.push('');
  lines.push((f.failedSteps || 0) + ' failed  \u00b7  ' + (f.skippedSteps || 0) + ' skipped  \u00b7  '
           + cl.length + ' root causes  \u00b7  '
           + cl.filter(c => c.category === 'APP_BUG').length + ' real bugs  \u00b7  '
           + (f.minutesLostOnFailures || 0) + ' min lost  \u00b7  '
           + (f.selfHealPercentOfPasses || 0) + '% via self-heal');

  if (cl.length) {
    lines.push('');
    cl.forEach((c, i) => {
      lines.push((i + 1) + '. ' + c.title + ' \u2014 ' + String(c.category || '').replace('_', ' ')
               + ' (' + (c.confidence || '').toLowerCase() + ')');
      if (c.rootCauseStep) lines.push('   root cause: ' + c.rootCauseStep);
      if (c.recommendedAction) lines.push('   action: ' + c.recommendedAction);
    });
  }
  if (triage.blockedNote) { lines.push(''); lines.push('Blocked: ' + triage.blockedNote); }
  if (triage.selfHealNote) { lines.push(''); lines.push('Self-heal: ' + triage.selfHealNote); }
  if (triage.earlyAbortAdvice) { lines.push(''); lines.push('Early abort: ' + triage.earlyAbortAdvice); }

  navigator.clipboard.writeText(lines.join('\n'));
  btn.textContent = 'Copied';
  setTimeout(() => btn.textContent = 'Copy summary', 1600);
}

function cp(i, btn) {
  const c = (triage.clusters || [])[i];
  if (!c) return;
  navigator.clipboard.writeText(c.jiraDraft.title + '\n\n' + c.jiraDraft.description);
  btn.textContent = 'Copied';
  setTimeout(() => btn.textContent = 'Copy ticket', 1600);
}

/* ============================================================
   UTILITIES
   ============================================================ */
function esc(s) {
  return String(s == null ? '' : s).replace(/[<>&"]/g,
    m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m]));
}
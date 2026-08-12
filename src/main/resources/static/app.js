/* ============================================================
   STATE & CONSTANTS
   ============================================================ */
const MAX = 25 * 1024 * 1024, JSONMAX = 20;
let files = [], runs = [], triage = null, busy = false, analysed = false;
let rawHidden = new Set();
let docsMatchedTexts = new Set();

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

function step(id, s) { document.getElementById(id).className = 'stp ' + s; }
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
  runs.forEach(r => r.steps.forEach(s => o.push({ r, s, key: r.source + '#' + s.index })));
  return o;
}

function tile(v, l, sub, path, tone) {
  return '<div class="st"><div class="sthead">'
       + '<div class="sti ' + tone + '"><svg viewBox="0 0 24 24"><path d="' + path + '"/></svg></div>'
       + '<span class="l">' + l + '</span></div>'
       + '<b>' + v + '</b><span class="s">' + sub + '</span></div>';
}

function row(k, v) {
  return '<div class="r"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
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

  document.getElementById('stats').innerHTML =
      tile(f, 'Failed steps', 'Steps that did not pass', ICO.fail, 'c1')
    + tile(sk, 'Skipped steps', 'Blocked by a failure', ICO.skip, 'c2')
    + tile('\u2013', 'Root causes', 'Identified by the agent', ICO.root, 'c3')
    + tile('\u2013', 'Real bugs', 'Product defects found', ICO.bug, 'c1')
    + tile((p ? Math.round(h * 100 / p) : 0) + '%', 'Via self-heal', 'Passed on an alternative locator', ICO.heal, 'c4')
    + tile('\u2013', 'Minutes lost', 'Execution time on failures', ICO.time, 'c5')
    + docsTile();
  updateDocsCoverage();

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

function paint(t) {
  const cl = t.clusters || [], f = t.facts || {};
  const bugs = cl.filter(c => c.category === 'APP_BUG').length;

  document.getElementById('stats').innerHTML =
      tile(f.failedSteps || 0, 'Failed steps', 'Steps that did not pass', ICO.fail, 'c1')
    + tile(f.skippedSteps || 0, 'Skipped steps', 'Blocked by a failure', ICO.skip, 'c2')
    + tile(cl.length, 'Root causes', 'Identified by the agent', ICO.root, 'c3')
    + tile(bugs, 'Real bugs', 'Product defects found', ICO.bug, 'c1')
    + tile((f.selfHealPercentOfPasses || 0) + '%', 'Via self-heal', 'Passed on an alternative locator', ICO.heal, 'c4')
    + tile(f.minutesLostOnFailures || 0, 'Minutes lost', 'Execution time on failures', ICO.time, 'c5')
    + docsTile();
  updateDocsCoverage();

  let n = '';
  if (t.headline) n += note('', ICO.bulb, 'Headline', t.headline);
  if (t.summary) n += note('', ICO.root, 'Summary', t.summary);
  if (t.runBlockerNote) n += note('i', ICO.stop, 'Run blocker', t.runBlockerNote);
  if (t.blockedNote) n += note('i', ICO.block, 'Blocked work', t.blockedNote);
  if (t.selfHealNote) n += note('w', ICO.heal, 'Self-heal', t.selfHealNote);
  if (t.earlyAbortAdvice) n += note('i', ICO.time, 'Early abort', t.earlyAbortAdvice);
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

  box.innerHTML = '<div class="hdr"><h2>'
                + '<svg class="hdri" viewBox="0 0 24 24"><path d="' + ICO.root + '"/></svg>'
                + 'Root causes <em>' + cl.length + ' identified</em></h2>'
                + '<button class="btn s" onclick="copySummary(this)">'
                + '<svg viewBox="0 0 24 24" style="width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.9"><path d="' + ICO.copy + '"/></svg>'
                + 'Copy summary</button></div>';

  const by = {};
  (t.candidates || []).forEach(c => by[c.candidateId] = c);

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
    const el = document.createElement('div');
    el.className = 'card ' + cat;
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
          ? '<div class="lb">Linked steps <span class="lbsub">(' + linked.length
            + ' \u2014 cascading, not separate issues)</span></div><div class="bdg">'
            + linked.map(s => '<span class="rcbadge linked">' + esc(s.step || '') + '</span>').join('')
            + '</div>'
          : '')
      + '<div class="lb">Why the agent thinks so</div><div class="tx">' + esc(c.reasoning || '') + '</div>'
      + '<div class="lb">Recommended action</div><div class="tx">' + esc(c.recommendedAction || '') + '</div>'
      + (c.jiraDraft && c.jiraDraft.title
          ? '<div class="jira"><h4><svg viewBox="0 0 24 24"><path d="' + ICO.bug + '"/></svg>'
            + esc(c.jiraDraft.title) + '</h4>'
            + '<div class="tx">' + esc(c.jiraDraft.description || '') + '</div>'
            + '<button class="btn s" style="margin-top:12px" onclick="cp(' + i + ',this)">Copy ticket</button></div>'
          : '');
    box.appendChild(el);
    setTimeout(() => { el.classList.add('in'); markSteps(rootStep, memberSteps); }, 260 + i * 400);
  });
}

/* ============================================================
   RAW REPORT TABLE
   ============================================================ */
function drawRaw() {
  let h = '<thead><tr><th>Group</th><th>Step</th><th>Keyword</th><th>Status</th>'
        + '<th>Details</th><th>Error</th></tr></thead>';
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
    r.steps.forEach(s => {
      const cls = (s.status === 'FAIL' || s.status === 'TERMINATE') ? 'f'
                : (s.status === 'SKIPPED' ? 'sk' : '');
      h += '<tr class="row ' + cls + '" data-k="' + esc(r.source + '#' + s.index) + '">'
         + cell(s.group) + cell(s.stepLabel) + cell(s.keyword)
         + '<td><span class="sx ' + s.status + '">' + s.status + '</span></td>'
         + cell(s.description) + cell(s.error) + '</tr>';
    });
    h += '</tbody>';
  });
  document.getElementById('tbl').innerHTML = h;
  applyRawFilter();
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
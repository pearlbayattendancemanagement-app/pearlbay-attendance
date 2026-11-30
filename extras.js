// extras.js (Pearlbay Attendance v4). Loads AFTER index.html's main script and replaces/extends its views.
// Theme colours live in index.html (palette #0A1931 #1A3D63 #4A7FA7 #B3CFE5 #F6FAFD).
const lecName = (c, t, m) => lectureName(c, [m && m.name, t].filter(Boolean).join(' - '));
const getMins = () => +($('#mn') ? $('#mn').value : 10) || 10;
// extras.js: loads AFTER index.html's main script. Replaces the limited lists with paged ones,
// adds date filters, full CSV export and the attendance report.
const PASS_MARK = 80; // students below this % get a red badge in the report

const dr = el => {
  const a = $('#d1', el).value, b = $('#d2', el).value;
  return [a ? new Date(a + 'T00:00:00').toISOString() : null, b ? new Date(b + 'T23:59:59.999').toISOString() : null];
};
async function fetchAll(mk) {
  let all = [], from = 0;
  for (;;) {
    const { data, error } = await mk(from, from + 499);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < 500) return all;
    from += 500;
  }
}

// ---------- Daily sheets: all sessions, paged, with date filter ----------
const SESS_SEL = 'id,course_id,title,created_at,course:courses(code,name),module:modules(name),lecturer:profiles(full_name),attendance(count)';
sheets = async function (el, isReg) {
  el.innerHTML = `<div class="row"><input id="sq" placeholder="Search course, lecture or lecturer"><label class="mu">From<input id="d1" type="date"></label><label class="mu">To<input id="d2" type="date"></label></div>
    <div id="sl"></div><div class="row"><span class="mu" id="si"></span><button class="ghost" id="more" hidden>Load more</button></div>`;
  let ss = [], done = false;
  const draw = () => {
    const q = $('#sq', el).value.toLowerCase();
    const v = ss.filter(s => (lectureName(s.course, s.title) + s.lecturer.full_name + new Date(s.created_at).toLocaleDateString()).toLowerCase().includes(q));
    $('#sl', el).innerHTML = v.map(s => `<div class="item"><div class="grow"><b>${esc(lectureName(s.course, s.title))}</b><div class="mu">${new Date(s.created_at).toLocaleString()}${isReg ? ' · ' + esc(s.lecturer.full_name) : ''}</div></div>
      <span class="badge">${s.attendance[0].count} present</span><button class="sm" data-s="${s.id}">Open sheet</button></div>`).join('') || '<p class="mu">No sessions found.</p>';
    el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => openSheet(ss.find(x => x.id === b.dataset.s)));
    $('#more', el).hidden = done;
    $('#si', el).textContent = v.length + ' shown' + (done ? ' (all loaded)' : '');
  };
  const page = async reset => {
    if (reset) { ss = []; done = false; }
    const [x, y] = dr(el);
    let q = sb.from('sessions').select(SESS_SEL).order('created_at', { ascending: false }).range(ss.length, ss.length + 99);
    if (x) q = q.gte('created_at', x);
    if (y) q = q.lte('created_at', y);
    const { data = [], error } = await q;
    if (error) { done = true; return toast(error.message); }
    data.forEach(x => { x.title = [x.module && x.module.name, x.title].filter(Boolean).join(' - '); });
    ss = ss.concat(data);
    if (data.length < 100) done = true;
    draw();
  };
  $('#more', el).onclick = () => page(false);
  $('#d1', el).onchange = $('#d2', el).onchange = () => page(true);
  $('#sq', el).oninput = async () => { draw(); while ($('#sq', el) && $('#sq', el).value && !done) await page(false); };
  page(true);
};

// ---------- All records: paged, filters (course, lecturer, student, dates), CSV and print ----------
const stLabel = s => s === 'late' ? 'Late' : 'Present';
function printTable(title, head, rows) {
  const w = window.open('', '_blank');
  if (!w) return toast('Please allow pop-ups to print, or use Export CSV.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
    <style>body{font:13px system-ui,sans-serif;margin:20px;color:#000}h1{font-size:18px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:12px}th,td{border:1px solid #999;padding:5px 7px;text-align:left}th{background:#e6e8ec}</style></head>
    <body><h1>${esc(title)}</h1><div>Pearlbay Institute · ${esc(new Date().toLocaleString())}</div>
    <table><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 400);
}
records = async function (el, showLecturer) {
  el.innerHTML = `<div class="row"><input id="ft" placeholder="Course / lecture"><input id="fl" placeholder="Lecturer" ${showLecturer ? '' : 'hidden'}><input id="fs" placeholder="Student name or number">
    <label class="mu">From<input id="d1" type="date"></label><label class="mu">To<input id="d2" type="date"></label></div>
    <div class="row" style="margin-top:8px"><span class="mu" id="info"></span><button class="ghost" id="more" hidden>Load more</button><button id="csv">Export CSV</button><button class="ghost" id="prt">Print / PDF</button></div><div class="wrap" id="tb"></div>`;
  const SEL = 'checked_in_at,checked_out_at,status,student:profiles(full_name,student_no),session:sessions(title,created_at,course:courses(code,name),module:modules(name),lecturer:profiles(full_name))';
  const mk = (a, b) => {
    let q = sb.from('attendance').select(SEL).order('checked_in_at', { ascending: false }).range(a, b);
    const [x, y] = dr(el);
    if (x) q = q.gte('checked_in_at', x);
    if (y) q = q.lte('checked_in_at', y);
    return q;
  };
  const toRow = r => ({ lec: lecName(r.session.course, r.session.title, r.session.module), lr: r.session.lecturer.full_name, date: new Date(r.session.created_at).toLocaleDateString(), name: r.student.full_name, no: r.student.student_no || '', i: fmt(r.checked_in_at), o: fmt(r.checked_out_at), st: stLabel(r.status) });
  const filt = rows => {
    const t = $('#ft', el).value.toLowerCase(), l = $('#fl', el).value.toLowerCase(), s = $('#fs', el).value.toLowerCase();
    return rows.filter(r => r.lec.toLowerCase().includes(t) && r.lr.toLowerCase().includes(l) && (r.name + ' ' + r.no).toLowerCase().includes(s));
  };
  const H = ['Student', 'Student no.', 'Course / lecture', 'Lecturer', 'Date', 'Login', 'Logout', 'Status'];
  const cells = r => [r.name, r.no, r.lec, r.lr, r.date, r.i, r.o, r.st];
  let rows = [], done = false;
  const draw = () => {
    const view = filt(rows);
    $('#tb', el).innerHTML = '<table><tr>' + H.map(h => `<th>${h}</th>`).join('') + '</tr>' +
      view.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.no)}</td><td>${esc(r.lec)}</td><td>${esc(r.lr)}</td><td>${r.date}</td><td>${r.i}</td><td>${r.o}</td><td><span class="badge ok">${r.st}</span></td></tr>`).join('') + '</table>';
    $('#more', el).hidden = done;
    $('#info', el).textContent = view.length + ' shown' + (done ? ' (all loaded)' : ', more available');
  };
  const page = async reset => {
    if (reset) { rows = []; done = false; }
    const { data = [], error } = await mk(rows.length, rows.length + 499);
    if (error) { done = true; return toast(error.message); }
    rows = rows.concat(data.map(toRow));
    if (data.length < 500) done = true;
    draw();
  };
  $('#more', el).onclick = () => page(false);
  $('#d1', el).onchange = $('#d2', el).onchange = () => page(true);
  $('#ft', el).oninput = draw; $('#fl', el).oninput = draw; $('#fs', el).oninput = draw;
  const everything = async () => { toast('Preparing…'); return filt((await fetchAll(mk)).map(toRow)); };
  $('#csv', el).onclick = async () => {
    try { const all = await everything(); csvDownload('attendance_records.csv', [H].concat(all.map(cells))); } catch (e) { toast(e.message); }
  };
  $('#prt', el).onclick = async () => {
    try { const all = await everything(); printTable('Attendance records', H, all.map(cells)); } catch (e) { toast(e.message); }
  };
  page(true);
};

// ---------- Daily sheet (Present / Late / Absent) ----------
openSheet = async function (s) {
  const [a, e] = await Promise.all([
    sb.from('attendance').select('checked_in_at,checked_out_at,status,student:profiles(email,full_name,student_no)').eq('session_id', s.id),
    sb.from('enrollments').select('email,person:people(full_name,student_no)').eq('course_id', s.course_id)]);
  const att = new Map((a.data || []).map(r => [r.student.email, r]));
  const rows = (e.data || []).map(r => ({ no: (r.person && r.person.student_no) || '', name: (r.person && r.person.full_name) || r.email, email: r.email, r: att.get(r.email) }));
  att.forEach((r, em) => { if (!rows.some(x => x.email === em)) rows.push({ no: r.student.student_no || '', name: r.student.full_name, email: em, r }); });
  rows.sort((x, y) => x.no.localeCompare(y.no) || x.name.localeCompare(y.name));
  const lab = x => x.r ? stLabel(x.r.status) : 'Absent';
  const cls = x => !x.r ? 'bad' : 'ok';
  const present = rows.filter(x => x.r).length, title = lectureName(s.course, s.title), when = new Date(s.created_at).toLocaleDateString();
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card sheet"><div class="row"><h2 class="grow">${esc(title)}</h2><button class="sm ghost noprint" id="x">Close</button></div>
    <p class="mu">${when} · Lecturer: ${esc(s.lecturer.full_name)} · Present ${present} of ${rows.length}</p>
    <div class="row noprint" style="margin-bottom:10px"><button id="dl">Download CSV (Excel)</button><button id="pr" class="ghost">Print / Save as PDF</button></div>
    <div class="wrap"><table><tr><th>#</th><th>Student no.</th><th>Name</th><th>Status</th><th>Signed in</th><th>Signed out</th></tr>${rows.map((x, i) =>
      `<tr><td>${i + 1}</td><td>${esc(x.no)}</td><td>${esc(x.name)}</td><td><span class="badge ${cls(x)}">${lab(x)}</span></td><td>${x.r ? fmt(x.r.checked_in_at) : ''}</td><td>${x.r ? fmt(x.r.checked_out_at) : ''}</td></tr>`).join('')}</table></div></div>`;
  document.body.appendChild(m);
  m.querySelector('#x').onclick = () => m.remove();
  m.querySelector('#pr').onclick = () => window.print();
  m.querySelector('#dl').onclick = () => csvDownload(`attendance_${s.course.code}_${s.created_at.slice(0, 10)}.csv`.replace(/\s+/g, '_'),
    [['Lecture', 'Date', 'Lecturer', 'Student no', 'Name', 'Email', 'Status', 'Signed in', 'Signed out']].concat(rows.map(x =>
      [title, when, s.lecturer.full_name, x.no, x.name, x.email, lab(x), x.r ? fmt(x.r.checked_in_at) : '', x.r ? fmt(x.r.checked_out_at) : ''])));
};


// ---------- Attendance report (percentage per student for a course) ----------
function report(el, courses) {
  if (!courses.length) { el.innerHTML = '<p class="mu">No courses yet.</p>'; return; }
  el.innerHTML = `<div class="row"><select id="rc">${courses.map(c => `<option value="${c.id}">${esc(c.code + ' ' + c.name)}</option>`).join('')}</select>
    <label class="mu">From<input id="d1" type="date"></label><label class="mu">To<input id="d2" type="date"></label><button id="rg">Show report</button></div><div id="ro"></div>`;
  $('#rg', el).onclick = async () => {
    const id = $('#rc', el).value, [x, y] = dr(el);
    let cq = sb.from('sessions').select('id', { count: 'exact', head: true }).eq('course_id', id);
    if (x) cq = cq.gte('created_at', x);
    if (y) cq = cq.lte('created_at', y);
    const { count: total, error } = await cq;
    if (error) return toast(error.message);
    const mk = (a, b) => {
      let q = sb.from('attendance').select('student:profiles(email),sessions!inner(course_id,created_at)').eq('sessions.course_id', id).range(a, b);
      if (x) q = q.gte('sessions.created_at', x);
      if (y) q = q.lte('sessions.created_at', y);
      return q;
    };
    let att, en;
    try {
      [att, en] = await Promise.all([fetchAll(mk), sb.from('enrollments').select('email,person:people(full_name,student_no)').eq('course_id', id)]);
    } catch (e) { return toast(e.message); }
    const count = {};
    att.forEach(r => { const em = r.student.email; count[em] = (count[em] || 0) + 1; });
    const rows = (en.data || []).map(r => {
      const n = count[r.email] || 0;
      return { no: (r.person && r.person.student_no) || '', name: (r.person && r.person.full_name) || r.email, n, pct: total ? Math.round(n * 100 / total) : 0 };
    }).sort((a, b) => a.no.localeCompare(b.no) || a.name.localeCompare(b.name));
    $('#ro', el).innerHTML = `<p class="mu">${total} session(s) in this period. Only sessions you can see are counted. Below ${PASS_MARK}% is flagged.</p>
      <button class="sm ghost" id="rd">Download CSV</button>
      <div class="wrap"><table><tr><th>Student no.</th><th>Name</th><th>Attended</th><th>Out of</th><th>%</th></tr>${rows.map(r =>
        `<tr><td>${esc(r.no)}</td><td>${esc(r.name)}</td><td>${r.n}</td><td>${total}</td><td><span class="badge ${r.pct < PASS_MARK ? 'bad' : 'ok'}">${r.pct}%</span></td></tr>`).join('')}</table></div>`;
    $('#rd', el).onclick = () => csvDownload('attendance_report.csv', [['Student no', 'Name', 'Attended', 'Total sessions', 'Percent']].concat(rows.map(r => [r.no, r.name, r.n, total, r.pct])));
  };
}


// ================= Download app (works on Android, iPhone and desktop) =================
const DL_SVG = '<svg viewBox="0 0 24 24"><path d="M12 3v12"/><polyline points="7 11 12 16 17 11"/><path d="M5 21h14"/></svg>';
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const installBtn = ghost => isStandalone() ? '' : `<div style="text-align:center;margin:14px 0"><button class="dl${ghost ? ' ghost' : ''}" data-install>${DL_SVG}Download app</button></div>`;
function installHelp() {
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /android/i.test(ua);
  const safari = /safari/i.test(ua) && !/crios|fxios|edgios|chrome|android/i.test(ua);
  let steps;
  if (ios) steps = safari
    ? ['Tap the <b>Share</b> button (the square with an arrow) at the bottom of Safari.', 'Scroll down and tap <b>Add to Home Screen</b>.', 'Tap <b>Add</b>. Pearlbay Attendance now opens from your home screen like any app.']
    : ['Open this page in <b>Safari</b> (copy the link and paste it in Safari). In Chrome you can also tap the <b>Share</b> icon.', 'Tap <b>Add to Home Screen</b>.', 'Tap <b>Add</b>.'];
  else if (android) steps = ['Open the browser menu (<b>⋮</b>, top right).', 'Tap <b>Install app</b> or <b>Add to Home screen</b>.', 'Tap <b>Install</b>. The wording differs a little in Samsung Internet and Firefox.'];
  else steps = ['In Chrome or Edge, click the install icon at the right end of the address bar, or open the menu and choose <b>Install Pearlbay Attendance</b>.', 'On Safari (Mac): File, then <b>Add to Dock</b>.'];
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card sheet" style="max-width:440px"><div class="row"><h2 class="grow">Download the app</h2><button class="sm ghost" id="x">Close</button></div>
    <p class="mu">No app store needed. It installs from this page and opens full screen, with the Pearlbay icon on your home screen.</p><ol class="steps">${steps.map(t => `<li>${t}</li>`).join('')}</ol></div>`;
  document.body.appendChild(m);
  m.querySelector('#x').onclick = () => m.remove(); m.onclick = ev => { if (ev.target === m) m.remove(); };
}
async function installApp() {
  if (dip) {
    try { dip.prompt(); const r = await dip.userChoice; if (r && r.outcome === 'accepted') toast('Installing Pearlbay Attendance…'); } catch (x) { installHelp(); }
    dip = null; return;
  }
  installHelp();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-install]'); if (b) { e.preventDefault(); installApp(); } });
window.addEventListener('appinstalled', () => { dip = null; document.querySelectorAll('[data-install]').forEach(b => { b.style.display = 'none'; }); toast('App installed'); });

// Login screen with "Forgot password?"
loginView = function (p, msg) {
  rmNav();
  let mode = 'login';
  const draw = () => {
    const t = { login: ['Login to continue.', 'Login'], signup: ['First time? Use the email the registry added for you and choose a password.', 'Create password'], forgot: ['Enter your email and we will send you a link to set a new password.', 'Send reset link'] }[mode];
    app.innerHTML = `<div class="auth"><a href="#/" class="mu">← All portals</a><div class="card"><div class="ico">${{ student: '🎓', lecturer: '📖', registry: '🏛️' }[p]}</div>
      <h2>${portals[p]}</h2><p class="mu">${t[0]}</p>
      <form id="f"><input id="e" type="email" placeholder="Email" required>${mode === 'forgot' ? '' : '<input id="pw" type="password" placeholder="Password (min 8 characters)" minlength="8" required>'}
      <p class="err" id="m">${esc(msg || '')}</p><button style="width:100%">${t[1]}</button></form>
      <p class="mu" style="text-align:center">${mode === 'login' ? '<a href="#" id="fg">Forgot password?</a> · ' : ''}<a href="#" id="t">${mode === 'login' ? 'First time? Activate your account' : mode === 'signup' ? 'Already activated? Login' : 'Back to login'}</a></p></div>${installBtn(true)}</div>`;
    $('#t').onclick = e => { e.preventDefault(); mode = mode === 'login' ? 'signup' : 'login'; msg = ''; draw(); };
    if ($('#fg')) $('#fg').onclick = e => { e.preventDefault(); mode = 'forgot'; msg = ''; draw(); };
    $('#f').onsubmit = async e => {
      e.preventDefault(); const m = $('#m'); m.textContent = ''; m.className = 'err';
      const email = $('#e').value.trim().toLowerCase();
      if (mode === 'forgot') {
        const key = 'rs_' + email; let last = 0;
        try { last = +localStorage.getItem(key) || 0; } catch (x) {}
        if (Date.now() - last < 60000) { m.textContent = 'Please wait a minute before asking for another link.'; return; }
        try { localStorage.setItem(key, Date.now()); } catch (x) {}
        const btn = e.submitter; btn.disabled = true; setTimeout(() => { btn.disabled = false; }, 60000);
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '?reset=1' });
        if (error) m.textContent = /rate limit|security purposes|too many|exceeded/i.test(error.message)
          ? 'Too many requests right now. Please try again in a few minutes, or ask the registry to set a temporary password for you.' : error.message;
        else { m.className = 'ok'; m.textContent = 'If this email is registered, a reset link is on its way. Check your inbox and spam folder.'; }
        return;
      }
      const password = $('#pw').value;
      const r = mode === 'signup' ? await sb.auth.signUp({ email, password }) : await sb.auth.signInWithPassword({ email, password });
      if (r.error) { m.textContent = /database error/i.test(r.error.message) ? 'This email is not registered. Ask the registry to add you first.' : r.error.message; return; }
      if (mode === 'signup' && !r.data.session) { m.className = 'ok'; m.textContent = 'Check your email to confirm, then login.'; return; }
      render();
    };
  };
  draw();
};

async function recoveryView() {
  topEl.innerHTML = '';
  app.innerHTML = '<div class="auth"><div class="card"><h2>Set a new password</h2><p class="mu">Checking your reset link…</p></div></div>';
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    app.innerHTML = '<div class="auth"><div class="card"><h2>Link expired</h2><p class="mu">This reset link is invalid or has expired. Go to your portal, tap "Forgot password?" and request a new one.</p><a href="./#/">← Back to portals</a></div></div>';
    return;
  }
  app.innerHTML = `<div class="auth"><div class="card"><h2>Set a new password</h2><form id="f"><input id="p1" type="password" placeholder="New password (min 8 characters)" minlength="8" required>
    <input id="p2" type="password" placeholder="Repeat new password" minlength="8" required><p class="err" id="m"></p><button style="width:100%">Save new password</button></form></div></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    if ($('#p1').value !== $('#p2').value) { $('#m').textContent = 'Passwords do not match'; return; }
    const { error } = await sb.auth.updateUser({ password: $('#p1').value });
    if (error) { $('#m').textContent = error.message; return; }
    await sb.auth.signOut();
    history.replaceState(null, '', location.pathname + '#/');
    toast('Password changed. Please login.');
    render();
  };
}
// "Change password" button in the top bar (when logged in)
function pwModal() {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card sheet" style="max-width:420px"><h2>Change password</h2><form id="pf2"><input id="n1" type="password" placeholder="New password (min 8 characters)" minlength="8" required>
    <input id="n2" type="password" placeholder="Repeat new password" minlength="8" required><p class="err" id="pm"></p>
    <div class="row"><button>Save password</button><button type="button" class="ghost" id="pc">Cancel</button></div></form></div>`;
  document.body.appendChild(m);
  m.querySelector('#pc').onclick = () => m.remove();
  m.querySelector('#pf2').onsubmit = async e => {
    e.preventDefault();
    const a = m.querySelector('#n1').value;
    if (a !== m.querySelector('#n2').value) { m.querySelector('#pm').textContent = 'Passwords do not match'; return; }
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) { m.querySelector('#pm').textContent = error.message; return; }
    m.remove(); toast('Password changed');
  };
}

// Start-a-lecture form: course, module (optional), [lecturer for registry], topic, minutes
function startCard(el, courses, mods, lecs, isReg, done) {
  el.innerHTML = `<h2>Start a lecture</h2><form class="row" id="sf"><select id="co">${courses.map(c => `<option value="${c.id}">${esc(c.code + ' ' + c.name)}</option>`).join('')}</select>
    <select id="mo"></select>${isReg ? '<select id="lc"></select>' : ''}
    <input id="t" placeholder="Topic, e.g. Week 8 (optional)"><input id="mn" type="number" min="1" max="120" value="10" title="Minutes each code stays valid"><button>Start</button></form>
    <p class="mu">The number is how many minutes each code stays valid.</p>`;
  const fill = () => {
    const c = $('#co', el).value;
    $('#mo', el).innerHTML = '<option value="">Module (optional)</option>' + mods.filter(m => m.course_id === c).map(m => `<option value="${m.id}">${esc((m.code ? m.code + ' ' : '') + m.name)}</option>`).join('');
    if (isReg) $('#lc', el).innerHTML = '<option value="">Lecturer: myself (registry)</option>' + lecs.filter(l => l.courses.includes(c)).map(l => `<option value="${l.id}">${esc(l.name)}</option>`).join('');
  };
  $('#co', el).onchange = fill; fill();
  $('#sf', el).onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.rpc('start_session', { p_course: $('#co', el).value, p_title: $('#t', el).value, p_minutes: getMins(), p_module: $('#mo', el).value || null, p_lecturer: isReg ? ($('#lc', el).value || null) : null });
    if (error) return toast(error.message);
    $('#t', el).value = ''; done();
  };
}

// Live sessions: codes, signed-in students; registry can also sign students in late / out early
async function liveSessions(el, isReg, onEnd) {
  const ae = document.activeElement;
  if (el.contains(ae) && ae.tagName === 'INPUT' && ae.value) return;
  const { data: ss = [] } = await sb.from('sessions').select('*,course:courses(code,name),module:modules(name),lecturer:profiles(full_name)').is('ended_at', null).order('created_at', { ascending: false });
  const ids = ss.map(s => s.id), cids = [...new Set(ss.map(s => s.course_id))];
  const [a, e] = ids.length ? await Promise.all([
    sb.from('attendance').select('session_id,checked_in_at,checked_out_at,status,student:profiles(email,full_name,student_no)').in('session_id', ids),
    isReg ? sb.from('enrollments').select('course_id,email,person:people(full_name,student_no)').in('course_id', cids) : Promise.resolve({ data: [] })]) : [{ data: [] }, { data: [] }];
  const att = a.data || [], enr = e.data || [], tm = d => new Date(d).toLocaleTimeString();
  el.innerHTML = ss.map(s => {
    const rows = att.filter(r => r.session_id === s.id).sort((x, y) => x.checked_in_at.localeCompare(y.checked_in_at));
    return `<div class="card live"><div class="row"><h3 class="grow">${esc(lecName(s.course, s.title, s.module))}</h3><span class="badge ok">LIVE · ${rows.length} signed in</span></div>
      ${isReg ? `<div class="mu">Lecturer: ${esc(s.lecturer.full_name)}</div>` : ''}
      <div class="codes"><div><div class="mu">START CODE</div><div class="code">${s.start_code}</div><span class="badge" data-exp="${s.start_expires_at}"></span></div>
      ${s.end_expires_at ? `<div><div class="mu">END CODE (optional)</div><div class="code">${s.end_code}</div><span class="badge" data-exp="${s.end_expires_at}"></span></div>` : ''}</div>
      <div class="row" style="margin:12px 0"><button class="sm ghost" data-a="start" data-id="${s.id}">New start code</button>
      <button class="sm ghost" data-a="end" data-id="${s.id}">${s.end_expires_at ? 'New end code' : 'Show end code (optional)'}</button>
      <button class="sm" data-a="close" data-id="${s.id}">End session</button></div>
      ${isReg ? `<input class="ls" data-q="${s.id}" placeholder="Search late student by name, email or student number"><div data-res="${s.id}"></div>` : ''}
      <details ${rows.length ? 'open' : ''}><summary class="mu">Signed in (${rows.length})</summary>${rows.map(r => `<div class="item"><div class="grow"><b>${esc(r.student.full_name)}</b>
        <div class="mu">${esc(r.student.student_no || '')}${' · in ' + tm(r.checked_in_at) + (r.status === 'late' ? ' (late)' : '') + (r.checked_out_at ? ' · out ' + tm(r.checked_out_at) : '')}</div></div>
        ${isReg && !r.checked_out_at ? `<button class="sm ghost" data-so="${s.id}|${esc(r.student.email)}">Sign out</button>` : ''}</div>`).join('')}</details></div>`;
  }).join('') || '<p class="mu">No live sessions right now.</p>';
  const reload = () => { el.querySelectorAll('input').forEach(i => { i.value = ''; i.blur(); }); liveSessions(el, isReg, onEnd); };
  el.onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.a) {
      const k = b.dataset.a;
      if (k === 'close' && !confirm('End this session? Everyone still signed in will be signed out now.')) return;
      const { error } = k === 'close' ? await sb.rpc('close_session', { p_session: b.dataset.id }) : await sb.rpc('renew_code', { p_session: b.dataset.id, p_kind: k, p_minutes: getMins() });
      if (error) toast(error.message);
      reload(); if (k === 'close' && onEnd) onEnd();
    } else if (b.dataset.si || b.dataset.so) {
      const [sid, em] = (b.dataset.si || b.dataset.so).split('|');
      const { data, error } = await sb.rpc(b.dataset.si ? 'manual_check_in' : 'manual_sign_out', { p_session: sid, p_email: em });
      toast(error ? error.message : data); reload();
    }
  };
  el.querySelectorAll('[data-q]').forEach(inp => inp.oninput = () => {
    const sid = inp.dataset.q, s = ss.find(x => x.id === sid), q = inp.value.trim().toLowerCase();
    const here = new Set(att.filter(r => r.session_id === sid).map(r => r.student.email));
    const hits = q.length < 2 ? [] : enr.filter(x => x.course_id === s.course_id && !here.has(x.email) &&
      (x.email + ' ' + ((x.person && x.person.full_name) || '') + ' ' + ((x.person && x.person.student_no) || '')).toLowerCase().includes(q)).slice(0, 8);
    el.querySelector(`[data-res="${sid}"]`).innerHTML = hits.map(x => `<div class="item"><div class="grow"><b>${esc((x.person && x.person.full_name) || x.email)}</b><div class="mu">${esc(x.email)}</div></div>
      <button class="sm" data-si="${sid}|${esc(x.email)}">Sign in</button></div>`).join('') || (q.length >= 2 ? '<p class="mu">No matching enrolled student (or already signed in).</p>' : '');
  });
}

// Registry: live sessions tab (start any lecture, codes, late sign-in, early sign-out)
async function liveTab(el) {
  const [c, m, cl, pr] = await Promise.all([sb.from('courses').select('id,code,name').order('code'), sb.from('modules').select('id,course_id,code,name'),
    sb.from('course_lecturers').select('course_id,email'), sb.from('profiles').select('id,email,full_name').eq('role', 'lecturer')]);
  const lecs = (pr.data || []).map(p => ({ id: p.id, name: p.full_name, courses: (cl.data || []).filter(x => x.email === p.email).map(x => x.course_id) }));
  el.innerHTML = '<div class="card" id="sc"></div><div id="lv"></div>';
  const live = () => { if ($('#lv')) liveSessions($('#lv'), true); };
  startCard($('#sc', el), c.data || [], m.data || [], lecs, true, live);
  live(); poll = setInterval(live, 15000);
}

// Registry: modules
async function modulesTab(el) {
  const [c, m] = await Promise.all([sb.from('courses').select('id,code,name').order('code'), sb.from('modules').select('*').order('name')]);
  const courses = c.data || [], mods = m.data || [];
  el.innerHTML = `<h2>Modules</h2><p class="mu">Add the modules of each course. Lecturers pick the module when they start a lecture.</p>
    <form class="row" id="mf"><select id="mc">${courses.map(x => `<option value="${x.id}">${esc(x.code + ' ' + x.name)}</option>`).join('')}</select><input id="mk" placeholder="Module code (optional)"><input id="mm" placeholder="Module name" required><button>Add module</button></form>` +
    courses.map(co => `<div class="card"><h3>${esc(co.code + ' ' + co.name)}</h3>${mods.filter(x => x.course_id === co.id).map(x => `<div class="item"><div class="grow">${esc((x.code ? x.code + ' · ' : '') + x.name)}</div><button class="sm ghost" data-dm="${x.id}">Delete</button></div>`).join('') || '<p class="mu">No modules yet.</p>'}</div>`).join('');
  $('#mf', el).onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('modules').insert({ course_id: $('#mc', el).value, code: $('#mk', el).value.trim() || null, name: $('#mm', el).value.trim() });
    error ? toast(error.message) : modulesTab(el);
  };
  el.querySelectorAll('[data-dm]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this module? Past sessions keep their records.')) return;
    const { error } = await sb.from('modules').delete().eq('id', b.dataset.dm);
    error ? toast(error.message) : modulesTab(el);
  });
}

// Upcoming panel (cards with image, details, video)
function videoHtml(u) {
  if (!u) return '';
  const y = u.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  return y ? `<div style="aspect-ratio:16/9;margin:12px 0"><iframe src="https://www.youtube.com/embed/${y[1]}" style="width:100%;height:100%;border:0;border-radius:12px" allowfullscreen></iframe></div>`
    : `<video src="${esc(u)}" controls playsinline style="width:100%;border-radius:12px;margin:12px 0"></video>`;
}
const evDate = d => new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
function eventModal(e) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card sheet" style="max-width:640px"><div class="row"><h2 class="grow">${esc(e.title)}</h2><button class="sm ghost" id="x">Close</button></div>
    <p><span class="badge">${e.kind}</span> <span class="mu">${evDate(e.starts_at)}${e.location ? ' · ' + esc(e.location) : ''}</span></p>
    ${e.image_url ? `<img src="${esc(e.image_url)}" alt="" style="width:100%;border-radius:12px">` : ''}${videoHtml(e.video_url)}<p style="white-space:pre-wrap">${esc(e.details)}</p></div>`;
  document.body.appendChild(m);
  m.querySelector('#x').onclick = () => m.remove(); m.onclick = ev => { if (ev.target === m) m.remove(); };
}
async function eventsPanel(el, emptyMsg) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const { data = [] } = await sb.from('events').select('*').gte('starts_at', d.toISOString()).order('starts_at').limit(20);
  if (!el || !data.length) { if (el) el.innerHTML = emptyMsg ? `<p class="mu">${emptyMsg}</p>` : ''; return; }
  el.innerHTML = `<h2 style="margin-top:18px">Upcoming</h2><div class="evrow">${data.map(e => `<div class="evc" data-ev="${e.id}">${e.image_url ? `<img src="${esc(e.image_url)}" alt="">` : '<div class="evph"></div>'}
    <div class="evb"><span class="badge" style="align-self:flex-start">${e.kind}</span><b>${esc(e.title)}</b><div class="mu">${evDate(e.starts_at)}</div></div></div>`).join('')}</div>`;
  el.querySelectorAll('[data-ev]').forEach(c => c.onclick = () => eventModal(data.find(x => x.id === c.dataset.ev)));
}

// Registry: manage upcoming courses / sessions / workshops
async function eventsTab(el) {
  const { data = [] } = await sb.from('events').select('*').order('starts_at', { ascending: false });
  el.innerHTML = `<h2>Upcoming courses, sessions and workshops</h2><p class="mu">Shown on the home page and in the student and lecturer portals until their date has passed.</p>
    <form id="ef"><div class="row"><select id="ek"><option value="workshop">Workshop</option><option value="course">Course</option><option value="session">Session</option></select><input id="et" placeholder="Title" required><input id="ed" type="datetime-local" required></div>
    <input id="eo" placeholder="Location (optional)"><textarea id="ex" rows="3" placeholder="Details"></textarea>
    <div class="row"><label class="mu">Image<input id="fi" type="file" accept="image/*"></label><label class="mu">Video file (small mp4)<input id="fv" type="file" accept="video/*"></label></div>
    <input id="eu" placeholder="...or paste a YouTube or video link (optional)"><button>Add to panel</button></form><div id="el2" style="margin-top:14px"></div>`;
  $('#el2', el).innerHTML = data.map(e => `<div class="item"><div class="grow"><b>${esc(e.title)}</b> <span class="badge">${e.kind}</span> ${new Date(e.starts_at) < new Date() ? '<span class="badge">Past</span>' : ''}<div class="mu">${evDate(e.starts_at)}</div></div><button class="sm ghost" data-de="${e.id}">Delete</button></div>`).join('') || '<p class="mu">Nothing added yet.</p>';
  el.querySelectorAll('[data-de]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this item?')) return;
    const { error } = await sb.from('events').delete().eq('id', b.dataset.de);
    error ? toast(error.message) : eventsTab(el);
  });
  $('#ef', el).onsubmit = async e => {
    e.preventDefault(); const btn = e.submitter; btn.disabled = true; toast('Uploading, please wait…');
    const up = async f => {
      if (!f) return null;
      const p = Date.now() + '-' + f.name.replace(/[^\w.-]/g, '_');
      const { error } = await sb.storage.from('events').upload(p, f, { contentType: f.type });
      if (error) throw error;
      return sb.storage.from('events').getPublicUrl(p).data.publicUrl;
    };
    try {
      const img = await up($('#fi', el).files[0]);
      const vid = (await up($('#fv', el).files[0])) || $('#eu', el).value.trim() || null;
      const { error } = await sb.from('events').insert({ kind: $('#ek', el).value, title: $('#et', el).value.trim(), details: $('#ex', el).value, starts_at: new Date($('#ed', el).value).toISOString(), location: $('#eo', el).value.trim() || null, image_url: img, video_url: vid });
      if (error) throw error;
      eventsTab(el);
    } catch (x) { toast(x.message); btn.disabled = false; }
  };
}

// Registry: set a temporary password for a student or lecturer (no email, no limits)
async function pwdTab(el) {
  const { data = [] } = await sb.from('people').select('email,full_name,student_no,role').neq('role', 'registry').order('full_name');
  el.innerHTML = `<h2>Reset a password (no email needed)</h2><p class="mu">Use this when someone cannot get the reset email. Set a temporary password, tell the person privately, and ask them to change it with the "Change password" button after logging in.</p>
    <input id="pq" placeholder="Search by name, email or student number"><div id="pr"></div>`;
  const tmp = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => a[b % a.length]).join(''); };
  const draw = () => {
    const q = $('#pq', el).value.trim().toLowerCase();
    $('#pr', el).innerHTML = q.length < 2 ? '' : data.filter(p => (p.full_name + ' ' + p.email + ' ' + (p.student_no || '')).toLowerCase().includes(q)).slice(0, 8)
      .map(p => `<div class="item"><div class="grow"><b>${esc(p.full_name)}</b><div class="mu">${esc(p.email)} · ${p.role}</div></div><button class="sm" data-rp="${esc(p.email)}">Set temporary password</button></div>`).join('') || '<p class="mu">No match.</p>';
    el.querySelectorAll('[data-rp]').forEach(b => b.onclick = async () => {
      const pw = prompt('Temporary password for ' + b.dataset.rp + ' (min 8 characters). You can edit this suggestion:', tmp());
      if (!pw) return;
      if (pw.length < 8) return toast('Password must be at least 8 characters');
      const { data: r, error } = await sb.rpc('registry_set_password', { p_email: b.dataset.rp, p_password: pw });
      toast(error ? error.message : r + '. Tell them: ' + pw);
    });
  };
  $('#pq', el).oninput = draw;
}


// ================= App layout: top bar, bottom navigation, notifications =================
const rmNav = () => { const n = document.getElementById('bn'); if (n) n.remove(); };
const IC = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  user: '<svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  users: '<svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  list: '<svg viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  live: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>',
  key: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M10.85 12.15L19 4"/><path d="M18 5l3 3"/><path d="M15 8l3 3"/></svg>' };
const BELL = '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
const ini = n => (n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const t12 = t => { const [h, m] = String(t).split(':').map(Number); return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };
const dFmt = d => new Date(d + 'T00:00:00').toLocaleDateString([], { dateStyle: 'medium' });
const ring = (pct, size = 116) => {
  pct = Math.max(0, Math.min(100, pct)); const h = size / 2, r = h - 10, c = 2 * Math.PI * r;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${h}" cy="${h}" r="${r}" fill="none" stroke="#1E3A63" stroke-width="10"/>
    <circle cx="${h}" cy="${h}" r="${r}" fill="none" stroke="#B3CFE5" stroke-width="10" stroke-linecap="round" stroke-dasharray="${c * pct / 100} ${c}" transform="rotate(-90 ${h} ${h})"/>
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="#F6FAFD" font-size="${size / 4.2}" font-weight="800">${pct}%</text></svg>`;
};

// Notifications (built from upcoming events; nothing extra stored)
async function getNotifs(me, p) {
  const out = [], now = new Date(), in30 = new Date(now.getTime() + 30 * 864e5);
  const ev = await sb.from('events').select('title,kind,starts_at,created_at').gte('starts_at', now.toISOString()).lte('starts_at', in30.toISOString()).order('created_at', { ascending: false }).limit(10);
  (ev.data || []).forEach(e => out.push({ t: 'New ' + e.kind + ': ' + e.title, s: evDate(e.starts_at), ts: new Date(e.created_at).getTime() }));
  return out.sort((a, b) => b.ts - a.ts);
}
const seenKey = me => 'nt_' + me.id;
async function notifModal(me, p) {
  const items = await getNotifs(me, p);
  try { localStorage.setItem(seenKey(me), Date.now()); } catch (x) {}
  const dot = topEl.querySelector('.bell i'); if (dot) dot.hidden = true;
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card sheet" style="max-width:520px"><div class="row"><h2 class="grow">Notifications</h2><button class="sm ghost" id="x">Close</button></div>
    ${items.map(i => `<div class="item"><div class="grow"><b>${esc(i.t)}</b><div class="mu">${esc(i.s)}</div></div></div>`).join('') || '<p class="mu">You are all caught up.</p>'}</div>`;
  document.body.appendChild(m);
  m.querySelector('#x').onclick = () => m.remove(); m.onclick = ev => { if (ev.target === m) m.remove(); };
}
setTop = function (me, p) {
  topEl.innerHTML = `<a href="#/"><img class="logo" src="icon-192.png" alt="Pearlbay"></a><div class="grow"><b>${portals[p]}</b><small>${esc(me.full_name)}</small></div>`;
  const bell = document.createElement('button'); bell.className = 'bell'; bell.title = 'Notifications'; bell.innerHTML = BELL + '<i hidden></i>';
  bell.onclick = () => notifModal(me, p);
  const av = document.createElement('button'); av.className = 'av'; av.title = 'Profile'; av.textContent = ini(me.full_name);
  av.onclick = () => window.goTab && window.goTab('prf');
  topEl.append(bell, av);
  getNotifs(me, p).then(items => {
    let seen = 0; try { seen = +localStorage.getItem(seenKey(me)) || 0; } catch (x) {}
    const i = bell.querySelector('i'); if (i && items.some(n => n.ts > seen)) i.hidden = false;
  }).catch(() => {});
};

// Portal shell with bottom navigation. A tab with hidden:true is reachable (goTab) but has no nav button;
// back:'id' adds a back button; nav:'id' says which nav button stays highlighted.
function shell(me, p, tabs, start) {
  setTop(me, p); rmNav();
  app.innerHTML = '<div id="pg"></div>';
  const nav = document.createElement('nav'); nav.id = 'bn'; nav.className = 'bn';
  nav.innerHTML = tabs.filter(t => !t.hidden).map(t => `<button data-n="${t.id}">${IC[t.icon]}<span>${t.label}</span></button>`).join('');
  document.body.appendChild(nav);
  const open = id => {
    clearInterval(poll);
    const t = tabs.find(x => x.id === id) || tabs[0];
    nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.n === (t.nav || t.id)));
    const el = $('#pg'); el.innerHTML = '';
    if (t.back) {
      el.innerHTML = `<button class="ghost sm" id="bk">← ${esc(tabs.find(x => x.id === t.back).label)}</button><div id="pb" style="margin-top:6px"></div>`;
      $('#bk', el).onclick = () => open(t.back); t.fn($('#pb', el));
    } else t.fn(el);
    window.scrollTo(0, 0);
  };
  nav.onclick = e => { const b = e.target.closest('button'); if (b) open(b.dataset.n); };
  window.goTab = open; open(start || tabs[0].id);
}

function profilePage(el, me) {
  el.innerHTML = `<div class="card" style="text-align:center"><div class="pav">${ini(me.full_name)}</div><h2>${esc(me.full_name)}</h2>
    <p class="mu">${esc(me.role)}${me.student_no ? ' · ' + esc(me.student_no) : ''}</p><p class="mu">${esc(me.email)}</p></div>
    <div class="card"><button class="ghost" id="pcp" style="width:100%;margin-bottom:10px">Change password</button><button id="pso" style="width:100%">Log out</button></div>
    ${isStandalone() ? '' : `<div class="card"><h3>Pearlbay app</h3><p class="mu">Put Attendance on your home screen so it opens like a normal app.</p>${installBtn(true)}</div>`}`;
  $('#pcp', el).onclick = pwModal;
  $('#pso', el).onclick = async () => { rmNav(); await sb.auth.signOut(); render(); };
}

// ---------- Home page ----------
home = function () {
  rmNav(); topEl.innerHTML = '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  app.innerHTML = `<div class="hero"><img class="logo" src="icon-192.png" alt="Pearlbay"><div class="brand">Attendance Management System</div><h1>Pearlbay Institute</h1><p class="tag">Track • Manage • Excel</p>
    <p>Sign in to lectures with a short code. Fast, simple and recorded automatically.</p>${installBtn(false)}
    ${isStandalone() ? '' : `<p class="mu" style="margin:0;font-size:.8rem;color:#b3cfe5">${ios ? 'iPhone: tap Download app for the 3 quick steps.' : 'Works on Android, iPhone and computers. No app store needed.'}</p>`}</div>
    <div class="portals">${[
      ['student', '🎓', 'Students', 'Join live sessions, see your timetable and track your attendance'],
      ['lecturer', '📖', 'Lecturers', 'Start sessions, share codes, manage modules and see attendance reports'],
      ['registry', '🏛️', 'Registry', 'Manage people, courses, timetable, events and all records']]
      .map(([k, i, t, d]) => `<a class="portal" href="#/${k}"><span class="ico">${i}</span><b>${t}</b><span class="mu">${d}</span></a>`).join('')}</div><div id="ev"></div>`;
  eventsPanel($('#ev'));
};

// ---------- Timetable helpers ----------
function ttList(rows) {
  if (!rows || !rows.length) return '<p class="mu">No timetable yet.</p>';
  const s = rows.slice().sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
  return s.map((r, i) => `<div class="tt"><div class="dy">${i && s[i - 1].weekday === r.weekday ? '' : DAYS[r.weekday]}</div><div class="grow"><b>${esc(r.course.code + ' ' + r.course.name)}${r.module ? ' · ' + esc(r.module.name) : ''}</b>
    <div class="mu">${t12(r.start_time)} – ${t12(r.end_time)}${r.room ? ' · ' + esc(r.room) : ''}${r.lecturer_name ? ' · ' + esc(r.lecturer_name) : ''}${r.weeks ? ' · Wk ' + esc(r.weeks) : ''}</div></div></div>`).join('');
}
function nextClass(rows) {
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  let best = null;
  rows.forEach(r => {
    const [h, m] = r.start_time.split(':').map(Number), [eh, em] = r.end_time.split(':').map(Number), sm = h * 60 + m, endMin = eh * 60 + em, wd = r.weekday % 7;
    for (let d = 0; d < 8; d++) {
      if ((now.getDay() + d) % 7 !== wd) continue;
      if (d === 0 && endMin <= nowMin) continue;
      const score = d * 1440 + sm;
      if (!best || score < best.score) best = { r, score, when: d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : DAYS[r.weekday] };
      break;
    }
  });
  return best;
}

// ---------- Student ----------
async function stuHome(el, me) {
  const [rep, en] = await Promise.all([
    sb.rpc('my_report', { p_from: null, p_to: null }),
    sb.from('enrollments').select('course_id').eq('email', me.email)]);
  const r = rep.data || [], att = r.reduce((a, x) => a + +x.attended, 0), tot = r.reduce((a, x) => a + +x.total, 0), pct = tot ? Math.round(att * 100 / tot) : 0;
  const ids = (en.data || []).map(x => x.course_id);
  let nx = null;
  if (ids.length) { const t = await sb.from('timetable').select('*,course:courses(code,name),module:modules(name)').in('course_id', ids); nx = nextClass(t.data || []); }
  el.innerHTML = `<h1 class="wl">Welcome, ${esc((me.full_name || '').split(' ')[0])}!</h1><p class="mu">Keep going towards your goals</p>
    <div class="card hcard">${ring(pct)}<div><b style="font-size:1.1rem">Overall attendance</b><div class="mu">${!tot ? 'No lectures yet' : pct >= PASS_MARK ? 'Looking good' : 'Needs attention'}</div></div></div>
    <div class="stats"><div class="st"><b>${att}</b><span>Present</span></div><div class="st"><b style="color:var(--bad)">${tot - att}</b><span>Absent</span></div><div class="st"><b>${r.length}</b><span>Courses</span></div></div>
    ${nx ? `<div class="card next"><div class="mu">Next class</div><b>${esc(nx.r.course.code + ' ' + nx.r.course.name)}</b><div class="mu">${nx.when}, ${t12(nx.r.start_time)}${nx.r.room ? ' · ' + esc(nx.r.room) : ''}</div><button class="ghost sm" id="vt" style="margin-top:8px">View timetable</button></div>` : ''}
    <div class="card"><h2>Join live session</h2><p class="mu">Enter the 6-character code shown by your lecturer. Use the start code when the lecture begins and the end code when it finishes. Codes expire after a few minutes.</p>
    <input id="c" class="bigin" placeholder="······" maxlength="6" autocomplete="off" autocapitalize="characters">
    <div class="row"><button id="in">Sign in to lecture</button><button id="outb" class="ghost">Sign out of lecture</button></div><p id="m"></p></div><div id="ev"></div>`;
  const go = fn => async () => {
    const { data, error } = await sb.rpc(fn, { p_code: $('#c', el).value });
    if (error) { $('#m', el).className = 'err'; $('#m', el).textContent = error.message; return; }
    const msg = (fn === 'check_in' ? '✓ Signed in to ' : '✓ Signed out of ') + data;
    await stuHome(el, me); $('#m', el).className = 'ok'; $('#m', el).textContent = msg;
  };
  $('#in', el).onclick = go('check_in'); $('#outb', el).onclick = go('check_out');
  if ($('#vt', el)) $('#vt', el).onclick = () => window.goTab('tt');
  eventsPanel($('#ev', el));
}
async function stuTT(el, me) {
  const { data: en = [] } = await sb.from('enrollments').select('course:courses(id,code,name)').eq('email', me.email);
  const courses = en.map(x => x.course).filter(Boolean), ids = courses.map(c => c.id);
  const [t, m] = ids.length ? await Promise.all([
    sb.from('timetable').select('*,course:courses(code,name),module:modules(name)').in('course_id', ids),
    sb.from('modules').select('course_id,code,name').in('course_id', ids)]) : [{ data: [] }, { data: [] }];
  el.innerHTML = `<div class="card"><h2>My timetable</h2>${ttList(t.data)}</div>
    <div class="card"><h2>My courses</h2>${courses.map(c => `<div class="item"><div class="grow"><b>${esc(c.code + ' ' + c.name)}</b>
      <div class="mu">${(m.data || []).filter(x => x.course_id === c.id).map(x => esc(x.name)).join(' · ') || 'No modules yet'}</div></div></div>`).join('') || '<p class="mu">You are not enrolled in any course yet.</p>'}</div>`;
}
async function stuAtt(el) {
  el.innerHTML = `<div class="card"><h2>Academic reports</h2><p class="mu">Below ${PASS_MARK}% is marked red.</p>
    <div class="row"><select id="rc"><option value="">All courses</option></select><label class="mu">From<input id="d1" type="date"></label><label class="mu">To<input id="d2" type="date"></label><button class="sm" id="rg">Show</button></div>
    <div id="mr"></div><div class="row" style="margin-top:10px"><button class="ghost sm" id="rcsv">Export CSV</button><button class="ghost sm" id="rprt">Print / PDF</button></div></div>
    <div class="card"><h2>My lectures</h2><div id="h"></div></div>`;
  let data = [], filled = false;
  const view = () => { const c = $('#rc', el).value; return data.filter(r => !c || r.course === c); };
  const pc = r => r.total ? Math.round(r.attended * 100 / r.total) : 0;
  const draw = () => {
    $('#mr', el).innerHTML = view().map(r => { const pct = pc(r);
      return `<div class="item"><div class="grow"><b>${esc(r.course)}</b><div class="bar"><i style="width:${pct}%"></i></div><div class="mu">${r.attended} of ${r.total} lectures</div></div><span class="badge ${pct < PASS_MARK ? 'bad' : 'ok'}">${pct}%</span></div>`; }).join('') || '<p class="mu">Nothing to show yet.</p>';
  };
  const run = async () => {
    const [x, y] = dr(el);
    const r = await sb.rpc('my_report', { p_from: x, p_to: y });
    if (r.error) return toast(r.error.message);
    data = r.data || [];
    if (!filled) { filled = true; $('#rc', el).insertAdjacentHTML('beforeend', data.map(d => `<option value="${esc(d.course)}">${esc(d.course)}</option>`).join('')); }
    draw();
  };
  const head = ['Course', 'Attended', 'Total lectures', 'Percent'], cells = r => [r.course, r.attended, r.total, pc(r) + '%'];
  $('#rg', el).onclick = run; $('#rc', el).onchange = draw; run();
  $('#rcsv', el).onclick = () => csvDownload('my_attendance.csv', [head].concat(view().map(cells)));
  $('#rprt', el).onclick = () => printTable('My attendance report', head, view().map(cells));
  const { data: h = [] } = await sb.rpc('my_history');
  $('#h', el).innerHTML = h.map(r => `<div class="item"><div class="grow"><b>${esc(r.lecture)}</b><div class="mu">${esc(r.lecturer)} · ${fmt(r.checked_in_at)}</div></div>
    <span class="badge ${r.checked_out_at ? 'ok' : ''}">${r.checked_out_at ? 'Completed' : 'Signed in'}</span></div>`).join('') || '<p class="mu">No attendance yet.</p>';
}
studentView = async function (me) {
  shell(me, 'student', [
    { id: 'home', label: 'Home', icon: 'home', fn: el => stuHome(el, me) },
    { id: 'tt', label: 'Timetable', icon: 'cal', fn: el => stuTT(el, me) },
    { id: 'att', label: 'Reports', icon: 'chart', fn: stuAtt },
    { id: 'prf', label: 'Profile', icon: 'user', fn: el => profilePage(el, me) }]);
};

// ---------- Lecturer ----------
async function lecHome(el, me, courses) {
  el.innerHTML = `<h1 class="wl">Welcome, ${esc((me.full_name || '').split(' ')[0])}!</h1><p class="mu">Here is your class overview.</p>
    <div class="stats"><div class="st"><b>${courses.length}</b><span>Courses</span></div><div class="st"><b id="nl">…</b><span>Live now</span></div><div class="st"><b id="ns">…</b><span>Students</span></div></div>
    <div class="card" id="sc"></div><div id="lv"></div><div id="ev"></div>`;
  const live = async () => { await liveSessions($('#lv', el), false, () => {}); const n = $('#nl', el); if (n) n.textContent = el.querySelectorAll('#lv .live').length; };
  if (courses.length) {
    const { data: mods = [] } = await sb.from('modules').select('id,course_id,code,name').in('course_id', courses.map(c => c.id));
    if (!$('#sc', el)) return;
    startCard($('#sc', el), courses, mods, [], false, live);
  } else $('#sc', el).innerHTML = '<h2>Start a lecture</h2><p class="mu">No courses assigned to you yet. Ask the registry.</p>';
  live(); poll = setInterval(live, 15000); eventsPanel($('#ev', el));
  const { data: en = [] } = courses.length ? await sb.from('enrollments').select('email').in('course_id', courses.map(c => c.id)) : {};
  if ($('#ns', el)) $('#ns', el).textContent = new Set(en.map(x => x.email)).size;
}
async function lecCourses(el, me, courses) {
  if (!courses.length) { el.innerHTML = '<div class="card"><h2>My courses</h2><p class="mu">No courses assigned to you yet. Ask the registry.</p></div>'; return; }
  const ids = courses.map(c => c.id);
  const [m, en, t] = await Promise.all([
    sb.from('modules').select('id,course_id,code,name').in('course_id', ids).order('name'),
    sb.from('enrollments').select('course_id,email,person:people(full_name,student_no)').in('course_id', ids),
    sb.from('timetable').select('*,course:courses(code,name),module:modules(name)').eq('lecturer_email', me.email)]);
  const mods = m.data || [], enr = en.data || [];
  el.innerHTML = `<div class="card"><h2>My weekly timetable</h2>${ttList(t.data)}</div>` + courses.map(c => {
    const es = enr.filter(x => x.course_id === c.id).sort((a, b) => ((a.person && a.person.student_no) || '').localeCompare((b.person && b.person.student_no) || ''));
    return `<div class="card"><h3>${esc(c.code + ' ' + c.name)}</h3><div class="mu">${es.length} student(s)</div>
      <div class="mu" style="margin-top:10px">Modules</div>
      ${mods.filter(x => x.course_id === c.id).map(x => `<div class="item"><div class="grow">${esc((x.code ? x.code + ' · ' : '') + x.name)}</div><button class="sm ghost" data-dm="${x.id}">Delete</button></div>`).join('') || '<p class="mu">No modules yet.</p>'}
      <form class="row" data-mf="${c.id}"><input data-mk placeholder="Module code (optional)"><input data-mn placeholder="Module name" required><button class="sm">+ Add module</button></form>
      <details style="margin-top:8px"><summary class="mu">Student list (${es.length})</summary><input data-sq="${c.id}" placeholder="Search students"><div data-sl="${c.id}"></div></details></div>`;
  }).join('');
  el.querySelectorAll('[data-mf]').forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('modules').insert({ course_id: f.dataset.mf, code: f.querySelector('[data-mk]').value.trim() || null, name: f.querySelector('[data-mn]').value.trim() });
    error ? toast(error.message) : lecCourses(el, me, courses);
  });
  el.querySelectorAll('[data-dm]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this module? Past sessions keep their records.')) return;
    const { error } = await sb.from('modules').delete().eq('id', b.dataset.dm);
    error ? toast(error.message) : lecCourses(el, me, courses);
  });
  el.querySelectorAll('[data-sq]').forEach(inp => {
    const id = inp.dataset.sq, box = el.querySelector(`[data-sl="${id}"]`);
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      box.innerHTML = enr.filter(x => x.course_id === id && ((x.email + ' ' + ((x.person && x.person.full_name) || '') + ' ' + ((x.person && x.person.student_no) || '')).toLowerCase().includes(q)))
        .slice(0, 100).map(x => `<div class="item"><div class="grow"><b>${esc((x.person && x.person.full_name) || x.email)}</b><div class="mu">${esc((x.person && x.person.student_no) || '')}</div></div></div>`).join('') || '<p class="mu">No students found.</p>';
    };
    inp.oninput = draw; draw();
  });
}
lecturerView = async function (me) {
  const { data: cl = [] } = await sb.from('course_lecturers').select('course:courses(id,code,name)').eq('email', me.email);
  const courses = cl.map(x => x.course).filter(Boolean);
  shell(me, 'lecturer', [
    { id: 'home', label: 'Home', icon: 'home', fn: el => lecHome(el, me, courses) },
    { id: 'crs', label: 'Courses', icon: 'book', fn: el => lecCourses(el, me, courses) },
    { id: 'shs', label: 'Sheets', icon: 'list', fn: el => { el.innerHTML = '<div class="card"><h2>Daily attendance sheets</h2><div id="sh"></div></div><div class="card"><h2>All records</h2><div id="r"></div></div>'; sheets($('#sh', el), false); records($('#r', el), false); } },
    { id: 'rpt', label: 'Reports', icon: 'chart', fn: el => { el.innerHTML = '<div class="card"><h2>Attendance report</h2><div id="rp"></div></div>'; report($('#rp', el), courses); } },
    { id: 'prf', label: 'Profile', icon: 'user', fn: el => profilePage(el, me) }]);
};

// ---------- Registry ----------
async function dashTab(el) {
  const cnt = (t, f) => { let q = sb.from(t).select('*', { count: 'exact', head: true }); if (f) q = f(q); return q.then(r => r.count || 0); };
  const [st, lc, cs, lv] = await Promise.all([cnt('people', q => q.eq('role', 'student')), cnt('people', q => q.eq('role', 'lecturer')), cnt('courses'), cnt('sessions', q => q.is('ended_at', null))]);
  const { data: rs = [] } = await sb.from('sessions').select('created_at,title,course:courses(code,name),module:modules(name),lecturer:profiles(full_name),attendance(count)').order('created_at', { ascending: false }).limit(6);
  el.innerHTML = `<h2>Registry dashboard</h2><div class="stats" style="grid-template-columns:repeat(2,1fr)"><div class="st"><b>${st}</b><span>Students</span></div><div class="st"><b>${lc}</b><span>Lecturers</span></div>
    <div class="st"><b>${cs}</b><span>Courses</span></div><div class="st"><b>${lv}</b><span>Live now</span></div></div>
    <h3>Recent sessions</h3>` +
    (rs.map(s => `<div class="item"><div class="grow"><b>${esc(lecName(s.course, s.title, s.module))}</b><div class="mu">${new Date(s.created_at).toLocaleString()} · ${esc(s.lecturer.full_name)}</div></div><span class="badge">${s.attendance[0].count} present</span></div>`).join('') || '<p class="mu">No sessions yet.</p>');
}
async function ttTab(el) {
  const [c, cl, m, t] = await Promise.all([
    sb.from('courses').select('id,code,name').order('code'),
    sb.from('course_lecturers').select('course_id,email,person:people(full_name)'),
    sb.from('modules').select('id,course_id,code,name'),
    sb.from('timetable').select('*,course:courses(code,name),module:modules(name)').order('weekday').order('start_time')]);
  const courses = c.data || [], links = cl.data || [], mods = m.data || [], rows = t.data || [];
  el.innerHTML = `<h2>Timetable and weekly lecturer assignment</h2><p class="mu">Students and lecturers see these on their Timetable and Courses pages.</p>
    <form id="tf"><div class="row"><select id="tc">${courses.map(x => `<option value="${x.id}">${esc(x.code + ' ' + x.name)}</option>`).join('')}</select><select id="tm"></select><select id="tl"></select></div>
    <div class="row"><select id="td">${[1, 2, 3, 4, 5, 6, 7].map(d => `<option value="${d}">${['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][d]}</option>`).join('')}</select>
      <label class="mu">Start<input id="ts" type="time" required></label><label class="mu">End<input id="te" type="time" required></label></div>
    <div class="row"><input id="tr" placeholder="Room (optional)"><input id="tw" placeholder="Weeks, e.g. 1-4 (optional)"><button>Add to timetable</button></div></form>
    <h3 style="margin-top:16px">Current timetable</h3>
    ${rows.map(r => `<div class="item"><div class="grow"><b>${DAYS[r.weekday]} ${t12(r.start_time)} – ${t12(r.end_time)}</b><div class="mu">${esc(r.course.code + ' ' + r.course.name)}${r.module ? ' · ' + esc(r.module.name) : ''} · ${esc(r.lecturer_name || 'No lecturer')}${r.room ? ' · ' + esc(r.room) : ''}${r.weeks ? ' · Wk ' + esc(r.weeks) : ''}</div></div><button class="sm ghost" data-dt="${r.id}">Delete</button></div>`).join('') || '<p class="mu">Nothing added yet.</p>'}`;
  if (!courses.length) { $('#tf', el).outerHTML = '<p class="mu">Add a course first.</p>'; return; }
  const fill = () => {
    const id = $('#tc', el).value;
    $('#tm', el).innerHTML = '<option value="">Module (optional)</option>' + mods.filter(x => x.course_id === id).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
    $('#tl', el).innerHTML = '<option value="">Lecturer (optional)</option>' + links.filter(x => x.course_id === id).map(x => `<option value="${esc(x.email)}" data-n="${esc((x.person && x.person.full_name) || x.email)}">${esc((x.person && x.person.full_name) || x.email)}</option>`).join('');
  };
  $('#tc', el).onchange = fill; fill();
  $('#tf', el).onsubmit = async e => {
    e.preventDefault();
    if ($('#te', el).value <= $('#ts', el).value) return toast('End time must be after the start time');
    const lo = $('#tl', el).selectedOptions[0];
    const { error } = await sb.from('timetable').insert({ course_id: $('#tc', el).value, module_id: $('#tm', el).value || null, lecturer_email: $('#tl', el).value || null, lecturer_name: $('#tl', el).value ? lo.dataset.n : null,
      weekday: +$('#td', el).value, start_time: $('#ts', el).value, end_time: $('#te', el).value, room: $('#tr', el).value.trim() || null, weeks: $('#tw', el).value.trim() || null });
    error ? toast(error.message) : ttTab(el);
  };
  el.querySelectorAll('[data-dt]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this timetable entry?')) return;
    const { error } = await sb.from('timetable').delete().eq('id', b.dataset.dt);
    error ? toast(error.message) : ttTab(el);
  });
}
async function moreTab(el) {
  const items = [['tt', 'cal', 'Timetable'], ['shs', 'list', 'Daily sheets'], ['rec', 'check', 'All records'], ['rpt', 'chart', 'Reports'], ['mod', 'book', 'Modules'], ['evt', 'cal', 'Upcoming events'], ['pwd', 'key', 'Passwords'], ['prf', 'user', 'Profile']];
  el.innerHTML = `<h2 class="wl">More</h2><div class="more">${items.map(([id, ic, label]) => `<button data-go="${id}">${IC[ic]}<b>${label}</b></button>`).join('')}</div>`;
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => window.goTab(b.dataset.go));
}
registryView = function (me) {
  const wrap = fn => el => { el.innerHTML = '<div class="card" id="tc"></div>'; return fn($('#tc', el)); };
  const sub = { hidden: true, nav: 'more', back: 'more' };
  shell(me, 'registry', [
    { id: 'home', label: 'Home', icon: 'home', fn: wrap(dashTab) },
    { id: 'liv', label: 'Live', icon: 'live', fn: liveTab },
    { id: 'ppl', label: 'People', icon: 'users', fn: wrap(peopleTab) },
    { id: 'crs', label: 'Courses', icon: 'book', fn: wrap(coursesTab) },
    { id: 'more', label: 'More', icon: 'menu', fn: moreTab },
    { id: 'tt', ...sub, fn: wrap(ttTab) },
    { id: 'shs', ...sub, fn: el => { el.innerHTML = '<div class="card"><h2>Daily attendance sheets</h2><div id="sh"></div></div>'; sheets($('#sh', el), true); } },
    { id: 'rec', ...sub, fn: wrap(el => records(el, true)) },
    { id: 'rpt', ...sub, fn: el => { el.innerHTML = '<div class="card"><h2>Attendance report</h2><div id="rp"></div></div>'; sb.from('courses').select('id,code,name').order('code').then(r => report($('#rp', el), r.data || [])); } },
    { id: 'mod', ...sub, fn: wrap(modulesTab) },
    { id: 'evt', ...sub, fn: wrap(eventsTab) },
    { id: 'pwd', ...sub, fn: wrap(pwdTab) },
    { id: 'prf', ...sub, fn: el => profilePage(el, me) }]);
};


// ================= People: add / remove students, enrol in several courses, CSV import with courses =================
function parseCsv(t) {
  t = t.replace(/^﻿/, ''); const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.map(r => r.map(x => x.trim()));
}
const CSV_TEMPLATE = 'email,full name,student no,role,courses\nexample.student1@example.com,Example Student One,IIT2026001,student,5COSC019;5COSC020\nexample.student2@example.com,Example Student Two,IIT2026002,student,5COSC019\nexample.lecturer@example.com,Example Lecturer,,lecturer,\n';
const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

function enrolModal(p, courses, current, done) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card sheet" style="max-width:460px"><div class="row"><h2 class="grow">Courses</h2><button class="sm ghost" id="x">Close</button></div>
    <p class="mu"><b>${esc(p.full_name)}</b> can be enrolled in as many courses as needed.</p>
    <div>${courses.map(c => `<label class="item" style="cursor:pointer"><input type="checkbox" value="${c.id}" ${current.has(c.id) ? 'checked' : ''} style="width:auto;margin:0"><span class="grow">${esc(c.code + ' ' + c.name)}</span></label>`).join('') || '<p class="mu">No courses yet. Add courses first.</p>'}</div>
    <button id="sv" style="width:100%;margin-top:12px">Save</button></div>`;
  document.body.appendChild(m);
  m.querySelector('#x').onclick = () => m.remove(); m.onclick = ev => { if (ev.target === m) m.remove(); };
  m.querySelector('#sv').onclick = async () => {
    const now = new Set([...m.querySelectorAll('input:checked')].map(i => i.value));
    const add = [...now].filter(id => !current.has(id)), del = [...current].filter(id => !now.has(id));
    if (add.length) { const { error } = await sb.from('enrollments').upsert(add.map(id => ({ course_id: id, email: p.email }))); if (error) return toast(error.message); }
    for (const id of del) { const { error } = await sb.from('enrollments').delete().eq('course_id', id).eq('email', p.email); if (error) return toast(error.message); }
    m.remove(); toast('Courses updated'); done();
  };
}

peopleTab = async function (el) {
  el.innerHTML = '<h2>People</h2><p class="mu">Loading…</p>';
  let people, enr, courses;
  try {
    [people, enr, courses] = await Promise.all([
      fetchAll((a, b) => sb.from('people').select('*').order('role').order('full_name').order('email').range(a, b)),
      fetchAll((a, b) => sb.from('enrollments').select('course_id,email').order('email').order('course_id').range(a, b)),
      sb.from('courses').select('id,code,name').order('code').then(r => r.data || [])]);
  } catch (e) { el.innerHTML = `<h2>People</h2><p class="err">${esc(e.message)}</p>`; return; }
  const cById = new Map(courses.map(c => [c.id, c])), byEmail = new Map();
  enr.forEach(x => { if (!byEmail.has(x.email)) byEmail.set(x.email, new Set()); byEmail.get(x.email).add(x.course_id); });
  const nS = people.filter(p => p.role === 'student').length, nL = people.filter(p => p.role === 'lecturer').length;
  el.innerHTML = `<h2>People</h2><p class="mu">${nS} students, ${nL} lecturers. Add everyone here. They activate their own account with this email. A student can be in several courses.</p>
    <form id="pf"><div class="row"><input id="pe" type="email" placeholder="Email" required><input id="pn" placeholder="Full name" required><input id="ps" placeholder="Student no."><select id="pr"><option>student</option><option>lecturer</option><option>registry</option></select></div>
    <details><summary class="mu">Enrol in courses now (students only, optional)</summary><div id="pck">${courses.map(c => `<label class="item" style="cursor:pointer"><input type="checkbox" value="${c.id}" style="width:auto;margin:0"><span class="grow">${esc(c.code + ' ' + c.name)}</span></label>`).join('') || '<p class="mu">No courses yet.</p>'}</div></details>
    <button style="margin-top:8px">Add person</button></form>
    <div style="border-top:1px solid var(--bd);margin-top:16px;padding-top:14px"><h3>Import from CSV</h3>
    <p class="mu">Columns: <b>email, full name, student no, role, courses</b>. In <b>courses</b> put the course codes of that student separated by <b>;</b> (for example <b>5COSC019;5COSC020</b>). Students are enrolled in those courses automatically. Course codes must already exist under Courses.</p>
    <div class="row"><button id="imp">Choose CSV file</button><button class="ghost" id="tpl">Download template</button></div><input type="file" id="fi" accept=".csv,text/csv" hidden><div id="imres"></div></div>
    <div style="border-top:1px solid var(--bd);margin-top:16px;padding-top:14px"><div class="row"><input id="pq" placeholder="Search name, email or student no."><select id="pf2"><option value="">All roles</option><option>student</option><option>lecturer</option><option>registry</option></select></div>
    <div class="wrap" id="pt"></div></div>`;
  const reload = () => peopleTab(el);
  const draw = () => {
    const q = $('#pq', el).value.toLowerCase(), rl = $('#pf2', el).value;
    const hit = people.filter(p => (!rl || p.role === rl) && (p.full_name + ' ' + p.email + ' ' + (p.student_no || '')).toLowerCase().includes(q));
    $('#pt', el).innerHTML = '<table><tr><th>Name</th><th>Email</th><th>Student no.</th><th>Role</th><th>Courses</th><th></th></tr>' +
      hit.slice(0, 200).map(p => { const cs = [...(byEmail.get(p.email) || [])].map(id => (cById.get(id) || {}).code).filter(Boolean).sort().join(', ');
        return `<tr><td>${esc(p.full_name)}</td><td>${esc(p.email)}</td><td>${esc(p.student_no)}</td><td>${p.role}</td><td>${p.role === 'student' ? esc(cs) || '<span class="mu">none</span>' : ''}</td>
        <td><button class="sm ghost" data-e="${esc(p.email)}">Edit</button> ${p.role === 'student' ? `<button class="sm ghost" data-c="${esc(p.email)}">Courses</button> ` : ''}${p.role !== 'registry' ? `<button class="sm danger" data-d="${esc(p.email)}">Remove</button>` : ''}</td></tr>`; }).join('') + '</table>' +
      (hit.length > 200 ? `<p class="mu">Showing the first 200 of ${hit.length}. Type in the search box to narrow down.</p>` : hit.length ? '' : '<p class="mu">No one found.</p>');
  };
  $('#pq', el).oninput = draw; $('#pf2', el).onchange = draw; draw();
  $('#pt', el).onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.e) {
      const p = people.find(x => x.email === b.dataset.e);
      const full_name = prompt('Full name', p.full_name); if (full_name === null) return;
      const student_no = prompt('Student no.', p.student_no || ''); if (student_no === null) return;
      const role = prompt('Role (student / lecturer / registry)', p.role);
      if (!['student', 'lecturer', 'registry'].includes(role)) return toast('Invalid role');
      const { error } = await sb.from('people').update({ full_name, student_no: student_no || null, role }).eq('email', p.email);
      error ? toast(error.message) : reload();
    } else if (b.dataset.c) {
      const p = people.find(x => x.email === b.dataset.c);
      enrolModal(p, courses, new Set(byEmail.get(p.email) || []), reload);
    } else if (b.dataset.d) {
      const p = people.find(x => x.email === b.dataset.d);
      if (!confirm('Remove ' + p.full_name + ' (' + p.email + ')?\nTheir login and course links are deleted.')) return;
      let r = await sb.rpc('registry_remove_person', { p_email: p.email, p_with_records: false });
      if (r.error && /HAS_RECORDS/.test(r.error.message)) {
        if (!confirm(p.full_name + ' has attendance records.\nDelete the student AND all their attendance records? This cannot be undone.')) return;
        r = await sb.rpc('registry_remove_person', { p_email: p.email, p_with_records: true });
      }
      if (r.error) return toast(r.error.message.includes('registry_remove_person') ? 'Run database/update-student-management.sql in Supabase first.' : r.error.message);
      toast('Removed'); reload();
    }
  };
  $('#pf', el).onsubmit = async e => {
    e.preventDefault(); const btn = e.submitter; btn.disabled = true;
    const email = $('#pe', el).value.trim().toLowerCase(), role = $('#pr', el).value;
    const { error } = await sb.from('people').insert({ email, full_name: $('#pn', el).value.trim(), student_no: $('#ps', el).value.trim() || null, role });
    if (error) { btn.disabled = false; return toast(error.message); }
    const ids = role === 'student' ? [...el.querySelectorAll('#pck input:checked')].map(i => i.value) : [];
    if (ids.length) { const r = await sb.from('enrollments').upsert(ids.map(id => ({ course_id: id, email }))); if (r.error) toast(r.error.message); }
    reload();
  };
  $('#tpl', el).onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: 'text/csv' })); a.download = 'people-template.csv'; a.click(); };
  $('#imp', el).onclick = () => $('#fi', el).click();
  $('#fi', el).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const out = $('#imres', el), codes = new Map(courses.map(c => [c.code.toLowerCase(), c.id])), protectedEmails = new Set(people.filter(p => p.role === 'registry').map(p => p.email));
    const map = new Map(), unknown = new Set(); let skipped = 0;
    parseCsv(await f.text()).filter(c => c[0] && c[0].includes('@')).forEach(c => {
      const email = c[0].toLowerCase();
      if (protectedEmails.has(email)) { skipped++; return; }
      const role = ['lecturer', 'registry'].includes((c[3] || '').toLowerCase()) ? c[3].toLowerCase() : 'student';
      const o = map.get(email) || { email, full_name: c[1] || email, student_no: c[2] || null, role, ids: new Set() };
      if (role === 'student') (c[4] || '').split(/[;,|\s]+/).filter(Boolean).forEach(code => { const id = codes.get(code.toLowerCase()); id ? o.ids.add(id) : unknown.add(code); });
      map.set(email, o);
    });
    const list = [...map.values()], enrRows = [];
    list.forEach(o => o.ids.forEach(id => enrRows.push({ course_id: id, email: o.email })));
    if (!list.length) { out.innerHTML = '<p class="err">No valid rows found. The first column must be the email address.</p>'; e.target.value = ''; return; }
    if (!confirm(`Import ${list.length} people and ${enrRows.length} course enrolments?`)) { e.target.value = ''; return; }
    out.innerHTML = '<p class="mu">Importing…</p>';
    try {
      for (const part of chunks(list.map(o => ({ email: o.email, full_name: o.full_name, student_no: o.student_no, role: o.role })), 500)) { const { error } = await sb.from('people').upsert(part); if (error) throw error; }
      for (const part of chunks(enrRows, 500)) { const { error } = await sb.from('enrollments').upsert(part); if (error) throw error; }
    } catch (x) { out.innerHTML = `<p class="err">Import stopped: ${esc(x.message)}</p>`; e.target.value = ''; return; }
    toast('Import finished');
    await reload();
    $('#imres', el).innerHTML = `<p class="ok">${list.length} people imported, ${enrRows.length} course enrolments added.</p>` +
      (unknown.size ? `<p class="err">These course codes were not found and were skipped: ${[...unknown].map(esc).join(', ')}. Add the course under Courses, then import again.</p>` : '') +
      (skipped ? `<p class="mu">${skipped} registry member(s) in the file were left unchanged.</p>` : '');
  };
};

if (new URLSearchParams(location.search).has('reset')) recoveryView(); else render();

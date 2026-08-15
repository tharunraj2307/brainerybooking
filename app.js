const API_BASE = '/api';
const COURSES = ['CA','CMA','CS','ACCA'];

// To enable full Google Places autosuggest (restricted to India / biased to Chennai),
// paste a Google Maps JavaScript API key below — one restricted by HTTP referrer to
// your Netlify domain in the Google Cloud Console (never a raw unrestricted key).
// Leave blank to use the built-in local suggestion list instead.
const GOOGLE_PLACES_API_KEY = '';
const CHENNAI_LAT = 13.0827, CHENNAI_LNG = 80.2707;

let people = { bdes: [], resourcePersons: [] };
let bookings = [];
let blocks = [];
let schools = [];
let session = null; // {role, name, token, personId?}
let currentView = null;
let calMonth = new Date().getMonth();
let calYear = new Date().getFullYear();
let dashMonth = new Date().getMonth();
let dashYear = new Date().getFullYear();
let editingId = null;
let dayModalDate = null;
let loginRole = 'bde';
let placesAutocomplete = null;

/* ---------- API helper ---------- */
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (session && session.token) headers['Authorization'] = 'Bearer ' + session.token;
  const res = await fetch(API_BASE + path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (res.status === 401) {
    if (session) logout();
    const err = new Error((data && data.error) || 'Session expired, please log in again');
    err.status = 401; err.data = data; throw err;
  }
  if (!res.ok) {
    const err = new Error((data && (data.message || data.error)) || 'Request failed');
    err.status = res.status; err.data = data; throw err;
  }
  return data;
}

/* ---------- utils ---------- */
function pad(n){ return n.toString().padStart(2,'0'); }
function fmtDate(y,m,d){ return `${y}-${pad(m+1)}-${pad(d)}`; }
function fmtTime12(t){
  if(!t) return '';
  let [h,m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12; if(h===0) h = 12;
  return `${h}:${pad(m)} ${ap}`;
}
function todayStr(){ const d = new Date(); return fmtDate(d.getFullYear(), d.getMonth(), d.getDate()); }
function normalizeSchool(s){ return (s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\b(school|college|matriculation|higher|secondary|hr|sec|hss|the)\b/g,'').replace(/\s+/g,' ').trim(); }
function rpColor(name){ const rp = people.resourcePersons.find(r => r.name === name); return rp ? rp.color : '#85451E'; }
function escapeHtml(s){ const d=document.createElement('div'); d.textContent = s==null?'':s; return d.innerHTML; }

/* ---------- data loading ---------- */
async function loadAll(){
  const tasks = [
    api('/people').then(d => people = d),
    api('/bookings').then(d => bookings = d),
    api('/schools').then(d => schools = d)
  ];
  if (session.role !== 'bde') tasks.push(api('/blocks').then(d => blocks = d));
  await Promise.all(tasks);
  const el = document.getElementById('lastSync');
  if (el) el.textContent = 'Synced ' + new Date().toLocaleTimeString();
}
async function manualRefresh(){
  const btn = document.getElementById('refreshBtn');
  btn.querySelector('svg').classList.add('spin');
  try { await loadAll(); renderCurrentView(); } catch(e) { /* handled by api() */ }
  setTimeout(()=>btn.querySelector('svg').classList.remove('spin'), 400);
}
function populateSchoolSuggestions(){
  const dl = document.getElementById('schoolSuggestions');
  if(dl) dl.innerHTML = schools.map(s => `<option value="${escapeHtml(s)}">`).join('');
}

/* ---------- login ---------- */
function switchLoginRole(role){
  loginRole = role;
  document.getElementById('rtBde').classList.toggle('active', role==='bde');
  document.getElementById('rtResource').classList.toggle('active', role==='resource');
  document.getElementById('rtAdmin').classList.toggle('active', role==='admin');
  document.getElementById('paneBde').classList.toggle('active', role==='bde');
  document.getElementById('paneResource').classList.toggle('active', role==='resource');
  document.getElementById('paneAdmin').classList.toggle('active', role==='admin');
  hideLoginError();
}
function showLoginError(msg){ const el = document.getElementById('loginError'); el.textContent = msg; el.style.display = 'block'; }
function hideLoginError(){ document.getElementById('loginError').style.display = 'none'; }

function populateLoginSelects(){
  const bdeSel = document.getElementById('bdeSelect');
  bdeSel.innerHTML = people.bdes.map(b => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('') || '<option value="">No BDEs added yet</option>';
  const rpSel = document.getElementById('resourceSelect');
  rpSel.innerHTML = people.resourcePersons.map(r => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('') || '<option value="">No resource persons added yet</option>';
}

async function loginBde(){
  const id = document.getElementById('bdeSelect').value;
  const pin = document.getElementById('bdePin').value.trim();
  if(!id){ showLoginError('Please add a BDE first from the admin panel.'); return; }
  if(!pin){ showLoginError('Please enter your PIN.'); return; }
  try {
    const data = await api('/auth-login', { method: 'POST', body: { role: 'bde', id, pin } });
    session = { role: 'bde', name: data.name, token: data.token, personId: data.personId };
    localStorage.setItem('brainery_session', JSON.stringify(session));
    await enterApp();
  } catch (err) { showLoginError(err.message); }
}
async function loginResource(){
  const id = document.getElementById('resourceSelect').value;
  const pin = document.getElementById('resourcePin').value.trim();
  if(!id){ showLoginError('Please add a resource person first from the admin panel.'); return; }
  if(!pin){ showLoginError('Please enter your PIN.'); return; }
  try {
    const data = await api('/auth-login', { method: 'POST', body: { role: 'resource', id, pin } });
    session = { role: 'resource', name: data.name, token: data.token, personId: data.personId };
    localStorage.setItem('brainery_session', JSON.stringify(session));
    await enterApp();
  } catch (err) { showLoginError(err.message); }
}
async function loginAdmin(){
  const email = document.getElementById('adminEmail').value.trim();
  const pin = document.getElementById('adminPin').value.trim();
  if(!email){ showLoginError('Please enter your admin email.'); return; }
  if(!pin){ showLoginError('Please enter the admin PIN.'); return; }
  try {
    const data = await api('/auth-login', { method: 'POST', body: { role: 'admin', email, pin } });
    session = { role: 'admin', name: data.name, token: data.token };
    localStorage.setItem('brainery_session', JSON.stringify(session));
    await enterApp();
  } catch (err) { showLoginError(err.message); }
}
function logout(){
  session = null;
  localStorage.removeItem('brainery_session');
  document.getElementById('app').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('bdePin').value = '';
  document.getElementById('resourcePin').value = '';
  document.getElementById('adminPin').value = '';
  hideLoginError();
  api('/people').then(d => { people = d; populateLoginSelects(); }).catch(()=>{});
}

/* ---------- app shell ---------- */
const NAV = {
  admin: [
    { id:'dashboard', label:'Dashboard' },
    { id:'cal', label:'Calendar' },
    { id:'list', label:'List' },
    { id:'reports', label:'Reports' },
    { id:'availability', label:'Availability' },
    { id:'people', label:'People' }
  ],
  bde: [
    { id:'cal', label:'Calendar' },
    { id:'list', label:'My Bookings' }
  ],
  resource: [
    { id:'sessions', label:'My Sessions' },
    { id:'availability', label:'My Availability' }
  ]
};

async function enterApp(){
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  document.getElementById('whoRole').textContent = session.role === 'bde' ? 'BDE' : session.role === 'resource' ? 'Resource Person' : 'Admin';
  document.getElementById('whoName').textContent = session.name;
  document.getElementById('newBookingBtn').style.display = (session.role === 'resource') ? 'none' : '';
  buildNav();
  try { await loadAll(); } catch (e) { return; } // 401 already routed back to login by api()
  buildLegend();
  populateSchoolSuggestions();
  initGooglePlaces();
  const first = NAV[session.role][0].id;
  switchView(first);
}

function buildLegend(){
  const legend = document.getElementById('legend');
  legend.innerHTML = people.resourcePersons.map(r =>
    `<span><span class="dot" style="background:${r.color}"></span>${escapeHtml(r.name)}</span>`
  ).join('');
}
function buildNav(){
  const nav = document.getElementById('navTabs');
  nav.innerHTML = NAV[session.role].map(t => `<button class="tab" id="tab-${t.id}" onclick="switchView('${t.id}')">${t.label}</button>`).join('');
}

function switchView(id){
  currentView = id;
  NAV[session.role].forEach(t => { const el = document.getElementById('tab-'+t.id); if(el) el.classList.toggle('active', t.id === id); });
  ['calView','listView','sessionsView','reportsView','peopleView','dashboardView','availabilityView'].forEach(v => document.getElementById(v).style.display = 'none');
  document.getElementById('newBookingBtn').style.display = (session.role !== 'resource' && (id==='cal' || id==='list')) ? '' : 'none';

  if(id==='cal'){ document.getElementById('calView').style.display=''; renderCalendar(); }
  if(id==='list'){ document.getElementById('listView').style.display=''; setupListFilters(); renderList(); }
  if(id==='sessions'){ document.getElementById('sessionsView').style.display=''; renderMySessions(); }
  if(id==='reports'){ document.getElementById('reportsView').style.display=''; setupReportFilters(); renderReports(); }
  if(id==='people'){ document.getElementById('peopleView').style.display=''; renderPeople(); }
  if(id==='dashboard'){ document.getElementById('dashboardView').style.display=''; renderDashboard(); }
  if(id==='availability'){ document.getElementById('availabilityView').style.display=''; setupAvailabilityView(); renderAvailability(); }
}
function renderCurrentView(){
  buildLegend();
  if(currentView==='cal') renderCalendar();
  else if(currentView==='list') renderList();
  else if(currentView==='sessions') renderMySessions();
  else if(currentView==='reports') renderReports();
  else if(currentView==='people') renderPeople();
  else if(currentView==='dashboard') renderDashboard();
  else if(currentView==='availability') renderAvailability();
}

/* ---------- calendar (admin + bde) — `bookings` is already scoped by the server ---------- */
function shiftMonth(delta){
  calMonth += delta;
  if(calMonth < 0){ calMonth = 11; calYear--; }
  if(calMonth > 11){ calMonth = 0; calYear++; }
  renderCalendar();
}
function renderCalendar(){
  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  document.getElementById('calTitle').textContent = `${monthNames[calMonth]} ${calYear}`;
  const grid = document.getElementById('calGrid');
  grid.innerHTML = '';
  ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(d => { const el = document.createElement('div'); el.className='cal-dow'; el.textContent=d; grid.appendChild(el); });
  const firstDay = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth+1, 0).getDate();
  const tStr = todayStr();

  for(let i=0;i<firstDay;i++){ const el=document.createElement('div'); el.className='cal-cell empty'; grid.appendChild(el); }

  for(let d=1; d<=daysInMonth; d++){
    const dateStr = fmtDate(calYear, calMonth, d);
    const cell = document.createElement('div');
    cell.className = 'cal-cell' + (dateStr===tStr ? ' today' : '');
    cell.onclick = () => openDayModal(dateStr);
    const dayBookings = bookings.filter(b => b.date === dateStr).sort((a,b)=>a.startTime.localeCompare(b.startTime));
    let chipsHtml = '';
    dayBookings.slice(0,3).forEach(b => { chipsHtml += `<div class="chip" style="background:${rpColor(b.resourcePerson)}">${fmtTime12(b.startTime)} ${escapeHtml(b.resourcePerson)}</div>`; });
    if(dayBookings.length > 3) chipsHtml += `<div class="chip-more">+${dayBookings.length-3} more</div>`;
    cell.innerHTML = `<div class="cal-daynum">${d}</div>${chipsHtml}`;
    grid.appendChild(cell);
  }
}

/* ---------- list (admin + bde) ---------- */
function setupListFilters(){
  const box = document.getElementById('listFilters');
  if(session.role === 'admin'){
    box.innerHTML = `
      <select id="fltResource" onchange="renderList()"><option value="">All resource persons</option>${people.resourcePersons.map(r=>`<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}</option>`).join('')}</select>
      <select id="fltBde" onchange="renderList()"><option value="">All BDEs</option>${people.bdes.map(b=>`<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join('')}</select>
      <input type="date" id="fltFrom" onchange="renderList()">
      <span style="color:var(--ink-soft);font-size:12px;">to</span>
      <input type="date" id="fltTo" onchange="renderList()">`;
  } else {
    box.innerHTML = `
      <select id="fltResource" onchange="renderList()"><option value="">All resource persons</option>${people.resourcePersons.map(r=>`<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}</option>`).join('')}</select>
      <input type="date" id="fltFrom" onchange="renderList()">
      <span style="color:var(--ink-soft);font-size:12px;">to</span>
      <input type="date" id="fltTo" onchange="renderList()">`;
  }
  const head = document.getElementById('listHeadRow');
  head.innerHTML = session.role === 'admin'
    ? `<th>Date</th><th>Time</th><th>Resource person</th><th>School</th><th>BDE</th><th>Contact</th><th></th>`
    : `<th>Date</th><th>Time</th><th>Resource person</th><th>School</th><th>Contact</th><th></th>`;
}
function renderList(){
  const fResource = document.getElementById('fltResource') ? document.getElementById('fltResource').value : '';
  const fBde = document.getElementById('fltBde') ? document.getElementById('fltBde').value : '';
  const fFrom = document.getElementById('fltFrom') ? document.getElementById('fltFrom').value : '';
  const fTo = document.getElementById('fltTo') ? document.getElementById('fltTo').value : '';

  let rows = [...bookings];
  if(fResource) rows = rows.filter(b => b.resourcePerson === fResource);
  if(fBde) rows = rows.filter(b => b.bde === fBde);
  if(fFrom) rows = rows.filter(b => b.date >= fFrom);
  if(fTo) rows = rows.filter(b => b.date <= fTo);
  rows.sort((a,b) => (a.date+a.startTime).localeCompare(b.date+b.startTime));

  const tbody = document.getElementById('listBody');
  if(rows.length === 0){
    const colspan = session.role === 'admin' ? 7 : 6;
    tbody.innerHTML = `<tr><td colspan="${colspan}"><div class="empty-state"><h3>No bookings found</h3>Try adjusting the filters, or add a new booking.</div></td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(b => `
    <tr>
      <td data-label="Date">${b.date}</td>
      <td data-label="Time">${fmtTime12(b.startTime)} – ${fmtTime12(b.endTime)}</td>
      <td data-label="Resource person"><span class="rp-badge"><span class="dot" style="background:${rpColor(b.resourcePerson)}"></span>${escapeHtml(b.resourcePerson)}</span></td>
      <td data-label="School">${escapeHtml(b.schoolName) || '—'}</td>
      ${session.role === 'admin' ? `<td data-label="BDE">${escapeHtml(b.bde)}</td>` : ''}
      <td data-label="Contact">${escapeHtml(b.contact) || '—'}</td>
      <td data-label="Actions">
        <div class="row-actions">
          <button class="edit" onclick="openEditBooking('${b.id}')">Edit</button>
          <button class="del" onclick="deleteBooking('${b.id}')">Cancel</button>
          ${calendarExportMenu(b)}
        </div>
      </td>
    </tr>
  `).join('');
}

/* ---------- my sessions (resource person) ---------- */
function renderMySessions(){
  const status = document.getElementById('fltStatus').value;
  let rows = [...bookings];
  const t = todayStr();
  const pendingCount = bookings.filter(b => b.date < t && !b.feedback).length;
  const banner = document.getElementById('sessionsNudge');
  if(pendingCount > 0){
    banner.style.display = 'flex';
    banner.innerHTML = `<span class="ico">🔔</span> You have ${pendingCount} completed session${pendingCount===1?'':'s'} awaiting feedback. <button class="btn-ghost" style="margin-left:auto;padding:6px 12px;font-size:12px;" onclick="document.getElementById('fltStatus').value='pending';renderMySessions();">Show them</button>`;
  } else { banner.style.display = 'none'; }

  if(status === 'upcoming') rows = rows.filter(b => b.date >= t);
  if(status === 'past') rows = rows.filter(b => b.date < t);
  if(status === 'pending') rows = rows.filter(b => !b.feedback);
  rows.sort((a,b) => (a.date+a.startTime).localeCompare(b.date+b.startTime));

  const tbody = document.getElementById('sessionsBody');
  if(rows.length === 0){
    tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><h3>No sessions found</h3>Sessions booked for you will appear here.</div></td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(b => `
    <tr>
      <td data-label="Date">${b.date}</td>
      <td data-label="Time">${fmtTime12(b.startTime)} – ${fmtTime12(b.endTime)}</td>
      <td data-label="School">${escapeHtml(b.schoolName) || '—'}</td>
      <td data-label="BDE">${escapeHtml(b.bde)}</td>
      <td data-label="Feedback">${b.feedback ? '<span class="badge done">Submitted</span>' : '<span class="badge pending">Pending</span>'}</td>
      <td data-label="Actions"><div class="row-actions">
        <button class="fb" onclick="openFeedback('${b.id}')">${b.feedback ? 'Edit feedback' : 'Add feedback'}</button>
        ${calendarExportMenu(b)}
      </div></td>
    </tr>
  `).join('');
}

/* ---------- calendar export (Google Calendar link + .ics) ---------- */
function toUtcStamp(dateStr, timeStr){
  const [y,mo,da] = dateStr.split('-').map(Number);
  const [h,mi] = timeStr.split(':').map(Number);
  const istMs = Date.UTC(y, mo-1, da, h, mi, 0) - (5*60+30)*60*1000;
  const d = new Date(istMs);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth()+1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}
function calendarExportMenu(b){
  const menuId = 'cx-' + b.id;
  return `
    <div class="cal-export">
      <button class="edit" onclick="toggleCalExport('${menuId}')">Add to calendar</button>
      <div class="cal-export-menu" id="${menuId}">
        <button onclick="openGoogleCalendar('${b.id}')">Google Calendar</button>
        <button onclick="downloadIcs('${b.id}')">Download .ics file</button>
      </div>
    </div>`;
}
function toggleCalExport(id){
  document.querySelectorAll('.cal-export-menu').forEach(m => { if(m.id !== id) m.classList.remove('show'); });
  document.getElementById(id).classList.toggle('show');
}
document.addEventListener('click', (e) => {
  if(!e.target.closest('.cal-export')) document.querySelectorAll('.cal-export-menu').forEach(m => m.classList.remove('show'));
});
function openGoogleCalendar(bookingId){
  const b = bookings.find(x => x.id === bookingId);
  if(!b) return;
  const start = toUtcStamp(b.date, b.startTime);
  const end = toUtcStamp(b.date, b.endTime);
  const text = encodeURIComponent(`Career Awareness Session — ${b.schoolName || 'School visit'}`);
  const details = encodeURIComponent(`Resource person: ${b.resourcePerson}\nBooked by: ${b.bde}\nContact: ${b.contact || '-'}\nTopic: ${b.topic || '-'}`);
  const location = encodeURIComponent(b.address || b.schoolName || '');
  const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${start}/${end}&details=${details}&location=${location}`;
  window.open(url, '_blank');
}
function downloadIcs(bookingId){
  const b = bookings.find(x => x.id === bookingId);
  if(!b) return;
  const start = toUtcStamp(b.date, b.startTime);
  const end = toUtcStamp(b.date, b.endTime);
  const ics = [
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Brainery//Career Session Booking//EN','BEGIN:VEVENT',
    `UID:${b.id}@brainery`,
    `DTSTAMP:${toUtcStamp(todayStr(),'00:00')}`,
    `DTSTART:${start}`,`DTEND:${end}`,
    `SUMMARY:Career Awareness Session — ${(b.schoolName||'School visit').replace(/\n/g,' ')}`,
    `DESCRIPTION:Resource person: ${b.resourcePerson}\\nBooked by: ${b.bde}\\nContact: ${b.contact||'-'}\\nTopic: ${(b.topic||'-').replace(/\n/g,' ')}`,
    `LOCATION:${(b.address||b.schoolName||'').replace(/\n/g,' ')}`,
    'END:VEVENT','END:VCALENDAR'
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `session-${b.date}.ics`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------- booking modal ---------- */
function populateBookingSelects(){
  document.getElementById('fResource').innerHTML = people.resourcePersons.map(r => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('');
  const fBde = document.getElementById('fBde');
  if(session.role === 'bde'){
    fBde.innerHTML = `<option value="${session.personId||''}">${escapeHtml(session.name)}</option>`;
    fBde.disabled = true;
  } else {
    fBde.disabled = false;
    fBde.innerHTML = people.bdes.map(b => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
  }
}
function openNewBooking(prefillDate){
  editingId = null;
  document.getElementById('modalTitle').textContent = 'New Booking';
  document.getElementById('saveBtn').textContent = 'Save booking';
  document.getElementById('bookingForm').reset();
  populateBookingSelects();
  document.getElementById('fId').value = '';
  document.getElementById('conflictBox').innerHTML = '';
  document.getElementById('warnBox').innerHTML = '';
  if(prefillDate) document.getElementById('fDate').value = prefillDate;
  document.getElementById('modalOverlay').classList.add('show');
}
function openEditBooking(id){
  const b = bookings.find(x => x.id === id);
  if(!b) return;
  editingId = id;
  populateBookingSelects();
  document.getElementById('modalTitle').textContent = 'Edit Booking';
  document.getElementById('saveBtn').textContent = 'Update booking';
  document.getElementById('conflictBox').innerHTML = '';
  document.getElementById('warnBox').innerHTML = '';
  document.getElementById('fId').value = b.id;
  document.getElementById('fResource').value = b.resourcePersonId;
  if(!document.getElementById('fBde').disabled) document.getElementById('fBde').value = b.bdeId;
  document.getElementById('fDate').value = b.date;
  document.getElementById('fStart').value = b.startTime;
  document.getElementById('fEnd').value = b.endTime;
  document.getElementById('fSchool').value = b.schoolName || '';
  document.getElementById('fContact').value = b.contact || '';
  document.getElementById('fAddress').value = b.address || '';
  document.getElementById('fTopic').value = b.topic || '';
  document.getElementById('modalOverlay').classList.add('show');
}
function closeModal(){ document.getElementById('modalOverlay').classList.remove('show'); }

async function submitBooking(e, force){
  if(e) e.preventDefault();
  const start = document.getElementById('fStart').value;
  const end = document.getElementById('fEnd').value;
  document.getElementById('conflictBox').innerHTML = '';
  if(!force) document.getElementById('warnBox').innerHTML = '';
  if(start >= end){
    document.getElementById('conflictBox').innerHTML = `<div class="conflict-box">End time must be after start time.</div>`;
    return false;
  }
  const payload = {
    id: editingId || undefined,
    resourcePersonId: document.getElementById('fResource').value,
    bdeId: session.role === 'bde' ? undefined : document.getElementById('fBde').value,
    date: document.getElementById('fDate').value,
    startTime: start, endTime: end,
    schoolName: document.getElementById('fSchool').value.trim(),
    contact: document.getElementById('fContact').value.trim(),
    address: document.getElementById('fAddress').value.trim(),
    topic: document.getElementById('fTopic').value.trim(),
    force: !!force
  };

  try {
    const saved = editingId
      ? await api('/bookings', { method: 'PUT', body: payload })
      : await api('/bookings', { method: 'POST', body: payload });

    if (payload.schoolName && !schools.some(s => s.toLowerCase() === payload.schoolName.toLowerCase())) {
      schools.push(payload.schoolName);
      populateSchoolSuggestions();
    }
    if (editingId) bookings = bookings.map(b => b.id === saved.id ? saved : b);
    else bookings.push(saved);

    closeModal();
    renderCurrentView();
  } catch (err) {
    if (err.status === 409 && err.data && err.data.error === 'duplicate_school') {
      document.getElementById('warnBox').innerHTML = `
        <div class="warn-box">
          ⚠ ${escapeHtml(err.message)}
          <div style="margin-top:8px;"><button type="button" class="btn-secondary" onclick="submitBooking(null, true)">Proceed anyway &amp; save</button></div>
        </div>`;
    } else {
      document.getElementById('conflictBox').innerHTML = `<div class="conflict-box">⚠ ${escapeHtml(err.message)}</div>`;
    }
  }
  return false;
}

async function deleteBooking(id){
  if(!confirm('Cancel this booking?')) return;
  try {
    await api('/bookings', { method: 'DELETE', body: { id } });
    bookings = bookings.filter(b => b.id !== id);
    renderCurrentView();
    if(document.getElementById('dayOverlay').classList.contains('show') && dayModalDate) openDayModal(dayModalDate);
  } catch (err) { alert(err.message); }
}

/* ---------- day modal ---------- */
function openDayModal(dateStr){
  dayModalDate = dateStr;
  const d = new Date(dateStr + 'T00:00:00');
  document.getElementById('dayTitle').textContent = d.toLocaleDateString('en-IN', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
  const dayBookings = bookings.filter(b => b.date === dateStr).sort((a,b)=>a.startTime.localeCompare(b.startTime));
  document.getElementById('daySub').textContent = dayBookings.length + (dayBookings.length===1 ? ' booking' : ' bookings');
  document.getElementById('dayAddBtn').style.display = session.role === 'resource' ? 'none' : '';
  const list = document.getElementById('dayList');
  if(dayBookings.length === 0){
    list.innerHTML = `<div class="empty-state" style="padding:24px 0;">No bookings yet for this date.</div>`;
  } else {
    list.innerHTML = dayBookings.map(b => `
      <div class="day-booking">
        <div class="top">
          <span class="time" style="color:${rpColor(b.resourcePerson)}">${fmtTime12(b.startTime)} – ${fmtTime12(b.endTime)} · ${escapeHtml(b.resourcePerson)}</span>
          ${session.role !== 'resource' ? `<div class="row-actions">
            <button class="edit" onclick="closeDayModal();openEditBooking('${b.id}')">Edit</button>
            <button class="del" onclick="deleteBooking('${b.id}')">Cancel</button>
          </div>` : ''}
        </div>
        <div class="meta">${escapeHtml(b.schoolName) || 'No school name'} · Booked by ${escapeHtml(b.bde)}${b.contact ? ' · '+escapeHtml(b.contact) : ''}</div>
      </div>
    `).join('');
  }
  document.getElementById('dayOverlay').classList.add('show');
}
function closeDayModal(){ document.getElementById('dayOverlay').classList.remove('show'); }
function openNewBookingForDate(){ const d = dayModalDate; closeDayModal(); openNewBooking(d); }

/* ---------- feedback ---------- */
function openFeedback(bookingId){
  const b = bookings.find(x => x.id === bookingId);
  if(!b) return;
  document.getElementById('fbBookingId').value = bookingId;
  document.getElementById('feedbackSub').textContent = `${b.schoolName || 'Session'} · ${b.date} · ${fmtTime12(b.startTime)}–${fmtTime12(b.endTime)}`;
  const fb = b.feedback || { suggestions:'', interested:{CA:0,CMA:0,CS:0,ACCA:0} };
  document.getElementById('fbSuggestions').value = fb.suggestions || '';
  document.getElementById('fbCA').value = fb.interested?.CA ?? 0;
  document.getElementById('fbCMA').value = fb.interested?.CMA ?? 0;
  document.getElementById('fbCS').value = fb.interested?.CS ?? 0;
  document.getElementById('fbACCA').value = fb.interested?.ACCA ?? 0;
  document.getElementById('feedbackOverlay').classList.add('show');
}
function closeFeedbackModal(){ document.getElementById('feedbackOverlay').classList.remove('show'); }
async function saveFeedback(){
  const id = document.getElementById('fbBookingId').value;
  const body = {
    bookingId: id,
    suggestions: document.getElementById('fbSuggestions').value.trim(),
    interested: {
      CA: Number(document.getElementById('fbCA').value) || 0,
      CMA: Number(document.getElementById('fbCMA').value) || 0,
      CS: Number(document.getElementById('fbCS').value) || 0,
      ACCA: Number(document.getElementById('fbACCA').value) || 0
    }
  };
  try {
    const res = await api('/feedback', { method: 'PUT', body });
    const idx = bookings.findIndex(b => b.id === id);
    if(idx !== -1) bookings[idx].feedback = res.feedback;
    closeFeedbackModal();
    renderCurrentView();
  } catch (err) { alert(err.message); }
}

/* ---------- availability blocks ---------- */
function setupAvailabilityView(){
  const box = document.getElementById('availAdminPicker');
  if(session.role === 'admin'){
    box.style.display = 'flex';
    box.innerHTML = `<select id="availResourceSelect" onchange="renderAvailability()">${people.resourcePersons.map(r=>`<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('')}</select>`;
  } else {
    box.style.display = 'none';
    box.innerHTML = '';
  }
}
function currentAvailabilityTargetId(){
  if(session.role === 'resource') return session.personId;
  const sel = document.getElementById('availResourceSelect');
  return sel ? sel.value : (people.resourcePersons[0] ? people.resourcePersons[0].id : '');
}
function toggleBlockTimeFields(){
  const type = document.getElementById('blockType').value;
  document.getElementById('blockTimeFields').style.display = type === 'range' ? 'grid' : 'none';
}
async function addBlock(){
  const resourcePersonId = currentAvailabilityTargetId();
  const date = document.getElementById('blockDate').value;
  const type = document.getElementById('blockType').value;
  const reason = document.getElementById('blockReason').value.trim();
  if(!resourcePersonId || !date){ alert('Please choose a date.'); return; }
  let startTime = null, endTime = null, allDay = true;
  if(type === 'range'){
    startTime = document.getElementById('blockStart').value;
    endTime = document.getElementById('blockEnd').value;
    if(!startTime || !endTime || startTime >= endTime){ alert('Please enter a valid time range.'); return; }
    allDay = false;
  }
  try {
    const saved = await api('/blocks', { method: 'POST', body: { resourcePersonId, date, allDay, startTime, endTime, reason } });
    blocks.push(saved);
    document.getElementById('blockDate').value = '';
    document.getElementById('blockReason').value = '';
    renderAvailability();
  } catch (err) { alert(err.message); }
}
async function removeBlock(id){
  if(!confirm('Remove this block?')) return;
  try {
    await api('/blocks', { method: 'DELETE', body: { id } });
    blocks = blocks.filter(b => b.id !== id);
    renderAvailability();
  } catch (err) { alert(err.message); }
}
function renderAvailability(){
  const targetId = currentAvailabilityTargetId();
  const t = todayStr();
  const mine = blocks.filter(b => b.resourcePersonId === targetId && b.date >= t).sort((a,b)=>a.date.localeCompare(b.date));
  const list = document.getElementById('blockList');
  const targetName = session.role === 'resource' ? session.name : (people.resourcePersons.find(r=>r.id===targetId)||{}).name;
  if(mine.length === 0){
    list.innerHTML = `<div class="empty-state" style="padding:20px 0;">No upcoming blocks for ${escapeHtml(targetName || 'this person')}.</div>`;
    return;
  }
  list.innerHTML = mine.map(b => `
    <div class="block-row">
      <div class="block-info">
        <strong>${b.date}</strong> — ${b.allDay ? 'Entire day' : `${fmtTime12(b.startTime)}–${fmtTime12(b.endTime)}`}
        ${b.reason ? `<div class="meta">${escapeHtml(b.reason)}</div>` : ''}
      </div>
      <button class="row-actions del" style="padding:4px 8px;" onclick="removeBlock('${b.id}')">Remove</button>
    </div>
  `).join('');
}

/* ---------- people management (admin) ---------- */
function renderPeople(){
  const bdeList = document.getElementById('bdeList');
  bdeList.innerHTML = people.bdes.length ? people.bdes.map(b => `
    <div class="person-row">
      <span class="person-name">${escapeHtml(b.name)}
        ${(b.email || b.mobile) ? `<span class="person-contact">${escapeHtml(b.email||'')}${b.email && b.mobile ? ' · ' : ''}${escapeHtml(b.mobile||'')}</span>` : ''}
      </span>
      <div class="row-actions">
        <button class="edit" onclick="resetPin('bde','${b.id}')">Reset PIN</button>
        <button class="del" onclick="removePerson('bde','${b.id}')">Remove</button>
      </div>
    </div>`).join('') : `<div class="empty-state" style="padding:16px 0;">No BDEs added yet.</div>`;

  const rpList = document.getElementById('rpList');
  rpList.innerHTML = people.resourcePersons.length ? people.resourcePersons.map(r => `
    <div class="person-row">
      <span class="person-name"><span class="dot" style="background:${r.color}"></span>${escapeHtml(r.name)}
        ${(r.email || r.mobile) ? `<span class="person-contact">${escapeHtml(r.email||'')}${r.email && r.mobile ? ' · ' : ''}${escapeHtml(r.mobile||'')}</span>` : ''}
      </span>
      <div class="row-actions">
        <button class="edit" onclick="resetPin('resource','${r.id}')">Reset PIN</button>
        <button class="del" onclick="removePerson('resource','${r.id}')">Remove</button>
      </div>
    </div>`).join('') : `<div class="empty-state" style="padding:16px 0;">No resource persons added yet.</div>`;
}
async function addBde(){
  const name = document.getElementById('newBdeName').value.trim();
  const pin = document.getElementById('newBdePin').value.trim();
  const email = document.getElementById('newBdeEmail').value.trim();
  const mobile = document.getElementById('newBdeMobile').value.trim();
  if(!name || !pin){ alert('Please enter both a name and a PIN.'); return; }
  try {
    await api('/people', { method: 'POST', body: { type: 'bde', name, pin, email, mobile } });
    people = await api('/people');
    document.getElementById('newBdeName').value=''; document.getElementById('newBdePin').value='';
    document.getElementById('newBdeEmail').value=''; document.getElementById('newBdeMobile').value='';
    renderPeople(); buildLegend();
  } catch (err) { alert(err.message); }
}
async function addResourcePerson(){
  const name = document.getElementById('newRpName').value.trim();
  const pin = document.getElementById('newRpPin').value.trim();
  const email = document.getElementById('newRpEmail').value.trim();
  const mobile = document.getElementById('newRpMobile').value.trim();
  if(!name || !pin){ alert('Please enter both a name and a PIN.'); return; }
  try {
    await api('/people', { method: 'POST', body: { type: 'resource', name, pin, email, mobile } });
    people = await api('/people');
    document.getElementById('newRpName').value=''; document.getElementById('newRpPin').value='';
    document.getElementById('newRpEmail').value=''; document.getElementById('newRpMobile').value='';
    renderPeople(); buildLegend();
  } catch (err) { alert(err.message); }
}
async function removePerson(type, id){
  if(!confirm('Remove this person? Their past bookings will be kept for records, but they will no longer be selectable for new bookings and will not be able to log in.')) return;
  try {
    await api('/people', { method: 'DELETE', body: { type, id } });
    people = await api('/people');
    renderPeople(); buildLegend();
  } catch (err) { alert(err.message); }
}
async function resetPin(type, id){
  const newPin = prompt('Enter new PIN for this person:');
  if(!newPin) return;
  try {
    await api('/people', { method: 'PATCH', body: { type, id, pin: newPin.trim() } });
    alert('PIN updated.');
  } catch (err) { alert(err.message); }
}

/* ---------- reports (admin — `bookings` already contains everyone's data) ---------- */
function setupReportFilters(){
  const rSel = document.getElementById('repResource');
  rSel.innerHTML = `<option value="">All resource persons</option>` + people.resourcePersons.map(r=>`<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}</option>`).join('');
  const bSel = document.getElementById('repBde');
  bSel.innerHTML = `<option value="">All BDEs</option>` + people.bdes.map(b=>`<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join('');
}
function getReportRows(){
  const from = document.getElementById('repFrom').value;
  const to = document.getElementById('repTo').value;
  const rp = document.getElementById('repResource').value;
  const bde = document.getElementById('repBde').value;
  let rows = [...bookings];
  if(from) rows = rows.filter(b => b.date >= from);
  if(to) rows = rows.filter(b => b.date <= to);
  if(rp) rows = rows.filter(b => b.resourcePerson === rp);
  if(bde) rows = rows.filter(b => b.bde === bde);
  rows.sort((a,b) => (a.date+a.startTime).localeCompare(b.date+b.startTime));
  return rows;
}
function renderReports(){
  const rows = getReportRows();
  const stats = document.getElementById('repStats');
  const feedbackCount = rows.filter(r => r.feedback).length;
  const uniqueSchools = new Set(rows.map(r => normalizeSchool(r.schoolName))).size;
  stats.innerHTML = `
    <div class="stat-card"><div class="num">${rows.length}</div><div class="lbl">Total sessions</div></div>
    <div class="stat-card"><div class="num">${uniqueSchools}</div><div class="lbl">Schools/colleges</div></div>
    <div class="stat-card"><div class="num">${feedbackCount}</div><div class="lbl">Feedback submitted</div></div>
    <div class="stat-card"><div class="num">${rows.length - feedbackCount}</div><div class="lbl">Feedback pending</div></div>
  `;
  const totals = { CA:0, CMA:0, CS:0, ACCA:0 };
  rows.forEach(r => { if(r.feedback && r.feedback.interested){ COURSES.forEach(c => totals[c] += (r.feedback.interested[c]||0)); } });
  document.getElementById('repCourses').innerHTML = COURSES.map(c => `<div class="course-card"><div class="num">${totals[c]}</div><div class="lbl">${c} interest</div></div>`).join('');

  const tbody = document.getElementById('reportsBody');
  if(rows.length === 0){
    tbody.innerHTML = `<tr><td colspan="10"><div class="empty-state"><h3>No bookings in this range</h3>Adjust the date range or filters.</div></td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(b => `
    <tr>
      <td data-label="Date">${b.date}</td>
      <td data-label="Time">${fmtTime12(b.startTime)}–${fmtTime12(b.endTime)}</td>
      <td data-label="Resource person">${escapeHtml(b.resourcePerson)}</td>
      <td data-label="BDE">${escapeHtml(b.bde)}</td>
      <td data-label="School">${escapeHtml(b.schoolName)||'—'}</td>
      <td data-label="Feedback">${b.feedback ? '<span class="badge done">Submitted</span>' : '<span class="badge pending">Pending</span>'}</td>
      <td data-label="CA">${b.feedback?.interested?.CA ?? '—'}</td>
      <td data-label="CMA">${b.feedback?.interested?.CMA ?? '—'}</td>
      <td data-label="CS">${b.feedback?.interested?.CS ?? '—'}</td>
      <td data-label="ACCA">${b.feedback?.interested?.ACCA ?? '—'}</td>
    </tr>
  `).join('');
}
function downloadCsv(){
  const rows = getReportRows();
  const header = ['Date','Start','End','Resource Person','BDE','School','Contact','Address','Topic','Feedback Status','Suggestions','CA','CMA','CS','ACCA'];
  const csvRows = [header.join(',')];
  rows.forEach(b => {
    const vals = [
      b.date, b.startTime, b.endTime, b.resourcePerson, b.bde, b.schoolName||'', b.contact||'', b.address||'', b.topic||'',
      b.feedback ? 'Submitted' : 'Pending',
      b.feedback?.suggestions || '',
      b.feedback?.interested?.CA ?? '', b.feedback?.interested?.CMA ?? '', b.feedback?.interested?.CS ?? '', b.feedback?.interested?.ACCA ?? ''
    ].map(v => `"${String(v).replace(/"/g,'""')}"`);
    csvRows.push(vals.join(','));
  });
  const blob = new Blob([csvRows.join('\n')], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `brainery-bookings-report.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------- dashboard / heatmap (admin) ---------- */
function shiftDashMonth(delta){
  dashMonth += delta;
  if(dashMonth < 0){ dashMonth = 11; dashYear--; }
  if(dashMonth > 11){ dashMonth = 0; dashYear++; }
  renderDashboard();
}
function renderDashboard(){
  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  document.getElementById('dashTitle').textContent = `${monthNames[dashMonth]} ${dashYear}`;
  const daysInMonth = new Date(dashYear, dashMonth+1, 0).getDate();
  const monthStart = fmtDate(dashYear, dashMonth, 1);
  const monthEnd = fmtDate(dashYear, dashMonth, daysInMonth);
  const monthBookings = bookings.filter(b => b.date >= monthStart && b.date <= monthEnd);

  const t = todayStr();
  const totalPendingFeedback = bookings.filter(b => b.date < t && !b.feedback).length;
  let busiestDate = null, busiestCount = 0;
  const perDay = {};
  monthBookings.forEach(b => { perDay[b.date] = (perDay[b.date]||0)+1; });
  Object.entries(perDay).forEach(([d,c]) => { if(c > busiestCount){ busiestCount = c; busiestDate = d; } });

  document.getElementById('dashStats').innerHTML = `
    <div class="stat-card"><div class="num">${monthBookings.length}</div><div class="lbl">Sessions this month</div></div>
    <div class="stat-card"><div class="num">${busiestDate ? busiestCount : 0}</div><div class="lbl">${busiestDate ? 'Busiest day: '+busiestDate : 'Busiest day'}</div></div>
    <div class="stat-card"><div class="num">${blocks.filter(b=>b.date>=monthStart && b.date<=monthEnd).length}</div><div class="lbl">Availability blocks</div></div>
    <div class="stat-card"><div class="num">${totalPendingFeedback}</div><div class="lbl">Feedback pending (all time)</div></div>
  `;

  const nudge = document.getElementById('dashNudge');
  if(totalPendingFeedback > 0){
    nudge.style.display = 'flex';
    nudge.innerHTML = `<span class="ico">🔔</span> ${totalPendingFeedback} completed session${totalPendingFeedback===1?'':'s'} across all resource persons ${totalPendingFeedback===1?'is':'are'} still awaiting feedback.`;
  } else { nudge.style.display = 'none'; }

  let html = '<table class="heatmap"><thead><tr><th style="text-align:left;">Resource person</th>';
  for(let d=1; d<=daysInMonth; d++) html += `<th>${d}</th>`;
  html += '</tr></thead><tbody>';
  people.resourcePersons.forEach(rp => {
    html += `<tr><td class="rp-label">${escapeHtml(rp.name)}</td>`;
    for(let d=1; d<=daysInMonth; d++){
      const dateStr = fmtDate(dashYear, dashMonth, d);
      const count = monthBookings.filter(b => b.resourcePerson === rp.name && b.date === dateStr).length;
      const isBlocked = blocks.some(bl => bl.resourcePerson === rp.name && bl.date === dateStr);
      const level = count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : 3;
      html += `<td><div class="heat-cell heat-${level}${isBlocked ? ' heat-blocked' : ''}" title="${escapeHtml(rp.name)} · ${dateStr} · ${count} session(s)${isBlocked ? ' · has a block' : ''}">${count > 0 ? count : ''}</div></td>`;
    }
    html += '</tr>';
  });
  html += '</tbody></table>';
  document.getElementById('heatmapWrap').innerHTML = html;

  const fbList = document.getElementById('dashFeedbackList');
  const perRp = people.resourcePersons.map(rp => {
    const pending = bookings.filter(b => b.resourcePerson === rp.name && b.date < t && !b.feedback).length;
    return { name: rp.name, pending };
  }).filter(x => x.pending > 0).sort((a,b)=>b.pending-a.pending);
  fbList.innerHTML = perRp.length ? perRp.map(x => `
    <div class="person-row"><span class="person-name">${escapeHtml(x.name)}</span><span class="badge pending">${x.pending} pending</span></div>
  `).join('') : `<div class="empty-state" style="padding:16px 0;">Everyone is caught up on feedback 🎉</div>`;
}

/* ---------- Google Places (optional upgrade) ---------- */
function initGooglePlaces(){
  if(!GOOGLE_PLACES_API_KEY) return;
  if(document.getElementById('googleMapsScript')) { attachPlacesAutocomplete(); return; }
  const script = document.createElement('script');
  script.id = 'googleMapsScript';
  script.src = `https://maps.googleapis.com/maps/api/js?key=${GOOGLE_PLACES_API_KEY}&libraries=places&callback=attachPlacesAutocomplete`;
  script.async = true;
  document.head.appendChild(script);
}
window.attachPlacesAutocomplete = function(){
  const input = document.getElementById('fSchool');
  if(!input || !window.google || !window.google.maps) return;
  input.removeAttribute('list');
  placesAutocomplete = new google.maps.places.Autocomplete(input, {
    types: ['establishment'],
    componentRestrictions: { country: 'in' },
    fields: ['name','formatted_address'],
    bounds: new google.maps.Circle({ center: { lat: CHENNAI_LAT, lng: CHENNAI_LNG }, radius: 60000 }).getBounds(),
    strictBounds: false
  });
  placesAutocomplete.addListener('place_changed', () => {
    const place = placesAutocomplete.getPlace();
    if(place && place.name) input.value = place.name;
    if(place && place.formatted_address) document.getElementById('fAddress').value = place.formatted_address;
  });
  const hint = document.getElementById('schoolHint');
  if(hint) hint.textContent = 'Google-powered suggestions, biased to Chennai & Tamil Nadu.';
};

/* ---------- init ---------- */
async function init(){
  try { people = await api('/people'); } catch (e) { people = { bdes: [], resourcePersons: [] }; }
  populateLoginSelects();

  const stored = localStorage.getItem('brainery_session');
  if (stored) {
    try {
      session = JSON.parse(stored);
      await enterApp();
    } catch (e) { /* falls back to login screen */ }
  }

  setInterval(async () => {
    if (session && !document.getElementById('modalOverlay').classList.contains('show') && !document.getElementById('feedbackOverlay').classList.contains('show')) {
      try { await loadAll(); renderCurrentView(); } catch (e) { /* handled by api() */ }
    }
  }, 20000);
}
init();

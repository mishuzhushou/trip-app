// 行程助手 H5 前端（原生 JS，无构建依赖）
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
let TOKEN = localStorage.getItem('token') || '';
let ME = JSON.parse(localStorage.getItem('me') || 'null');
let EXEC_CACHE = [];
let INITED = false; // 系统是否已有账号（决定注册文案：管理员/成员）

// ---------- 基础 ----------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {})
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const j = await res.json().catch(() => ({ error: '服务无返回' }));
  if (res.status === 401) { logout(true); throw new Error(j.error || '未登录'); }
  if (!res.ok && !j.ok) throw new Error(j.error || ('请求失败 ' + res.status));
  return j;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2200);
}
function show(view) {
  $$('.view').forEach(v => v.classList.add('hidden'));
  $('#view-' + view).classList.remove('hidden');
}
function switchTab(name) {
  $$('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('section').forEach(s => s.classList.add('hidden'));
  $('#tab-' + name).classList.remove('hidden');
  const am = $('#admin-modal');
  if (am) am.classList.add('hidden');   // 切页签时收起管理弹窗
}

// ---------- 管理页：板块入口 → 独立弹窗 ----------
const ADMIN_PANEL_TITLES = {
  mine: '我的高管', apply: '申请负责高管', applies: '待审批申请',
  users: '成员管理', execs: '高管管理', settings: '提醒设置', import: '数据迁移', samples: '解析记忆'
};
function closeAdminModal() { $('#admin-modal').classList.add('hidden'); }
function openAdminPanel(key) {
  if (!ADMIN_PANEL_TITLES[key]) return;
  $('#admin-modal-title').textContent = ADMIN_PANEL_TITLES[key];
  $$('.admin-panel').forEach(p => p.classList.add('hidden'));
  $('#panel-' + key).classList.remove('hidden');
  $('#admin-modal').classList.remove('hidden');
  $('#admin-modal .modal-box').scrollTop = 0;
  if (key === 'mine' || key === 'apply') loadMine();
  if (ME.role === 'admin' && ['applies', 'users', 'execs', 'settings', 'samples'].includes(key)) loadAdmin();
}
$$('.adm-tile').forEach(b => b.onclick = () => openAdminPanel(b.dataset.panel));
$('#admin-modal-close').onclick = closeAdminModal;
$('#admin-modal').addEventListener('click', e => { if (e.target === $('#admin-modal')) closeAdminModal(); });
$('#btn-samples-clear').onclick = async () => {
  if (!confirm('确定清空全部解析记忆吗？清空后智能解析恢复为默认规则（已保存的行程不受影响）。')) return;
  try { await api('/admin/samples/clear', { method: 'POST', body: {} }); toast('已清空全部记忆'); loadAdmin(); }
  catch (e) { toast(e.message); }
};
function logout(silent) {
  if (!silent && TOKEN) api('/logout', { method: 'POST' }).catch(() => {});
  TOKEN = ''; ME = null; localStorage.clear();
  show('login');
}

// ---------- 登录 ----------
$('#btn-login').onclick = async () => {
  $('#login-err').textContent = '';
  try {
    const j = await api('/login', { method: 'POST', body: { username: $('#f-user').value.trim(), password: $('#f-pass').value } });
    TOKEN = j.token; ME = j.user;
    localStorage.setItem('token', TOKEN);
    localStorage.setItem('me', JSON.stringify(ME));
    enterMain();
  } catch (e) { $('#login-err').textContent = e.message; }
};
$('#btn-logout').onclick = () => logout(false);
$('#f-pass').addEventListener('keydown', e => { if (e.key === 'Enter') ($('#btn-register').classList.contains('hidden') ? $('#btn-login') : $('#btn-register')).click(); });

// ---------- 首次使用：注册（第一个账号为管理员，之后注册的都是成员） ----------
function setRegMode(on) {
  $('#f-name').classList.toggle('hidden', !on);
  $('#btn-login').classList.toggle('hidden', on);
  $('#btn-register').classList.toggle('hidden', !on);
  $('#btn-register').textContent = INITED ? '注 册 成 员 账 号' : '注 册 管 理 员 账 号';
  $('#reg-tip').textContent = on ? (INITED ? '注册后为普通成员账号，可在"管理"页申请负责的高管' : '注册的第一个账号自动成为管理员') : '';
  $('#link-toggle-reg').textContent = on ? '已有账号？去登录' : '首次使用？注册账号';
}
$('#link-toggle-reg').onclick = e => {
  e.preventDefault();
  $('#login-err').textContent = '';
  setRegMode($('#btn-register').classList.contains('hidden'));
};
$('#btn-register').onclick = async () => {
  $('#login-err').textContent = '';
  const username = $('#f-user').value.trim();
  const password = $('#f-pass').value;
  if (!username || password.length < 6) { $('#login-err').textContent = '请填写账号，密码至少 6 位'; return; }
  try {
    await api('/register', { method: 'POST', body: { username, password, name: $('#f-name').value.trim() } });
    const j = await api('/login', { method: 'POST', body: { username, password } });
    TOKEN = j.token; ME = j.user;
    localStorage.setItem('token', TOKEN);
    localStorage.setItem('me', JSON.stringify(ME));
    enterMain();
  } catch (e) { $('#login-err').textContent = e.message; }
};
// 打开页面时探测系统是否已初始化：未初始化直接显示注册（管理员），已初始化则显示登录、注册入口变成员注册
(async () => {
  try {
    const h = await fetch('/api/health').then(r => r.json());
    INITED = !!h.initialized;
    if (!INITED) setRegMode(true);
  } catch (e) { /* 忽略，默认显示登录 */ }
})();

function enterMain() {
  $('#hdr-user').textContent = (ME.name || ME.username) + (ME.role === 'admin' ? ' · 管理员' : ' · 秘书');
  show('main');
  switchTab('board');
  $('#board-date').value = todayStr();
  loadBoard();
}

// ---------- 看板 ----------
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const BOARD = { mode: 'day', execId: '', onlyCar: false, onlyMine: false, nearOpen: true };

// 长按删除（对齐小程序 bindlongpress）；桌面端用右键
function bindLongPress(el, fn) {
  let timer = null;
  el.addEventListener('touchstart', () => { timer = setTimeout(() => { timer = null; fn(); }, 550); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(ev => el.addEventListener(ev, () => { if (timer) { clearTimeout(timer); timer = null; } }, { passive: true }));
  el.addEventListener('contextmenu', e => { e.preventDefault(); fn(); });
}
function delTripById(id, name) {
  if (!id) return;
  if (!confirm('确定删除「' + (name || '该行程') + '」这条行程吗？\n删除后不可恢复（关联的约车信息也会一并清除）。')) return;
  api('/admin/trips/' + id + '/delete', { method: 'POST', body: {} })
    .then(() => { toast('已删除'); loadBoard(); })
    .catch(err => toast(err.message));
}
// 手动立即提醒（对齐小程序"🔔立即提醒"）：推送当天+明天未约车汇总到群
async function remindNow() {
  toast('发送中…');
  try {
    const r = await api('/remind-now', { method: 'POST', body: {} });
    toast(r.hook && r.hook.ok ? `提醒已发到群（待约 ${r.trips} 条）` : '提醒触发成功，请到群里查看');
  } catch (e) { toast('发送失败：' + e.message); }
}

function todayStr() {
  const d = new Date(Date.now() + 8 * 3600000);  // 北京时间
  return d.toISOString().slice(0, 10);
}
function addDays(dateStr, n) {
  // 以北京时区为基准做日期加减（先解析北京时间零点，再整体平移读取）
  const base = Date.parse(dateStr + 'T00:00:00+08:00');
  return new Date(base + n * 86400000 + 8 * 3600000).toISOString().slice(0, 10);
}
function weekdayOf(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return '';
  return '周' + WEEK[new Date(dateStr + 'T00:00:00+08:00').getDay()];
}
// 行程段展示文本：出发地(出发时间)→目的地(到达时间)，时间为空不拼括号
function segTextOf(s) {
  s = s || {};
  const dep = (s.depCity || '') + (s.depStation || '') + (s.depTime ? '(' + s.depTime + ')' : '');
  const arr = (s.arrCity || '') + (s.arrStation || '') + (s.arrTime ? '(' + dispArrTime(s.arrTime) + ')' : '');
  if (dep && arr) return dep + '→' + arr;
  return dep || arr || '';
}
// 行程段有效日期：段自己的日期优先，缺失时回退到行程主日期（兼容旧数据）
function segDateOf(s, tripDate) {
  return (/^\d{4}-\d{2}-\d{2}$/.test((s && s.date) || '') ? s.date : (tripDate || ''));
}
// 行程段日期标签：仅当与行程主日期不同时才显示，避免重复
function segDateTag(s, tripDate) {
  const d = segDateOf(s, tripDate);
  if (!d || d === tripDate) return '';
  return `<span class="tag tag-date">${esc(d.slice(5).replace('-', '/'))} ${esc(weekdayOf(d))}</span> `;
}
// 行程的段列表：优先 segments（迁移数据可多段），否则用平铺字段合成单段
function segsOf(t) {
  if (t.segments && t.segments.length) return t.segments;
  if (!t.depCity && !t.arrCity && !t.no) return [];
  return [{ flightNo: t.vehicle === 'flight' ? t.no : '', trainNo: t.vehicle === 'train' ? t.no : '', depCity: t.depCity, depTime: t.depTime, arrCity: t.arrCity, arrTime: t.arrTime, seat: t.seat }];
}
function tripKey(t) {  // 排序键：日期 + 首段出发时间
  const segs = segsOf(t);
  const dep = (segs[0] && segs[0].depTime) || t.pickupTime || '';
  return (t.date || '') + ' ' + dep;
}
function statusText(t) {
  if (t.status === 'changed') return '改签';
  if (t.status === 'cancelled') return '取消';
  // 跨天行程按最晚一段的日期判断是否结束，避免回程当天被误标"结束"
  const ds = segDatesOf(t).filter(Boolean).sort();
  const last = ds.length ? ds[ds.length - 1] : t.date;
  if (last && last < todayStr()) return '结束';
  return '正常';
}
function statusTag(t) {
  const s = statusText(t);
  const cls = s === '改签' ? 'tag-orange' : s === '取消' ? 'tag-gray' : s === '结束' ? 'tag-blue' : 'tag-green';
  return `<span class="tag ${cls}">${s}</span>`;
}
function carTags(t) {
  // 段级约车：列出所有需约车段的状态标签（旧数据回退首段）
  const tags = segsOf(t).map((s, i) => {
    const c = segCarOf(t, i);
    let h = segCarTag(c);
    if (c.needCar && c.carInfo) h += ` <span class="tag tag-gray">${esc(c.carInfo)}</span>`;
    return h;
  }).filter(x => x && x.trim());
  if (!tags.length) return '<span class="tag tag-gray">不约车</span>';
  return tags.join(' ');
}
function segLinesHtml(t) {
  return segsOf(t).map(s => {
    const no = s.flightNo || s.trainNo || '';
    return `<div class="seg-line">${segDateTag(s, t.date)}${no ? `<span class="tag tag-blue">${esc(no)}</span> ` : ''}${esc(segTextOf(s))}${s.seat ? `<span class="muted"> · ${esc(s.seat)}</span>` : ''}</div>`;
  }).join('');
}

// ===== 跨天行程按日投影（看板用；数据仍是一条完整行程，历史/导出/话术/详情不受影响） =====
// 行程涉及的所有段日期（去重、保序；旧数据无段日期时回退到行程主日期）
function segDatesOf(t) {
  const ds = segsOf(t).map(s => segDateOf(s, t.date)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const uniq = Array.from(new Set(ds));
  return uniq.length ? uniq : [t.date || ''];
}
// 行程在指定日期是否有段：跨天往返会同时属于多个日期
function tripOnDate(t, date) {
  return segDatesOf(t).indexOf(date) >= 0;
}
// 只渲染指定日期的行程段（看板按天展示时用，避免把别的日期的段混进当天）
function segLinesOn(t, date) {
  return segsOf(t).filter(s => segDateOf(s, t.date) === date).map(s => {
    const no = s.flightNo || s.trainNo || '';
    return `<div class="seg-line">${no ? `<span class="tag tag-blue">${esc(no)}</span> ` : ''}${esc(segTextOf(s))}${s.seat ? `<span class="muted"> · ${esc(s.seat)}</span>` : ''}</div>`;
  }).join('');
}
// 指定日期的排序键：该日 + 该日首段出发时间（跨天行程在回程日按回程时间排）
function tripKeyOn(t, date) {
  const segs = segsOf(t).filter(s => segDateOf(s, t.date) === date);
  const dep = (segs[0] && segs[0].depTime) || t.pickupTime || '';
  return (date || '') + ' ' + dep;
}
// 跨天提示：当天卡片只列当天段，提示本行程还有别的日期的段，点卡片看完整
function crossDayHint(t, date) {
  const others = segDatesOf(t).filter(d => d && d !== date);
  if (!others.length) return '';
  return `<div class="muted small" style="margin-top:3px;opacity:.85">跨天行程 · 另有 ${esc(others.map(d => d.slice(5).replace('-', '/')).join('、'))} 的行程段，点卡片查看完整</div>`;
}
// ===== 段级约车（每段独立的约车状态与用车信息，跨天往返送机/接机各自独立） =====
// 段的约车信息：段级优先；旧数据（段无 needCar 字段）回退到行程级（归首段）
function segCarOf(t, i) {
  const s = segsOf(t)[i] || {};
  if (s && 'needCar' in s) {
    return { needCar: !!s.needCar, carBooked: !!s.carBooked, carType: s.carType || '', pickupTime: s.pickupTime || '', pickupAddr: s.pickupAddr || '', dropoffAddr: s.dropoffAddr || '', carInfo: s.carInfo || '' };
  }
  if (i === 0 && t.needCar) {
    return { needCar: true, carBooked: !!t.carBooked, carType: t.carType || '', pickupTime: t.pickupTime || '', pickupAddr: t.pickupAddr || '', dropoffAddr: t.dropoffAddr || '', carInfo: t.carInfo || '' };
  }
  return { needCar: false, carBooked: false, carType: '', pickupTime: '', pickupAddr: '', dropoffAddr: '', carInfo: '' };
}
// 指定日期的段（带原索引）：看板按天展示/操作用
function daySegs(t, date) {
  return segsOf(t).map((s, i) => ({ s, i })).filter(x => segDateOf(x.s, t.date) === date);
}
// 段约车状态标签
function segCarTag(c) {
  if (!c || !c.needCar) return '';
  return `<span class="tag ${c.carBooked ? 'tag-green' : 'tag-red'}">${c.carBooked ? '已约车' : '未约车'}${c.carType ? '·' + esc(c.carType) : ''}</span>`;
}
// 卡片约车标签：date 非空只显示该日段，空显示全部段
function carTagsOn(t, date) {
  const list = date ? daySegs(t, date) : segsOf(t).map((s, i) => ({ s, i }));
  const tags = list.map(x => {
    const c = segCarOf(t, x.i);
    let h = segCarTag(c);
    if (c.needCar && c.pickupTime) h += ` <span class="tag tag-gray">${esc(c.pickupTime)} ${esc(c.pickupAddr || '')}→${esc(c.dropoffAddr || '')}</span>`;
    return h;
  }).filter(x => x && x.trim());
  return tags.join(' ') || '<span class="tag tag-gray">不约车</span>';
}
// 卡片约车按钮：对需约车段逐段生成（data-seg 标记段索引）
function carButtonsHtml(t, date) {
  const list = date ? daySegs(t, date) : segsOf(t).map((s, i) => ({ s, i }));
  return list.filter(x => segCarOf(t, x.i).needCar).map(x => {
    const c = segCarOf(t, x.i);
    return `<button class="small ${c.carBooked ? 'ghost' : 'primary'} act-car" data-seg="${x.i}" data-v="${c.carBooked ? 0 : 1}">${c.carBooked ? '✓ 已约车（点击取消）' : '标记已约车'}</button>`;
  }).join(' ');
}
// Excel 约车明细（按段）
function carTagsText(t) {
  const list = segsOf(t).map((s, i) => ({ s, i })).filter(x => segCarOf(t, x.i).needCar);
  if (!list.length) return '不约车';
  return list.map(x => {
    const c = segCarOf(t, x.i);
    const d = (segDateOf(x.s, t.date) || t.date || '');
    return `${d.slice(5).replace('-', '/')} ${c.carBooked ? '已约车' : '未约车'}${c.carType ? '·' + c.carType : ''}`;
  }).join('；');
}
// ===== 跨天行程按日投影 END =====

$('#btn-refresh').onclick = loadBoard;
$('#board-date').onchange = loadBoard;
$('#f-onlycar').onchange = e => { BOARD.onlyCar = e.target.checked; loadBoard(); };
$('#f-onlymine').onchange = e => { BOARD.onlyMine = e.target.checked; loadBoard(); };
$('#mode-day').onclick = () => setMode('day');
$('#mode-all').onclick = () => setMode('all');
function setMode(m) {
  BOARD.mode = m;
  $('#mode-day').classList.toggle('on', m === 'day');
  $('#mode-all').classList.toggle('on', m === 'all');
  loadBoard();
}
$('#board-exec').onchange = e => { BOARD.execId = e.target.value; loadBoard(); };

async function loadBoard() {
  const box = $('#board-list');
  box.innerHTML = '<p class="empty">加载中…</p>';
  try {
    const j = await api('/trips');
    EXEC_CACHE = j.execs || [];
    // 高管筛选下拉（保留当前选择）
    const sel = $('#board-exec');
    const cur = BOARD.execId;
    sel.innerHTML = '<option value="">全部领导</option>' + EXEC_CACHE.map(e =>
      `<option value="${e.id}">${esc(e.name)}${e.title ? '（' + esc(e.title) + '）' : ''}</option>`).join('');
    sel.value = cur; if (sel.value !== cur) { BOARD.execId = ''; sel.value = ''; }

    const today = todayStr(), tomorrow = addDays(today, 1);
    const active = t => t.status !== 'changed' && t.status !== 'cancelled';
    let list = j.trips.filter(t => !BOARD.execId || t.execId === BOARD.execId);
    if (BOARD.onlyMine) list = list.filter(t => (ME.execIds || []).includes(t.execId));
    const filtered = list.filter(t => !BOARD.onlyCar || t.needCar);
    BOARD.cache = {};   // 所有可点击区域共用：明日约车卡 / 今明块 / 行程卡

    const todayTrips = list.filter(t => tripOnDate(t, today) && active(t)).sort((a, b) => tripKeyOn(a, today).localeCompare(tripKeyOn(b, today)));
    const tomorrowTrips = list.filter(t => tripOnDate(t, tomorrow) && active(t)).sort((a, b) => tripKeyOn(a, tomorrow).localeCompare(tripKeyOn(b, tomorrow)));
    // 明日需约车：按「明天的行程段」展开（每段独立约车状态，跨天往返的回程接机也会出现在对应日期）
    const tomorrowCarItems = [];
    tomorrowTrips.forEach(t => daySegs(t, tomorrow).forEach(x => {
      const c = segCarOf(t, x.i);
      if (c.needCar) tomorrowCarItems.push({ t, car: c });
    }));

    // 1) 明日需约车卡片（条目点击进详情；🔔立即提醒按钮，对齐小程序）
    $('#board-tomorrowcar').innerHTML = tomorrowCarItems.length ? `
      <div class="card-tool warn-card">
        <div class="row" style="margin-bottom:4px"><b style="color:#c05621">⚠️ 明日需约车（${tomorrowCarItems.length}）</b>
          <span class="flex1"></span><button id="btn-tomcar-remind" class="small ghost">🔔 立即提醒</button></div>
        ${tomorrowCarItems.map(x => `<div class="small muted car-line" data-id="${x.t.id}"><span class="tag ${x.car.carBooked ? 'tag-green' : 'tag-red'}">${x.car.carBooked ? '已约车' : '未约车'}</span>
          ${esc(execNameOf(x.t))} · ${tomorrow}${weekdayOf(tomorrow)} · ${esc(x.car.carType || '')} · ${esc(x.car.pickupTime || '')} ${esc(x.car.pickupAddr || '')}→${esc(x.car.dropoffAddr || '')}
          ${x.car.carInfo ? ' · ' + esc(x.car.carInfo) : ''}</div>`).join('')}
      </div>` : '';
    tomorrowCarItems.forEach(x => { BOARD.cache[x.t.id] = x.t; });
    const tomRemind = $('#btn-tomcar-remind');
    if (tomRemind) tomRemind.onclick = remindNow;
    $('#board-tomorrowcar').querySelectorAll('.car-line').forEach(line => {
      line.onclick = () => openDetail(line.dataset.id);
    });

    // 2) 今明两天行程（可折叠；条目点击进详情、长按/右键删除，对齐小程序）
    const un = tomorrowTrips.reduce((n, t) => n + daySegs(t, tomorrow).filter(x => { const c = segCarOf(t, x.i); return c.needCar && !c.carBooked; }).length, 0);
    let nearSummary = `今天 ${todayTrips.length} 条 · 明天 ${tomorrowTrips.length} 条`;
    if (un) nearSummary += ` · 未约车 ${un}`;
    const nearBlock = (t, day) => `
      <div class="day-block" data-id="${t.id}" data-name="${esc(execNameOf(t))}">
        <div class="day-title">${esc(execNameOf(t))} ${daySegs(t, day).map(x => segCarTag(segCarOf(t, x.i))).filter(Boolean).join(' ')}</div>
        ${segLinesOn(t, day)}
      </div>`;
    $('#board-near').innerHTML = `
      <div class="card-tool near-card">
        <div class="near-head" id="near-head">
          <div><b>今明两天行程</b><div class="muted small">${nearSummary}</div></div>
          <span class="arrow ${BOARD.nearOpen ? 'up' : ''}">▾</span>
        </div>
        ${BOARD.nearOpen ? `
        <div class="day-label">今天（${today}）</div>
        ${todayTrips.length ? todayTrips.map(t => nearBlock(t, today)).join('') : '<div class="muted small">今天暂无行程</div>'}
        <div class="day-label">明天（${tomorrow}）</div>
        ${tomorrowTrips.length ? tomorrowTrips.map(t => nearBlock(t, tomorrow)).join('') : '<div class="muted small">明天暂无行程</div>'}` : ''}
      </div>`;
    const head = $('#near-head');
    if (head) head.onclick = () => { BOARD.nearOpen = !BOARD.nearOpen; loadBoard(); };
    todayTrips.concat(tomorrowTrips).forEach(t => { BOARD.cache[t.id] = t; });
    $('#board-near').querySelectorAll('.day-block').forEach(block => {
      block.onclick = () => openDetail(block.dataset.id);
      bindLongPress(block, () => delTripById(block.dataset.id, block.dataset.name));
    });

    // 3) 行程卡片（当日 / 全部）
    let cards, cardDate = '';   // cardDate 非空=当日模式（按天投影）；空=全部模式（完整展示整条行程）
    if (BOARD.mode === 'day') {
      cardDate = $('#board-date').value || today;
      cards = filtered.filter(t => tripOnDate(t, cardDate)).sort((a, b) => tripKeyOn(a, cardDate).localeCompare(tripKeyOn(b, cardDate)));
      if (!cards.length) { box.innerHTML = '<p class="empty">当日暂无行程</p>'; return; }
    } else {
      cards = filtered.slice().sort((a, b) => tripKey(b).localeCompare(tripKey(a)));
      if (!cards.length) { box.innerHTML = '<p class="empty">暂无行程</p>'; return; }
    }
    box.innerHTML = cards.map(t => `
      <div class="trip-card" data-id="${t.id}">
        <div class="top"><span class="exec">${esc(execNameOf(t))} · ${cardDate || t.date} ${weekdayOf(cardDate || t.date)}</span>${statusTag(t)}</div>
        ${cardDate ? segLinesOn(t, cardDate) : segLinesHtml(t)}
        ${cardDate ? crossDayHint(t, cardDate) : ''}
        <div class="row" style="margin-top:8px;margin-bottom:0">
          <div>${carTagsOn(t, cardDate)}</div>
        </div>
        <div class="actions">
          ${carButtonsHtml(t, cardDate)}
          <button class="small act-del">删除</button>
          <span class="muted small" style="align-self:center;margin-left:auto">点卡片改行程/状态</span>
        </div>
      </div>`).join('');
    cards.forEach(t => { BOARD.cache[t.id] = t; });
    box.querySelectorAll('.trip-card').forEach(card => {
      card.onclick = e => { if (e.target.closest('button')) return; openDetail(card.dataset.id); };
    });
    box.querySelectorAll('.act-car').forEach(b => b.onclick = async e => {
      const id = e.target.closest('.trip-card').dataset.id;
      try { await api('/trips/' + id, { method: 'POST', body: { segIndex: Number(e.target.dataset.seg || 0), carBooked: Number(e.target.dataset.v) } }); toast('已更新'); loadBoard(); }
      catch (err) { toast(err.message); }
    });
    box.querySelectorAll('.act-del').forEach(b => b.onclick = async e => {
      const card = e.target.closest('.trip-card');
      if (!confirm('确定删除这条行程吗？删除后不可恢复。')) return;
      try { await api('/admin/trips/' + card.dataset.id + '/delete', { method: 'POST', body: {} }); toast('已删除'); loadBoard(); }
      catch (err) { toast(err.message); }
    });
  } catch (e) { box.innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; }
}
function execNameOf(t) {
  const e = EXEC_CACHE.find(x => x.id === t.execId);
  return (e && e.name) || t.execName || '?';
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- 行程详情编辑（对齐小程序 trip-detail） ----------
let TM = null;   // 当前编辑的行程
const $tm = s => document.querySelector('#trip-modal ' + s);

function openDetail(id) {
  const t = BOARD.cache[id];
  if (!t) return;
  TM = t;
  // 高管下拉
  const sel = $tm('#tm-exec');
  sel.innerHTML = EXEC_CACHE.map(e => `<option value="${e.id}">${esc(e.name)}${e.title ? '（' + esc(e.title) + '）' : ''}</option>`).join('');
  sel.value = t.execId;
  $tm('#tm-date').value = t.date;
  // 行程段（每段带自己的段级约车信息，旧数据回退首段）
  renderSegs(segsOf(t).map((s, i) => Object.assign({}, s, { _car: segCarOf(t, i) })));
  // 状态
  setSt(t.status || 'active');
  $tm('#tm-raw').value = t.rawText || '';
  // 已保存的人工编辑话术：可继续在框里改；有则显示，无则隐藏
  const savedIsExec = !t.carSpeech && !!t.execSpeech;
  const savedSpeech = t.carSpeech || t.execSpeech || '';
  tmSpeechKind = savedIsExec ? 'exec' : (t.carSpeech ? 'car' : '');
  const spOut = $tm('#tm-speech-out');
  spOut.value = savedSpeech;
  spOut.classList.toggle('hidden', !savedSpeech);
  $tm('#tm-copy').classList.toggle('hidden', !savedSpeech);
  $('#trip-modal').classList.remove('hidden');
}
function closeDetail() { $('#trip-modal').classList.add('hidden'); TM = null; }
$('#tm-close').onclick = closeDetail;
$('#trip-modal').onclick = e => { if (e.target.id === 'trip-modal') closeDetail(); };

function renderSegs(segs) {
  const CAR_TYPES = ['送机/站', '接机/站', '临时'];
  const box = $tm('#tm-segs');
  box.innerHTML = segs.map((s, i) => {
    const car = s._car || s;   // 优先用 openDetail 传入的段级约车，其次用收集行自带的段级字段
    return `
    <div class="seg-edit" data-i="${i}">
      <div class="line"><b>行程段 ${i + 1}</b>${segs.length > 1 ? `<button class="small seg-del" style="color:#c33">删除</button>` : ''}</div>
      <div class="grid2">
        <label>日期（本段出发日） <input class="s-date" type="date" value="${esc(segDateOf(s, TM ? TM.date : ''))}"></label>
        <label>座位 <input class="s-seat" type="text" value="${esc(s.seat || '')}"></label>
        <label>航班/车次 <input class="s-no" type="text" value="${esc(s.flightNo || s.trainNo || '')}" placeholder="如 G6551 / CZ3456"></label>
        <label>出发地 <input class="s-dep" type="text" value="${esc(s.depCity || '')}"></label>
        <label>航站楼/车站 <input class="s-depst" type="text" value="${esc(s.depStation || '')}"></label>
        <label>出发时间 <input class="s-dept" type="text" value="${esc(s.depTime || '')}" maxlength="5" placeholder="14:09"></label>
        <label>到达地 <input class="s-arr" type="text" value="${esc(s.arrCity || '')}"></label>
        <label>航站楼/车站 <input class="s-arrst" type="text" value="${esc(s.arrStation || '')}"></label>
        <label>到达时间 <input class="s-arrt" type="text" value="${esc(dispArrTime(s.arrTime))}" maxlength="12" placeholder="18:11" title="次日到达写成 次日01:30"></label>
      </div>
      <label class="chk seg-car"><input class="s-needcar" type="checkbox" ${car.needCar ? 'checked' : ''}> 此段需约车</label>
      <button type="button" class="ghost small s-makespeech" data-seg="${i}" style="margin:2px 0 4px">🚗 生成此段约车话术</button>
      <div class="car-extra ${car.needCar ? '' : 'hidden'}">
        <div class="grid2">
          <label>车型 <select class="s-cartype">${CAR_TYPES.map(v => `<option ${v === (car.carType || '') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="chk"><input class="s-booked" type="checkbox" ${car.needCar && car.carBooked ? 'checked' : ''}> 已约车</label>
          <label>上车时间 <input class="s-pickupt" type="text" inputmode="numeric" maxlength="5" value="${esc(car.pickupTime || '')}" placeholder="如 11:00"></label>
          <label>上车地点 <input class="s-pickupa" type="text" value="${esc(car.pickupAddr || '')}" placeholder="如 白云机场T2"></label>
          <label>下车地点 <input class="s-dropoffa" type="text" value="${esc(car.dropoffAddr || '')}"></label>
        </div>
        <label>车辆信息（司机/车牌，可留空） <input class="s-carinfo" type="text" value="${esc(car.carInfo || '')}"></label>
      </div>
    </div>`;
  }).join('');
  box.querySelectorAll('.seg-edit').forEach(row => {
    const nc = row.querySelector('.s-needcar');
    if (nc) nc.onchange = () => row.querySelector('.car-extra').classList.toggle('hidden', !nc.checked);
  });
  // 段内按钮：点哪段就按哪段生成约车话术（解决多段行程只能生成第一段的问题）
  box.querySelectorAll('.s-makespeech').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.seg);
    showSpeech(buildSpeech('car', i), 'car');
    toast('已按第 ' + (i + 1) + ' 段生成约车话术，可直接修改后复制');
  });
  box.querySelectorAll('.seg-del').forEach(b => b.onclick = () => {
    const rows = collectSegs();
    rows.splice(Number(b.closest('.seg-edit').dataset.i), 1);
    renderSegs(rows);
  });
}
function collectSegs() {
  return Array.from($tm('#tm-segs').querySelectorAll('.seg-edit')).map(row => {
    const no = row.querySelector('.s-no').value.trim();
    const isFlight = /^[A-Z0-9]{2}\d/i.test(no.replace(/\(.*\)/, ''));
    const nc = row.querySelector('.s-needcar');
    const on = nc && nc.checked;
    return {
      flightNo: isFlight ? no : '',
      trainNo: isFlight ? '' : no,
      depCity: row.querySelector('.s-dep').value.trim(),
      depStation: row.querySelector('.s-depst').value.trim(),
      depTime: row.querySelector('.s-dept').value.trim(),
      arrCity: row.querySelector('.s-arr').value.trim(),
      arrStation: row.querySelector('.s-arrst').value.trim(),
      arrTime: dispArrTime(row.querySelector('.s-arrt').value.trim()),
      seat: row.querySelector('.s-seat').value.trim(),
      date: row.querySelector('.s-date') ? row.querySelector('.s-date').value.trim() : (TM ? TM.date : ''),
      weekday: '',
      // 段级约车：每段独立的约车状态与用车信息
      needCar: on ? 1 : 0,
      carBooked: on && row.querySelector('.s-booked').checked ? 1 : 0,
      carType: on ? row.querySelector('.s-cartype').value : '',
      pickupTime: on ? row.querySelector('.s-pickupt').value.trim() : '',
      pickupAddr: on ? row.querySelector('.s-pickupa').value.trim() : '',
      dropoffAddr: on ? row.querySelector('.s-dropoffa').value.trim() : '',
      carInfo: on ? row.querySelector('.s-carinfo').value.trim() : ''
    };
  });
}
$('#tm-addseg').onclick = () => {
  const rows = collectSegs();
  rows.push({ flightNo: '', trainNo: '', depCity: '', depStation: '', depTime: '', arrCity: '', arrStation: '', arrTime: '', seat: '', date: (rows[0] && rows[0].date) || TM.date, weekday: '' });
  renderSegs(rows);
};
function setSt(v) {
  $tm('#tm-status').querySelectorAll('.st').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  // 改签状态下才显示"重新录入行程"按钮（对齐小程序改签流程）
  $tm('#tm-reenter').classList.toggle('hidden', v !== 'changed');
}
$tm('#tm-status').querySelectorAll('.st').forEach(b => b.onclick = () => setSt(b.dataset.v));

// ---------- 话术生成（完整移植小程序 genSpeech 模板） ----------
function mdOf(dateStr) {
  const d = new Date((dateStr || '') + 'T00:00:00+08:00');
  if (isNaN(d.getTime())) return { m: '', d: '' };
  return { m: d.getMonth() + 1, d: d.getDate() };
}
// 称呼：存储称呼无效时退回"姓+总"
function titleOf(execName, storedTitle) {
  const n = (execName || '').trim();
  let t = (storedTitle || '').trim();
  if (t && n && (t === n || t === n + '总')) t = '';
  if (t === '领导') t = '';
  if (!t && n) t = n.charAt(0) + '总';
  return t || '领导';
}
// 到达时间统一显示：把 01:30(+1)/01:30（+1）/次日01:30/隔天01:30 统一显示为"次日01:30"；
// 普通时间原样返回。解析器现在输出 次日HH:MM，此函数同时兼容旧的 (+1) 格式数据。
function dispArrTime(t) {
  const s = String(t || '').trim();
  if (!s) return '';
  const m = s.match(/(\d{1,2}:\d{2})/);
  if (!m) return s;
  const next = /次日|隔天|\(\s*\+\s*\d?\s*\)|（\s*\+\s*\d?\s*）|\+\s*\d/.test(s);
  return (next ? '次日' : '') + m[1];
}
// 时间段前缀：凌晨/上午/中午/下午/晚上（兼容"次日01:30"带前缀的时间）
function periodOf(t) {
  const h = parseInt(String(t || '').replace(/^\s*(次日|隔天)/, '').split(':')[0], 10);
  if (isNaN(h)) return '';
  if (h < 6) return '凌晨';
  if (h < 12) return '上午';
  if (h < 14) return '中午';
  if (h < 18) return '下午';
  return '晚上';
}
// "明天"处理：默认明天；非次日则替换为今天/后天/周X/具体日期
function dayWord(date, baseDateStr) {
  const base = new Date((baseDateStr || todayStr()) + 'T00:00:00+08:00');
  const cur = new Date((date || '') + 'T00:00:00+08:00');
  if (isNaN(base.getTime()) || isNaN(cur.getTime())) return '';
  const diff = Math.round((cur - base) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  if (diff > 2 && diff <= 7) return '周' + WEEK[cur.getDay()];
  return (cur.getMonth() + 1) + '月' + cur.getDate() + '日';
}
function minusMinutes(hhmm, mins) {
  const m = /(\d{1,2}):(\d{2})/.exec(hhmm || '');
  if (!m) return hhmm;
  let total = (+m[1]) * 60 + (+m[2]) - mins;
  if (total < 0) total += 24 * 60;
  const h = Math.floor(total / 60), mm = total % 60;
  return (h < 10 ? '0' + h : '' + h) + ':' + (mm < 10 ? '0' + mm : '' + mm);
}
// 高管汇报话术（订票成功通知）
function execSpeechText(trip) {
  const title = titleOf(trip.execName, trip.title);
  const segs = (trip.segments || []).map(s => {
    const { m, d } = mdOf(s.date || trip.date);
    const md = m ? `${m}月${d}日` : '';
    const no = s.flightNo || s.trainNo || '';
    let line = `${md}${s.weekday || ''}，${no}，`;
    line += `${s.depCity || ''}${s.depStation || ''}(${s.depTime || ''})→${s.arrCity || ''}${s.arrStation || ''}(${dispArrTime(s.arrTime)})`;
    if (s.seat) line += `，${s.seat}`;
    return line;
  });
  return `${title}，已订票成功：\n${segs.join('\n\n')}`;
}
// 约车话术（发司机调度/祥兰）：送机/接机/临时三种模板
function driverSpeechText(cb, baseDateStr) {
  const title = titleOf(cb.execName, cb.title);
  const day = dayWord(cb.date, baseDateStr);
  const { m, d } = mdOf(cb.date);
  const md = `${m}月${d}日`;
  const wd = cb.weekday || weekdayOf(cb.date);
  const p = periodOf(cb.pickupTime);
  const phone = cb.phone ? (' ' + String(cb.phone).trim()) : '';
  const flightNo = cb.flightNo || '';
  const flightTime = cb.flightTime || '';
  const useTime = cb.pickupTime || '';
  const flightTag = /实承/.test(flightNo) ? flightNo : (flightNo ? `（${flightNo}）` : '');
  const type = cb.carType || '';
  const isPick = type.indexOf('接机') >= 0;
  const from = cb.fromAddr || cb.pickupAddr || (isPick ? (cb.terminal || '集团') : '集团');
  const dest = cb.destAddr || cb.dropoffAddr || (isPick ? '集团' : (cb.terminal || '集团'));
  if (type.indexOf('送机') >= 0) {
    return `祥兰，麻烦帮忙安排一下${day}${title}的送机/站：\n`
      + `1.时间：${wd}（${md}）${p}${useTime}\n`
      + `2.用车人：${title}${phone}\n`
      + `3.行程：${useTime}${from}出发去${dest}${flightTag}${flightTime ? flightTime + '起飞' : ''}`;
  }
  if (isPick) {
    return `祥兰，麻烦安排${title}${day}${p}接机/站\n`
      + `1.时间：${wd}（${md}）${p}${useTime}\n`
      + `2.用车人：${title}${phone}\n`
      + `3.行程：${useTime}前在${from}接${title}回${dest}${flightTag}${flightTime ? flightTime + '落地' : ''}`;
  }
  return `祥兰，麻烦帮忙安排一下${day}${title}的用车：\n`
    + `1.时间：${wd}（${md}）${p}${useTime}\n`
    + `2.用车人：${title}${phone}\n`
    + `3.行程：${useTime}从${from}前往${dest}`;
}

// 登记表单版话术生成：按表单当前填写内容（高管/日期/行程段/车型/时间地点）实时生成
function regBuildSpeech(f, kind, segIndex) {
  const exec = EXEC_CACHE.find(x => x.id === f.querySelector('.f-exec').value) || {};
  const date = f.querySelector('.f-date').value;
  const rows0 = collectRegSegs(f.querySelector('.segs'));
  const segs = rows0.map(r => {
    const d = r.date || date;
    return Object.assign({}, r, { date: d, weekday: weekdayOf(d) });
  });
  if (kind === 'car') {
    // 约车话术按段生成：点某段的「生成此段话术」时传 segIndex 用该段；未指定时取第一个需约车段（兼容旧习惯）
    const r0 = (Number.isInteger(segIndex) && rows0[segIndex]) ? rows0[segIndex] : rows0.find(r => r.needCar);
    if (!r0) return '请先在行程段中勾选「此段需约车」，再生成约车话术';
    const d0 = r0.date || date;
    const seg = Object.assign({}, r0, { date: d0, weekday: weekdayOf(d0) });
    const type = r0.carType || '';
    const isPick = type.indexOf('接机') >= 0;
    // 未填上车时间兜底：送机 = 起飞前 2.5 小时；接机 = 落地时间
    const flightTime = (isPick ? dispArrTime(seg.arrTime) : seg.depTime) || '';
    let useTime = r0.pickupTime;
    if (!useTime && flightTime) useTime = isPick ? flightTime : minusMinutes(flightTime, 150);
    return driverSpeechText({
      carType: type,
      execName: exec.name || '',
      title: exec.title || '',
      date: d0, weekday: weekdayOf(d0),
      pickupTime: useTime,
      terminal: isPick ? ((seg.arrCity || '') + (seg.arrStation || '')) : ((seg.depCity || '') + (seg.depStation || '')),
      flightNo: seg.flightNo || seg.trainNo || '',
      flightTime,
      fromAddr: r0.pickupAddr || '',
      destAddr: r0.dropoffAddr || '',
      phone: (f.querySelector('.f-exphone') ? f.querySelector('.f-exphone').value.trim() : '') || exec.phone || ''
    });
  }
  return execSpeechText({ execName: exec.name || '', title: exec.title || '', date, segments: segs });
}

function buildSpeech(kind, segIndex) {  const exec = EXEC_CACHE.find(x => x.id === $tm('#tm-exec').value) || {};
  const date = $tm('#tm-date').value;
  const rows = collectSegs();
  const segs = rows;
  if (kind === 'car') {
    // 约车话术按段生成：点某段的「生成此段话术」时传 segIndex 用该段；未指定时取第一个需约车段（兼容旧习惯）
    const r0 = (Number.isInteger(segIndex) && rows[segIndex]) ? rows[segIndex] : rows.find(r => r.needCar);
    if (!r0) return '此行程没有勾选需约车的行程段，请在行程段中勾选「此段需约车」';
    const d0 = r0.date || date;
    const seg = Object.assign({}, r0, { date: d0, weekday: weekdayOf(d0) });
    const type = r0.carType || '';
    const isPick = type.indexOf('接机') >= 0;
    // 未填用车时间兜底：送机 = 起飞前 2.5 小时；接机 = 落地时间
    const flightTime = (isPick ? dispArrTime(seg.arrTime) : seg.depTime) || '';
    let useTime = r0.pickupTime;
    if (!useTime && flightTime) useTime = isPick ? flightTime : minusMinutes(flightTime, 150);
    return driverSpeechText({
      carType: type,
      execName: exec.name || execNameOf(TM),
      title: exec.title || '',
      date: d0, weekday: weekdayOf(d0),
      pickupTime: useTime,
      terminal: isPick ? ((seg.arrCity || '') + (seg.arrStation || '')) : ((seg.depCity || '') + (seg.depStation || '')),
      flightNo: seg.flightNo || seg.trainNo || '',
      flightTime,
      fromAddr: r0.pickupAddr || '',
      destAddr: r0.dropoffAddr || '',
      phone: exec.phone || ''
    });
  }
  return execSpeechText({
    execName: exec.name || execNameOf(TM),
    title: exec.title || '',
    date,
    segments: segs.map(s => {
      const d = s.date || date;
      return Object.assign({}, s, { date: d, weekday: weekdayOf(d) });
    })
  });
}
let tmSpeechKind = '';   // 当前话术框里是哪种话术：car / exec（用于保存回对应字段）
$tm('#tm-speech-car').onclick = () => showSpeech(buildSpeech('car'), 'car');
$tm('#tm-speech-exec').onclick = () => showSpeech(buildSpeech('exec'), 'exec');
function showSpeech(text, kind) {
  const out = $tm('#tm-speech-out');
  out.value = text;
  if (kind) tmSpeechKind = kind;
  out.classList.remove('hidden');
  $tm('#tm-copy').classList.remove('hidden');
}
$tm('#tm-copy').onclick = () => {
  const out = $tm('#tm-speech-out');
  out.select();
  navigator.clipboard ? navigator.clipboard.writeText(out.value).then(() => toast('已复制')) : document.execCommand('copy');
};

$tm('#tm-save').onclick = async () => {
  if (!TM) return;
  const mainDate = $tm('#tm-date').value;
  const savedSegs = collectSegs().map(r => {
    const d = r.date || mainDate;
    return Object.assign({}, r, { date: d, weekday: weekdayOf(d) });
  });
  const body = {
    execId: $tm('#tm-exec').value,
    date: (savedSegs[0] && savedSegs[0].date) || mainDate,
    segments: savedSegs,
    status: $tm('#tm-status').querySelector('.st.on') ? $tm('#tm-status').querySelector('.st.on').dataset.v : 'active'
  };
  // 保存人工编辑过的话术（框里有内容才写入对应字段）
  const speechVal = $tm('#tm-speech-out').value;
  if (speechVal && tmSpeechKind === 'exec') { body.execSpeech = speechVal; body.carSpeech = TM.carSpeech || ''; }
  else if (speechVal) { body.carSpeech = speechVal; body.execSpeech = TM.execSpeech || ''; }
  try {
    await api('/trips/' + TM.id, { method: 'POST', body });
    // 把人工核对后的结果（含编辑话术）写入解析记忆，下次同样订单自动填回
    const raw = (TM.rawText || '').trim();
    if (raw) {
      try {
        await api('/learn', { method: 'POST', body: {
          raw, segments: body.segments, execId: body.execId,
          carSpeech: body.carSpeech || '', execSpeech: body.execSpeech || ''
        } });
      } catch (e) { /* 记忆失败不影响保存 */ }
    }
    toast('已保存');
    // 若用户在约车话术里补/改了高管电话，同步回高管档案
    syncExecPhone(body.execId, null, $tm('#tm-speech-out'));
    closeDetail();
    loadBoard();
  } catch (e) { toast(e.message); }
};
$tm('#tm-del').onclick = async () => {
  if (!TM) return;
  if (!confirm('确定删除这条行程吗？删除后不可恢复。')) return;
  try {
    await api('/admin/trips/' + TM.id + '/delete', { method: 'POST', body: {} });
    toast('已删除');
    closeDetail();
    loadBoard();
  } catch (e) { toast(e.message); }
};

// ---------- 改签：重新录入行程（新行程直接顶替本条，对齐小程序） ----------
let REPLACE = null;   // {id, label} 改签模式下保存时替换该行程
$tm('#tm-reenter').onclick = () => {
  if (!TM) return;
  if (!confirm('将进入登记页粘贴/拍摄新的订票信息；保存后新行程会直接顶替本条行程，原约车确认自动失效。继续吗？')) return;
  REPLACE = { id: TM.id, label: `${execNameOf(TM)} ${TM.date} ${weekdayOf(TM.date)} 的行程` };
  $('#replace-banner').classList.remove('hidden');
  $('#replace-info').textContent = `保存后将替换：${REPLACE.label}`;
  closeDetail();
  switchTab('add');
  $('#raw-text').focus();
  toast('已进入改签模式，请粘贴或拍摄新的订票信息');
};
$('#btn-replace-cancel').onclick = () => {
  REPLACE = null;
  $('#replace-banner').classList.add('hidden');
  toast('已取消改签');
};

// ---------- 登记行程 ----------
// 高管电话自动回写：登记页输入框 或 约车话术"用车人"行里被补充/修改的号码，保存时写回高管档案
async function syncExecPhone(execId, inputEl, speechEl) {
  const exec = EXEC_CACHE.find(e => e.id === execId);
  if (!exec) return;
  const orig = exec.phone || '';
  const typed = inputEl ? String(inputEl.value || '').trim() : '';
  const speech = speechEl ? String(speechEl.value || '') : '';
  const carLine = speech.split('\n').find(l => l.indexOf('用车人') >= 0) || '';
  const m = carLine.match(/1[3-9]\d{9}|0\d{2,3}[- ]?\d{7,8}/);
  const fromSpeech = m ? m[0] : '';
  let next = '';
  if (typed && typed !== orig) next = typed;
  else if (fromSpeech && fromSpeech !== orig) next = fromSpeech;
  if (!next || !/^[\d+\-\s()]{6,25}$/.test(next)) return;
  try {
    await api('/execs/' + execId + '/phone', { method: 'POST', body: { phone: next } });
    exec.phone = next;
    toast('高管电话已同步到档案');
  } catch (e) { /* 无权限等情况不阻断行程保存 */ }
}

$('nav').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  switchTab(b.dataset.tab);
  if (b.dataset.tab === 'board') loadBoard();
  if (b.dataset.tab === 'history') loadHistory();
  if (b.dataset.tab === 'admin') loadAdmin();
});

$('#btn-parse').onclick = async () => {
  const text = $('#raw-text').value.trim();
  if (!text) return toast('请先粘贴行程文本');
  try {
    const j = await api('/parse', { method: 'POST', body: { text } });
    if (!j.segments || !j.segments.length) return toast('未能解析出行程，请检查文本或手动填写');
    renderParsed(j.segments, j.execName, text, j.learned, j.carSpeech, j.execSpeech);
  } catch (e) { toast(e.message); }
};

// ---- OCR：拍照/选图 → 服务端识别 → 自动解析 ----
// 原图预览：选图后立刻显示，供核对解析结果；点图全屏放大
let OCR_PREVIEW_SRC = '';
function openOcrViewer() {
  if (!OCR_PREVIEW_SRC) return;
  $('#ocr-viewer-img').src = OCR_PREVIEW_SRC;
  $('#ocr-viewer').classList.remove('hidden');
}
function showOcrPreview(file) {
  const reader = new FileReader();
  reader.onload = () => {
    OCR_PREVIEW_SRC = reader.result;
    $('#ocr-preview-img').src = OCR_PREVIEW_SRC;
    $('#ocr-preview').classList.remove('hidden');
  };
  reader.onerror = () => {};
  reader.readAsDataURL(file);   // 用原图，不压缩，保证细节可辨认
}
$('#ocr-preview-img').onclick = openOcrViewer;
$('#ocr-viewer').onclick = () => $('#ocr-viewer').classList.add('hidden');
$('#btn-ocr-preview-close').onclick = () => $('#ocr-preview').classList.add('hidden');

$('#btn-ocr').onclick = () => $('#ocr-file').click();
$('#ocr-file').onchange = async e => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  showOcrPreview(file);   // 先显示原图，识别中也能对照
  const hint = $('#ocr-hint');
  hint.textContent = '识别中，请稍候…';
  try {
    const dataUrl = await compressImage(file, 1600, 0.82);
    const j = await api('/ocr', { method: 'POST', body: { image: dataUrl } });
    $('#raw-text').value = j.text || '';
    if (!j.segments || !j.segments.length) {
      hint.textContent = '已识别文字，但未解析出结构，请核对下方文本后手动修正';
      return;
    }
    hint.textContent = `识别成功：${j.lines} 行文字，解析出 ${j.segments.length} 段行程${j.learned ? '（已套用您上次的修正结果）' : ''}｜解析引擎 20261116c`;
    if (j.warn) { hint.textContent = '⚠️ ' + j.warn; hint.classList.add('warn-text'); }
    else hint.classList.remove('warn-text');
    renderParsed(j.segments, j.execName, j.text || '', j.learned, j.carSpeech, j.execSpeech);
  } catch (err) {
    hint.textContent = '识别失败：' + err.message;
    toast(err.message);
  }
};

// 客户端压缩：长边限制 + JPEG 质量，避免上传过大
function compressImage(file, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片格式不支持'));
      img.onload = () => {
        let { width: w, height: h } = img;
        const scale = Math.min(1, maxSide / Math.max(w, h));
        w = Math.round(w * scale); h = Math.round(h * scale);
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// 渲染解析结果（文本解析与 OCR 共用）：一条行程可含多段，支持增删改，高管自动匹配
function blankRegSeg() {
  return { flightNo: '', trainNo: '', depCity: '', depStation: '', depTime: '', arrCity: '', arrStation: '', arrTime: '', seat: '', date: '', weekday: '' };
}
// 解析结果段 → 编辑器段（航班号归 flightNo，车次归 trainNo）
function normalizeParsedSeg(s) {
  s = s || {};
  const row = blankRegSeg();
  if (s.type === 'flight') row.flightNo = s.flightNo || '';
  else if (s.type === 'train') row.trainNo = s.trainNo || s.flightNo || '';
  row.depCity = s.depCity || ''; row.depStation = s.depStation || '';
  row.depTime = s.depTime || ''; row.arrCity = s.arrCity || '';
  row.arrStation = s.arrStation || ''; row.arrTime = dispArrTime(s.arrTime);
  row.seat = s.seat || ''; row.date = s.date || ''; row.weekday = s.weekday || '';
  return row;
}
function renderRegSegs(box, segs) {
  const CAR_TYPES = ['送机/站', '接机/站', '临时'];
  box.innerHTML = segs.map((s, i) => {
    const car = s._car || s;   // 优先用详情传入的段级约车，其次用收集行自带的段级字段
    return `
    <div class="seg-edit" data-i="${i}">
      <div class="line"><b>行程段 ${i + 1}</b>${segs.length > 1 ? `<button class="small r-segdel" style="color:#c33">删除</button>` : ''}</div>
      <div class="grid2">
        <label>日期（本段出发日） <input class="r-date" type="date" value="${esc(s.date || '')}"></label>
        <label>座位 <input class="r-seat" type="text" value="${esc(s.seat || '')}"></label>
        <label>航班/车次 <input class="r-no" type="text" value="${esc(s.flightNo || s.trainNo || '')}" placeholder="如 G6551 / CZ3456"></label>
        <label>出发地 <input class="r-dep" type="text" value="${esc(s.depCity || '')}"></label>
        <label>航站楼/车站 <input class="r-depst" type="text" value="${esc(s.depStation || '')}"></label>
        <label>出发时间 <input class="r-dept" type="text" value="${esc(s.depTime || '')}" maxlength="5" placeholder="14:09"></label>
        <label>到达地 <input class="r-arr" type="text" value="${esc(s.arrCity || '')}"></label>
        <label>航站楼/车站 <input class="r-arrst" type="text" value="${esc(s.arrStation || '')}"></label>
        <label>到达时间 <input class="r-arrt" type="text" value="${esc(dispArrTime(s.arrTime))}" maxlength="12" placeholder="18:11" title="次日到达写成 次日01:30"></label>
      </div>
      <label class="chk seg-car"><input class="r-needcar" type="checkbox" ${car.needCar ? 'checked' : ''}> 此段需约车</label>
      <button type="button" class="ghost small r-makespeech" data-seg="${i}" style="margin:2px 0 4px">🚗 生成此段约车话术</button>
      <div class="car-extra ${car.needCar ? '' : 'hidden'}">
        <div class="grid2">
          <label>车型 <select class="r-cartype">${CAR_TYPES.map(v => `<option ${v === (car.carType || '') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="chk"><input class="r-booked" type="checkbox" ${car.needCar && car.carBooked ? 'checked' : ''}> 已约车</label>
          <label>上车时间 <input class="r-pickupt" type="text" inputmode="numeric" maxlength="5" value="${esc(car.pickupTime || '')}" placeholder="如 11:00"></label>
          <label>上车地点 <input class="r-pickupa" type="text" value="${esc(car.pickupAddr || '')}" placeholder="如 白云机场T2"></label>
          <label>下车地点 <input class="r-dropoffa" type="text" value="${esc(car.dropoffAddr || '')}"></label>
        </div>
        <label>车辆信息（司机/车牌，可留空） <input class="r-carinfo" type="text" value="${esc(car.carInfo || '')}"></label>
      </div>
    </div>`;
  }).join('');
  box.querySelectorAll('.seg-edit').forEach(row => {
    const nc = row.querySelector('.r-needcar');
    if (nc) nc.onchange = () => row.querySelector('.car-extra').classList.toggle('hidden', !nc.checked);
  });
  box.querySelectorAll('.r-segdel').forEach(b => b.onclick = () => {
    const rows = collectRegSegs(box);
    rows.splice(Number(b.closest('.seg-edit').dataset.i), 1);
    renderRegSegs(box, rows.length ? rows : [blankRegSeg()]);
  });
}
function collectRegSegs(box) {
  return Array.from(box.querySelectorAll('.seg-edit')).map(row => {
    const no = row.querySelector('.r-no').value.trim();
    const isFlight = /^[A-Z0-9]{2}\d/i.test(no.replace(/\(.*\)/, ''));
    const nc = row.querySelector('.r-needcar');
    const on = nc && nc.checked;
    return {
      flightNo: isFlight ? no : '',
      trainNo: isFlight ? '' : no,
      depCity: row.querySelector('.r-dep').value.trim(),
      depStation: row.querySelector('.r-depst').value.trim(),
      depTime: row.querySelector('.r-dept').value.trim(),
      arrCity: row.querySelector('.r-arr').value.trim(),
      arrStation: row.querySelector('.r-arrst').value.trim(),
      arrTime: dispArrTime(row.querySelector('.r-arrt').value.trim()),
      seat: row.querySelector('.r-seat').value.trim(),
      date: row.querySelector('.r-date') ? row.querySelector('.r-date').value.trim() : '',
      // 段级约车：每段独立的约车状态与用车信息
      needCar: on ? 1 : 0,
      carBooked: on && row.querySelector('.r-booked').checked ? 1 : 0,
      carType: on ? row.querySelector('.r-cartype').value : '',
      pickupTime: on ? row.querySelector('.r-pickupt').value.trim() : '',
      pickupAddr: on ? row.querySelector('.r-pickupa').value.trim() : '',
      dropoffAddr: on ? row.querySelector('.r-dropoffa').value.trim() : '',
      carInfo: on ? row.querySelector('.r-carinfo').value.trim() : ''
    };
  });
}

function renderParsed(segments, execName, rawText, learned, carSpeech, execSpeech) {
  const regSaved = { car: carSpeech || '', exec: execSpeech || '' };
  const tpl = $('#tpl-trip-form');
  const box = $('#parsed-list');
  segments = segments || [];
  box.innerHTML = (learned ? '<p class="learn-tip">✅ 已按您上次核对修正的结果自动填写（解析记忆生效）</p>' : '')
    + `<p class="muted">解析出 ${segments.length} 段行程，核对后保存${execName ? '（已识别乘机人：' + esc(execName) + '）' : ''}：</p>`
    + (OCR_PREVIEW_SRC ? '<button id="btn-view-original" class="ghost small" style="margin-bottom:8px">🖼 查看原图核对</button>' : '');
  const viewBtn = box.querySelector('#btn-view-original');
  if (viewBtn) viewBtn.onclick = openOcrViewer;
  const node = tpl.content.cloneNode(true);
  const f = node.querySelector('.trip-form');
  const sel = f.querySelector('.f-exec');
  sel.innerHTML = EXEC_CACHE.map(e => `<option value="${e.id}">${esc(e.name)}${e.title ? '（' + esc(e.title) + '）' : ''}</option>`).join('') || '<option value="">（请先在管理页添加高管）</option>';
  if (execName) {
    const hit = EXEC_CACHE.find(e => e.name === execName);
    if (hit) sel.value = hit.id;
  }
  // 高管电话：预填档案值，切换高管时跟着变；用户改过则保存时自动写回档案
  const phoneInput = f.querySelector('.f-exphone');
  const fillPhone = () => { phoneInput.value = (EXEC_CACHE.find(e => e.id === sel.value) || {}).phone || ''; };
  sel.onchange = fillPhone;
  fillPhone();
  const firstDate = (segments[0] && segments[0].date) || todayStr();
  f.querySelector('.f-date').value = /^\d{4}-\d{2}-\d{2}$/.test(firstDate) ? firstDate : todayStr();

  const segsBox = f.querySelector('.segs');
  const segs = segments.length ? segments.map(normalizeParsedSeg) : [blankRegSeg()];
  renderRegSegs(segsBox, segs);
  f.querySelector('.btn-addseg').onclick = () => {
    const rows = collectRegSegs(segsBox);
    const blank = blankRegSeg();
    blank.date = (rows[0] && rows[0].date) || f.querySelector('.f-date').value || todayStr();
    rows.push(blank);
    renderRegSegs(segsBox, rows);
  };

  // 纯约车文本（无航班/车次）：首段自动勾选「此段需约车」并填入临时用车信息
  if (segments.length === 1 && segments[0].type === 'car') {
    segs[0]._car = { needCar: 1, carBooked: 0, carType: '临时', pickupTime: segments[0].depTime || '', pickupAddr: segments[0].depCity || '', dropoffAddr: segments[0].arrCity || '', carInfo: '' };
    renderRegSegs(segsBox, segs);
  }

  // 话术生成（登记时直接生成，可编辑；改动会随保存一并写入行程和解析记忆）
  const speechOut = f.querySelector('.f-speech-out');
  const speechText = f.querySelector('.f-speech-text');
  let regSpeechKind = regSaved.exec ? 'exec' : (regSaved.car ? 'car' : '');
  const showRegSpeech = (text, kind) => { speechText.value = text; if (kind) regSpeechKind = kind; speechOut.classList.remove('hidden'); };
  // 命中解析记忆时，优先回填用户上次改好的话术
  const regSavedSpeech = regSpeechKind === 'exec' ? regSaved.exec : (regSpeechKind === 'car' ? regSaved.car : '');
  if (regSavedSpeech) { speechText.value = regSavedSpeech; speechOut.classList.remove('hidden'); }
  f.querySelector('.f-speech-car').onclick = () => showRegSpeech(regBuildSpeech(f, 'car'), 'car');
  f.querySelector('.f-speech-exec').onclick = () => showRegSpeech(regBuildSpeech(f, 'exec'), 'exec');
  // 段内按钮：点哪段就按哪段生成约车话术（事件委托，段增删重渲染后仍有效）
  segsBox.addEventListener('click', e => {
    const b = e.target.closest('.r-makespeech');
    if (!b) return;
    const i = Number(b.dataset.seg);
    showRegSpeech(regBuildSpeech(f, 'car', i), 'car');
    toast('已按第 ' + (i + 1) + ' 段生成约车话术，可直接修改后复制');
  });
  f.querySelector('.f-speech-copy').onclick = () => {
    speechText.select();
    navigator.clipboard ? navigator.clipboard.writeText(speechText.value).then(() => toast('已复制')) : document.execCommand('copy');
  };

  f.querySelector('.btn-save').onclick = async () => {
    const date = f.querySelector('.f-date').value;
    const segRows = collectRegSegs(segsBox);
    if (!date) return toast('请选择日期');
    if (!segRows.length || (!segRows[0].depCity && !segRows[0].flightNo && !segRows[0].trainNo)) return toast('请至少填写一段行程');
    // 每段用自己的出发日（跨天往返/联程）；主日期仍取首段，兼容看板/提醒/排序
    const savedSegs = segRows.map(r => {
      const d = r.date || date;
      return Object.assign({}, r, { date: d, weekday: weekdayOf(d) });
    });
    const mainDate = (savedSegs[0] && savedSegs[0].date) || date;
    const body = {
      execId: sel.value, date: mainDate,
      segments: savedSegs,
      status: 'active',
      rawText: rawText || ''
    };
    // 人工编辑过的话术一并保存
    const editedSpeech = speechText.value;
    if (editedSpeech) {
      body.carSpeech = regSpeechKind === 'exec' ? (regSaved.car || '') : editedSpeech;
      body.execSpeech = regSpeechKind === 'exec' ? editedSpeech : (regSaved.exec || '');
    }
    try {
      if (REPLACE) {
        // 改签替换：新行程顶替原行程；原约车确认自动失效（对齐小程序）
        await api('/trips/' + REPLACE.id, { method: 'POST', body: Object.assign({}, body, { carBooked: 0, carInfo: '' }) });
        toast('已用新行程替换原行程');
        REPLACE = null;
        $('#replace-banner').classList.add('hidden');
      } else {
        await api('/trips', { method: 'POST', body });
        toast('已保存');
      }
      // 解析记忆：把人工核对后的最终表单结果存为样本，下次遇到同样/同一订单的原文自动填对
      try {
        await api('/learn', { method: 'POST', body: {
          raw: rawText || $('#raw-text').value.trim(),
          segments: body.segments, execId: body.execId,
          carSpeech: body.carSpeech || '', execSpeech: body.execSpeech || ''
        } });
      } catch (e) { /* 记忆失败不影响保存 */ }
      // 约车时补充/修改的高管电话，自动写回高管档案
      await syncExecPhone(body.execId, f.querySelector('.f-exphone'), f.querySelector('.f-speech-text'));
      f.remove();
      loadBoard();
    } catch (err) { toast(err.message); }
  };
  box.appendChild(node);
}

// ---------- 历史行程查询 + 导出 Excel ----------
const HIS = { trips: [] };

async function loadHistory() {
  const sel = $('#his-exec');
  const cur = sel.value;
  sel.innerHTML = '<option value="">全部领导</option>' + EXEC_CACHE.map(e =>
    `<option value="${e.id}">${esc(e.name)}${e.title ? '（' + esc(e.title) + '）' : ''}</option>`).join('');
  sel.value = cur;
  await queryHistory();
}

async function queryHistory() {
  const box = $('#his-table');
  const from = $('#his-from').value, to = $('#his-to').value;
  const qs = [];
  if (from) qs.push('from=' + from);
  if (to) qs.push('to=' + to);
  box.innerHTML = '<p class="empty">查询中…</p>';
  try {
    const j = await api('/trips' + (qs.length ? '?' + qs.join('&') : ''));
    HIS.trips = j.trips || [];
    renderHistory();
  } catch (e) { box.innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; }
}

function hisFilter() {
  const execId = $('#his-exec').value;
  const kw = $('#his-kw').value.trim().toLowerCase();
  const onlyCar = $('#his-onlycar').checked;
  let list = HIS.trips.filter(t => !execId || t.execId === execId);
  if (onlyCar) list = list.filter(t => t.needCar);
  if (kw) {
    const hay = t => [t.no, t.depCity, t.arrCity, t.carInfo, t.pickupAddr, t.dropoffAddr, t.remark,
      ...segsOf(t).map(s => [s.flightNo, s.trainNo, s.depCity, s.depStation, s.arrCity, s.arrStation, s.carInfo, s.pickupAddr, s.dropoffAddr])].join('|').toLowerCase();
    list = list.filter(t => hay(t).includes(kw));
  }
  return list.sort((a, b) => tripKey(b).localeCompare(tripKey(a)));
}

function renderHistory() {
  const list = hisFilter();
  $('#his-count').textContent = `共 ${list.length} 条`;
  if (!list.length) { $('#his-table').innerHTML = '<p class="empty">没有符合条件的行程</p>'; return; }
  $('#his-table').innerHTML = `
    <div class="hist-scroll"><table class="hist-table">
      <thead><tr><th>日期</th><th>星期</th><th>高管</th><th>行程</th><th>约车</th><th>车辆/司机</th><th>状态</th></tr></thead>
      <tbody>
        ${list.map(t => `
          <tr>
            <td>${t.date}</td>
            <td>${weekdayOf(t.date)}</td>
            <td>${esc(execNameOf(t))}</td>
            <td class="his-segs">${segLinesHtml(t)}</td>
            <td>${carTags(t)}${t.needCar && t.pickupTime ? `<div class="muted small">${esc(t.pickupTime)} ${esc(t.pickupAddr || '')}→${esc(t.dropoffAddr || '')}</div>` : ''}</td>
            <td>${esc(t.carInfo || '')}</td>
            <td>${statusTag(t)}</td>
          </tr>`).join('')}
      </tbody>
    </table></div>`;
}

$('#btn-his-query').onclick = queryHistory;
$('#his-exec').onchange = () => renderHistory();
$('#his-kw').oninput = () => renderHistory();
$('#his-onlycar').onchange = () => renderHistory();

// 导出 Excel（SheetJS 已本地打包；万一加载失败自动降级 CSV，Excel 可直接打开）
$('#btn-his-export').onclick = () => {
  const list = hisFilter();
  if (!list.length) return toast('没有可导出的行程');
  const rows = list.map(t => {
    const e = EXEC_CACHE.find(x => x.id === t.execId) || {};
    const segs = segsOf(t).map(s => {
      const no = s.flightNo || s.trainNo || '';
      const sd = segDateOf(s, t.date);
      const dtag = (sd && sd !== t.date) ? sd + ' ' : '';
      return `${dtag}${no ? no + ' ' : ''}${(s.depCity || '') + (s.depStation || '')} ${s.depTime || ''} → ${(s.arrCity || '') + (s.arrStation || '')} ${dispArrTime(s.arrTime)}${s.seat ? '（' + s.seat + '）' : ''}`;
    }).join('\n');
    return {
      '日期': t.date, '星期': weekdayOf(t.date), '高管': e.name || '', '职务': e.title || '',
      '行程': segs,
      '约车明细': carTagsText(t),   // 按段独立：如 "12/08 已约车·送机/站；12/09 未约车·接机/站"
      '行程状态': statusText(t)
    };
  });
  const fname = `行程历史_${todayStr()}.xlsx`;
  try {
    if (typeof XLSX === 'undefined') throw new Error('no xlsx');
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 11 }, { wch: 6 }, { wch: 10 }, { wch: 10 }, { wch: 46 }, { wch: 7 }, { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 9 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '行程历史');
    XLSX.writeFile(wb, fname);
    toast('已导出 ' + fname);
  } catch (e) {
    const csv = '\ufeff' + Object.keys(rows[0]).join(',') + '\n' + rows.map(r =>
      Object.values(r).map(v => '"' + String(v).replace(/"/g, '""').replace(/\n/g, ' ') + '"').join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = fname.replace('.xlsx', '.csv');
    a.click();
    toast('已导出 CSV（Excel 可直接打开）');
  }
};

// ---------- 我的高管（成员查看 / 申请负责；嵌在管理页顶部，全员可见） ----------
async function loadMine() {
  const mineBox = $('#mine-list'), applyBox = $('#apply-list'), applyCard = $('#menu-apply');
  mineBox.innerHTML = '<p class="empty">加载中…</p>';
  try {
    const j = await api('/execs');
    if (ME.role === 'admin') {
      mineBox.innerHTML = j.execs.length
        ? j.execs.map(e => `<div class="mine-item"><b>${esc(e.name)}</b><span class="muted">${esc(e.title || '')}${e.phone ? ' · ' + esc(e.phone) : ''}</span></div>`).join('')
        : '<p class="empty">暂无高管，请在「高管管理」中添加。</p>';
      if (applyCard) applyCard.classList.add('hidden');
      return;
    }
    if (applyCard) applyCard.classList.remove('hidden');
    const mine = j.execs.filter(e => e.mine);
    mineBox.innerHTML = mine.length
      ? mine.map(e => `<div class="mine-item"><b>${esc(e.name)}</b><span class="muted">${esc(e.title || '')}${e.phone ? ' · ' + esc(e.phone) : ''}</span></div>`).join('')
      : '<p class="empty">还没有负责的高管，请点「申请负责高管」提交申请。</p>';
    const pendIds = new Set((j.myApplies || []).map(a => a.execId));
    const others = j.execs.filter(e => !e.mine);
    applyBox.innerHTML = others.length
      ? others.map(e => `<div class="mine-item"><b>${esc(e.name)}</b><span class="muted">${esc(e.title || '')}</span>
          <span class="tools">${pendIds.has(e.id)
            ? '<span class="tag tag-orange">待审批</span>'
            : `<button class="small primary act-apply" data-id="${e.id}">申请负责</button>`}</span></div>`).join('')
      : '<p class="empty">全部高管已由你负责。</p>';
    applyBox.querySelectorAll('.act-apply').forEach(b => b.onclick = async () => {
      try { await api('/apply-exec', { method: 'POST', body: { execId: b.dataset.id } }); toast('已提交申请，等待管理员审批'); loadMine(); }
      catch (err) { toast(err.message); }
    });
  } catch (e) { mineBox.innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; }
}

// ---------- 管理 ----------
async function loadAdmin() {
  await loadMine();   // 我的高管（全员可见）
  if (ME.role !== 'admin') {
    // 普通成员：只显示自助区，隐藏管理员功能区
    $('#admin-only').classList.add('hidden');
    return;
  }
  // 解析记忆样本列表
  try {
    const js = await api('/admin/samples');
    const list = $('#samples-list');
    list.innerHTML = js.samples.length ? js.samples.map(s => `
      <div class="admin-item" data-id="${s.id}">
        <div class="line"><b>${esc(s.execName || '未指定高管')}</b>
          <span class="muted small">${s.segCount} 段 · 命中 ${s.hits} 次 · ${new Date(s.createdAt).toLocaleString('zh-CN')}</span>
          <span class="tools"><button class="small sp-del" style="color:#c33">删除</button></span></div>
        <p class="muted small" style="word-break:break-all">原文：${esc(s.raw)}…</p>
      </div>`).join('') : '<p class="empty">还没有记忆样本。智能解析后手动改好并保存一次，就会记住。</p>';
    list.querySelectorAll('.sp-del').forEach(b => b.onclick = async () => {
      try {
        await api('/admin/samples/' + b.closest('.admin-item').dataset.id + '/delete', { method: 'POST', body: {} });
        toast('已删除该条记忆'); loadAdmin();
      } catch (e) { toast(e.message); }
    });
  } catch (e) { /* 样本列表失败不影响其它管理功能 */ }
  $('#admin-only').classList.remove('hidden');
  try {
    const j = await api('/admin/users');

    // 待审批申请（成员申请负责高管）
    try {
      const ja = await api('/admin/applies');
      const badgeAp = $('#badge-applies');
      if (badgeAp) { badgeAp.textContent = ja.applies.length; badgeAp.classList.toggle('zero', !ja.applies.length); }
      $('#admin-applies').innerHTML = ja.applies.length ? ja.applies.map(a => `
        <div class="admin-item"><div class="line"><b>${esc(a.name)}</b>
          <span class="muted">申请负责</span> <b>${esc(a.execName)}</b>
          <span class="tools"><button class="small primary ap-ok" data-id="${a.id}">✓ 同意</button>
          <button class="small ap-no" data-id="${a.id}" style="color:#c53030">✕ 拒绝</button></span></div></div>`).join('')
        : '<p class="muted small">暂无待审批申请。</p>';
      $('#admin-applies').querySelectorAll('.ap-ok,.ap-no').forEach(b => b.onclick = async () => {
        const ok = b.classList.contains('ap-ok');
        try {
          await api('/admin/applies/' + b.dataset.id, { method: 'POST', body: { action: ok ? 'approve' : 'reject' } });
          toast(ok ? '已同意' : '已拒绝'); loadAdmin();
        } catch (e) { toast(e.message); }
      });
    } catch (e2) { /* 忽略审批接口异常 */ }

    const execName = id => (j.execs.find(e => e.id === id) || {}).name || '';
    const badgeUs = $('#badge-users');
    if (badgeUs) { badgeUs.textContent = j.users.length; badgeUs.classList.remove('zero'); }
    $('#admin-users').innerHTML = j.users.map(u => `
      <div class="admin-item" data-id="${u.id}">
        <div class="line"><b>${esc(u.name || u.username)}</b>
          <span class="muted small">（账号：${esc(u.username)}）</span>
          <span class="tag ${u.role === 'admin' ? 'tag-red' : 'tag-gray'}">${u.role === 'admin' ? '管理员' : '秘书'}</span>
          ${u.status === 'blocked' ? '<span class="tag tag-red">黑名单</span>' : (u.status !== 'active' ? '<span class="tag tag-orange">停用</span>' : '')}
          <span class="muted">企微ID：${esc(u.wecomUserid || '未填')}</span></div>
        <div class="tools">
          <input class="a-name" type="text" value="${esc(u.name)}" placeholder="姓名">
          <input class="a-wxid" type="text" value="${esc(u.wecomUserid || '')}" placeholder="企微userid(用于定向提醒)">
          <button class="small a-save">保存资料</button>
          <button class="small a-pass">重置密码</button>
          <button class="small a-toggle">${u.status === 'active' ? '停用' : '启用'}</button>
          <button class="small a-block">${u.status === 'blocked' ? '解除拉黑' : '拉黑'}</button>
          <button class="small a-remove" style="color:#c53030">移除</button>
          <button class="small a-role">${u.role === 'admin' ? '改为秘书' : '改为管理员'}</button>
        </div>
        <label class="lbl">分管高管（点击切换）</label>
        <div class="exec-chips">${j.execs.map(e =>
          `<span class="chip ${u.execIds.includes(e.id) ? 'on' : ''}" data-exec="${e.id}">${esc(e.name)}${e.active ? '' : '(停)'}</span>`).join('')}</div>
      </div>`).join('');
    $('#admin-users').querySelectorAll('.admin-item').forEach(item => {
      const uid = item.dataset.id;
      const getSel = () => Array.from(item.querySelectorAll('.chip.on')).map(c => c.dataset.exec);
      item.querySelectorAll('.chip').forEach(c => c.onclick = () => c.classList.toggle('on'));
      item.querySelector('.a-save').onclick = async () => {
        try {
          await api('/admin/users/' + uid, { method: 'POST', body: { name: item.querySelector('.a-name').value.trim(), wecomUserid: item.querySelector('.a-wxid').value.trim(), execIds: getSel() } });
          toast('已保存'); loadAdmin();
        } catch (e) { toast(e.message); }
      };
      item.querySelector('.a-pass').onclick = async () => {
        const p = prompt('输入新密码'); if (!p) return;
        try { await api('/admin/users/' + uid, { method: 'POST', body: { password: p } }); toast('密码已重置'); }
        catch (e) { toast(e.message); }
      };
      item.querySelector('.a-toggle').onclick = async () => {
        try { await api('/admin/users/' + uid, { method: 'POST', body: { status: item.querySelector('.a-toggle').textContent === '停用' ? 'disabled' : 'active' } }); loadAdmin(); }
        catch (e) { toast(e.message); }
      };
      item.querySelector('.a-role').onclick = async () => {
        const to = item.querySelector('.a-role').textContent === '改为秘书' ? 'sec' : 'admin';
        if (!confirm('确认改为' + (to === 'admin' ? '管理员' : '秘书') + '？')) return;
        try { await api('/admin/users/' + uid, { method: 'POST', body: { role: to } }); loadAdmin(); }
        catch (e) { toast(e.message); }
      };
      item.querySelector('.a-block').onclick = async () => {
        const toBlocked = item.querySelector('.a-block').textContent === '拉黑';
        if (toBlocked && !confirm('确定将「' + (u.name || u.username) + '」加入黑名单吗？拉黑后该账号将无法登录。')) return;
        try { await api('/admin/users/' + uid, { method: 'POST', body: { status: toBlocked ? 'blocked' : 'active' } }); toast(toBlocked ? '已拉黑' : '已解除拉黑'); loadAdmin(); }
        catch (e) { toast(e.message); }
      };
      item.querySelector('.a-remove').onclick = async () => {
        if (!confirm('确定移除账号「' + u.username + '」吗？\n移除后该账号立即失效、无法登录，其登记过的行程会保留。\n如只是暂时不想让人登录，建议用「停用」或「拉黑」。')) return;
        try { await api('/admin/users/' + uid + '/delete', { method: 'POST', body: {} }); toast('已移除'); loadAdmin(); }
        catch (e) { toast(e.message); }
      };
    });

    // 高管名单：可编辑姓名 / 称呼 / 电话
    const badgeEx = $('#badge-execs');
    if (badgeEx) { badgeEx.textContent = j.execs.length; badgeEx.classList.remove('zero'); }
    $('#admin-execs').innerHTML = j.execs.map(e => `
      <div class="admin-item" data-id="${e.id}">
        <div class="tools">
          <input class="e-name" type="text" value="${esc(e.name)}" placeholder="姓名">
          <input class="e-title" type="text" value="${esc(e.title || '')}" placeholder="称呼/职务">
          <input class="e-phone" type="text" value="${esc(e.phone || '')}" placeholder="电话">
          <button class="small e-save">保存</button>
          <button class="small e-toggle">${e.active ? '停用' : '启用'}</button>
        </div>
      </div>`).join('');
    $('#admin-execs').querySelectorAll('.admin-item').forEach(item => {
      const eid = item.dataset.id;
      item.querySelector('.e-save').onclick = async () => {
        try {
          await api('/admin/execs/' + eid, {
            method: 'POST',
            body: {
              name: item.querySelector('.e-name').value.trim(),
              title: item.querySelector('.e-title').value.trim(),
              phone: item.querySelector('.e-phone').value.trim()
            }
          });
          toast('已保存'); loadAdmin();
        } catch (err) { toast(err.message); }
      };
      item.querySelector('.e-toggle').onclick = async () => {
        try { await api('/admin/execs/' + eid, { method: 'POST', body: { active: item.querySelector('.e-toggle').textContent === '停用' ? false : true } }); loadAdmin(); }
        catch (err) { toast(err.message); }
      };
    });

    const s = await api('/admin/settings');
    $('#admin-settings').innerHTML = `
      <div class="admin-item">
        <label class="lbl">群机器人 webhook（可选，双保险推送）</label>
        <input id="s-hook" type="text" placeholder="${esc(s.settings.weworkHook || 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...')}">
        <label class="lbl">截止提醒时间</label>
        <input id="s-deadline" type="time" value="${esc(s.settings.deadlineTime || '17:00')}">
        <label class="lbl">定时调用密钥（cron 用，留空自动生成）</label>
        <input id="s-cronkey" type="text" value="${esc(s.settings.cronKey || '')}">
        <button id="s-save" class="primary small">保存设置</button>
        <p class="muted" style="margin-top:8px">企微凭证状态：${s.wecomReady ? '✅ 已就绪' : '⚠️ 服务端未配置'}</p>
      </div>`;
    $('#s-save').onclick = async () => {
      const body = { deadlineTime: $('#s-deadline').value };
      const hook = $('#s-hook').value.trim();
      if (hook && !hook.startsWith('已配置')) body.weworkHook = hook;
      let ck = $('#s-cronkey').value.trim();
      if (!ck) { ck = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); $('#s-cronkey').value = ck; }
      body.cronKey = ck;
      try { await api('/admin/settings', { method: 'POST', body }); toast('设置已保存，定时地址见 README'); }
      catch (e) { toast(e.message); }
    };

    // 数据迁移：读两个 JSON → 一次性导入（幂等，重复导入自动跳过）
    $('#btn-import').onclick = async () => {
      const fExec = $('#import-exec').files[0];
      const fTrips = $('#import-trips').files[0];
      const out = $('#import-result');
      if (!fExec && !fTrips) return toast('请先选择要导入的 JSON 文件');
      const readJson = f => new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onerror = () => reject(new Error('读取文件失败'));
        r.onload = () => {
          const txt = r.result;
          try { const j = JSON.parse(txt); return resolve(j); }
          catch (e1) {
            // 云开发导出为 JSONL（每行一个对象）
            try {
              const lines = String(txt).split('\n').map(l => l.trim()).filter(Boolean).map(l => JSON.parse(l));
              if (!lines.length) throw new Error('空文件');
              return resolve(lines);
            } catch (e2) { reject(new Error(f.name + ' 不是有效的 JSON')); }
          }
        };
        r.readAsText(f, 'utf8');
      });
      try {
        out.textContent = '读取文件中…';
        const execs = fExec ? await readJson(fExec) : [];
        const trips = fTrips ? await readJson(fTrips) : [];
        const arrExecs = Array.isArray(execs) ? execs : (execs.data || []);
        const arrTrips = Array.isArray(trips) ? trips : (trips.data || []);
        out.textContent = `导入中（高管 ${arrExecs.length} 条、行程 ${arrTrips.length} 条）…`;
        const j = await api('/admin/import', { method: 'POST', body: { execs: arrExecs, trips: arrTrips } });
        out.textContent = `✅ 完成：新增高管 ${j.execAdded} 人、新增行程 ${j.tripAdded} 条、跳过重复 ${j.tripSkipped} 条（现有高管 ${j.execTotal}、行程 ${j.tripTotal}）`;
        toast('迁移完成');
        loadAdmin();
      } catch (e) { out.textContent = '❌ ' + e.message; }
    };
  } catch (e) { toast(e.message); }
}

$('#btn-add-exec').onclick = async () => {
  const name = $('#new-exec-name').value.trim();
  if (!name) return toast('请输入姓名');
  try { await api('/admin/execs', { method: 'POST', body: { name } }); $('#new-exec-name').value = ''; toast('已新增'); loadAdmin(); }
  catch (e) { toast(e.message); }
};

// 新增成员账号
$('#btn-add-user').onclick = async () => {
  const username = $('#new-user-name').value.trim();
  const password = $('#new-user-pass').value;
  const name = $('#new-user-real').value.trim();
  const role = $('#new-user-role').value;
  if (!username || password.length < 6) return toast('请填写账号，密码至少 6 位');
  try {
    await api('/admin/users', { method: 'POST', body: { username, password, name, role } });
    toast('成员账号已创建，把账号密码告诉对方即可登录');
    $('#new-user-name').value = ''; $('#new-user-pass').value = ''; $('#new-user-real').value = '';
    loadAdmin();
  } catch (e) { toast(e.message); }
};

// 批量添加高管：先检查重复 → 有重复时勾选是否替换 → 确认导入
$('#btn-batch-exec').onclick = async () => {
  const out = $('#batch-exec-result'), dupBox = $('#batch-exec-dup');
  const text = $('#batch-exec-text').value.trim();
  if (!text) return toast('请先粘贴或输入名单');
  const items = text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const parts = l.split(/[,，、\t]+/).map(s => s.trim());
    return { name: parts[0] || '', title: parts[1] || '', phone: parts[2] || '' };
  }).filter(x => x.name);
  if (!items.length) return toast('没有解析到姓名，请检查格式：姓名，称呼，电话');
  out.textContent = `解析到 ${items.length} 条，检查重复中…`;
  try {
    const j = await api('/admin/execs/batch', { method: 'POST', body: { items } });
    if (j.needConfirm) {
      out.textContent = `已新增 ${j.added.length} 人；发现 ${j.duplicates.length} 位重复高管，请勾选是否用新信息替换：`;
      dupBox.innerHTML = j.duplicates.map(d => `
        <div class="mine-item dup-item">
          <label class="chk" style="margin:0;flex:none"><input type="checkbox" class="dup-replace" checked data-name="${esc(d.name)}"> 替换信息</label>
          <b>${esc(d.name)}</b>
          <span class="muted small">现有：${esc(d.existing.title || '无称呼')} / ${esc(d.existing.phone || '无电话')}</span>
          <span class="muted small">新导入：${esc(d.title || '无称呼')} / ${esc(d.phone || '无电话')}</span>
        </div>`).join('') + '<button id="btn-batch-confirm" class="primary small">确认导入</button>';
      const dupItems = items.filter(x => j.duplicates.some(d => d.name === x.name));
      $('#btn-batch-confirm').onclick = async () => {
        const replaceNames = Array.from(dupBox.querySelectorAll('.dup-replace:checked')).map(c => c.dataset.name);
        try {
          const j2 = await api('/admin/execs/batch', { method: 'POST', body: { items: dupItems, replaceNames } });
          out.textContent = `✅ 批量导入完成：新增 ${j.added.length} 人、替换信息 ${j2.replaced.length} 人、保留原有 ${dupItems.length - j2.replaced.length} 人`;
          dupBox.innerHTML = '';
          $('#batch-exec-text').value = '';
          toast('批量导入完成'); loadAdmin();
        } catch (err) { out.textContent = '❌ ' + err.message; }
      };
    } else {
      out.textContent = `✅ 批量导入完成：新增 ${j.added.length} 人${j.skipped.length ? '、跳过重复 ' + j.skipped.length + ' 人' : ''}`;
      $('#batch-exec-text').value = '';
      toast('批量导入完成'); loadAdmin();
    }
  } catch (e) { out.textContent = '❌ ' + e.message; }
};

// ---------- 启动 ----------
if (TOKEN && ME) {
  api('/trips?date=' + todayStr()).then(j => { EXEC_CACHE = j.execs || []; enterMain(); }).catch(() => {});
} else {
  show('login');
}

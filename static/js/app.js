// PMS Dashboard — main frontend logic
let allActivities = [];
let allProgress   = [];
let progressMap   = {};
let kpiState      = {};

let searchText         = '';
let selectedUnit       = '';
let selectedArea       = '';
let selectedDiscipline = '';
let selectedActivity   = '';
let selectedStatus     = '';   // '' | 'not-start' | 'ongoing' | 'completed'
let selectedKpiAct     = '';   // '' | 'prev' | 'this' | 'new'

let activeTab  = 'overview';
let reportMode = false;
let reportAsOfDate = todayISO(); // Weekly Report 탭에서 선택한 출력 기준일(YYYY-MM-DD) — 그 날짜가 속한 주를 재출력
const DISC_TABS = { mech: 'MECH', piping: 'PIPING', hvac: 'HVAC', ff: 'FF' };

// 초기 추정값 — 실제 화면에 맞는 값은 recalcPageSize()가 렌더링 후 측정해서 덮어쓴다.
let PAGE_SIZE = 13;
let PAGE_SIZE_REPORT = 17;
function getPageSize() { return reportMode ? PAGE_SIZE_REPORT : PAGE_SIZE; }
let currentPage = 1;

const PROG_FIELDS = ['actual_start', 'actual_finish'];

// 목~수 주간에서 해당 주의 수요일(마감일) 반환 (YYYY-MM-DD, 로컬 날짜 기준)
function getWeekWednesday(date) {
  const d = new Date(date);
  d.setDate(d.getDate() + (3 - d.getDay() + 7) % 7);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 해당 주의 목요일(시작일) 반환 (YYYY-MM-DD)
function getWeekThursday(wedDate) {
  const d = new Date(wedDate);
  d.setDate(d.getDate() - 6);
  return d.toISOString().slice(0, 10);
}

// 로컬 타임존 기준 오늘 날짜 (YYYY-MM-DD) — toISOString()은 UTC 변환으로 날짜가 밀릴 수 있어 사용 금지
function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 이번 주(목~수) 7일의 ISO 날짜 배열 반환
function getCurrentWeekDates() {
  const wed = getWeekWednesday(new Date());
  const thu = getWeekThursday(wed);
  const dates = [];
  const d = new Date(thu + 'T00:00:00');
  for (let i = 0; i < 7; i++) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${day}`);
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

// 날짜를 "MM/DD(요일)" 포맷으로 반환
function fmtWeekDate(isoDate) {
  const d = new Date(isoDate + 'T00:00:00');
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}/${dd}(${days[d.getDay()]})`;
}

function updateWeekRangeLabel(refDate = new Date()) {
  const wed = getWeekWednesday(refDate);
  const thu = getWeekThursday(wed);
  const label = `${fmtWeekDate(thu)} ~ ${fmtWeekDate(wed)}`;
  document.querySelectorAll('.kpi-week-range').forEach(el => { el.textContent = label; });
}

function valChanged(cur, orig) {
  const a = (cur == null || cur === '') ? null : String(cur);
  const b = (orig == null || orig === '') ? null : String(orig);
  return a !== b;
}

const UNIT_LABEL = { '0CF': 'B0', '1CF': 'B1', '2CF': 'B2' };
function fmtBlock(unit_no) { return UNIT_LABEL[unit_no] || unit_no || '-'; }

function getStatus(act) {
  const p      = progressMap[act.activity_id] || {};
  const totalQ = act.budgeted_units != null ? parseFloat(act.budgeted_units) : null;
  const prevWk = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : 0;
  const thisWk = p.this_week_qty != null ? parseFloat(p.this_week_qty) : 0;
  const compQ  = prevWk + thisWk;
  if (compQ <= 0) return 'not-start';
  if (totalQ && totalQ > 0 && compQ >= totalQ) return 'completed';
  return 'ongoing';
}

// ── Data Load ───────────────────────────────────────────────
function updateLastUpdatedLabel() {
  const dates = [...new Set(allProgress.map(p => p.report_date).filter(Boolean))].sort();
  if (dates.length) {
    document.getElementById('last-updated').textContent = dates[dates.length - 1];
  }
}

async function loadData() {
  const loading   = document.getElementById('loading');
  const tableWrap = document.getElementById('table-wrap');
  loading.style.display   = 'block';
  loading.textContent     = 'Loading data...';
  tableWrap.style.display = 'none';

  try {
    const [actRes, progRes] = await Promise.all([
      fetch('/api/activities'),
      fetch('/api/progress'),
    ]);
    if (!actRes.ok || !progRes.ok) throw new Error('API 응답 오류');
    allActivities = await actRes.json();
    allProgress   = await progRes.json();
  } catch (err) {
    loading.textContent = '데이터 로드 실패. 페이지를 새로고침해 주세요.';
    console.error('loadData 실패:', err);
    return;
  }

  buildProgressMap();
  populateDropdowns();

  loading.style.display   = 'none';
  tableWrap.style.display = 'block';

  updateLastUpdatedLabel();

  render();
  renderOverview();
  fitOverviewHeight();
  updateWeekRangeLabel();

  syncJmInBackground();
}

// JM 데이터 동기화는 화면 표시를 막지 않고 백그라운드로 실행 —
// 새로 동기화된 값이 있을 때만(cached가 아니고 synced > 0) 조용히 재조회 후 재렌더링
async function syncJmInBackground() {
  try {
    const res = await fetch('/api/sync_jm', { method: 'POST' });
    if (!res.ok) return;
    const result = await res.json();
    if (!result.ok || result.cached || !result.synced) return;

    const [actRes, progRes] = await Promise.all([
      fetch('/api/activities'),
      fetch('/api/progress'),
    ]);
    if (!actRes.ok || !progRes.ok) return;
    allActivities = await actRes.json();
    allProgress   = await progRes.json();

    // Weekly Report에서 과거 주차("As Of")를 보던 중이면 그 기준을 유지한 채로 갱신 —
    // 그러지 않으면 백그라운드 동기화가 사용자가 보고 있던 과거 주차 화면을 조용히
    // 현재 시점 데이터로 되돌려버릴 수 있다.
    buildProgressMap(progressMapAsOf || undefined);
    updateLastUpdatedLabel();
    render();
    renderOverview();
    fitOverviewHeight();
  } catch (err) {
    console.error('JM 백그라운드 동기화 실패:', err);
  }
}

// ── Progress Map ─────────────────────────────────────────────
// targetWed(YYYY-MM-DD, 해당 주 수요일)를 주면 그 주 "이하" 중 활동별 최신 레코드로
// progressMap을 구성한다(Weekly Report 탭의 과거 주차 재출력용). 생략하면 이력 전체에서
// 활동별 최신 레코드를 쓰는 현재 시점(live) 기준이 된다 — 저장 로직이 항상 "오늘이 속한
// 주"로 report_date를 매기므로 오늘 기준으로는 두 방식이 동일한 결과를 낸다.
let progressMapAsOf = null; // null = 현재 시점, 문자열이면 재출력 중인 과거 주차의 기준 수요일

function buildProgressMap(targetWed) {
  progressMapAsOf = targetWed || null;
  progressMap = {};
  for (const p of allProgress) {
    if (targetWed && p.report_date > targetWed) continue;
    const id = p.activity_id;
    if (!progressMap[id] || p.report_date > progressMap[id].report_date) {
      progressMap[id] = p;
    }
  }

  // 저장된 report_date가 기준 주(목~수) 이전이면 화면 표시용으로만 this_week_qty를
  // prev_week_qty로 이월(DB·allProgress 원본은 변경하지 않고 새 객체로 대체) — 저장 시점
  // 이월(saveDailyEntry)이 아직 기준 주에 한 번도 실행되지 않은 활동의 KPI가 지난 주 값을
  // 이번 주 값으로 잘못 표시하는 것을 막기 위함
  const refWed = targetWed || getWeekWednesday(new Date());
  for (const id in progressMap) {
    const p = progressMap[id];
    if (p.report_date && p.report_date < refWed) {
      const prev  = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : 0;
      const this_ = p.this_week_qty != null ? parseFloat(p.this_week_qty) : 0;
      progressMap[id] = { ...p, prev_week_qty: (prev + this_) || null, this_week_qty: null };
    }
  }
}

// ── Populate Dropdowns ───────────────────────────────────────
function populateDropdowns() {
  const blockSel = document.getElementById('unit-filter');
  const units = [...new Set(allActivities.map(a => a.unit_no).filter(Boolean))].sort();
  blockSel.innerHTML = '<option value="">All</option>';
  units.forEach(u => {
    const o = document.createElement('option');
    o.value = u; o.textContent = fmtBlock(u);
    blockSel.appendChild(o);
  });

  const discSel = document.getElementById('discipline-filter');
  const discs = [...new Set(allActivities.map(a => a.department).filter(Boolean))].sort();
  discSel.innerHTML = '<option value="">All</option>';
  discs.forEach(d => {
    const o = document.createElement('option');
    o.value = d; o.textContent = d;
    discSel.appendChild(o);
  });

  updateAreaDropdown(allActivities);
  updateActivityIdDropdown(allActivities);
}

function updateAreaDropdown(activities) {
  const areaSel = document.getElementById('area-filter');
  const prev    = areaSel.value;
  const areas   = [...new Set(activities.map(a => a.area_system).filter(Boolean))].sort();
  areaSel.innerHTML = '<option value="">All</option>';
  areas.forEach(a => {
    const o = document.createElement('option');
    o.value = a; o.textContent = a.toUpperCase();
    areaSel.appendChild(o);
  });
  areaSel.value = areas.includes(prev) ? prev : '';
  if (areaSel.value !== prev) selectedArea = '';
}

function updateActivityIdDropdown(activities) {
  const actSel = document.getElementById('activity-id-filter');
  const prev   = actSel.value;
  actSel.innerHTML = '<option value="">All</option>';
  activities.forEach(act => {
    const o = document.createElement('option');
    o.value = act.activity_id; o.textContent = act.activity_id;
    actSel.appendChild(o);
  });
  actSel.value = activities.some(a => a.activity_id === prev) ? prev : '';
  if (actSel.value !== prev) { selectedActivity = ''; }
}

// ── Filter ──────────────────────────────────────────────────
function getFiltered() {
  return allActivities.filter(act => {
    if (selectedUnit       && act.unit_no    !== selectedUnit)           return false;
    if (selectedArea       && (act.area_system || '') !== selectedArea)  return false;
    if (selectedDiscipline && act.department !== selectedDiscipline)     return false;
    if (selectedActivity   && act.activity_id !== selectedActivity)      return false;
    if (searchText) {
      const q = searchText.toLowerCase();
      const inId   = (act.activity_id   || '').toLowerCase().includes(q);
      const inName = (act.activity_name || '').toLowerCase().includes(q);
      if (!inId && !inName) return false;
    }
    if (selectedStatus && getStatus(act) !== selectedStatus) return false;
    if (selectedKpiAct) {
      const p    = progressMap[act.activity_id] || {};
      const prev = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : 0;
      const this_ = p.this_week_qty != null ? parseFloat(p.this_week_qty) : 0;
      if (selectedKpiAct === 'prev' && !(prev  > 0))                return false;
      if (selectedKpiAct === 'this' && !(this_ > 0))                return false;
      if (selectedKpiAct === 'new'  && !(this_ > 0 && prev === 0))  return false;
    }
    return true;
  });
}

// ── Render ──────────────────────────────────────────────────
function render() {
  const data       = getFiltered();
  const pageSize   = getPageSize();
  const totalPages = Math.max(1, Math.ceil(data.length / pageSize));
  if (currentPage > totalPages) currentPage = 1;
  const pageData   = data.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  renderKPIs(allActivities);
  renderTable(pageData, (currentPage - 1) * pageSize, reportMode);
  renderPagination(data.length, totalPages);
}

// 화면에 세로 스크롤바가 생기지 않으면서 빈 공간도 남지 않도록, 실제로 그려진 행
// 높이와 헤더/필터바/페이지네이션 높이를 측정해 페이지당 행 수를 역산한다.
// 행 높이는 실제로 그려봐야 알 수 있으므로 render() 이후에만 호출한다.
// 반환값: 계산된 값이 기존과 달라 PAGE_SIZE(_REPORT)를 갱신했으면 true.
function recalcPageSize() {
  if (document.getElementById('tab-pms').style.display === 'none') return false;
  if (window.innerWidth < SCALE_BREAKPOINT) return false; // 태블릿은 세로 스크롤 허용 대상이라 제외

  const wrap = document.getElementById('scale-wrap');
  const rows = Array.from(document.querySelectorAll('#table-body tr:not(.detail-row)'));
  if (!rows.length) return false;

  let rowsHeight = 0;
  rows.forEach(r => rowsHeight += r.offsetHeight);
  const avgRowHeight       = rowsHeight / rows.length;
  const chromeHeight       = scaleWrapContentHeight(wrap) - rowsHeight;
  const availableRefHeight = window.innerHeight * SCALE_DESIGN_W / window.innerWidth;
  const newSize = Math.max(1, Math.floor((availableRefHeight - chromeHeight) / avgRowHeight));

  if (reportMode) {
    if (newSize === PAGE_SIZE_REPORT) return false;
    PAGE_SIZE_REPORT = newSize;
  } else {
    if (newSize === PAGE_SIZE) return false;
    PAGE_SIZE = newSize;
  }
  return true;
}

// 행 높이는 실제로 한 번 그려봐야 측정할 수 있으므로, 우선 렌더링한 뒤 그 결과로
// 정확한 페이지당 행 수를 계산해 필요하면 한 번 더 렌더링한다(최대 2회).
function renderPms() {
  render();
  if (recalcPageSize()) render();
}

// Overview 탭은 채울 행이 없어 콘텐츠가 화면보다 낮으면 하단에 빈 공간이 남는다.
// 남는 공간만큼 .overview-wrap의 min-height를 늘려주면, CSS의
// justify-content: space-between이 그 여백을 섹션 사이에 고르게 나눠준다.
function fitOverviewHeight() {
  if (document.getElementById('tab-overview').style.display === 'none') return;
  const wrap = document.querySelector('.overview-wrap');
  if (!wrap) return;
  wrap.style.minHeight = ''; // 이전 보정값을 지우고 자연 높이부터 다시 측정
  if (window.innerWidth < SCALE_BREAKPOINT) return; // 태블릿은 세로 스크롤 허용 대상이라 제외

  const scaleWrap     = document.getElementById('scale-wrap');
  const chromeHeight  = naturalScrollHeight(scaleWrap) - wrap.offsetHeight;
  const availableRefHeight = window.innerHeight * SCALE_DESIGN_W / window.innerWidth;
  const target = availableRefHeight - chromeHeight;
  if (target > wrap.offsetHeight) wrap.style.minHeight = target + 'px';

  // min-height 변경은 style 속성 변경이라 MutationObserver(childList/characterData만 감시)가
  // 감지하지 못한다 — 다른 DOM 변경이 뒤따르지 않는 호출부(예: syncJmInBackground)에서는
  // 이 재계산이 스케일에 반영되지 않을 수 있으므로 항상 명시적으로 재계산한다.
  applyScale();
}

// ── Pagination ───────────────────────────────────────────────
function renderPagination(total, totalPages) {
  const pag = document.getElementById('pagination');
  if (totalPages <= 1) { pag.innerHTML = ''; return; }

  const pageSize = getPageSize();
  const start = (currentPage - 1) * pageSize + 1;
  const end   = Math.min(currentPage * pageSize, total);

  let html = `<span class="pag-info">${start}–${end} / ${total} rows</span>`;
  html += `<button class="pag-btn pag-arrow" data-page="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''}>&lsaquo;</button>`;
  for (let i = 1; i <= totalPages; i++) {
    html += `<button class="pag-btn${i === currentPage ? ' active' : ''}" data-page="${i}">${i}</button>`;
  }
  html += `<button class="pag-btn pag-arrow" data-page="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''}>&rsaquo;</button>`;
  pag.innerHTML = html;
}

// ── KPIs ────────────────────────────────────────────────────
function renderKPIs(data) {
  let weightSum    = 0;
  let progressPct  = 0;
  let prevWeekPct  = 0;
  let thisWeekPct  = 0;
  let actPrevCount = 0;
  let actThisCount = 0;
  let actNewCount  = 0;

  for (const act of data) {
    const p       = progressMap[act.activity_id] || {};
    const wf     = act.weight_factor != null ? parseFloat(act.weight_factor) : 0;
    // budgeted_units 미입력 시 100(%)으로 간주하여 다른 activity와 동일하게 KPI 산출
    const totalQ = (act.budgeted_units != null && parseFloat(act.budgeted_units) > 0)
      ? parseFloat(act.budgeted_units) : 100;
    const prevWk = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : 0;
    const thisWk = p.this_week_qty != null ? parseFloat(p.this_week_qty) : 0;
    const compQ  = prevWk + thisWk;

    weightSum += wf;
    if (prevWk > 0) actPrevCount++;
    if (thisWk > 0) actThisCount++;
    if (thisWk > 0 && prevWk === 0) actNewCount++;

    if (wf > 0) {
      progressPct += wf * Math.min(1, compQ  / totalQ) * 100;
      prevWeekPct += wf * Math.min(1, prevWk / totalQ) * 100;
      thisWeekPct += wf * Math.min(1, thisWk / totalQ) * 100;
    }
  }

  const fmt2 = v => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt3 = v => v.toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 });

  const weightPct = weightSum * 100;

  const progressRatePct = weightPct > 0 ? progressPct / weightPct * 100 : 0;
  const prevWeekRatePct = weightPct > 0 ? prevWeekPct / weightPct * 100 : 0;
  const thisWeekRatePct = weightPct > 0 ? thisWeekPct / weightPct * 100 : 0;

  kpiState = { weightPct, progressPct, prevWeekPct, thisWeekPct, progressRatePct, prevWeekRatePct, thisWeekRatePct };

  document.getElementById('kpi-weight-lbl').textContent   = fmt2(weightPct) + '%';
  document.getElementById('kpi-prog-lbl').textContent     = '100%';
  document.getElementById('kpi-act-lbl').textContent      = allActivities.length.toLocaleString();
  document.getElementById('kpi-pw-wf').textContent        = fmt3(prevWeekPct) + '%';
  document.getElementById('kpi-tw-wf').textContent        = fmt3(thisWeekPct) + '%';
  document.getElementById('kpi-wf-completed').textContent = fmt3(progressPct) + '%';
  document.getElementById('kpi-progress').textContent  = fmt3(progressRatePct) + '%';
  document.getElementById('kpi-prev-week').textContent = fmt3(prevWeekRatePct) + '%';
  document.getElementById('kpi-this-week').textContent = fmt3(thisWeekRatePct) + '%';
  document.getElementById('kpi-act-prev').textContent = actPrevCount.toLocaleString();
  document.getElementById('kpi-act-this').textContent = actThisCount.toLocaleString();
  document.getElementById('kpi-act-new').textContent  = actNewCount.toLocaleString();
}

// ── Table ───────────────────────────────────────────────────
const PROG_DASH = '<span class="prog-dash">-</span>';

function renderTable(data, startIndex = 0, readOnly = false) {
  const tbody = document.getElementById('table-body');
  tbody.innerHTML = '';

  let seqNo = startIndex;
  for (const act of data) {
    seqNo++;
    const p = progressMap[act.activity_id] || {};

    const prevWk    = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : null;
    const thisWk    = p.this_week_qty != null ? parseFloat(p.this_week_qty) : null;
    const completed = (prevWk != null || thisWk != null) ? (prevWk || 0) + (thisWk || 0) : null;

    const blockLabel = fmtBlock(act.unit_no);
    const cls        = `unit-${act.unit_no}`;
    const ut         = act.unit_type || '';
    const unitOpts   = ['DI', '%', 'EA'].map(v =>
      `<option value="${v}"${ut === v ? ' selected' : ''}>${v}</option>`
    ).join('');

    const startVal  = toISODate(p.actual_start);
    const finishVal = toISODate(p.actual_finish);
    const wf        = act.weight_factor != null
      ? (parseFloat(act.weight_factor) * 100).toFixed(4)
      : '-';
    const level = act.wbs_level ?? 9;
    const totalQ = act.budgeted_units != null ? parseFloat(act.budgeted_units) : null;
    const remaining = (totalQ != null && completed != null) ? totalQ - completed : null;
    const pct = (totalQ && totalQ > 0 && completed != null)
      ? Math.min(100, (completed / totalQ) * 100) : null;
    let initStatusKey = 'not-start', initStatusLabel = 'Not Start';
    if (completed != null && completed > 0) {
      if (totalQ && totalQ > 0 && completed >= totalQ) {
        initStatusKey = 'completed'; initStatusLabel = 'Completed';
      } else {
        initStatusKey = 'ongoing'; initStatusLabel = 'Ongoing';
      }
    }

    const areaVal  = act.area_system ? act.area_system.toUpperCase() : '-';
    const areaCell = `<td style="text-align:center">${areaVal}</td>`;
    const startCell = readOnly
      ? `<td>${startVal || '-'}</td>`
      : `<td><input type="date" class="date-input${startVal ? ' has-val' : ''}" data-id="${act.activity_id}" data-field="actual_start" value="${startVal}"></td>`;
    const finishCell = readOnly
      ? `<td>${finishVal || '-'}</td>`
      : `<td><input type="date" class="date-input${finishVal ? ' has-val' : ''}" data-id="${act.activity_id}" data-field="actual_finish" value="${finishVal}"></td>`;
    const unitCell = readOnly
      ? `<td>${ut || '-'}</td>`
      : `<td><select class="unit-select" data-id="${act.activity_id}"><option value=""></option>${unitOpts}</select></td>`;
    const totalCell = readOnly
      ? `<td>${act.budgeted_units != null ? Math.round(act.budgeted_units).toLocaleString() : '-'}</td>`
      : `<td><input type="number" class="qty-input" data-id="${act.activity_id}" data-field="budgeted_units" data-table="activities" value="${act.budgeted_units != null ? Math.round(act.budgeted_units) : ''}"></td>`;
    const prevCell = `<td class="prev-cell">${prevWk != null && prevWk > 0 ? Math.round(prevWk).toLocaleString() : '-'}</td>`;
    const thisCell = `<td class="this-cell">${thisWk != null && thisWk > 0 ? Math.round(thisWk).toLocaleString() : '-'}</td>`;

    const tr = document.createElement('tr');
    tr.dataset.id = act.activity_id;
    tr.innerHTML = `
      <td class="td-expand"><button type="button" class="expand-btn" data-id="${act.activity_id}">&#9656;</button></td>
      <td class="td-seq">${seqNo}</td>
      <td>${level}</td>
      <td><span class="unit-badge ${cls}">${blockLabel}</span></td>
      <td>${act.department || '-'}</td>
      ${areaCell}
      <td class="td-id">${act.activity_id || '-'}</td>
      <td class="td-name">${act.activity_name || '-'}</td>
      <td class="td-weight">${wf}</td>
      ${startCell}
      ${finishCell}
      ${unitCell}
      ${totalCell}
      ${prevCell}
      ${thisCell}
      <td class="completed-cell">${completed != null ? Math.round(completed).toLocaleString() : '-'}</td>
      <td class="remaining-cell">${remaining != null ? Math.round(remaining).toLocaleString() : '-'}</td>
      <td class="progress-cell">${pct != null ? `<div class="progress-bar"><div class="progress-fill" style="width:${pct.toFixed(1)}%"></div></div><span class="progress-text">${pct.toFixed(1)}%</span>` : PROG_DASH}</td>
      <td class="status-cell"><span class="status-badge status-${initStatusKey}">${initStatusLabel}</span></td>
    `;
    tbody.appendChild(tr);
    recalcRow(tr);
  }
}

// ── Auto-recalc row ──────────────────────────────────────────
function recalcRow(tr) {
  if (!tr.querySelector('[data-field="budgeted_units"]')) return;
  const id = tr.dataset.id;
  const p  = progressMap[id] || {};
  const totalQty = parseFloat(tr.querySelector('[data-field="budgeted_units"]')?.value) || null;
  const prev     = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : null;
  const thisWk   = p.this_week_qty != null ? parseFloat(p.this_week_qty) : null;

  const completed = (prev != null || thisWk != null) ? (prev || 0) + (thisWk || 0) : null;
  const remaining = (totalQty != null && completed != null) ? totalQty - completed : null;
  const pct       = (totalQty && totalQty > 0 && completed != null)
    ? Math.min(100, (completed / totalQty) * 100) : null;

  const fmt = v => v != null ? Math.round(v).toLocaleString() : '-';
  tr.querySelector('.prev-cell').textContent      = fmt(prev);
  tr.querySelector('.this-cell').textContent      = fmt(thisWk);
  tr.querySelector('.completed-cell').textContent = fmt(completed);
  tr.querySelector('.remaining-cell').textContent = fmt(remaining);
  tr.querySelector('.progress-cell').innerHTML = pct != null
    ? `<div class="progress-bar"><div class="progress-fill" style="width:${pct.toFixed(1)}%"></div></div><span class="progress-text">${pct.toFixed(1)}%</span>`
    : '<span class="prog-dash">-</span>';

  const statusCell = tr.querySelector('.status-cell');
  if (statusCell) {
    let statusKey, statusLabel;
    if (completed == null || completed <= 0) {
      statusKey = 'not-start'; statusLabel = 'Not Start';
    } else if (totalQty && totalQty > 0 && completed >= totalQty) {
      statusKey = 'completed'; statusLabel = 'Completed';
    } else {
      statusKey = 'ongoing'; statusLabel = 'Ongoing';
    }
    statusCell.innerHTML = `<span class="status-badge status-${statusKey}">${statusLabel}</span>`;
  }
}

// 입력값이 Total Q'ty(없고 단위가 %이면 100%)를 넘으면 저장하지 않는다. 상한이 없으면 Infinity.
function qtyLimit(totalQty, isPercent) {
  return totalQty > 0 ? totalQty : (isPercent ? 100 : Infinity);
}

function currentCompleted(activityId) {
  const p = progressMap[activityId] || {};
  return (parseFloat(p.prev_week_qty) || 0) + (parseFloat(p.this_week_qty) || 0);
}

// 상한을 넘지 않으면 null, 넘으면 입력 취소 안내 문구
function overLimitMessage(activityId, completed, totalQty, isPercent) {
  const limit = qtyLimit(totalQty, isPercent);
  if (!(completed > limit)) return null;
  const done  = Math.round(completed).toLocaleString();
  const issue = (isPercent && limit === 100)
    ? `진행률(${done}%)이 100%를 초과했습니다.`
    : `Completed Q'ty(${done})가 Total Q'ty(${Math.round(limit).toLocaleString()})를 초과했습니다.`;
  return `${issue}
Activity: ${activityId}
입력하신 값은 적용되지 않았습니다. 입력값을 확인해 주세요.`;
}

// ── Daily Breakdown ─────────────────────────────────────────
// 일자별 실적 중 수량이 입력된 가장 빠른 날짜(YYYY-MM-DD)를 반환 — 없으면 null
function earliestPositiveDate(breakdown) {
  return Object.keys(breakdown || {})
    .filter(d => (parseFloat(breakdown[d]) || 0) > 0)
    .sort()[0] || null;
}

function buildDailyTableHtml(dates, breakdown, editableDates) {
  const editableSet = editableDates ? new Set(editableDates) : null;
  const headerCells = dates.map(d => `<th>${fmtWeekDate(d)}</th>`).join('');
  const bodyCells = dates.map(d => {
    const raw = breakdown[d];
    const val = raw != null ? Math.round(parseFloat(raw)) : '';
    if (editableSet && editableSet.has(d)) {
      return `<td><input type="number" class="daily-input" data-date="${d}" value="${val}"></td>`;
    }
    return `<td>${val !== '' ? val.toLocaleString() : '-'}</td>`;
  }).join('');
  return `<div class="daily-breakdown-wrap"><table class="daily-table">
    <thead><tr>${headerCells}</tr></thead>
    <tbody><tr>${bodyCells}</tr></tbody>
  </table></div>`;
}

function renderManualDailyDetail(activityId) {
  const dates      = getCurrentWeekDates();
  const reportDate = getWeekWednesday(new Date());
  const p          = progressMap[activityId];
  const isCurrentWeek = !!p && p.report_date === reportDate;
  const breakdown  = (isCurrentWeek && p.daily_breakdown) ? p.daily_breakdown : {};
  return buildDailyTableHtml(dates, breakdown, dates);
}

// JM 매핑에 없는 활동(404)이면 null — 호출부가 수동 입력 UI로 대체한다
async function renderPipingDailyDetail(activityId) {
  const dates = getCurrentWeekDates();
  try {
    const res = await fetch(`/api/jm_daily/${encodeURIComponent(activityId)}`);
    if (res.status === 404) return null;
    const breakdown = res.ok ? await res.json() : {};
    return buildDailyTableHtml(dates, breakdown, null);
  } catch (err) {
    console.error('JM 일자별 조회 실패:', err);
    return buildDailyTableHtml(dates, {}, null);
  }
}

// 일자별 수량을 반영했을 때의 주간 합계 — 저장 전 초과 검사와 저장에 같이 쓴다
function calcDailyTotals(activityId, date, qty) {
  const reportDate = getWeekWednesday(new Date());
  const existing   = progressMap[activityId];
  const isCurrentWeek = !!existing && existing.report_date === reportDate;

  const breakdown = isCurrentWeek ? { ...(existing.daily_breakdown || {}) } : {};
  breakdown[date] = qty;
  const thisWeekQty = Object.values(breakdown).reduce((sum, v) => sum + (parseFloat(v) || 0), 0);

  const prevWeekQty = isCurrentWeek
    ? (existing.prev_week_qty != null ? parseFloat(existing.prev_week_qty) : 0)
    : ((existing?.prev_week_qty != null ? parseFloat(existing.prev_week_qty) : 0) +
       (existing?.this_week_qty != null ? parseFloat(existing.this_week_qty) : 0));

  return { reportDate, existing, isCurrentWeek, breakdown, thisWeekQty, prevWeekQty };
}

async function saveDailyEntry(activityId, date, qty) {
  const todayStr = todayISO();
  const { reportDate, existing, isCurrentWeek, breakdown, thisWeekQty, prevWeekQty } =
    calcDailyTotals(activityId, date, qty);

  // Actual Start 자동 입력 — 아직 비어있는데 진행 수량이 생기면 실제 입력된 일자 중 가장 빠른 날짜로 채운다.
  const completedQty = prevWeekQty + thisWeekQty;
  const actualStart  = existing?.actual_start
    || (completedQty > 0 ? (earliestPositiveDate(breakdown) || todayStr) : null);

  const progRecord = {
    activity_id:     activityId,
    report_date:     reportDate,
    exists_in_db:    isCurrentWeek,
    prev_week_qty:   prevWeekQty,
    this_week_qty:   thisWeekQty,
    daily_breakdown: breakdown,
    actual_start:    actualStart,
    actual_finish:   existing?.actual_finish ?? null,
  };

  const res = await fetch('/api/save_batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activities: [], progress: [progRecord] }),
  });
  if (!res.ok) throw new Error(`save_batch HTTP ${res.status}`);

  progressMap[activityId] = {
    ...(existing || {}),
    report_date:     reportDate,
    prev_week_qty:   prevWeekQty,
    this_week_qty:   thisWeekQty,
    daily_breakdown: breakdown,
    actual_start:    actualStart,
    actual_finish:   existing?.actual_finish ?? null,
  };
  return progressMap[activityId];
}

// ── Util ────────────────────────────────────────────────────
function toISODate(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d) ? '' : d.toISOString().slice(0, 10);
}

// ── Events ──────────────────────────────────────────────────
function doSearch() {
  searchText = document.getElementById('search').value.trim();
  currentPage = 1;
  render();
}
document.getElementById('search-btn').addEventListener('click', doSearch);
document.getElementById('search').addEventListener('keydown', e => {
  if (e.key === 'Enter') doSearch();
});
document.getElementById('unit-filter').addEventListener('change', e => {
  selectedUnit = e.target.value;
  selectedArea = '';
  currentPage = 1;
  const byBlock = allActivities.filter(a => !selectedUnit || a.unit_no === selectedUnit);
  updateAreaDropdown(byBlock);
  const filtered = byBlock.filter(a => !selectedDiscipline || a.department === selectedDiscipline);
  updateActivityIdDropdown(filtered);
  render();
});
document.getElementById('area-filter').addEventListener('change', e => {
  selectedArea = e.target.value;
  currentPage = 1;
  const filtered = allActivities.filter(a =>
    (!selectedUnit       || a.unit_no      === selectedUnit) &&
    (!selectedArea       || (a.area_system || '') === selectedArea) &&
    (!selectedDiscipline || a.department   === selectedDiscipline)
  );
  updateActivityIdDropdown(filtered);
  render();
});
document.getElementById('discipline-filter').addEventListener('change', e => {
  selectedDiscipline = e.target.value;
  currentPage = 1;
  const filtered = allActivities.filter(a =>
    (!selectedUnit       || a.unit_no      === selectedUnit) &&
    (!selectedArea       || (a.area_system || '') === selectedArea) &&
    (!selectedDiscipline || a.department   === selectedDiscipline)
  );
  updateActivityIdDropdown(filtered);
  render();
});
document.getElementById('activity-id-filter').addEventListener('change', e => {
  selectedActivity = e.target.value; currentPage = 1; render();
});
document.getElementById('status-filter').addEventListener('change', e => {
  selectedStatus = e.target.value; currentPage = 1; render();
});

// Weekly Report 출력 기준일 — 오늘 기준 지난 7일(이번 주 또는 직전 주) 내에서만 선택 가능
{
  const reportDateInput = document.getElementById('report-date-input');
  const today = new Date();
  const weekAgo = new Date(today); weekAgo.setDate(weekAgo.getDate() - 6);
  const fmtISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  reportDateInput.min = fmtISO(weekAgo);
  reportDateInput.max = fmtISO(today);
  reportDateInput.value = reportAsOfDate;
  reportDateInput.addEventListener('change', e => {
    if (!e.target.value) return;
    applyReportAsOfDate(e.target.value);
  });
}

document.getElementById('pagination').addEventListener('click', e => {
  const btn = e.target.closest('.pag-btn');
  if (!btn || btn.disabled) return;
  currentPage = parseInt(btn.dataset.page);
  render();
  document.getElementById('table-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

document.getElementById('table-body').addEventListener('change', async e => {
  if (e.target.classList.contains('daily-input')) {
    const input = e.target;
    const detailTr = input.closest('tr.detail-row');
    const activityTr = detailTr.previousElementSibling;
    const activityId = activityTr.dataset.id;
    const date = input.dataset.date;
    const qty = input.value !== '' ? parseFloat(input.value) : 0;

    // 실적이 늘어나면서 상한(Total Q'ty, % 단위는 100%)을 넘으면 저장하지 않고 이전 값으로 되돌린다.
    // 이미 초과 상태인 행에서 값을 줄이거나 유지하는 입력은 막지 않는다.
    const t = calcDailyTotals(activityId, date, qty);
    const newCompleted = t.prevWeekQty + t.thisWeekQty;
    const issue = newCompleted > currentCompleted(activityId)
      ? overLimitMessage(activityId, newCompleted,
          parseFloat(activityTr.querySelector('[data-field="budgeted_units"]')?.value),
          activityTr.querySelector('.unit-select')?.value === '%')
      : null;
    if (issue) {
      const before = t.isCurrentWeek ? t.existing.daily_breakdown?.[date] : null;
      input.value = before != null ? Math.round(parseFloat(before)) : '';
      alert(issue);
      return;
    }

    input.disabled = true;
    try {
      const updated = await saveDailyEntry(activityId, date, qty);
      const startInp = activityTr.querySelector('[data-field="actual_start"]');
      if (startInp) {
        const startVal = toISODate(updated.actual_start);
        startInp.value = startVal;
        startInp.classList.toggle('has-val', !!startVal);
      }
      recalcRow(activityTr);
      input.classList.add('saved');
      setTimeout(() => input.classList.remove('saved'), 1200);
    } catch (err) {
      console.error('일자별 저장 실패:', err);
      alert('저장에 실패했습니다: ' + err.message);
    } finally {
      input.disabled = false;
    }
    return;
  }
  if (e.target.classList.contains('date-input')) {
    const input      = e.target;
    const activityId = input.dataset.id;
    const field      = input.dataset.field;
    const value      = input.value || null;
    const prev       = progressMap[activityId]?.[field] || null;
    if (!valChanged(value, prev)) return;
    input.classList.toggle('has-val', !!value);
    if (progressMap[activityId]) progressMap[activityId][field] = value;
    try {
      await fetch(`/api/progress/${encodeURIComponent(activityId)}/dates`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value }),
      });
      input.classList.add('saved');
      setTimeout(() => input.classList.remove('saved'), 1200);
    } catch (err) { console.error('날짜 저장 실패:', err); }
    return;
  }
  if (e.target.classList.contains('qty-input')) {
    const tr = e.target.closest('tr');
    const id = tr.dataset.id;
    const isPercent  = tr.querySelector('.unit-select')?.value === '%';
    const savedTotal = parseFloat(allActivities.find(a => a.activity_id === id)?.budgeted_units);
    const newTotal   = parseFloat(e.target.value);
    // Total을 줄여서 기존 실적이 새 Total을 넘게 되면 마지막으로 저장된 값으로 되돌린다
    if (qtyLimit(newTotal, isPercent) < qtyLimit(savedTotal, isPercent)) {
      const issue = overLimitMessage(id, currentCompleted(id), newTotal, isPercent);
      if (issue) {
        e.target.value = savedTotal > 0 ? Math.round(savedTotal) : '';
        alert(issue);
      }
    }
    recalcRow(tr);
    return;
  }
  if (!e.target.classList.contains('unit-select')) return;
  const sel        = e.target;
  const tr         = sel.closest('tr');
  const activityId = sel.dataset.id;
  const unitType   = sel.value;
  const act = allActivities.find(a => a.activity_id === activityId);
  if (act) act.unit_type = unitType;

  let filledDefaultTotal = false;
  if (unitType === '%') {
    const totalQtyInp = tr.querySelector('[data-field="budgeted_units"]');
    if (totalQtyInp && !totalQtyInp.value) {
      totalQtyInp.value = 100;
      if (act) act.budgeted_units = 100;
      recalcRow(tr);
      filledDefaultTotal = true;
    }
  }

  try {
    const saves = [
      fetch(`/api/activities/${encodeURIComponent(activityId)}/unit_type`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unit_type: unitType }),
      }),
    ];
    if (filledDefaultTotal) {
      saves.push(fetch('/api/save_batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activities: [{ activity_id: activityId, budgeted_units: 100 }], progress: [] }),
      }));
    }
    await Promise.all(saves);
    sel.classList.add('saved');
    setTimeout(() => sel.classList.remove('saved'), 1200);
  } catch (err) { console.error('unit_type 저장 실패:', err); }
});

document.getElementById('table-body').addEventListener('click', async e => {
  const btn = e.target.closest('.expand-btn');
  if (!btn) return;

  const tr = btn.closest('tr');
  const activityId = btn.dataset.id;
  const next = tr.nextElementSibling;
  const existingDetail = (next && next.classList.contains('detail-row')) ? next : null;

  if (existingDetail) {
    const show = existingDetail.style.display === 'none';
    existingDetail.style.display = show ? '' : 'none';
    btn.innerHTML = show ? '&#9662;' : '&#9656;';
    return;
  }

  btn.innerHTML = '&#9662;';
  const colCount = tr.children.length;
  const detailTr = document.createElement('tr');
  detailTr.className = 'detail-row';
  detailTr.innerHTML = `<td colspan="${colCount}"><div class="daily-breakdown-wrap">불러오는 중...</div></td>`;
  tr.after(detailTr);

  const act = allActivities.find(a => a.activity_id === activityId);
  // PIPING은 Joint Master 연동 자동 집계(활성 JM 매핑에 있는 활동)를 쓰지만,
  // JM 매핑에 없는 활동은 단위(DI/%/EA)와 무관하게 자동 집계 대상이 아니므로
  // MECH/FF와 동일하게 수동 입력 UI를 쓴다.
  const useJmSync = act && act.department === 'PIPING' && act.unit_type !== '%';
  const html = (useJmSync && await renderPipingDailyDetail(activityId))
    || renderManualDailyDetail(activityId);
  detailTr.querySelector('td').innerHTML = html;
});

// ── Save (batch) ────────────────────────────────────────────
document.getElementById('save-btn').addEventListener('click', async () => {
  const btn = document.getElementById('save-btn');
  btn.textContent = '저장 중...'; btn.disabled = true;

  // 이번 주(목~수) 수요일을 report_date로 고정 (같은 주에 여러 번 저장해도 동일 날짜)
  const reportDate = getWeekWednesday(new Date());

  const rows = document.querySelectorAll('#table-body tr');
  const actMap = {}, progMap = {};
  const actLookup = Object.fromEntries(allActivities.map(a => [a.activity_id, a]));
  const todayStr = todayISO();

  rows.forEach(tr => {
    const id = tr.dataset.id;
    if (!id) return;

    const unitSel = tr.querySelector('.unit-select');
    if (!actMap[id]) actMap[id] = { activity_id: id };
    if (unitSel) actMap[id].unit_type = unitSel.value || null;

    const startInp  = tr.querySelector('[data-field="actual_start"]');
    const finishInp = tr.querySelector('[data-field="actual_finish"]');
    if (!progMap[id]) progMap[id] = { activity_id: id };
    progMap[id].report_date   = progressMap[id]?.report_date || reportDate;
    progMap[id].exists_in_db  = !!progressMap[id];
    progMap[id].actual_start  = startInp?.value  || null;
    progMap[id].actual_finish = finishInp?.value || null;

    tr.querySelectorAll('.qty-input').forEach(inp => {
      const field = inp.dataset.field;
      const val   = inp.type === 'number'
        ? (inp.value !== '' ? parseFloat(inp.value) : null)
        : (inp.value || null);
      if (inp.dataset.table === 'activities') actMap[id][field] = val;
      else progMap[id][field] = val;
    });

    // Actual Start/Finish 자동 입력 — 진행률(수량)이 있는데 Start가 비어있으면
    // 일자별로 입력된 데이터 중 가장 빠른 날짜로(없으면 오늘 날짜로) 채우고,
    // 완료(수량 >= Total Q'ty)됐는데 Finish가 비어있으면 오늘 날짜로 채운다.
    // Prev/This Week는 메인 테이블에서 더 이상 편집하지 않으므로(일자별 상세 전용),
    // 진행률 유무는 이미 저장된 progressMap의 값으로 판단한다.
    // 사용자가 직접 입력한 값이 있는 행은 건드리지 않는다. 인풋 값도 같이 갱신해 화면에 바로 보이게 한다.
    const p = progMap[id];
    const existing = progressMap[id];
    const compQ = (parseFloat(existing?.prev_week_qty) || 0) + (parseFloat(existing?.this_week_qty) || 0);
    if (!p.actual_start && compQ > 0) {
      p.actual_start = earliestPositiveDate(existing?.daily_breakdown) || todayStr;
      if (startInp) startInp.value = p.actual_start;
    }
    const totalQ = parseFloat(actMap[id].budgeted_units ?? actLookup[id]?.budgeted_units);
    if (!p.actual_finish && totalQ > 0 && compQ >= totalQ) {
      p.actual_finish = todayStr;
      if (finishInp) finishInp.value = todayStr;
    }
  });

  // DB 원본값과 다른 항목만 전송
  const actList = Object.values(actMap).filter(a => {
    const orig = actLookup[a.activity_id] || {};
    return Object.entries(a).some(([k, v]) =>
      k !== 'activity_id' && valChanged(v, orig[k])
    );
  });

  const progList = Object.values(progMap).filter(p => {
    const orig = progressMap[p.activity_id];
    if (!orig) {
      return PROG_FIELDS.some(f => p[f] != null);
    }
    return PROG_FIELDS.some(f => valChanged(p[f], orig[f]));
  });

  try {
    const res = await fetch('/api/save_batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ activities: actList, progress: progList }),
    });
    if (!res.ok) throw new Error(`save_batch HTTP ${res.status}`);
    const { errors = [] } = await res.json();
    if (errors.length) throw new Error(`${errors.length}건 저장 실패 (${errors[0]})`);

    // 메모리 내 progressMap·allActivities 즉시 갱신
    Object.values(progMap).forEach(p => {
      const id = p.activity_id;
      if (!progressMap[id]) progressMap[id] = { activity_id: id };
      const { exists_in_db, ...rest } = p;
      Object.assign(progressMap[id], rest);
    });
    Object.values(actMap).forEach(a => {
      const act = allActivities.find(x => x.activity_id === a.activity_id);
      if (act) Object.assign(act, a);
    });

    renderKPIs(allActivities);

    btn.textContent = 'Saved';
    setTimeout(() => { btn.textContent = 'Save'; btn.disabled = false; }, 1500);
  } catch (err) {
    console.error('저장 실패:', err);
    alert('저장에 실패했습니다: ' + err.message);
    btn.textContent = 'Save'; btn.disabled = false;
  }
});

// ── Export to Excel ──────────────────────────────────────────
document.getElementById('export-btn').addEventListener('click', () => {
  const btn = document.getElementById('export-btn');
  if (typeof XLSX === 'undefined') {
    alert('Excel 라이브러리가 아직 로드되지 않았습니다. 잠시 후 다시 시도해 주세요.');
    return;
  }
  try {
    btn.textContent = 'Exporting...'; btn.disabled = true;

    const thList = [...document.querySelectorAll('#activity-table th')].filter(th => !th.classList.contains('col-expand'));
    const visibleIdx = thList
      .map((th, i) => getComputedStyle(th).display !== 'none' ? i : null)
      .filter(i => i !== null);
    const headers = thList
      .filter((_, i) => visibleIdx.includes(i))
      .map(th => th.innerText.replace(/\n/g, ' ').trim());

    const data = getFiltered();
    const rows = data.map((act, idx) => {
      const p      = progressMap[act.activity_id] || {};
      const prevWk = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : null;
      const thisWk = p.this_week_qty != null ? parseFloat(p.this_week_qty) : null;
      const totalQ = (act.budgeted_units != null && parseFloat(act.budgeted_units) > 0)
        ? parseFloat(act.budgeted_units) : null;
      const compQ  = (prevWk != null || thisWk != null) ? (prevWk || 0) + (thisWk || 0) : null;
      const remQ   = (totalQ != null && compQ != null) ? totalQ - compQ : null;
      const pct    = (totalQ && totalQ > 0 && compQ != null)
        ? Math.min(100, (compQ / totalQ) * 100) : null;
      const wf     = act.weight_factor != null ? parseFloat(act.weight_factor) : null;

      let statusLabel = 'Not Start';
      if (compQ != null && compQ > 0) {
        statusLabel = (totalQ && compQ >= totalQ) ? 'Completed' : 'Ongoing';
      }

      const fullRow = [
        idx + 1,
        act.wbs_level ?? 9,
        fmtBlock(act.unit_no),
        act.department || '',
        act.area_system ? act.area_system.toUpperCase() : '',
        act.activity_id   || '',
        act.activity_name || '',
        wf != null ? (wf * 100).toFixed(4) : '',
        toISODate(p.actual_start)  || '',
        toISODate(p.actual_finish) || '',
        act.unit_type || '',
        totalQ != null ? totalQ : '',
        prevWk != null ? prevWk : '',
        thisWk != null ? thisWk : '',
        compQ  != null ? compQ  : '',
        remQ   != null ? remQ   : '',
        pct    != null ? pct.toFixed(1) + '%' : '',
        statusLabel,
      ];
      return fullRow.filter((_, i) => visibleIdx.includes(i));
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    ws['!cols'] = headers.map((_, i) => ({ wch: i === 6 ? 42 : i === 5 ? 20 : i === 4 ? 15 : 14 }));
    XLSX.utils.book_append_sheet(wb, ws, 'PMS Schedule');
    _saveStyledXlsx(wb, `PMS_Export_${todayISO()}.xlsx`);

    btn.textContent = 'Exported';
    setTimeout(() => { btn.textContent = 'Excel'; btn.disabled = false; }, 1500);
  } catch (err) {
    console.error('Excel 내보내기 실패:', err);
    alert('Excel 내보내기 중 오류가 발생했습니다: ' + err.message);
    btn.textContent = 'Excel'; btn.disabled = false;
  }
});

// ── Print ────────────────────────────────────────────────────
document.getElementById('print-btn').addEventListener('click', () => {
  renderTable(getFiltered(), 0, reportMode);
  setTimeout(() => {
    window.print();
    setTimeout(() => render(), 500);
  }, 150);
});

// ── Activity KPI 클릭 필터 ──────────────────────────────────
['act-prev', 'act-this', 'act-new'].forEach(key => {
  const card = document.getElementById(`kpi-card-${key}`);
  if (!card) return;
  card.addEventListener('click', () => {
    const type = key.replace('act-', '');
    selectedKpiAct = (selectedKpiAct === type) ? '' : type;
    ['act-prev', 'act-this', 'act-new'].forEach(k => {
      document.getElementById(`kpi-card-${k}`)
        ?.classList.toggle('kpi-active', k.replace('act-', '') === selectedKpiAct);
    });
    currentPage = 1;
    render();
  });
});

// ── Overview ─────────────────────────────────────────────────
// 차트 색·글꼴은 style.css 토큰(ipcs-control과 동일)과 맞춘다
const CHART_COLORS = { done: '#1d5fb8', week: '#0f7a55', rest: '#dbe2e8', weight: '#1d5fb8', grid: '#e8edf1' };
Chart.defaults.font.family = "'Barlow Semi Condensed', 'Barlow', 'Segoe UI', sans-serif";
Chart.defaults.color = '#54636f';

let _chartWeight = null;
let _chartProg   = null;
let _chartDisc   = null;

function renderOverview() {
  const f2 = v => (v||0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const f3 = v => (v||0).toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 });

  // byDisc 먼저 계산 (차트 + 테이블 공용)
  const byDisc = {};
  for (const act of allActivities) {
    const disc = act.department || '(None)';
    const p    = progressMap[act.activity_id] || {};
    const wf   = parseFloat(act.weight_factor || 0);
    const tq   = (act.budgeted_units != null && parseFloat(act.budgeted_units) > 0)
                  ? parseFloat(act.budgeted_units) : 100;
    const pw   = parseFloat(p.prev_week_qty || 0);
    const tw   = parseFloat(p.this_week_qty || 0);
    const cq   = pw + tw;
    if (!byDisc[disc]) byDisc[disc] = {wf:0,prog:0,prev:0,this_:0};
    byDisc[disc].wf       += wf;
    byDisc[disc].prog     += wf * Math.min(1, cq / tq);
    byDisc[disc].prev     += wf * Math.min(1, pw / tq);
    byDisc[disc].this_    += wf * Math.min(1, tw / tq);
  }

  // ── 1. Charts ─────────────────────────────────────────────
  const prog      = kpiState.progressPct || 0;
  const thisWk    = kpiState.thisWeekPct || 0;
  const weightPct = kpiState.weightPct   || 0;
  const prevAcc   = Math.max(0, prog - thisWk);

  // Chart 1: Project Weight 기준 (합계 = weightPct)
  const wRemain = Math.max(0, weightPct - prog);
  if (_chartWeight) _chartWeight.destroy();
  _chartWeight = new Chart(document.getElementById('chart-weight'), {
    type: 'doughnut',
    data: {
      labels: ['Completed', 'This Week', 'Remaining'],
      datasets: [{ data: [+prevAcc.toFixed(3), +thisWk.toFixed(3), +wRemain.toFixed(3)],
        backgroundColor: [CHART_COLORS.done, CHART_COLORS.week, CHART_COLORS.rest], borderWidth: 0 }]
    },
    options: { cutout: '72%', plugins: { legend:{display:false}, tooltip:{callbacks:{label: c=>`${c.label}: ${c.formattedValue}%`}} } }
  });
  document.getElementById('ov-wf-center').textContent = f3(prog) + '%';

  // Chart 2: Progress — weight 가중평균(Project Weight 합=100% 재정규화) 기준.
  // Discipline Summary 테이블·Discipline Progress 차트와 동일한 산식.
  // Completed = Prev Week + This Week 누적 합계(실제 완료 총량)
  const chartProgress = kpiState.progressRatePct || 0;
  const chartRemain   = Math.max(0, 100 - chartProgress);
  if (_chartProg) _chartProg.destroy();
  _chartProg = new Chart(document.getElementById('chart-progress'), {
    type: 'doughnut',
    data: {
      labels: ['Completed', 'Remaining'],
      datasets: [{ data: [+chartProgress.toFixed(3), +chartRemain.toFixed(3)],
        backgroundColor: [CHART_COLORS.done, CHART_COLORS.rest], borderWidth: 0 }]
    },
    options: { cutout: '72%', plugins: { legend:{display:false}, tooltip:{callbacks:{label: c=>`${c.label}: ${c.formattedValue}%`}} } }
  });
  document.getElementById('ov-prog-center').textContent = f3(chartProgress) + '%';

  // Discipline chart — discipline당 세로 막대 2개(나란히).
  // 4개 discipline의 weight 합(18.88%)을 100%로 재정규화 — 이 4개 discipline 전체가
  // "Project Total 100%"가 되도록 함.
  // 파란 막대: 이 discipline이 (재정규화된) Project Total에서 차지하는 비중
  // 초록 막대: 같은 기준으로 본 Completed(Prev Week + This Week 합계) 달성분
  const DISC_ORDER  = { 'MECH': 0, 'PIPING': 1, 'HVAC': 2, 'FF': 3 };
  const discEntries = Object.entries(byDisc).sort((a, b) => (DISC_ORDER[a[0]] ?? 99) - (DISC_ORDER[b[0]] ?? 99));
  const totalDiscWf  = discEntries.reduce((s, [,g]) => s + g.wf, 0) || 1;
  const discLabels    = discEntries.map(([d]) => d === 'MECH' ? 'BOP MECH' : d);
  const discWeightAbs = discEntries.map(([,g]) => +(g.wf              / totalDiscWf * 100).toFixed(3));
  const discCompAbs   = discEntries.map(([,g]) => +((g.prev + g.this_) / totalDiscWf * 100).toFixed(3));
  const maxBarPct     = Math.max(...discWeightAbs, ...discCompAbs, 0.01);

  if (_chartDisc) _chartDisc.destroy();
  _chartDisc = new Chart(document.getElementById('chart-discipline'), {
    type: 'bar',
    plugins: [ChartDataLabels],
    data: {
      labels: discLabels,
      datasets: [
        { label: 'Project Weight (%)', data: discWeightAbs, backgroundColor: CHART_COLORS.weight, barPercentage: 0.6, categoryPercentage: 1.0 },
        { label: 'Completed (%)',      data: discCompAbs,   backgroundColor: CHART_COLORS.week, barPercentage: 0.6, categoryPercentage: 1.0 }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { ticks: { maxRotation: 40, font: { size: 10 } }, grid: { display: false } },
        y: {
          max: Math.ceil(maxBarPct * 1.3),
          ticks: { callback: v => v.toFixed(1) + '%', font: { size: 10 } },
          grid: { color: CHART_COLORS.grid }
        }
      },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 }, padding: 10 } },
        tooltip: {
          callbacks: {
            label: ctx => `${ctx.dataset.label}: ${ctx.formattedValue}%`
          }
        },
        datalabels: {
          display: (ctx) => ctx.dataset.data[ctx.dataIndex] > 0.01,
          anchor: 'end',
          align: 'top',
          formatter: (v) => v.toFixed(3) + '%',
          font: { size: 9, weight: '600' },
          color: ctx => [CHART_COLORS.weight, CHART_COLORS.week][ctx.datasetIndex],
          offset: 2
        }
      }
    }
  });

  // ── 2. Discipline Summary ──────────────────────────────────
  // PROGRESS 그룹은 차트와 동일하게 4개 discipline weight 합=100% 기준으로 재정규화.
  // Progress(=비중) / Completed(=Prev+This) / Prev Week / This Week 순서로 표시.
  const discBody = document.getElementById('ov-disc-body');
  discBody.innerHTML = '';
  let tWf=0, tProg=0, tPrev=0, tThis=0;
  for (const [disc, g] of discEntries) {
    const normProg = g.wf   / totalDiscWf * 100;
    const normComp = (g.prev + g.this_) / totalDiscWf * 100;
    const normPrev = g.prev / totalDiscWf * 100;
    const normThis = g.this_/ totalDiscWf * 100;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${disc === 'MECH' ? 'BOP MECH' : disc}</td>
      <td>${f2(g.wf*100)}%</td><td>${f3(g.prog*100)}%</td><td>${f3(g.prev*100)}%</td><td>${f3(g.this_*100)}%</td>
      <td>${f3(normProg)}%</td><td>${f3(normComp)}%</td><td>${f3(normPrev)}%</td><td>${f3(normThis)}%</td>`;
    discBody.appendChild(tr);
    tWf+=g.wf; tProg+=g.prog; tPrev+=g.prev; tThis+=g.this_;
  }
  const tf = document.createElement('tr');
  tf.className = 'ov-total';
  const tNormProg = tWf   / totalDiscWf * 100;
  const tNormComp = (tPrev + tThis) / totalDiscWf * 100;
  const tNormPrev = tPrev / totalDiscWf * 100;
  const tNormThis = tThis / totalDiscWf * 100;
  tf.innerHTML = `<td>Total</td>
    <td>${f2(tWf*100)}%</td><td>${f3(tProg*100)}%</td><td>${f3(tPrev*100)}%</td><td>${f3(tThis*100)}%</td>
    <td>${f3(tNormProg)}%</td><td>${f3(tNormComp)}%</td><td>${f3(tNormPrev)}%</td><td>${f3(tNormThis)}%</td>`;
  discBody.appendChild(tf);

  // ── 3. Activity Tables ─────────────────────────────────────
  function buildActTable(tbodyId, filterFn) {
    const tbody = document.getElementById(tbodyId);
    tbody.innerHTML = '';
    const list = allActivities
      .filter(filterFn)
      .sort((a,b) => parseFloat(progressMap[b.activity_id]?.this_week_qty||0)
                   - parseFloat(progressMap[a.activity_id]?.this_week_qty||0))
      .slice(0, 5);

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="10" class="ov-empty">No activities</td></tr>`;
      return;
    }
    for (const act of list) {
      const p  = progressMap[act.activity_id] || {};
      const tq = (act.budgeted_units != null && parseFloat(act.budgeted_units)>0) ? parseFloat(act.budgeted_units) : 100;
      const pw = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : null;
      const tw = p.this_week_qty != null ? parseFloat(p.this_week_qty) : null;
      const cq = (pw||0) + (tw||0);
      const pct = tq > 0 ? Math.min(100, cq/tq*100) : null;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${act.department||'-'}</td>
        <td>${fmtBlock(act.unit_no)}</td>
        <td class="ov-act-id">${act.activity_id||''}</td>
        <td class="ov-act-name">${act.activity_name||'-'}</td>
        <td>${toISODate(p.actual_start)||'-'}</td>
        <td>${Math.round(tq).toLocaleString()}</td>
        <td>${pw!=null ? Math.round(pw).toLocaleString() : '-'}</td>
        <td>${tw!=null ? Math.round(tw).toLocaleString() : '-'}</td>
        <td>${Math.round(cq).toLocaleString()}</td>
        <td>${pct!=null ? pct.toFixed(1)+'%' : '-'}</td>`;
      tbody.appendChild(tr);
    }
  }

  buildActTable('ov-key-body', act => {
    const p = progressMap[act.activity_id] || {};
    return p.this_week_qty != null && parseFloat(p.this_week_qty) > 0;
  });
  buildActTable('ov-new-body', act => {
    const p = progressMap[act.activity_id] || {};
    const tw = p.this_week_qty != null ? parseFloat(p.this_week_qty) : 0;
    const pw = p.prev_week_qty != null ? parseFloat(p.prev_week_qty) : 0;
    return tw > 0 && pw === 0;
  });
}

// ── Tab switching ─────────────────────────────────────────────
// Weekly Report 탭에서 고른 날짜가 속한 주(목~수)로 progressMap을 재구성해 그 주 데이터를
// 다시 출력할 수 있게 한다. dateStr이 이번 주에 해당하면 결과적으로 현재 시점과 동일하다.
function applyReportAsOfDate(dateStr) {
  reportAsOfDate = dateStr;
  const refDate = new Date(dateStr + 'T00:00:00');
  buildProgressMap(getWeekWednesday(refDate));
  renderPms();
  updateWeekRangeLabel(refDate);
}

function switchTab(tab) {
  activeTab  = tab;
  reportMode = (tab === 'report');
  const isPmsTab = tab in DISC_TABS;

  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  document.querySelector(`.nav-item[data-tab="${tab}"]`)?.classList.add('active');

  document.getElementById('tab-pms').style.display      = (isPmsTab || tab === 'report') ? '' : 'none';
  document.getElementById('tab-overview').style.display = tab === 'overview' ? '' : 'none';
  document.getElementById('activity-table').classList.toggle('report-mode', tab === 'report');

  // Save 버튼: 리포트 탭에서는 숨김
  document.getElementById('save-btn').style.display = reportMode ? 'none' : '';
  // Discipline/Area 필터: discipline 탭이나 report 탭에서는 숨김
  const hideDiscArea = isPmsTab || reportMode;
  document.getElementById('discipline-filter-group').style.display = hideDiscArea ? 'none' : '';
  document.getElementById('area-filter-group').style.display       = reportMode   ? 'none' : '';
  document.getElementById('report-date-group').style.display       = reportMode   ? '' : 'none';

  // Report 탭에서 과거 주차를 보던 중 다른 탭으로 이동하면 현재 시점 데이터로 복원
  if (!reportMode && progressMapAsOf) {
    buildProgressMap();
    updateWeekRangeLabel();
  }

  if (isPmsTab) {
    selectedDiscipline = DISC_TABS[tab];
    currentPage = 1;
    renderPms();
  } else if (tab === 'overview') {
    selectedDiscipline = '';
    renderOverview();
    fitOverviewHeight();
  } else if (tab === 'report') {
    selectedDiscipline = '';
    document.getElementById('discipline-filter').value = '';
    currentPage = 1;
    document.getElementById('report-date-input').value = reportAsOfDate;
    applyReportAsOfDate(reportAsOfDate);
  }
}

document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ── Auto-fit Scale (desktop, >=1280px) ─────────────────────────
// 1920px 폭 기준으로 만들어진 레이아웃을 실제 뷰포트 크기에 맞춰 비례 확대/축소한다.
// 세로 기준은 1080 같은 고정값을 가정하지 않고 매번 실제 콘텐츠 높이(scrollHeight)를
// 측정해서 계산한다 — 탭/행 수/폰트 렌더링에 따라 실제 높이가 달라지므로 고정값을
// 쓰면 화면마다 하단이 잘리거나 남는 여백이 생길 수 있다.
// zoom이 걸린 상태에서도 scrollHeight 등 clientWidth류 속성은 항상 zoom 이전(reference)
// 좌표계 값을 반환하므로, 현재 zoom을 초기화하지 않고 그대로 읽어도 정확하다.
// 1280px 미만(태블릿)은 style.css의 @media 규칙이 담당하므로 여기서는 건드리지 않는다.
const SCALE_DESIGN_W = 1920;
const SCALE_BREAKPOINT = 1280;

// 일자별 실적 입력을 위해 펼친 상세 행(.detail-row)은 사용자가 데이터를 입력하는 동안
// 열려 있는 일시적인 상태일 뿐, 화면 해상도가 바뀐 것이 아니다. 이 높이까지 스케일
// 계산에 포함시키면 행을 펼치고 접을 때마다 전체 페이지 배율이 흔들려(축소/원복) 화면이
// 불안정해 보인다(예: 1920x1000에서 행 하나만 펼쳐도 zoom 1.111 → 1.041). 그래서 스케일/
// 페이지당 행 수 계산에서는 펼쳐진 상세 행의 높이를 제외하고, 그로 인해 콘텐츠가 뷰포트를
// 넘치면 Overview와 동일하게 body의 overflow-y: auto로 페이지 스크롤을 허용한다.
function scaleWrapContentHeight(wrap) {
  let detailHeight = 0;
  wrap.querySelectorAll('.detail-row').forEach(r => {
    if (r.style.display !== 'none') detailHeight += r.offsetHeight;
  });
  return naturalScrollHeight(wrap) - detailHeight;
}

// 필터 결과가 적어도 사이드바가 화면 끝까지 이어지도록 applyScale이 .layout의 min-height를 채운다.
// 그 채움이 측정값에 섞이면 행 수·배율 계산이 부풀므로, 높이를 읽을 때는 항상 잠시 지우고 읽는다.
function naturalScrollHeight(wrap) {
  const layout = wrap.querySelector('.layout');
  const filled = layout.style.minHeight;
  layout.style.minHeight = '';
  const height = wrap.scrollHeight;
  layout.style.minHeight = filled;
  return height;
}

function applyScale() {
  const wrap = document.getElementById('scale-wrap');
  const layout = wrap.querySelector('.layout');
  if (window.innerWidth < SCALE_BREAKPOINT) {
    wrap.style.zoom = '';
    layout.style.minHeight = ''; // 태블릿은 style.css의 100vh 규칙이 담당
    return;
  }
  const scaleW = window.innerWidth / SCALE_DESIGN_W;
  // Overview는 BOP MECH 등과 달리 행 수를 화면에 맞게 줄일 수 없는 고정 콘텐츠(카드+차트+
  // 테이블 2개)라, 세로가 짧은 화면 비율에서는 자연 높이가 뷰포트보다 커질 수 있다.
  // 이때 세로까지 맞추려고 축소하면(scaleH) 가로가 남아 좌우에 빈 여백이 생기므로,
  // Overview는 항상 가로 기준으로만 맞추고 세로는 필요하면 페이지 스크롤로 넘긴다.
  const scale = (activeTab === 'overview')
    ? scaleW
    : Math.min(scaleW, window.innerHeight / scaleWrapContentHeight(wrap));
  wrap.style.zoom = scale;
  layout.style.minHeight = (window.innerHeight / scale) + 'px'; // 배율 적용 전 좌표계 기준으로 화면 높이만큼 채운다
}

// 창 크기 변경뿐 아니라 탭 전환·필터·페이지 이동 등으로 테이블 내용(=높이)이
// 바뀔 때마다도 다시 계산해야 하므로, render()/renderOverview() 등 모든 호출부를
// 일일이 훅킹하는 대신 #scale-wrap의 DOM 변경을 감시해 재계산한다.
let scaleUpdateTimer = null;
function scheduleApplyScale() {
  clearTimeout(scaleUpdateTimer);
  scaleUpdateTimer = setTimeout(applyScale, 50);
}
new MutationObserver(scheduleApplyScale).observe(document.getElementById('scale-wrap'), {
  childList: true, subtree: true, characterData: true,
});

// 실제 창 크기 변경(resize)에서만 페이지당 행 수를 다시 계산한다 — render()가
// 만든 DOM 변경은 위 MutationObserver가 이미 감시하므로, 여기서도 매번 재계산하면
// render() → 감시 → 재계산 → render() 식으로 서로를 계속 건드릴 위험이 있다.
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (recalcPageSize()) render();
    fitOverviewHeight();
    applyScale();
  }, 50);
});
applyScale();

// ── Init ────────────────────────────────────────────────────
loadData();

// Excel 기본 서식(맑은 고딕 10, 가로·세로 가운데 정렬) — SheetJS 무료판은 셀 서식을 쓰지 않아 저장한 파일의 서식 정의를 고친다. 숫자·날짜 형식은 그대로다
function _styledXlsx(wb) {
    const zip = XLSX.CFB.read(new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' })), { type: 'array' });
    const file = XLSX.CFB.find(zip, '/xl/styles.xml');
    const xml = new TextDecoder().decode(new Uint8Array(file.content))
        .replace(/<fonts[\s\S]*?<\/fonts>/, f => f.replace(/<sz val="\d+"\/>/g, '<sz val="10"/>')
            .replace(/<name val="[^"]*"\/>/g, '<name val="맑은 고딕"/>').replace(/<scheme val="[^"]*"\/>/g, ''))
        .replace(/<cellXfs[\s\S]*?<\/cellXfs>/, x => x.replace(/<xf ([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g,
            (_, attrs) => `<xf ${attrs.replace(/ applyAlignment="\d"/, '')} applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`));
    file.content = new TextEncoder().encode(xml);
    file.size = file.content.length;
    return new Uint8Array(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}
function _saveStyledXlsx(wb, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([_styledXlsx(wb)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

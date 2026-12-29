import './styles.css';
import {
  clearAllData,
  exportBackup,
  getAll,
  importBackup,
  loadBox,
  loadSettings,
  put,
  remove,
  saveBox,
  saveSettings
} from './db.js';
import {
  WEEKDAYS,
  addDays,
  combineDateTime,
  formatLong,
  formatShort,
  lastNDates,
  nextWeekdayOnOrAfter,
  nowTime,
  todayISO,
  uid,
  weekdayIndex
} from './dates.js';
import { drawWeightChart, sevenDayAverage } from './chart.js';
import {
  addStepUp,
  doseForShot,
  removeStep,
  stepLabel,
  updateStep
} from './schedule.js';
import {
  SYRINGES,
  calculateDraw,
  formatCalc,
  vialRemaining
} from './calc.js';
import {
  boxIsLastWeek,
  decodeBoxFragment,
  emptyBox,
  mealCount,
  normalizeImportedMeals
} from './box.js';

const BASE = import.meta.env.BASE_URL;

const SITES = [
  { id: 'abdomen-left', label: 'Abdomen L' },
  { id: 'abdomen-right', label: 'Abdomen R' },
  { id: 'thigh-left', label: 'Thigh L' },
  { id: 'thigh-right', label: 'Thigh R' },
  { id: 'arm-left', label: 'Upper arm L' },
  { id: 'arm-right', label: 'Upper arm R' }
];

const MACROS = [
  { key: 'calories', label: 'Cal', unit: '', color: 'var(--cal)', targetKey: 'calorieTarget' },
  { key: 'protein', label: 'Protein', unit: 'g', color: 'var(--protein)', targetKey: 'proteinTarget' },
  { key: 'carbs', label: 'Carbs', unit: 'g', color: 'var(--carb)', targetKey: 'carbTarget' },
  { key: 'fat', label: 'Fat', unit: 'g', color: 'var(--fat)', targetKey: 'fatTarget' },
  { key: 'fiber', label: 'Fiber', unit: 'g', color: 'var(--fiber)', targetKey: 'fiberTarget' }
];

const state = {
  tab: 'today',
  day: todayISO(),
  settings: null,
  foodLogs: [],
  customFoods: [],
  factorOverrides: [],
  shots: [],
  weights: [],
  factorMeals: [],
  box: null,
  mealQuery: '',
  mealFilter: 'factor',
  sheet: null,
  toast: '',
  confirm: null,
  pendingImport: null
};

const app = document.querySelector('#app');

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function num(value) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function fmt(value, digits = 0) {
  if (value == null || Number.isNaN(value)) return '—';
  return Number(value).toFixed(digits);
}

function showToast(message) {
  state.toast = message;
  render();
  setTimeout(() => {
    if (state.toast === message) {
      state.toast = '';
      render();
    }
  }, 1800);
}

async function refresh() {
  const [settings, foodLogs, customFoods, factorOverrides, shots, weights, box] = await Promise.all([
    loadSettings(),
    getAll('foodLogs'),
    getAll('customFoods'),
    getAll('factorOverrides'),
    getAll('shots'),
    getAll('weights'),
    loadBox()
  ]);
  state.settings = settings;
  state.foodLogs = foodLogs;
  state.customFoods = customFoods;
  state.factorOverrides = factorOverrides;
  state.shots = shots.sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
  state.weights = weights.sort((a, b) => a.date.localeCompare(b.date) || String(a.loggedAt).localeCompare(String(b.loggedAt)));
  state.box = box;
}

function overrideMap() {
  return new Map(state.factorOverrides.map((row) => [row.id, row]));
}

function resolvedMeal(meal) {
  const over = overrideMap().get(meal.id);
  const merged = { ...meal, ...(over || {}) };
  const needsMacros = merged.unverified && [merged.calories, merged.protein, merged.carbs, merged.fat, merged.fiber].some((v) => v == null);
  return { ...merged, needsMacros, favorite: Boolean(over?.favorite) };
}

function dayLogs(date = state.day) {
  return state.foodLogs.filter((row) => row.date === date);
}

function totalsFor(date) {
  return dayLogs(date).reduce(
    (acc, row) => {
      for (const macro of MACROS) acc[macro.key] += Number(row[macro.key] || 0);
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );
}

function shotNumberForNew() {
  return state.shots.length + 1;
}

function nextSite() {
  if (!state.shots.length) return SITES[0].id;
  const last = state.shots[state.shots.length - 1].site;
  const index = SITES.findIndex((site) => site.id === last);
  return SITES[(index + 1) % SITES.length].id;
}

function nextDueInfo() {
  if (!state.shots.length) return null;
  const last = state.shots[state.shots.length - 1];
  let dueDate = addDays(last.date, 7);
  if (state.settings.shotWeekday != null && state.settings.shotWeekday !== weekdayIndex(last.date)) {
    dueDate = nextWeekdayOnOrAfter(addDays(last.date, 6), Number(state.settings.shotWeekday));
  }
  const due = combineDateTime(dueDate, last.time || '09:00');
  const now = new Date();
  const diffMs = due.getTime() - now.getTime();
  const overdue = diffMs < 0;
  const abs = Math.abs(diffMs);
  const days = Math.floor(abs / 86400000);
  const hours = Math.floor((abs % 86400000) / 3600000);
  return { dueDate, due, overdue, days, hours, last };
}

function upcomingShots(count = 4) {
  const startNumber = state.shots.length + 1;
  const due = nextDueInfo();
  return Array.from({ length: count }, (_, i) => {
    const shotNumber = startNumber + i;
    return {
      shotNumber,
      doseMg: doseForShot(state.settings.doseSchedule, shotNumber),
      date: due ? addDays(due.dueDate, i * 7) : null
    };
  });
}

function recentFoods() {
  const seen = new Set();
  const items = [];
  const favorites = [
    ...state.customFoods.filter((f) => f.favorite).map((f) => ({ kind: 'custom', ...f })),
    ...state.factorMeals.map(resolvedMeal).filter((m) => m.favorite).map((m) => ({ kind: 'factor', ...m }))
  ];
  for (const item of favorites) {
    const key = `${item.kind}:${item.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      items.push(item);
    }
  }
  const recent = [...state.foodLogs].sort((a, b) => String(b.loggedAt).localeCompare(String(a.loggedAt)));
  for (const log of recent) {
    const key = `${log.source}:${log.refId || log.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      kind: log.source,
      id: log.refId,
      name: log.name,
      calories: log.calories,
      protein: log.protein,
      carbs: log.carbs,
      fat: log.fat,
      fiber: log.fiber
    });
    if (items.length >= 8) break;
  }
  return items.slice(0, 8);
}

function catalogIds() {
  return new Set(state.factorMeals.map((meal) => meal.id));
}

function boxItemView(item) {
  if (item?.factorId && !catalogIds().has(item.factorId) && item.needsMacros) {
    return {
      ...item,
      calories: null,
      protein: null,
      carbs: null,
      fat: null,
      fiber: null,
      needsMacros: true
    };
  }
  return item;
}

function boxItems() {
  return (state.box?.items || []).map(boxItemView);
}

async function reconcileSavedBox() {
  if (!state.box?.items?.length) return;
  if (state.box.catalogKey === 'factor-canada') return;
  const ids = catalogIds();
  const items = state.box.items.map((item) => {
    if (!item.factorId || ids.has(item.factorId)) return item;
    return {
      ...item,
      calories: null,
      protein: null,
      carbs: null,
      fat: null,
      fiber: null,
      needsMacros: true
    };
  });
  state.box = { ...state.box, items, catalogKey: 'factor-canada' };
  await saveBox(state.box);
}

function boxLabel() {
  if (!state.box?.items?.length) return "This week's box";
  return boxIsLastWeek(state.box) ? "Last week's box" : "This week's box";
}

function remainingBoxItems() {
  return boxItems().filter((item) => Number(item.remaining) > 0);
}

function boxStripHtml() {
  const items = boxItems();
  if (!items.length) {
    return `
      <section class="card" data-testid="box-strip">
        <div class="spread">
          <h2>This week's box</h2>
          <button class="chip" data-action="open-box" data-testid="open-box-today">Pick meals</button>
        </div>
        <p class="muted small" style="margin:10px 0 0">Choose the Factor meals that arrived this week for 1-tap logging.</p>
      </section>
    `;
  }
  return `
    <section class="card" data-testid="box-strip">
      <div class="spread">
        <h2>${esc(boxLabel())}</h2>
        <button class="chip" data-action="open-box" data-testid="open-box-today">Edit</button>
      </div>
      ${boxIsLastWeek(state.box) ? '<p class="muted small" style="margin:8px 0 0">This box is from last week and still works. Start a new week when the next box arrives.</p>' : ''}
      <div class="box-strip" style="margin-top:10px">
        ${items.map((item) => `
          <button class="box-chip" data-action="log-box" data-key="${esc(item.key)}" data-testid="box-log-${esc(item.key)}" ${Number(item.remaining) > 0 ? '' : 'disabled'}>
            <strong>${esc(item.name)}</strong>
            <div class="meta">${item.needsMacros ? 'Needs macros' : `${fmt(item.calories)} cal · ${fmt(item.protein)}g protein`}</div>
            <div class="meta">${fmt(item.remaining)} left</div>
          </button>
        `).join('')}
      </div>
      <div class="row" style="margin-top:10px">
        <button class="btn secondary" data-action="new-week" data-testid="new-week">New week</button>
      </div>
    </section>
  `;
}

function ring(value, target, color) {
  const pct = target ? Math.min(1, value / target) : 0;
  const r = 18;
  const c = 2 * Math.PI * r;
  const dash = target ? c * pct : 0;
  return `
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="#2a3140" stroke-width="5"></circle>
      <circle cx="24" cy="24" r="${r}" fill="none" stroke="${color}" stroke-width="5"
        stroke-dasharray="${dash} ${c}" stroke-linecap="round" transform="rotate(-90 24 24)"></circle>
    </svg>
  `;
}

function macroSummary(date) {
  const totals = totalsFor(date);
  return `
    <div class="rings">
      ${MACROS.map((macro) => {
        const target = state.settings[macro.targetKey];
        return `
          <div class="ring">
            ${ring(totals[macro.key], target, macro.color)}
            <div class="val">${fmt(totals[macro.key])}${macro.unit}</div>
            <div class="lbl">${macro.label}${target ? ` / ${fmt(target)}` : ''}</div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function weeklyView() {
  const dates = lastNDates(7);
  const rows = dates.map((date) => ({ date, ...totalsFor(date) }));
  const avg = (key) => rows.reduce((sum, row) => sum + row[key], 0) / 7;
  const maxCal = Math.max(1, ...rows.map((row) => row.calories));
  const maxPro = Math.max(1, ...rows.map((row) => row.protein), state.settings.proteinTarget || 0);
  return `
    <section class="card">
      <div class="spread"><h2>Last 7 days</h2><span class="muted small">averages</span></div>
      <div class="statgrid" style="margin-top:12px">
        <div class="stat"><span class="muted small">Avg calories</span><b>${fmt(avg('calories'))}</b></div>
        <div class="stat"><span class="muted small">Avg protein</span><b>${fmt(avg('protein'))} g</b></div>
      </div>
      <div class="bars" style="margin-top:14px">
        ${rows.map((row) => `
          <div class="bar-row">
            <span>${formatShort(row.date)}</span>
            <div>
              <div class="track"><div class="fill" style="width:${(row.calories / maxCal) * 100}%;background:var(--cal)"></div></div>
              <div class="track" style="margin-top:4px"><div class="fill" style="width:${(row.protein / maxPro) * 100}%;background:var(--protein)"></div></div>
            </div>
            <span class="muted">${fmt(row.protein)}g</span>
          </div>
        `).join('')}
      </div>
      <p class="muted small" style="margin:10px 0 0">Gold bars are calories. Green bars are protein.</p>
    </section>
  `;
}

function renderToday() {
  const logs = dayLogs();
  const recents = recentFoods();
  return `
    <header class="topbar">
      <div>
        <p class="eyebrow">Ndawg Tracker</p>
        <h1>Today</h1>
        <p class="muted small">${formatLong(state.day)}</p>
      </div>
      <div class="row">
        <button class="icon-btn" data-action="day-prev" aria-label="Previous day">‹</button>
        <button class="icon-btn" data-action="day-next" aria-label="Next day">›</button>
      </div>
    </header>
    <section class="card">${macroSummary(state.day)}</section>
    <button class="btn" data-action="open-log-meal" data-testid="log-meal">Log a meal</button>
    ${boxStripHtml()}
    ${recents.length ? `
      <section class="card" style="margin-top:12px">
        <h2>Quick re-log</h2>
        <div class="scroll-x" style="margin-top:10px">
          ${recents.map((item, i) => `
            <button class="chip" data-action="relog" data-index="${i}" data-testid="relog-${i}">${esc(item.name)}</button>
          `).join('')}
        </div>
      </section>
    ` : ''}
    <section class="card">
      <div class="spread"><h2>Logged</h2><span class="muted small">${logs.length} items</span></div>
      <div class="list" style="margin-top:10px">
        ${logs.length ? logs.map((log) => `
          <div class="item">
            <div>
              <strong>${esc(log.name)}</strong>
              <div class="meta">${fmt(log.calories)} cal · ${fmt(log.protein)}g protein · ${fmt(log.carbs)}g carb · ${fmt(log.fat)}g fat · ${fmt(log.fiber)}g fiber</div>
            </div>
            <div class="row">
              <button class="icon-btn" data-action="edit-log" data-id="${esc(log.id)}" aria-label="Edit">Edit</button>
              <button class="icon-btn" data-action="delete-log" data-id="${esc(log.id)}" aria-label="Delete">Del</button>
            </div>
          </div>
        `).join('') : '<div class="empty muted">Nothing logged yet. A Factor meal is two taps away.</div>'}
      </div>
    </section>
    ${weeklyView()}
  `;
}

function mealMatches(meal, query) {
  const hay = `${meal.name} ${meal.subtitle || ''} ${meal.preference || ''}`.toLowerCase();
  return hay.includes(query);
}

function renderMeals() {
  const query = state.mealQuery.trim().toLowerCase();
  const factor = state.factorMeals.map(resolvedMeal).filter((meal) => !query || mealMatches(meal, query));
  const custom = state.customFoods.filter((food) => !query || food.name.toLowerCase().includes(query));
  return `
    <header class="topbar">
      <div>
        <p class="eyebrow">Library</p>
        <h1>Meals</h1>
      </div>
    </header>
    <div class="stack">
      <button class="btn" data-action="open-box" data-testid="open-box-meals">This week's box</button>
      <input data-field="mealQuery" data-testid="meal-search" placeholder="Search Factor meals or your foods" value="${esc(state.mealQuery)}" />
      <div class="row">
        <button class="chip ${state.mealFilter === 'factor' ? 'active' : ''}" data-action="filter-meals" data-filter="factor">Factor</button>
        <button class="chip ${state.mealFilter === 'custom' ? 'active' : ''}" data-action="filter-meals" data-filter="custom">My foods</button>
        <button class="chip" data-action="open-manual" data-testid="manual-food">Add food</button>
      </div>
    </div>
    ${boxItems().length ? `
      <section class="card" style="margin-top:12px">
        <div class="spread"><h2>${esc(boxLabel())}</h2><span class="muted small">${mealCount(boxItems())} meals</span></div>
        <div class="list" style="margin-top:10px">
          ${boxItems().map((item) => `
            <div class="item">
              <div>
                <strong>${esc(item.name)}</strong>
                <div class="meta">${item.needsMacros ? 'Needs macros' : `${fmt(item.calories)} cal · ${fmt(item.protein)}g protein`} · ${fmt(item.remaining)} left</div>
              </div>
              <button class="icon-btn" data-action="log-box" data-key="${esc(item.key)}">Log</button>
            </div>
          `).join('')}
        </div>
        <button class="btn secondary" style="margin-top:10px" data-action="new-week">New week</button>
      </section>
    ` : ''}
    <section class="card" style="margin-top:12px">
      <div class="list">
        ${state.mealFilter === 'factor' ? factor.map((meal) => `
          <div class="item">
            <button class="meal-main" data-action="log-factor" data-id="${esc(meal.id)}" data-testid="factor-${esc(meal.id)}">
              <strong>${esc(meal.name)}</strong>
              <div class="meta">${esc(meal.subtitle || '')}</div>
              <div class="meta">${meal.needsMacros ? 'Needs macros' : `${fmt(meal.calories)} cal · ${fmt(meal.protein)}g protein · ${fmt(meal.fiber)}g fiber`}</div>
            </button>
            <div class="row">
              ${meal.needsMacros ? '<span class="badge warn">needs macros</span>' : ''}
              <button class="icon-btn" data-action="fav-factor" data-id="${esc(meal.id)}" aria-label="Favorite">${meal.favorite ? '★' : '☆'}</button>
              <button class="icon-btn" data-action="edit-factor" data-id="${esc(meal.id)}" aria-label="Edit macros">Edit</button>
            </div>
          </div>
        `).join('') : custom.map((food) => `
          <div class="item">
            <button class="meal-main" data-action="log-custom" data-id="${esc(food.id)}" data-testid="custom-${esc(food.id)}">
              <strong>${esc(food.name)}</strong>
              <div class="meta">${fmt(food.calories)} cal · ${fmt(food.protein)}g protein</div>
            </button>
            <div class="row">
              <button class="icon-btn" data-action="fav-custom" data-id="${esc(food.id)}">${food.favorite ? '★' : '☆'}</button>
              <button class="icon-btn" data-action="edit-custom" data-id="${esc(food.id)}">Edit</button>
            </div>
          </div>
        `).join('')}
        ${state.mealFilter === 'factor' && !factor.length ? '<div class="empty muted">No Factor meals match that search.</div>' : ''}
        ${state.mealFilter === 'custom' && !custom.length ? '<div class="empty muted">No saved foods yet. Add one to reuse it later.</div>' : ''}
      </div>
    </section>
  `;
}

function vialCard() {
  const vial = state.settings.currentVial;
  const remaining = vialRemaining(vial, state.shots);
  if (!vial || remaining == null) return '';
  const nextDose = doseForShot(state.settings.doseSchedule, shotNumberForNew());
  const dosesLeft = nextDose ? Math.floor(remaining / nextDose) : 0;
  return `
    <section class="card" data-testid="vial-remaining">
      <h2>Current vial</h2>
      <p class="muted small">Started ${formatLong(vial.startedOn)} · ${fmt(vial.mg, 1)} mg</p>
      <div class="statgrid" style="margin-top:10px">
        <div class="stat"><span class="muted small">Left</span><b>${fmt(remaining, 1)} mg</b></div>
        <div class="stat"><span class="muted small">Doses left</span><b>${dosesLeft}</b></div>
      </div>
    </section>
  `;
}

function renderShot() {
  const due = nextDueInfo();
  const upcoming = upcomingShots(4);
  const nextDose = doseForShot(state.settings.doseSchedule, shotNumberForNew());
  const calcButton = `<button class="btn secondary" data-action="open-calc" data-testid="open-calc">Calculator</button>`;
  if (!state.shots.length) {
    return `
      <header class="topbar">
        <div>
          <p class="eyebrow">${esc(state.settings.medication)}</p>
          <h1>Shot</h1>
        </div>
      </header>
      <section class="card empty">
        <h2>Log your first shot</h2>
        <p class="muted">Nothing is logged yet. The first shot starts the weekly schedule.</p>
        <p class="small">Next expected dose: <strong data-testid="expected-dose">${fmt(nextDose, 1)} mg</strong></p>
        <button class="btn" data-action="open-shot" data-testid="log-first-shot">Log first shot</button>
        <div style="margin-top:10px">${calcButton}</div>
      </section>
      ${vialCard()}
      <section class="card">
        <h2>Upcoming</h2>
        <div class="list" style="margin-top:10px">
          ${upcoming.map((item) => `
            <div class="item">
              <div>
                <strong>Shot ${item.shotNumber}</strong>
                <div class="meta">Date starts after the first shot</div>
              </div>
              <span class="badge">${fmt(item.doseMg, 1)} mg</span>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  return `
    <header class="topbar">
      <div>
        <p class="eyebrow">${esc(state.settings.medication)}</p>
        <h1>Shot</h1>
      </div>
    </header>
    <section class="card">
      <p class="muted small">${due.overdue ? 'Overdue' : 'Next dose'}</p>
      <div class="countdown ${due.overdue ? 'overdue' : ''}" data-testid="next-due">
        ${due.overdue ? `${due.days}d ${due.hours}h overdue` : `${due.days}d ${due.hours}h`}
      </div>
      <p class="muted small">Due ${formatLong(due.dueDate)} · expected <strong data-testid="expected-dose">${fmt(nextDose, 1)} mg</strong></p>
      <button class="btn" style="margin-top:12px" data-action="open-shot" data-testid="log-shot">Log shot</button>
      <div style="margin-top:10px">${calcButton}</div>
    </section>
    ${vialCard()}
    <section class="card">
      <h2>Upcoming</h2>
      <div class="list" style="margin-top:10px" data-testid="upcoming-shots">
        ${upcoming.map((item) => `
          <div class="item">
            <div>
              <strong>Shot ${item.shotNumber}</strong>
              <div class="meta">${formatLong(item.date)}</div>
            </div>
            <span class="badge">${fmt(item.doseMg, 1)} mg</span>
          </div>
        `).join('')}
      </div>
    </section>
    <section class="card">
      <h2>History</h2>
      <div class="list" style="margin-top:10px">
        ${[...state.shots].reverse().map((shot, idx) => {
          const number = state.shots.length - idx;
          return `
            <div class="item">
              <div>
                <strong>Shot ${number} · ${fmt(shot.doseMg, 1)} mg</strong>
                <div class="meta">${formatLong(shot.date)} · ${esc(shot.time)} · ${esc(SITES.find((s) => s.id === shot.site)?.label || shot.site)}</div>
                ${shot.notes ? `<div class="meta">${esc(shot.notes)}</div>` : ''}
              </div>
              <div class="row">
                <button class="icon-btn" data-action="edit-shot" data-id="${esc(shot.id)}">Edit</button>
                <button class="icon-btn" data-action="delete-shot" data-id="${esc(shot.id)}">Del</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderWeight() {
  const latest = state.weights[state.weights.length - 1];
  const start = Number(state.settings.startWeightLb);
  const goal = Number(state.settings.goalWeightLb);
  const current = latest ? latest.lb : start;
  const lost = start - current;
  const remaining = current - goal;
  const span = start - goal;
  const pct = span === 0 ? 0 : Math.max(0, Math.min(100, (lost / span) * 100));
  const avg = sevenDayAverage(state.weights);
  return `
    <header class="topbar">
      <div>
        <p class="eyebrow">Trend</p>
        <h1>Weight</h1>
      </div>
    </header>
    <section class="card stack">
      <div class="grid-2">
        <label>Date<input type="date" data-field="weightDate" value="${todayISO()}" /></label>
        <label>Weight (lb)<input type="number" step="0.1" inputmode="decimal" data-field="weightLb" data-testid="weight-input" placeholder="lb" /></label>
      </div>
      <button class="btn" data-action="save-weight" data-testid="save-weight">Log weight</button>
    </section>
    <section class="card">
      <div class="statgrid">
        <div class="stat"><span class="muted small">Current</span><b>${latest ? fmt(latest.lb, 1) : '—'}</b></div>
        <div class="stat"><span class="muted small">7-day avg</span><b>${avg == null ? '—' : fmt(avg, 1)}</b></div>
        <div class="stat"><span class="muted small">Lost</span><b>${fmt(lost, 1)} lb</b></div>
        <div class="stat"><span class="muted small">Remaining</span><b>${fmt(remaining, 1)} lb</b></div>
      </div>
      <p class="muted small" style="margin:10px 0">${fmt(pct, 0)}% of the way from ${fmt(start, 0)} to ${fmt(goal, 0)} lb</p>
      <canvas class="chart" id="weight-chart" data-testid="weight-chart"></canvas>
      <p class="muted small">White: weight. Blue: 7-day average. Gold: goal. Green: shot dates.</p>
    </section>
    <section class="card">
      <h2>History</h2>
      <div class="list" style="margin-top:10px">
        ${state.weights.length ? [...state.weights].reverse().map((row) => `
          <div class="item">
            <div>
              <strong>${fmt(row.lb, 1)} lb</strong>
              <div class="meta">${formatLong(row.date)}</div>
            </div>
            <button class="icon-btn" data-action="delete-weight" data-id="${esc(row.id)}">Del</button>
          </div>
        `).join('') : '<div class="empty muted">No weigh-ins yet.</div>'}
      </div>
    </section>
  `;
}

function renderSettings() {
  const s = state.settings;
  return `
    <header class="topbar">
      <div>
        <p class="eyebrow">Private, on this device</p>
        <h1>Settings</h1>
      </div>
    </header>
    <section class="card stack">
      <h2>Daily targets</h2>
      <label>Protein (g)<input type="number" data-setting="proteinTarget" value="${s.proteinTarget ?? ''}" /></label>
      <label>Calories<input type="number" data-setting="calorieTarget" value="${s.calorieTarget ?? ''}" placeholder="Optional" /></label>
      <label>Carbs (g)<input type="number" data-setting="carbTarget" value="${s.carbTarget ?? ''}" placeholder="Optional" /></label>
      <label>Fat (g)<input type="number" data-setting="fatTarget" value="${s.fatTarget ?? ''}" placeholder="Optional" /></label>
      <label>Fiber (g)<input type="number" data-setting="fiberTarget" value="${s.fiberTarget ?? ''}" placeholder="Optional" /></label>
    </section>
    <section class="card stack">
      <h2>Weight goals</h2>
      <label>Starting weight (lb)<input type="number" step="0.1" data-setting="startWeightLb" value="${s.startWeightLb ?? ''}" /></label>
      <label>Goal weight (lb)<input type="number" step="0.1" data-setting="goalWeightLb" value="${s.goalWeightLb ?? ''}" /></label>
      <label class="row" style="grid-template-columns:auto 1fr;align-items:center">
        <input type="checkbox" data-setting-bool="showShotsOnChart" ${s.showShotsOnChart ? 'checked' : ''} style="width:22px;min-height:22px" />
        Mark shot dates on the weight chart
      </label>
    </section>
    <section class="card stack">
      <h2>Shot schedule</h2>
      <p class="muted small">Doses follow shot number. Each log can still be edited.</p>
      <div class="list" data-testid="dose-schedule">
        ${s.doseSchedule.map((step) => `
          <div class="item">
            <div>
              <strong>${esc(stepLabel(step))}: ${fmt(step.doseMg, 1)} mg</strong>
            </div>
            <div class="row">
              <button class="icon-btn" data-action="edit-step" data-id="${esc(step.id)}">Edit</button>
              <button class="icon-btn" data-action="remove-step" data-id="${esc(step.id)}">Del</button>
            </div>
          </div>
        `).join('')}
      </div>
      <button class="btn secondary" data-action="add-step" data-testid="add-dose-step">Add a later step-up</button>
      <label>Shot day
        <select data-setting="shotWeekday">
          <option value="">Set by first shot</option>
          ${WEEKDAYS.map((day, i) => `<option value="${i}" ${String(s.shotWeekday) === String(i) ? 'selected' : ''}>${day}</option>`).join('')}
        </select>
      </label>
    </section>
    <section class="card stack">
      <h2>Backup</h2>
      <button class="btn secondary" data-action="export" data-testid="export-data">Export JSON backup</button>
      <label>Import JSON backup
        <input type="file" accept="application/json,.json" data-action="import-file" data-testid="import-file" />
      </label>
      <button class="btn danger" data-action="clear" data-testid="clear-data">Clear all data</button>
    </section>
    <p class="note">Targets and dosing are set by you and your prescriber. This app only records what you log.</p>
  `;
}

function calcResultHtml(result) {
  if (!result) return '';
  return `
    <div class="stack" data-testid="calc-result">
      ${result.flags.map((flag) => `<div class="flag">${esc(flag)}</div>`).join('')}
      ${result.ok ? `
        <div class="statgrid">
          <div class="stat"><span class="muted small">Concentration</span><b data-testid="calc-conc">${formatCalc(result.concentration)} mg/mL</b></div>
          <div class="stat"><span class="muted small">Draw</span><b data-testid="calc-volume">${formatCalc(result.volumeMl, 3)} mL</b></div>
          <div class="stat"><span class="muted small">U-100 units</span><b data-testid="calc-units">${formatCalc(result.units, 1)}</b></div>
          <div class="stat"><span class="muted small">Doses left</span><b data-testid="calc-doses">${result.dosesPerVial}</b></div>
        </div>
        <p class="small">About <strong data-testid="calc-weeks">${result.weeks}</strong> weeks on the current schedule.</p>
        <ol class="steps">${result.steps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>
      ` : ''}
    </div>
  `;
}

function sheetHtml() {
  const sheet = state.sheet;
  if (!sheet) return '';
  if (sheet.type === 'log-meal') {
    const query = (sheet.query || '').toLowerCase();
    const meals = state.factorMeals.map(resolvedMeal).filter((meal) => !query || mealMatches(meal, query)).slice(0, 12);
    const recents = recentFoods();
    const box = remainingBoxItems().filter((item) => !query || item.name.toLowerCase().includes(query));
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop>
          <div class="spread"><h2>Log a meal</h2><button class="icon-btn" data-action="close-sheet">✕</button></div>
          <input data-field="sheetQuery" data-testid="sheet-search" placeholder="Search meals" value="${esc(sheet.query || '')}" />
          ${box.length ? `
            <p class="muted small" style="margin:10px 0 6px">${esc(boxLabel())}</p>
            <div class="list" data-testid="log-box-top">
              ${box.map((item) => `
                <button class="item" data-action="log-box" data-key="${esc(item.key)}" data-testid="sheet-box-${esc(item.key)}">
                  <div>
                    <strong>${esc(item.name)}</strong>
                    <div class="meta">${item.needsMacros ? 'Needs macros' : `${fmt(item.calories)} cal · ${fmt(item.protein)}g protein`} · ${fmt(item.remaining)} left</div>
                  </div>
                </button>
              `).join('')}
            </div>
          ` : ''}
          ${recents.length ? `<div class="scroll-x" style="margin:10px 0">${recents.map((item, i) => `<button class="chip" data-action="relog" data-index="${i}">${esc(item.name)}</button>`).join('')}</div>` : ''}
          <div class="list">
            ${meals.map((meal) => `
              <button class="item" data-action="log-factor" data-id="${esc(meal.id)}" data-testid="sheet-factor-${esc(meal.id)}">
                <div>
                  <strong>${esc(meal.name)}</strong>
                  <div class="meta">${meal.needsMacros ? 'Needs macros' : `${fmt(meal.calories)} cal · ${fmt(meal.protein)}g protein`}</div>
                </div>
              </button>
            `).join('')}
          </div>
          <button class="btn secondary" style="margin-top:10px" data-action="open-manual">Manual entry</button>
        </div>
      </div>
    `;
  }
  if (sheet.type === 'box-picker') {
    const query = (sheet.query || '').toLowerCase();
    const meals = state.factorMeals.map(resolvedMeal).filter((meal) => !query || mealMatches(meal, query));
    const selected = sheet.qty || {};
    const selectedCount = Object.values(selected).reduce((sum, qty) => sum + qty, 0);
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop data-testid="box-picker">
          <div class="spread"><h2>This week's box</h2><button class="icon-btn" data-action="close-sheet">✕</button></div>
          <p class="muted small">Tap a meal, then set how many arrived.</p>
          <input data-field="boxQuery" data-testid="box-search" placeholder="Search Factor meals" value="${esc(sheet.query || '')}" />
          <p class="muted small" style="margin:8px 0">${selectedCount} selected</p>
          <button class="btn" data-action="save-box" data-testid="save-box">Save this week's box</button>
          ${boxItems().length ? '<button class="btn secondary" style="margin:8px 0" data-action="new-week">New week</button>' : ''}
          <div class="list" style="margin-top:10px">
            ${meals.map((meal) => {
              const qty = selected[meal.id] || 0;
              return `
                <div class="item pick">
                  <button class="icon-btn" data-action="toggle-box-meal" data-id="${esc(meal.id)}" data-testid="pick-${esc(meal.id)}">${qty ? '✓' : '+'}</button>
                  <div>
                    <strong>${esc(meal.name)}</strong>
                    <div class="meta">${esc(meal.subtitle || '')}</div>
                  </div>
                  ${qty ? `
                    <div class="qty">
                      <button class="icon-btn" data-action="box-qty" data-id="${esc(meal.id)}" data-delta="-1">−</button>
                      <span data-testid="qty-${esc(meal.id)}">${qty}x</span>
                      <button class="icon-btn" data-action="box-qty" data-id="${esc(meal.id)}" data-delta="1">+</button>
                    </div>
                  ` : '<span></span>'}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }
  if (sheet.type === 'macros') {
    const m = sheet.meal;
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop>
          <h2>${esc(m.name)}</h2>
          <p class="muted small">${sheet.reason || 'Edit macros for one serving.'}</p>
          <div class="stack" style="margin-top:10px">
            ${MACROS.map((macro) => `<label>${macro.label}<input type="number" step="0.1" data-macro="${macro.key}" value="${m[macro.key] ?? ''}" /></label>`).join('')}
            <button class="btn" data-action="save-macros" data-testid="save-macros">Save macros</button>
          </div>
        </div>
      </div>
    `;
  }
  if (sheet.type === 'manual') {
    const food = sheet.food || {};
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop>
          <h2>${food.id ? 'Edit food' : 'Manual food'}</h2>
          <div class="stack">
            <label>Name<input data-manual="name" data-testid="manual-name" value="${esc(food.name || '')}" /></label>
            ${MACROS.map((macro) => `<label>${macro.label}<input type="number" step="0.1" data-manual="${macro.key}" data-testid="manual-${macro.key}" value="${food[macro.key] ?? ''}" /></label>`).join('')}
            <button class="btn" data-action="save-manual" data-testid="save-manual">Save and log</button>
          </div>
        </div>
      </div>
    `;
  }
  if (sheet.type === 'edit-log') {
    const log = sheet.log;
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop>
          <h2>Edit entry</h2>
          <div class="stack">
            <label>Name<input data-log="name" value="${esc(log.name)}" /></label>
            ${MACROS.map((macro) => `<label>${macro.label}<input type="number" step="0.1" data-log="${macro.key}" value="${log[macro.key] ?? ''}" /></label>`).join('')}
            <button class="btn" data-action="save-log">Save</button>
          </div>
        </div>
      </div>
    `;
  }
  if (sheet.type === 'shot') {
    const shot = sheet.shot;
    const suggested = sheet.suggested;
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop>
          <h2>${shot.id ? 'Edit shot' : 'Log shot'}</h2>
          <p class="muted small">Shot ${sheet.shotNumber} · schedule suggests ${fmt(sheet.suggestedDose, 1)} mg</p>
          <div class="stack">
            <div class="grid-2">
              <label>Date<input type="date" data-shot="date" data-testid="shot-date" value="${esc(shot.date)}" /></label>
              <label>Time<input type="time" data-shot="time" data-testid="shot-time" value="${esc(shot.time)}" /></label>
            </div>
            <label>Dose (mg)<input type="number" step="0.1" data-shot="doseMg" data-testid="shot-dose" value="${esc(shot.doseMg)}" /></label>
            <div>
              <p class="muted small">Injection site · suggested ${esc(SITES.find((s) => s.id === suggested)?.label || '')}</p>
              <div class="site-grid">
                ${SITES.map((site) => `
                  <button class="site ${shot.site === site.id ? 'active' : ''} ${site.id === suggested ? 'suggested' : ''}" data-action="pick-site" data-site="${site.id}">${site.label}</button>
                `).join('')}
              </div>
            </div>
            <label>Notes / side effects<textarea data-shot="notes">${esc(shot.notes || '')}</textarea></label>
            <button class="btn" data-action="save-shot" data-testid="save-shot">Save shot</button>
          </div>
        </div>
      </div>
    `;
  }
  if (sheet.type === 'step') {
    const step = sheet.step || {};
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop>
          <h2>${sheet.mode === 'add' ? 'Add step-up' : 'Edit step'}</h2>
          <div class="stack">
            ${sheet.mode === 'add' ? `<label>Starts at shot<input type="number" data-step="fromShot" data-testid="step-from" value="${step.fromShot || ''}" /></label>` : ''}
            <label>Dose (mg)<input type="number" step="0.1" data-step="doseMg" data-testid="step-dose" value="${step.doseMg ?? ''}" /></label>
            <button class="btn" data-action="save-step" data-testid="save-step">Save step</button>
          </div>
        </div>
      </div>
    `;
  }
  if (sheet.type === 'calc') {
    const draft = sheet.draft;
    return `
      <div class="sheet-backdrop" data-action="close-sheet">
        <div class="sheet" data-stop data-testid="calc-sheet">
          <div class="spread"><h2>Dose calculator</h2><button class="icon-btn" data-action="close-sheet">✕</button></div>
          <div class="stack" style="margin-top:10px">
            <label>Vial (mg)<input type="number" step="0.1" inputmode="decimal" data-calc="vialMg" data-testid="calc-vial" value="${esc(draft.vialMg ?? '')}" /></label>
            <label>Bacteriostatic water (mL)<input type="number" step="0.1" inputmode="decimal" data-calc="waterMl" data-testid="calc-water" value="${esc(draft.waterMl ?? '')}" /></label>
            <label>Desired dose (mg)<input type="number" step="0.1" inputmode="decimal" data-calc="doseMg" data-testid="calc-dose" value="${esc(draft.doseMg ?? '')}" /></label>
            <label>Syringe
              <select data-calc="syringeMl" data-testid="calc-syringe">
                ${SYRINGES.map((item) => `<option value="${item.ml}" ${String(draft.syringeMl) === String(item.ml) ? 'selected' : ''}>${item.label}</option>`).join('')}
              </select>
            </label>
            <button class="btn" data-action="run-calc" data-testid="run-calc">Calculate</button>
            ${calcResultHtml(sheet.result)}
            <label>New vial date<input type="date" data-calc="vialDate" data-testid="vial-date" value="${esc(draft.vialDate || todayISO())}" /></label>
            <button class="btn secondary" data-action="start-vial" data-testid="start-vial">Start new vial</button>
            <p class="note">Double-check your mixing and dose with your pharmacist or prescriber. This calculator only does the math.</p>
          </div>
        </div>
      </div>
    `;
  }
  return '';
}

function confirmHtml() {
  if (!state.confirm) return '';
  return `
    <div class="sheet-backdrop">
      <div class="sheet" data-stop>
        <h2>${esc(state.confirm.title)}</h2>
        <p class="muted">${esc(state.confirm.body)}</p>
        <div class="stack" style="margin-top:12px">
          <button class="btn ${state.confirm.danger ? 'danger' : ''}" data-action="confirm-yes" data-testid="confirm-yes">${esc(state.confirm.yes || 'Confirm')}</button>
          <button class="btn secondary" data-action="confirm-no">Cancel</button>
        </div>
      </div>
    </div>
  `;
}

function onboardingHtml() {
  if (state.settings.onboardingComplete) return '';
  return `
    <div class="sheet-backdrop">
      <div class="sheet" data-stop>
        <p class="eyebrow">Ndawg Tracker</p>
        <h2>Confirm your starting numbers</h2>
        <p class="muted small">These are defaults. Change them if you want, then continue.</p>
        <div class="stack" style="margin-top:12px">
          <label>Starting weight (lb)<input type="number" step="0.1" data-onboard="startWeightLb" value="${state.settings.startWeightLb}" /></label>
          <label>Goal weight (lb)<input type="number" step="0.1" data-onboard="goalWeightLb" value="${state.settings.goalWeightLb}" /></label>
          <label>Protein target (g)<input type="number" data-onboard="proteinTarget" value="${state.settings.proteinTarget}" /></label>
          <button class="btn" data-action="finish-onboarding" data-testid="onboarding-start">Start tracking</button>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const views = {
    today: renderToday,
    meals: renderMeals,
    shot: renderShot,
    weight: renderWeight,
    settings: renderSettings
  };
  app.innerHTML = `
    <div class="shell">${views[state.tab]()}</div>
    <nav class="nav">
      ${[
        ['today', 'Today', '◉'],
        ['meals', 'Meals', '▣'],
        ['shot', 'Shot', '✚'],
        ['weight', 'Weight', '↕'],
        ['settings', 'Settings', '⚙']
      ].map(([id, label, glyph]) => `
        <button class="tab ${state.tab === id ? 'active' : ''}" data-action="tab" data-tab="${id}" data-testid="tab-${id}">
          <span class="glyph">${glyph}</span>${label}
        </button>
      `).join('')}
    </nav>
    ${sheetHtml()}
    ${confirmHtml()}
    ${onboardingHtml()}
    ${state.toast ? `<div class="toast">${esc(state.toast)}</div>` : ''}
  `;

  if (state.tab === 'weight') {
    const canvas = document.querySelector('#weight-chart');
    if (canvas) {
      drawWeightChart(canvas, {
        weights: state.weights,
        goal: state.settings.goalWeightLb,
        shots: state.shots,
        showShots: state.settings.showShotsOnChart
      });
    }
  }
}

function ask(confirm) {
  state.confirm = confirm;
  render();
}

function stripBoxFragment() {
  if (!location.hash.startsWith('#box=')) return;
  history.replaceState(null, '', `${location.pathname}${location.search}`);
}

function queueBoxImport() {
  if (!location.hash.startsWith('#box=')) return;
  try {
    const payload = decodeBoxFragment(location.hash);
    const items = normalizeImportedMeals(payload, state.factorMeals);
    const count = mealCount(items);
    const unknown = items.filter((item) => item.needsMacros).length;
    state.pendingImport = { payload, items };
    const title = count === 1
      ? "Add 1 meal to this week's box?"
      : `Add ${count} meals to this week's box?`;
    ask({
      title,
      body: unknown
        ? `${unknown} meal${unknown === 1 ? ' needs' : 's need'} macros and will not be guessed.`
        : 'This stays on this device. The link is not sent to a server.',
      yes: 'Add to box',
      onYes: async () => {
        const week = /^\d{4}-\d{2}-\d{2}$/.test(payload.week || '') ? payload.week : todayISO();
        await saveBox({ id: 'current', week, savedAt: new Date().toISOString(), catalogKey: 'factor-canada', items });
        state.pendingImport = null;
        stripBoxFragment();
        await refresh();
        state.tab = 'today';
        showToast("This week's box saved");
      },
      onNo: () => {
        state.pendingImport = null;
        stripBoxFragment();
      }
    });
  } catch (error) {
    stripBoxFragment();
    showToast(error.message || 'Could not read that box link');
  }
}

async function decrementBox(entry) {
  if (!state.box?.items?.length) return;
  const item = state.box.items.find((row) => {
    if (Number(row.remaining) <= 0) return false;
    if (entry.boxKey && row.key === entry.boxKey) return true;
    if (entry.refId && row.factorId === entry.refId) return true;
    return row.name === entry.name;
  });
  if (!item) return;
  item.remaining = Math.max(0, Number(item.remaining) - 1);
  await saveBox(state.box);
}

async function logFood(entry) {
  const { boxKey, ...food } = entry;
  await put('foodLogs', {
    id: uid('food'),
    date: state.day,
    loggedAt: new Date().toISOString(),
    servings: 1,
    ...food
  });
  await decrementBox({ ...food, boxKey });
  state.sheet = null;
  await refresh();
  state.tab = 'today';
  showToast('Logged');
}

async function logFactor(id) {
  const meal = resolvedMeal(state.factorMeals.find((item) => item.id === id));
  if (!meal) return;
  if (meal.needsMacros) {
    state.sheet = { type: 'macros', meal, reason: 'This meal needs macros before it can be logged. They will be remembered.', thenLog: true };
    render();
    return;
  }
  await logFood({
    name: meal.subtitle ? `${meal.name} (${meal.subtitle})` : meal.name,
    source: 'factor',
    refId: meal.id,
    calories: meal.calories,
    protein: meal.protein,
    carbs: meal.carbs,
    fat: meal.fat,
    fiber: meal.fiber
  });
}

async function logBoxItem(key) {
  const item = boxItems().find((row) => row.key === key);
  if (!item || Number(item.remaining) <= 0) return;
  if (item.needsMacros) {
    state.sheet = {
      type: 'macros',
      meal: { id: item.factorId || item.key, name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat, fiber: item.fiber },
      reason: 'This meal needs macros before it can be logged.',
      thenLogBox: item.key
    };
    render();
    return;
  }
  if (item.factorId && state.factorMeals.some((meal) => meal.id === item.factorId)) {
    await logFactor(item.factorId);
    return;
  }
  await logFood({
    name: item.name,
    source: 'box',
    refId: item.key,
    boxKey: item.key,
    calories: item.calories,
    protein: item.protein,
    carbs: item.carbs,
    fat: item.fat,
    fiber: item.fiber
  });
}

function readCalcDraft() {
  const draft = { ...(state.sheet?.draft || {}) };
  for (const key of ['vialMg', 'waterMl', 'doseMg', 'syringeMl', 'vialDate']) {
    const el = document.querySelector(`[data-calc="${key}"]`);
    if (el) draft[key] = el.value;
  }
  return draft;
}

async function persistCalcSettings(draft) {
  state.settings.vialMg = num(draft.vialMg);
  state.settings.waterMl = num(draft.waterMl);
  state.settings.syringeMl = num(draft.syringeMl) || 1;
  await saveSettings(state.settings);
}

function currentCalcResult(draft) {
  const remaining = vialRemaining(state.settings.currentVial, state.shots);
  return calculateDraw({
    vialMg: draft.vialMg,
    waterMl: draft.waterMl,
    doseMg: draft.doseMg,
    syringeMl: draft.syringeMl,
    remainingMg: remaining,
    nextShotNumber: shotNumberForNew(),
    schedule: state.settings.doseSchedule
  });
}

async function onClick(event) {
  const stop = event.target.closest('[data-stop]');
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  if (actionEl.classList.contains('sheet-backdrop') && stop && event.target.closest('[data-stop]') === stop && actionEl !== event.target) {
    return;
  }
  const action = actionEl.dataset.action;
  if (action === 'close-sheet' && event.target.closest('[data-stop]') && !event.target.closest('[data-action="close-sheet"]')) return;

  if (action === 'tab') {
    state.tab = actionEl.dataset.tab;
    render();
    return;
  }
  if (action === 'day-prev') { state.day = addDays(state.day, -1); render(); return; }
  if (action === 'day-next') { state.day = addDays(state.day, 1); render(); return; }
  if (action === 'open-log-meal') { state.sheet = { type: 'log-meal', query: '' }; render(); return; }
  if (action === 'close-sheet') { state.sheet = null; render(); return; }
  if (action === 'filter-meals') { state.mealFilter = actionEl.dataset.filter; render(); return; }
  if (action === 'log-factor') { await logFactor(actionEl.dataset.id); return; }
  if (action === 'log-box') { await logBoxItem(actionEl.dataset.key); return; }
  if (action === 'open-box') {
    const qty = {};
    for (const item of boxItems()) {
      if (item.factorId) qty[item.factorId] = item.qty || item.remaining || 1;
    }
    state.sheet = { type: 'box-picker', query: '', qty };
    render();
    return;
  }
  if (action === 'toggle-box-meal') {
    const id = actionEl.dataset.id;
    const qty = { ...(state.sheet.qty || {}) };
    if (qty[id]) delete qty[id];
    else qty[id] = 1;
    state.sheet.qty = qty;
    render();
    return;
  }
  if (action === 'box-qty') {
    const id = actionEl.dataset.id;
    const qty = { ...(state.sheet.qty || {}) };
    const next = (qty[id] || 1) + Number(actionEl.dataset.delta);
    if (next <= 0) delete qty[id];
    else qty[id] = next;
    state.sheet.qty = qty;
    render();
    return;
  }
  if (action === 'save-box') {
    const qty = state.sheet.qty || {};
    const items = Object.entries(qty).map(([id, count]) => {
      const meal = resolvedMeal(state.factorMeals.find((row) => row.id === id));
      const previous = boxItems().find((row) => row.factorId === id);
      const logged = previous ? Math.max(0, (previous.qty || 0) - (previous.remaining || 0)) : 0;
      const remaining = Math.max(0, count - logged);
      return {
        key: id,
        factorId: id,
        name: meal.subtitle ? `${meal.name} (${meal.subtitle})` : meal.name,
        qty: count,
        remaining,
        calories: meal.calories ?? null,
        protein: meal.protein ?? null,
        carbs: meal.carbs ?? null,
        fat: meal.fat ?? null,
        fiber: meal.fiber ?? null,
        needsMacros: Boolean(meal.needsMacros)
      };
    });
    const customItems = (state.box?.items || []).filter((item) => !item.factorId);
    const unknownItems = (state.box?.items || []).filter((item) => item.factorId && !state.factorMeals.some((meal) => meal.id === item.factorId));
    await saveBox({
      id: 'current',
      week: state.box?.week || todayISO(),
      savedAt: new Date().toISOString(),
      catalogKey: 'factor-canada',
      items: [...items, ...customItems, ...unknownItems]
    });
    state.sheet = null;
    await refresh();
    state.tab = 'today';
    showToast("This week's box saved");
    return;
  }
  if (action === 'new-week') {
    ask({
      title: 'Start a new week?',
      body: 'This clears the current box. Logged meals stay in your history.',
      yes: 'Clear box',
      onYes: async () => {
        await saveBox(null);
        state.sheet = null;
        await refresh();
        showToast('Box cleared');
      }
    });
    return;
  }
  if (action === 'log-custom') {
    const food = state.customFoods.find((item) => item.id === actionEl.dataset.id);
    if (!food) return;
    await logFood({ name: food.name, source: 'custom', refId: food.id, calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat, fiber: food.fiber });
    return;
  }
  if (action === 'relog') {
    const item = recentFoods()[Number(actionEl.dataset.index)];
    if (!item) return;
    if (item.kind === 'factor' && item.id) { await logFactor(item.id); return; }
    await logFood({
      name: item.name,
      source: item.kind || 'manual',
      refId: item.id || null,
      calories: item.calories,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      fiber: item.fiber
    });
    return;
  }
  if (action === 'open-manual') { state.sheet = { type: 'manual', food: {} }; render(); return; }
  if (action === 'edit-factor') {
    const meal = resolvedMeal(state.factorMeals.find((item) => item.id === actionEl.dataset.id));
    state.sheet = { type: 'macros', meal, thenLog: false };
    render();
    return;
  }
  if (action === 'save-macros') {
    const meal = state.sheet.meal;
    const next = { id: meal.id, favorite: meal.favorite };
    for (const macro of MACROS) next[macro.key] = num(document.querySelector(`[data-macro="${macro.key}"]`).value);
    next.unverified = false;
    if (state.sheet.thenLogBox) {
      const item = (state.box?.items || []).find((row) => row.key === state.sheet.thenLogBox);
      if (item) {
        for (const macro of MACROS) item[macro.key] = next[macro.key];
        item.needsMacros = MACROS.some((macro) => item[macro.key] == null);
        await saveBox(state.box);
      }
      if (item?.factorId && state.factorMeals.some((row) => row.id === item.factorId)) {
        await put('factorOverrides', next);
      }
      const key = state.sheet.thenLogBox;
      state.sheet = null;
      await refresh();
      await logBoxItem(key);
      return;
    }
    await put('factorOverrides', next);
    const thenLog = state.sheet.thenLog;
    state.sheet = null;
    await refresh();
    if (thenLog) await logFactor(meal.id);
    else { render(); showToast('Meal updated'); }
    return;
  }
  if (action === 'fav-factor') {
    const meal = resolvedMeal(state.factorMeals.find((item) => item.id === actionEl.dataset.id));
    await put('factorOverrides', { ...(overrideMap().get(meal.id) || { id: meal.id }), id: meal.id, favorite: !meal.favorite });
    await refresh();
    render();
    return;
  }
  if (action === 'fav-custom') {
    const food = state.customFoods.find((item) => item.id === actionEl.dataset.id);
    await put('customFoods', { ...food, favorite: !food.favorite });
    await refresh();
    render();
    return;
  }
  if (action === 'edit-custom') {
    const food = state.customFoods.find((item) => item.id === actionEl.dataset.id);
    state.sheet = { type: 'manual', food };
    render();
    return;
  }
  if (action === 'save-manual') {
    const food = {
      id: state.sheet.food?.id || uid('custom'),
      name: document.querySelector('[data-manual="name"]').value.trim(),
      favorite: Boolean(state.sheet.food?.favorite)
    };
    for (const macro of MACROS) food[macro.key] = num(document.querySelector(`[data-manual="${macro.key}"]`).value) || 0;
    if (!food.name) { showToast('Name required'); return; }
    await put('customFoods', food);
    if (state.sheet.food?.id) {
      state.sheet = null;
      await refresh();
      render();
      showToast('Food saved');
    } else {
      await logFood({ name: food.name, source: 'custom', refId: food.id, calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat, fiber: food.fiber });
    }
    return;
  }
  if (action === 'edit-log') {
    state.sheet = { type: 'edit-log', log: state.foodLogs.find((row) => row.id === actionEl.dataset.id) };
    render();
    return;
  }
  if (action === 'save-log') {
    const log = { ...state.sheet.log };
    log.name = document.querySelector('[data-log="name"]').value.trim();
    for (const macro of MACROS) log[macro.key] = num(document.querySelector(`[data-log="${macro.key}"]`).value) || 0;
    await put('foodLogs', log);
    state.sheet = null;
    await refresh();
    render();
    return;
  }
  if (action === 'delete-log') {
    await remove('foodLogs', actionEl.dataset.id);
    await refresh();
    render();
    return;
  }
  if (action === 'open-shot') {
    const shotNumber = shotNumberForNew();
    const suggestedDose = doseForShot(state.settings.doseSchedule, shotNumber);
    const suggested = nextSite();
    state.sheet = {
      type: 'shot',
      shotNumber,
      suggestedDose,
      suggested,
      shot: { date: todayISO(), time: nowTime(), doseMg: suggestedDose, site: suggested, notes: '' }
    };
    render();
    return;
  }
  if (action === 'edit-shot') {
    const shot = state.shots.find((row) => row.id === actionEl.dataset.id);
    const shotNumber = state.shots.findIndex((row) => row.id === shot.id) + 1;
    state.sheet = {
      type: 'shot',
      shotNumber,
      suggestedDose: doseForShot(state.settings.doseSchedule, shotNumber),
      suggested: shot.site,
      shot: { ...shot }
    };
    render();
    return;
  }
  if (action === 'pick-site') {
    state.sheet.shot.site = actionEl.dataset.site;
    state.sheet.shot.date = document.querySelector('[data-shot="date"]').value;
    state.sheet.shot.time = document.querySelector('[data-shot="time"]').value;
    state.sheet.shot.doseMg = document.querySelector('[data-shot="doseMg"]').value;
    state.sheet.shot.notes = document.querySelector('[data-shot="notes"]').value;
    render();
    return;
  }
  if (action === 'save-shot') {
    const shot = {
      id: state.sheet.shot.id || uid('shot'),
      date: document.querySelector('[data-shot="date"]').value,
      time: document.querySelector('[data-shot="time"]').value,
      doseMg: num(document.querySelector('[data-shot="doseMg"]').value),
      site: state.sheet.shot.site,
      notes: document.querySelector('[data-shot="notes"]').value.trim()
    };
    if (!shot.date || shot.doseMg == null) { showToast('Date and dose required'); return; }
    await put('shots', shot);
    if (state.settings.shotWeekday == null) {
      state.settings.shotWeekday = weekdayIndex(shot.date);
      await saveSettings(state.settings);
    }
    state.sheet = null;
    await refresh();
    showToast('Shot saved');
    return;
  }
  if (action === 'delete-shot') {
    await remove('shots', actionEl.dataset.id);
    await refresh();
    render();
    return;
  }
  if (action === 'open-calc') {
    const nextDose = doseForShot(state.settings.doseSchedule, shotNumberForNew());
    state.sheet = {
      type: 'calc',
      draft: {
        vialMg: state.settings.vialMg ?? '',
        waterMl: state.settings.waterMl ?? '',
        doseMg: nextDose ?? '',
        syringeMl: state.settings.syringeMl || 1,
        vialDate: todayISO()
      },
      result: null
    };
    render();
    return;
  }
  if (action === 'run-calc') {
    const draft = readCalcDraft();
    await persistCalcSettings(draft);
    state.sheet.draft = draft;
    state.sheet.result = currentCalcResult(draft);
    render();
    return;
  }
  if (action === 'start-vial') {
    const draft = readCalcDraft();
    const mg = num(draft.vialMg);
    if (mg == null || mg <= 0) { showToast('Enter the vial mg first'); return; }
    await persistCalcSettings(draft);
    state.settings.currentVial = {
      startedOn: draft.vialDate || todayISO(),
      startedAt: `${draft.vialDate || todayISO()}T${nowTime()}`,
      mg
    };
    await saveSettings(state.settings);
    state.sheet.draft = draft;
    state.sheet.result = currentCalcResult(draft);
    await refresh();
    state.sheet = {
      type: 'calc',
      draft,
      result: currentCalcResult(draft)
    };
    showToast('Vial started');
    return;
  }
  if (action === 'save-weight') {
    const date = document.querySelector('[data-field="weightDate"]').value;
    const lb = num(document.querySelector('[data-field="weightLb"]').value);
    if (!date || lb == null) { showToast('Enter a weight'); return; }
    await put('weights', { id: uid('wt'), date, lb, loggedAt: new Date().toISOString() });
    await refresh();
    showToast('Weight saved');
    return;
  }
  if (action === 'delete-weight') {
    await remove('weights', actionEl.dataset.id);
    await refresh();
    render();
    return;
  }
  if (action === 'add-step') {
    const last = state.settings.doseSchedule[state.settings.doseSchedule.length - 1];
    state.sheet = { type: 'step', mode: 'add', step: { fromShot: (last?.fromShot || 3) + 4, doseMg: '' } };
    render();
    return;
  }
  if (action === 'edit-step') {
    const step = state.settings.doseSchedule.find((item) => item.id === actionEl.dataset.id);
    state.sheet = { type: 'step', mode: 'edit', step };
    render();
    return;
  }
  if (action === 'save-step') {
    try {
      const doseMg = num(document.querySelector('[data-step="doseMg"]').value);
      if (state.sheet.mode === 'add') {
        const fromShot = num(document.querySelector('[data-step="fromShot"]').value);
        state.settings.doseSchedule = addStepUp(state.settings.doseSchedule, fromShot, doseMg);
      } else {
        state.settings.doseSchedule = updateStep(state.settings.doseSchedule, state.sheet.step.id, { doseMg });
      }
      await saveSettings(state.settings);
      state.sheet = null;
      await refresh();
      showToast('Schedule saved');
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (action === 'remove-step') {
    try {
      state.settings.doseSchedule = removeStep(state.settings.doseSchedule, actionEl.dataset.id);
      await saveSettings(state.settings);
      await refresh();
      render();
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (action === 'export') {
    const backup = await exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ndawg-tracker-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup downloaded');
    return;
  }
  if (action === 'clear') {
    ask({
      title: 'Clear all data?',
      body: 'This removes meals, shots, weights, and settings from this device.',
      yes: 'Continue',
      danger: true,
      onYes: () => ask({
        title: 'Delete everything?',
        body: 'This cannot be undone. Export a backup first if you want to keep it.',
        yes: 'Yes, delete everything',
        danger: true,
        onYes: async () => {
          await clearAllData();
          state.settings = await loadSettings();
          await refresh();
          state.confirm = null;
          state.tab = 'today';
          render();
        }
      })
    });
    return;
  }
  if (action === 'confirm-yes') {
    const fn = state.confirm?.onYes;
    state.confirm = null;
    if (fn) await fn();
    else render();
    return;
  }
  if (action === 'confirm-no') {
    const fn = state.confirm?.onNo;
    state.confirm = null;
    if (fn) fn();
    render();
    return;
  }
  if (action === 'finish-onboarding') {
    state.settings.startWeightLb = num(document.querySelector('[data-onboard="startWeightLb"]').value) ?? 385;
    state.settings.goalWeightLb = num(document.querySelector('[data-onboard="goalWeightLb"]').value) ?? 305;
    state.settings.proteinTarget = num(document.querySelector('[data-onboard="proteinTarget"]').value) ?? 130;
    state.settings.onboardingComplete = true;
    await saveSettings(state.settings);
    await refresh();
    render();
    if (location.hash.startsWith('#box=')) queueBoxImport();
  }
}

async function onChange(event) {
  const el = event.target;
  if (el.dataset.field === 'mealQuery') {
    state.mealQuery = el.value;
    render();
    const input = document.querySelector('[data-field="mealQuery"]');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    return;
  }
  if (el.dataset.field === 'sheetQuery') {
    state.sheet.query = el.value;
    render();
    return;
  }
  if (el.dataset.field === 'boxQuery') {
    state.sheet.query = el.value;
    render();
    const input = document.querySelector('[data-field="boxQuery"]');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    return;
  }
  if (el.dataset.setting) {
    const key = el.dataset.setting;
    if (key === 'shotWeekday') state.settings.shotWeekday = el.value === '' ? null : Number(el.value);
    else state.settings[key] = el.value === '' ? null : num(el.value);
    await saveSettings(state.settings);
    return;
  }
  if (el.dataset.settingBool) {
    state.settings[el.dataset.settingBool] = el.checked;
    await saveSettings(state.settings);
    return;
  }
  if (el.dataset.action === 'import-file' && el.files?.[0]) {
    const file = el.files[0];
    const text = await file.text();
    let payload;
    try { payload = JSON.parse(text); }
    catch { showToast('Could not read that file'); return; }
    ask({
      title: 'Restore this backup?',
      body: 'Import replaces the data currently on this device.',
      yes: 'Import and replace',
      onYes: async () => {
        await importBackup(payload);
        await refresh();
        state.tab = 'today';
        showToast('Backup restored');
      }
    });
  }
}

async function boot() {
  const res = await fetch(`${BASE}data/factor-meals.json`);
  const catalog = await res.json();
  state.factorMeals = catalog.meals || [];
  await refresh();
  await reconcileSavedBox();
  render();
  if (state.settings.onboardingComplete && location.hash.startsWith('#box=')) queueBoxImport();
  window.addEventListener('hashchange', () => {
    if (state.settings?.onboardingComplete && location.hash.startsWith('#box=') && !state.confirm) {
      queueBoxImport();
    }
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE }).catch(() => {});
  }
  setInterval(() => {
    if (state.tab === 'shot' && state.shots.length && !state.sheet && !state.confirm) render();
  }, 60000);
}

app.addEventListener('click', (event) => { onClick(event).catch((error) => showToast(error.message)); });
app.addEventListener('change', (event) => { onChange(event).catch((error) => showToast(error.message)); });
app.addEventListener('input', (event) => {
  if (['mealQuery', 'sheetQuery', 'boxQuery'].includes(event.target.dataset.field)) {
    onChange(event).catch((error) => showToast(error.message));
  }
});

boot().catch((error) => {
  app.innerHTML = `<div class="shell"><p>Could not start Ndawg Tracker.</p><p class="muted">${esc(error.message)}</p></div>`;
});

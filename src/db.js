import { DEFAULT_DOSE_SCHEDULE } from './schedule.js';

const DB_NAME = 'ndawg-tracker';
const DB_VERSION = 2;
const STORES = ['settings', 'foodLogs', 'customFoods', 'factorOverrides', 'shots', 'weights', 'box'];

export const DEFAULT_SETTINGS = {
  id: 'main',
  onboardingComplete: false,
  proteinTarget: 130,
  calorieTarget: null,
  carbTarget: null,
  fatTarget: null,
  fiberTarget: null,
  medication: 'Retatrutide',
  doseSchedule: DEFAULT_DOSE_SCHEDULE,
  shotWeekday: null,
  startWeightLb: 385,
  goalWeightLb: 305,
  showShotsOnChart: true,
  vialMg: null,
  waterMl: null,
  syringeMl: 1,
  currentVial: null
};

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function withStore(store, mode, fn) {
  const db = await openDb();
  const tx = db.transaction(store, mode);
  const result = await fn(tx.objectStore(store));
  await txDone(tx);
  db.close();
  return result;
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAll(store) {
  return withStore(store, 'readonly', (os) => reqToPromise(os.getAll()));
}

export async function put(store, value) {
  return withStore(store, 'readwrite', (os) => reqToPromise(os.put(value)));
}

export async function remove(store, id) {
  return withStore(store, 'readwrite', (os) => reqToPromise(os.delete(id)));
}

export async function clearStore(store) {
  return withStore(store, 'readwrite', (os) => reqToPromise(os.clear()));
}

export async function loadSettings() {
  const rows = await getAll('settings');
  const saved = rows.find((row) => row.id === 'main');
  return {
    ...DEFAULT_SETTINGS,
    ...(saved || {}),
    doseSchedule: saved?.doseSchedule?.length ? saved.doseSchedule : DEFAULT_DOSE_SCHEDULE
  };
}

export async function saveSettings(settings) {
  await put('settings', { ...settings, id: 'main' });
}

export async function loadBox() {
  const rows = await getAll('box');
  return rows.find((row) => row.id === 'current') || null;
}

export async function saveBox(box) {
  if (!box) {
    await remove('box', 'current');
    return;
  }
  await put('box', { ...box, id: 'current' });
}

export async function exportBackup() {
  const [settings, foodLogs, customFoods, factorOverrides, shots, weights, box] = await Promise.all([
    loadSettings(),
    getAll('foodLogs'),
    getAll('customFoods'),
    getAll('factorOverrides'),
    getAll('shots'),
    getAll('weights'),
    loadBox()
  ]);
  return {
    app: 'Ndawg Tracker',
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    foodLogs,
    customFoods,
    factorOverrides,
    shots,
    weights,
    box
  };
}

export async function importBackup(payload) {
  if (!payload || payload.app !== 'Ndawg Tracker' || !payload.settings) {
    throw new Error('This file is not an Ndawg Tracker backup.');
  }
  await clearAllData();
  await saveSettings({ ...DEFAULT_SETTINGS, ...payload.settings, id: 'main' });
  for (const row of payload.foodLogs || []) await put('foodLogs', row);
  for (const row of payload.customFoods || []) await put('customFoods', row);
  for (const row of payload.factorOverrides || []) await put('factorOverrides', row);
  for (const row of payload.shots || []) await put('shots', row);
  for (const row of payload.weights || []) await put('weights', row);
  if (payload.box) await saveBox(payload.box);
}

export async function clearAllData() {
  for (const store of STORES) await clearStore(store);
}

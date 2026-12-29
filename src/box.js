import { addDays, todayISO } from './dates.js';

export function emptyBox() {
  return { id: 'current', week: todayISO(), savedAt: new Date().toISOString(), items: [] };
}

export function boxIsLastWeek(box, today = todayISO()) {
  if (!box?.week) return false;
  return today > addDays(box.week, 6);
}

export function decodeBoxFragment(hash) {
  if (!hash || !hash.startsWith('#box=')) return null;
  const raw = hash.slice(5);
  if (!raw) throw new Error('The box link is empty.');
  const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const json = new TextDecoder().decode(bytes);
  const payload = JSON.parse(json);
  if (!payload || !Array.isArray(payload.meals)) {
    throw new Error('The box link is not in the expected format.');
  }
  return payload;
}

export function encodeBoxPayload(payload) {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function normalizeImportedMeals(payload, factorMeals) {
  const byId = new Map((factorMeals || []).map((meal) => [meal.id, meal]));
  return (payload.meals || []).map((entry, index) => {
    const qty = Math.max(1, Math.floor(Number(entry.qty) || 1));
    if (entry.id) {
      const known = byId.get(entry.id);
      if (!known) {
        return {
          key: `unknown-${entry.id}-${index}`,
          factorId: entry.id,
          name: entry.name || entry.id,
          qty,
          remaining: qty,
          calories: null,
          protein: null,
          carbs: null,
          fat: null,
          fiber: null,
          needsMacros: true
        };
      }
      const needsMacros = Boolean(known.unverified) || [known.calories, known.protein, known.carbs, known.fat, known.fiber].some((value) => value == null);
      return {
        key: known.id,
        factorId: known.id,
        name: known.subtitle ? `${known.name} (${known.subtitle})` : known.name,
        qty,
        remaining: qty,
        calories: known.calories ?? null,
        protein: known.protein ?? null,
        carbs: known.carbs ?? null,
        fat: known.fat ?? null,
        fiber: known.fiber ?? null,
        needsMacros
      };
    }
    const macros = ['calories', 'protein', 'carbs', 'fat', 'fiber'];
    const needsMacros = !entry.name || macros.some((key) => entry[key] == null || entry[key] === '');
    return {
      key: `custom-${index}-${entry.name || 'meal'}`,
      factorId: null,
      name: entry.name || 'Unnamed meal',
      qty,
      remaining: qty,
      calories: needsMacros ? null : Number(entry.calories),
      protein: needsMacros ? null : Number(entry.protein),
      carbs: needsMacros ? null : Number(entry.carbs),
      fat: needsMacros ? null : Number(entry.fat),
      fiber: needsMacros ? null : Number(entry.fiber),
      needsMacros
    };
  });
}

export function mealCount(items) {
  return (items || []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
}

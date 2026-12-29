import { doseForShot } from './schedule.js';

export const SYRINGES = [
  { ml: 0.3, units: 30, label: '0.3 mL · 30 units' },
  { ml: 0.5, units: 50, label: '0.5 mL · 50 units' },
  { ml: 1, units: 100, label: '1 mL · 100 units' }
];

export function readPositive(value) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export function formatCalc(value, digits = 2) {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  return String(rounded);
}

export function scheduleCoverage(remainingMg, nextShotNumber, schedule) {
  const plan = [];
  let left = remainingMg;
  let shot = nextShotNumber;
  if (!Number.isFinite(left) || left <= 0) {
    return { shots: 0, weeks: 0, leftoverMg: Number.isFinite(left) ? left : 0, plan };
  }
  while (plan.length < 104) {
    const dose = doseForShot(schedule, shot);
    if (!Number.isFinite(dose) || dose <= 0 || left + 1e-9 < dose) break;
    plan.push({ shot, doseMg: dose });
    left -= dose;
    shot += 1;
  }
  return {
    shots: plan.length,
    weeks: plan.length,
    leftoverMg: Math.max(0, left),
    plan
  };
}

export function calculateDraw({
  vialMg,
  waterMl,
  doseMg,
  syringeMl,
  remainingMg,
  nextShotNumber,
  schedule
}) {
  const flags = [];
  const vial = readPositive(vialMg);
  const water = readPositive(waterMl);
  const dose = readPositive(doseMg);
  const syringe = readPositive(syringeMl);

  if (vial == null || water == null || dose == null || syringe == null) {
    flags.push('Enter vial mg, water mL, dose mg, and a syringe. Each value must be greater than zero.');
    return emptyResult(flags);
  }

  const concentration = vial / water;
  const volumeMl = dose / concentration;
  const units = volumeMl * 100;
  const availableMg = Number.isFinite(remainingMg) ? remainingMg : vial;
  const dosesPerVial = Math.floor(availableMg / dose);
  const coverage = scheduleCoverage(availableMg, nextShotNumber || 1, schedule);

  if (![concentration, volumeMl, units, dosesPerVial].every(Number.isFinite)) {
    flags.push('Those inputs do not produce a usable result. Check the numbers and try again.');
    return emptyResult(flags);
  }

  if (volumeMl > syringe + 1e-9) {
    flags.push(`Draw volume ${formatCalc(volumeMl, 3)} mL is larger than the ${formatCalc(syringe, 1)} mL syringe. Use a bigger syringe or less bacteriostatic water.`);
  }
  if (dosesPerVial < 1) {
    flags.push('Fewer than 1 dose is left in the vial at this dose.');
  }
  if (units < 2) {
    flags.push('This draw is under about 2 units, which is hard to measure accurately.');
  }

  const steps = [
    `Concentration = ${formatCalc(vial)} mg ÷ ${formatCalc(water)} mL = ${formatCalc(concentration)} mg/mL`,
    `Volume to draw = ${formatCalc(dose)} mg ÷ ${formatCalc(concentration)} mg/mL = ${formatCalc(volumeMl, 3)} mL`,
    `U-100 units = ${formatCalc(volumeMl, 3)} mL × 100 = ${formatCalc(units, 1)} units`,
    `Whole doses left = floor(${formatCalc(availableMg)} mg ÷ ${formatCalc(dose)} mg) = ${dosesPerVial}`,
    coverage.plan.length
      ? `Schedule from shot ${nextShotNumber || 1}: ${coverage.plan.map((item) => `shot ${item.shot} uses ${formatCalc(item.doseMg)} mg`).join(', ')}. That is ${coverage.shots} weekly shots, about ${coverage.weeks} weeks, with ${formatCalc(coverage.leftoverMg)} mg left over.`
      : `Schedule from shot ${nextShotNumber || 1}: the vial cannot cover the next scheduled dose.`
  ];

  return {
    ok: true,
    flags,
    steps,
    concentration,
    volumeMl,
    units,
    dosesPerVial,
    weeks: coverage.weeks,
    leftoverMg: coverage.leftoverMg,
    availableMg
  };
}

function emptyResult(flags) {
  return {
    ok: false,
    flags,
    steps: [],
    concentration: null,
    volumeMl: null,
    units: null,
    dosesPerVial: null,
    weeks: null,
    leftoverMg: null,
    availableMg: null
  };
}

export function vialRemaining(vial, shots) {
  if (!vial || !Number.isFinite(Number(vial.mg))) return null;
  const used = (shots || [])
    .filter((shot) => {
      if (vial.startedAt) return `${shot.date}T${shot.time || '00:00'}` >= vial.startedAt;
      return !vial.startedOn || shot.date >= vial.startedOn;
    })
    .reduce((sum, shot) => sum + (Number(shot.doseMg) || 0), 0);
  return Math.max(0, Number(vial.mg) - used);
}

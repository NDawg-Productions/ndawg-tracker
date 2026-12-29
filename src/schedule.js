export const DEFAULT_DOSE_SCHEDULE = [
  { id: 'step-1', fromShot: 1, toShot: 2, doseMg: 2 },
  { id: 'step-2', fromShot: 3, toShot: null, doseMg: 4 }
];

export function cloneSchedule(schedule) {
  return (schedule || DEFAULT_DOSE_SCHEDULE).map((step) => ({ ...step }));
}

export function doseForShot(schedule, shotNumber) {
  const steps = normalizeSchedule(schedule);
  const match = steps.find((step) => {
    if (shotNumber < step.fromShot) return false;
    if (step.toShot == null) return true;
    return shotNumber <= step.toShot;
  });
  return match ? Number(match.doseMg) : null;
}

export function stepLabel(step) {
  if (step.toShot == null) return `Shot ${step.fromShot}+`;
  if (step.fromShot === step.toShot) return `Shot ${step.fromShot}`;
  return `Shots ${step.fromShot}–${step.toShot}`;
}

export function normalizeSchedule(schedule) {
  const steps = cloneSchedule(schedule)
    .map((step) => ({
      id: step.id,
      fromShot: Number(step.fromShot),
      toShot: step.toShot == null || step.toShot === '' ? null : Number(step.toShot),
      doseMg: Number(step.doseMg)
    }))
    .sort((a, b) => a.fromShot - b.fromShot);

  if (!steps.length) return cloneSchedule(DEFAULT_DOSE_SCHEDULE);

  steps[0].fromShot = 1;
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!Number.isFinite(step.doseMg) || step.doseMg <= 0) step.doseMg = 1;
    if (i < steps.length - 1) {
      const next = steps[i + 1];
      step.toShot = next.fromShot - 1;
      if (step.toShot < step.fromShot) step.toShot = step.fromShot;
    } else {
      step.toShot = null;
    }
  }
  return steps;
}

export function addStepUp(schedule, fromShot, doseMg) {
  const steps = normalizeSchedule(schedule);
  const start = Number(fromShot);
  const dose = Number(doseMg);
  if (!Number.isFinite(start) || start < 2) {
    throw new Error('A later step must start at shot 2 or higher.');
  }
  if (!Number.isFinite(dose) || dose <= 0) {
    throw new Error('Enter a dose greater than 0.');
  }
  if (steps.some((step) => step.fromShot === start)) {
    throw new Error('A step already starts at that shot.');
  }
  const last = steps[steps.length - 1];
  if (start <= last.fromShot) {
    throw new Error('A new step-up must start after the current last step.');
  }
  steps.push({
    id: `step-${Date.now().toString(36)}`,
    fromShot: start,
    toShot: null,
    doseMg: dose
  });
  return normalizeSchedule(steps);
}

export function updateStep(schedule, id, patch) {
  const steps = normalizeSchedule(schedule);
  const index = steps.findIndex((step) => step.id === id);
  if (index < 0) throw new Error('Step not found.');
  const next = { ...steps[index], ...patch };
  if (index === 0) next.fromShot = 1;
  steps[index] = next;
  if (index > 0 && patch.fromShot != null) {
    const start = Number(patch.fromShot);
    if (start <= steps[index - 1].fromShot) {
      throw new Error('This step must start after the previous step.');
    }
    steps[index].fromShot = start;
  }
  return normalizeSchedule(steps);
}

export function removeStep(schedule, id) {
  const steps = normalizeSchedule(schedule);
  if (steps.length <= 1) throw new Error('Keep at least one dose step.');
  return normalizeSchedule(steps.filter((step) => step.id !== id));
}

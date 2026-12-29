import { addDays } from './dates.js';

export function drawWeightChart(canvas, { weights, goal, shots, showShots }) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 320;
  const height = canvas.clientHeight || 220;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const pad = { l: 42, r: 12, t: 16, b: 28 };
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;

  ctx.fillStyle = '#14181f';
  ctx.fillRect(0, 0, width, height);

  if (!weights.length) {
    ctx.fillStyle = '#9aa3b2';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('Log a weight to see the trend.', pad.l, height / 2);
    return;
  }

  const points = [...weights].sort((a, b) => a.date.localeCompare(b.date) || String(a.loggedAt).localeCompare(String(b.loggedAt)));
  const values = points.map((p) => p.lb);
  if (goal != null) values.push(goal);
  const min = Math.min(...values) - 4;
  const max = Math.max(...values) + 4;
  const span = Math.max(1, max - min);

  const xAt = (i) => pad.l + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const yAt = (lb) => pad.t + ((max - lb) / span) * plotH;

  ctx.strokeStyle = '#2a3140';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const y = pad.t + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(width - pad.r, y);
    ctx.stroke();
    const label = Math.round(max - (span * i) / 3);
    ctx.fillStyle = '#8b93a3';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(String(label), 6, y + 4);
  }

  if (goal != null) {
    const y = yAt(goal);
    ctx.strokeStyle = '#c4a574';
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(width - pad.r, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#c4a574';
    ctx.fillText(`Goal ${goal}`, pad.l + 4, Math.max(12, y - 6));
  }

  if (showShots && shots?.length) {
    const shotDates = new Set(shots.map((s) => s.date));
    points.forEach((point, i) => {
      if (!shotDates.has(point.date)) return;
      const x = xAt(i);
      ctx.strokeStyle = 'rgba(125, 206, 160, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, pad.t + plotH - 10);
      ctx.lineTo(x, pad.t + plotH);
      ctx.stroke();
      ctx.lineWidth = 1;
    });
  }

  const ma = movingAverage(points);
  ctx.strokeStyle = '#7eb6d9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ma.forEach((value, i) => {
    const x = xAt(i);
    const y = yAt(value);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.strokeStyle = '#f3efe6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((point, i) => {
    const x = xAt(i);
    const y = yAt(point.lb);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  points.forEach((point, i) => {
    ctx.fillStyle = '#f3efe6';
    ctx.beginPath();
    ctx.arc(xAt(i), yAt(point.lb), 3.5, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#8b93a3';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(points[0].date.slice(5), pad.l, height - 8);
  const last = points[points.length - 1].date.slice(5);
  ctx.fillText(last, width - pad.r - ctx.measureText(last).width, height - 8);
}

function movingAverage(points) {
  return points.map((point, index) => {
    const start = addDays(point.date, -6);
    const window = points.filter((item) => item.date >= start && item.date <= point.date);
    const use = window.length ? window : points.slice(Math.max(0, index - 6), index + 1);
    const sum = use.reduce((acc, item) => acc + item.lb, 0);
    return sum / use.length;
  });
}

export function sevenDayAverage(weights) {
  if (!weights.length) return null;
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted[sorted.length - 1];
  const cutoffISO = addDays(latest.date, -6);
  const window = sorted.filter((row) => row.date >= cutoffISO && row.date <= latest.date);
  if (!window.length) return latest.lb;
  return window.reduce((sum, row) => sum + row.lb, 0) / window.length;
}

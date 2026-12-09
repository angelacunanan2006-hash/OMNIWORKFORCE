// Pure statistical helpers used by analytics.service.js.
//
// Nothing in this file touches the database, the network, or the clock, so every
// function is deterministic and unit-testable (see analytics-algorithms.test.js).
// Each algorithm is a standard, citable method rather than a black box, which keeps
// the analytics explainable: every flag or score can be traced back to a formula.

export function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function mean(values) {
  if (!values.length) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Linear-interpolated percentile of an ascending-sorted array (p in 0..1). */
export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (idx - lower);
}

export function median(values) {
  if (!values.length) return 0;
  return percentile([...values].sort((a, b) => a - b), 0.5);
}

/** Population standard deviation (matches the original dashboard's sigma). */
export function populationStdDev(values, mu = mean(values)) {
  if (!values.length) return 0;
  const variance = values.reduce((sum, v) => sum + (v - mu) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/** Median absolute deviation: a robust spread that one extreme value cannot inflate. */
export function medianAbsoluteDeviation(values, med = median(values)) {
  if (!values.length) return 0;
  return median(values.map((v) => Math.abs(v - med)));
}

export const OUTLIER_THRESHOLDS = Object.freeze({
  // Classic z-score cut-off (kept from the original dashboard so results stay comparable).
  z: 1.5,
  // Iglewicz & Hoaglin (1993): |modified z| > 3.5 is a potential outlier.
  modifiedZ: 3.5,
  // Tukey (1977): values beyond Q1 - 1.5*IQR or Q3 + 1.5*IQR.
  iqrK: 1.5,
  // Votes needed (out of 3 methods) before a value is reported as an outlier.
  minVotes: 2,
  // Quartiles and MAD are not meaningful below this sample size.
  minSample: 4,
});

export const METHOD_LABELS = Object.freeze({
  z: "Z-Score",
  modifiedZ: "Modified Z (MAD)",
  iqr: "IQR Fence",
});

/**
 * Multi-method outlier detection over one population.
 *
 * Why three methods: the classic mean/sigma z-score is distorted by the very outlier it is
 * trying to find (masking) and is mathematically capped at sqrt(n-1) for small samples (population sigma).
 * The MAD-based modified z-score and Tukey fences are robust to that. Requiring agreement
 * from at least two methods keeps false alarms low without hiding real anomalies.
 *
 * Returns one result per input value, in the same order.
 */
export function detectOutliers(values, thresholds = OUTLIER_THRESHOLDS) {
  const n = values.length;
  if (n === 0) return [];

  const mu = mean(values);
  const sigma = populationStdDev(values, mu);
  const med = median(values);
  const mad = medianAbsoluteDeviation(values, med);
  const meanAbsDev = mean(values.map((v) => Math.abs(v - med)));
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = percentile(sorted, 0.25);
  const q3 = percentile(sorted, 0.75);
  const iqr = q3 - q1;
  const lowFence = q1 - thresholds.iqrK * iqr;
  const highFence = q3 + thresholds.iqrK * iqr;
  const enoughData = n >= thresholds.minSample;

  return values.map((value) => {
    const zScore = sigma > 0 ? (value - mu) / sigma : 0;

    let modifiedZ = 0;
    if (mad > 0) modifiedZ = (0.6745 * (value - med)) / mad;
    // MAD can be 0 when more than half the values are identical; the standard fallback
    // uses the mean absolute deviation with the 1.253314 consistency constant.
    else if (meanAbsDev > 0) modifiedZ = (value - med) / (1.253314 * meanAbsDev);

    const methods = [];
    if (enoughData) {
      if (Math.abs(zScore) >= thresholds.z) methods.push("z");
      if (Math.abs(modifiedZ) >= thresholds.modifiedZ) methods.push("modifiedZ");
      if (value > highFence || value < lowFence) methods.push("iqr");
    }

    const direction = value > med ? "high" : value < med ? "low" : null;
    return {
      value,
      zScore: round2(zScore),
      modifiedZ: round2(modifiedZ),
      methods,
      methodLabels: methods.map((m) => METHOD_LABELS[m]),
      isOutlier: methods.length >= thresholds.minVotes,
      direction: methods.length >= thresholds.minVotes ? direction : null,
      sampleSize: n,
      enoughData,
      stats: { mean: round2(mu), median: round2(med), stdDev: round2(sigma), mad: round2(mad), q1: round2(q1), q3: round2(q3) },
    };
  });
}

/**
 * Peer-group aware outlier detection.
 *
 * Pay naturally differs between roles, so an agent is best compared with other agents.
 * A group is only used as its own baseline once it has `minGroupSize` members; smaller
 * groups are compared against the whole organization instead, and the result says which.
 */
export function detectOutliersByGroup(items, { getValue, getGroup, minGroupSize = 5 }) {
  const results = new Array(items.length);
  const allValues = items.map(getValue);
  const orgResults = detectOutliers(allValues);

  const groups = new Map();
  items.forEach((item, idx) => {
    const key = String(getGroup(item) ?? "General");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(idx);
  });

  for (const [group, indexes] of groups.entries()) {
    if (indexes.length >= minGroupSize) {
      const groupResults = detectOutliers(indexes.map((i) => allValues[i]));
      indexes.forEach((itemIdx, pos) => {
        results[itemIdx] = {
          ...groupResults[pos],
          baseline: { type: "peer", group, size: indexes.length },
        };
      });
    } else {
      indexes.forEach((itemIdx) => {
        results[itemIdx] = {
          ...orgResults[itemIdx],
          baseline: { type: "organization", group, size: items.length },
        };
      });
    }
  }
  return results;
}

// Two-sided 95% Student-t critical values by degrees of freedom. A regression on three
// points has only 1 degree of freedom, so the honest uncertainty band is very wide.
const T_95 = {
  1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228,
  11: 2.201, 12: 2.179, 13: 2.16, 14: 2.145, 15: 2.131, 16: 2.12, 17: 2.11, 18: 2.101, 19: 2.093, 20: 2.086,
  21: 2.08, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.06, 26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042,
};

function tCritical95(df) {
  if (df < 1) return Infinity;
  return T_95[Math.min(df, 31)] ?? 1.96;
}

/** Ordinary least squares fit of y on x (x defaults to 0..n-1). */
export function linearRegression(ys, xs = ys.map((_, i) => i)) {
  const n = ys.length;
  if (n < 2) return null;
  const xBar = mean(xs);
  const yBar = mean(ys);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    sxx += (xs[i] - xBar) ** 2;
    sxy += (xs[i] - xBar) * (ys[i] - yBar);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = yBar - slope * xBar;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i += 1) {
    const fitted = intercept + slope * xs[i];
    ssRes += (ys[i] - fitted) ** 2;
    ssTot += (ys[i] - yBar) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : Math.max(0, 1 - ssRes / ssTot);
  const residualStd = n > 2 ? Math.sqrt(ssRes / (n - 2)) : 0;
  return { slope, intercept, r2, n, residualStd, xBar, sxx };
}

/**
 * One-step-ahead linear forecast with a 95% prediction interval.
 * Returns null until there are at least `minPoints` observations, because a trend line
 * through fewer points says nothing the raw numbers do not.
 */
export function forecastNext(ys, { minPoints = 3 } = {}) {
  const n = ys.length;
  if (n < minPoints) return null;
  const fit = linearRegression(ys);
  if (!fit) return null;
  const x0 = n; // next period index
  const next = fit.intercept + fit.slope * x0;
  const se = fit.residualStd * Math.sqrt(1 + 1 / n + (x0 - fit.xBar) ** 2 / fit.sxx);
  const margin = tCritical95(n - 2) * se;
  // Confidence needs both enough data and a good fit: under 5 points is always low, and
  // "high" additionally needs 6+ points with R-squared >= 0.7.
  const confidence = n < 5 ? "low" : n >= 6 && fit.r2 >= 0.7 ? "high" : "medium";
  return {
    next: round2(next),
    low: round2(next - margin),
    high: round2(next + margin),
    slopePerPeriod: round2(fit.slope),
    r2: round2(fit.r2),
    basedOn: n,
    confidence,
  };
}

/**
 * Wilson score interval for a proportion (95% by default).
 *
 * Ranking referrers by raw hire rate rewards luck: 1 hire from 1 referral is "100%".
 * The lower bound of the Wilson interval is the rate we can be ~95% sure the referrer
 * truly achieves, so it naturally prefers consistent performers with more evidence.
 */
export function wilsonInterval(successes, total, z = 1.96) {
  if (!total || total <= 0) return { low: 0, high: 0, rate: 0 };
  const p = successes / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const centre = p + z2 / (2 * total);
  const spread = z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total));
  return {
    low: Math.max(0, (centre - spread) / denom),
    high: Math.min(1, (centre + spread) / denom),
    rate: p,
  };
}

/** Percentage change from prev to curr, or null when prev is zero or not a number. */
export function pctChange(prev, curr) {
  const a = Number(prev);
  const b = Number(curr);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) return null;
  return round2(((b - a) / Math.abs(a)) * 100);
}

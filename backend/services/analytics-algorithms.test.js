import assert from "node:assert/strict";
import test from "node:test";
import {
  detectOutliers,
  detectOutliersByGroup,
  forecastNext,
  linearRegression,
  median,
  medianAbsoluteDeviation,
  pctChange,
  percentile,
  wilsonInterval,
} from "./analytics-algorithms.js";

function approx(actual, expected, eps = 0.001) {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `expected ${actual} to be within ${eps} of ${expected}`
  );
}

test("median and MAD ignore a single extreme value", () => {
  const values = [1, 2, 3, 4, 100];
  assert.equal(median(values), 3);
  // deviations from 3 are [2, 1, 0, 1, 97] -> median 1
  assert.equal(medianAbsoluteDeviation(values), 1);
});

test("percentile interpolates between ranks", () => {
  assert.equal(percentile([10, 20, 30, 40], 0.5), 25);
  assert.equal(percentile([], 0.5), 0);
});

test("detectOutliers flags only the extreme value, with all three methods agreeing", () => {
  const values = [10, 11, 12, 11, 10, 12, 11, 100];
  const results = detectOutliers(values);

  const extreme = results[values.indexOf(100)];
  assert.equal(extreme.isOutlier, true);
  assert.equal(extreme.direction, "high");
  assert.deepEqual(extreme.methods, ["z", "modifiedZ", "iqr"]);
  approx(extreme.modifiedZ, 60.03, 0.05); // 0.6745 * (100 - 11) / MAD(1)

  const others = results.filter((_, i) => values[i] !== 100);
  assert.ok(others.every((r) => r.isOutlier === false));
});

test("detectOutliers falls back to mean absolute deviation when MAD is zero", () => {
  // More than half the values are identical, so MAD = 0.
  const results = detectOutliers([5, 5, 5, 5, 5, 50]);
  const extreme = results[5];
  assert.equal(extreme.isOutlier, true);
  approx(extreme.modifiedZ, 4.79, 0.01); // 45 / (1.253314 * 7.5)
  assert.ok(results.slice(0, 5).every((r) => r.isOutlier === false && r.modifiedZ === 0));
});

test("detectOutliers refuses to flag anything on a tiny sample", () => {
  const results = detectOutliers([10, 12, 500]);
  assert.ok(results.every((r) => r.isOutlier === false && r.enoughData === false));
});

test("detectOutliers needs two of three methods to agree", () => {
  // Classic z-score alone (|z| >= 1.5) must not be enough to flag a value.
  const values = [20, 21, 22, 23, 24, 25, 26, 40];
  const results = detectOutliers(values);
  for (const r of results) {
    if (r.methods.length === 1) assert.equal(r.isOutlier, false);
  }
});

test("detectOutliersByGroup uses a peer baseline for big groups and the organization for small ones", () => {
  const items = [
    ...[30, 31, 29, 30, 32, 100].map((gross) => ({ gross, group: "Agent" })),
    ...[60, 62].map((gross) => ({ gross, group: "Admin" })),
  ];
  const results = detectOutliersByGroup(items, {
    getValue: (i) => i.gross,
    getGroup: (i) => i.group,
    minGroupSize: 5,
  });

  assert.equal(results[5].isOutlier, true); // the 100 inside the Agent peer group
  assert.equal(results[5].baseline.type, "peer");
  assert.equal(results[5].baseline.size, 6);
  assert.equal(results[6].baseline.type, "organization"); // Admin group is too small
  assert.equal(results[7].baseline.type, "organization");
});

test("linearRegression recovers an exact line", () => {
  const fit = linearRegression([2, 4, 6, 8]);
  approx(fit.slope, 2);
  approx(fit.intercept, 2);
  approx(fit.r2, 1);
  approx(fit.residualStd, 0);
});

test("forecastNext returns null until there are enough points", () => {
  assert.equal(forecastNext([1, 2]), null);
  assert.equal(forecastNext([]), null);
});

test("forecastNext on a perfect line has a zero-width band", () => {
  const f = forecastNext([2, 4, 6, 8]);
  assert.equal(f.next, 10);
  assert.equal(f.low, 10);
  assert.equal(f.high, 10);
  assert.equal(f.confidence, "low"); // fewer than 5 observations is never high confidence
});

test("forecastNext uses a Student-t prediction interval on noisy data", () => {
  const f = forecastNext([10, 12, 11, 14, 13]);
  assert.equal(f.slopePerPeriod, 0.8);
  assert.equal(f.r2, 0.64);
  assert.equal(f.next, 14.4);
  approx(f.low, 9.35, 0.02);
  approx(f.high, 19.45, 0.02);
  assert.equal(f.basedOn, 5);
  assert.equal(f.confidence, "medium");
});

test("forecastNext only reports high confidence with 6+ points and a good fit", () => {
  assert.equal(forecastNext([10, 12, 14, 16, 18]).confidence, "medium"); // perfect fit but only 5 points
  assert.equal(forecastNext([10, 12, 14, 16, 18, 20]).confidence, "high");
});

test("wilsonInterval penalizes tiny samples", () => {
  const lucky = wilsonInterval(1, 1);
  approx(lucky.low, 0.2065, 0.001);
  assert.equal(lucky.rate, 1);

  const proven = wilsonInterval(80, 100);
  approx(proven.low, 0.7112, 0.002);
  approx(proven.high, 0.8666, 0.002);

  // 1-for-1 must rank below 8-for-10 and far below 80-for-100.
  assert.ok(lucky.low < wilsonInterval(8, 10).low);
  assert.ok(wilsonInterval(8, 10).low < proven.low);
});

test("wilsonInterval handles zero referrals", () => {
  assert.deepEqual(wilsonInterval(0, 0), { low: 0, high: 0, rate: 0 });
});

test("pctChange handles zero and invalid baselines", () => {
  assert.equal(pctChange(100, 110), 10);
  assert.equal(pctChange(200, 150), -25);
  assert.equal(pctChange(0, 5), null);
  assert.equal(pctChange("abc", 5), null);
});

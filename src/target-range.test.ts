import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyTargetRange, updateTargetRange, type TargetRange } from './target-range.ts';

function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} should equal ${expected}`);
}

test('sliders snap to hundredths without mutating or moving the other bound', () => {
  const range = { lower: 0.1, upper: 0.4 };
  assert.deepEqual(updateTargetRange(range, 'lower', 0.154, 0.65), { lower: 0.15, upper: 0.4 });
  assert.deepEqual(updateTargetRange(range, 'upper', 0.305, 0.65), { lower: 0.1, upper: 0.31 });
  assert.deepEqual(range, { lower: 0.1, upper: 0.4 });
});

test('slider movement clamps to the display range and prevents crossing by one step', () => {
  const range = { lower: 0.1, upper: 0.4 };
  assert.deepEqual(updateTargetRange(range, 'lower', -50, 0.65), { lower: 0, upper: 0.4 });
  assert.deepEqual(updateTargetRange(range, 'upper', 50, 0.65), { lower: 0.1, upper: 0.65 });
  assert.deepEqual(updateTargetRange(range, 'lower', 50, 0.65), { lower: 0.39, upper: 0.4 });
  assert.deepEqual(updateTargetRange(range, 'upper', -50, 0.65), { lower: 0.1, upper: 0.11 });
  assert.deepEqual(updateTargetRange({ lower: 0.64, upper: 0.65 }, 'lower', 0.65, 0.65), {
    lower: 0.64, upper: 0.65,
  });
  assert.deepEqual(updateTargetRange({ lower: 0.003, upper: 0.4 }, 'upper', 0, 0.655), {
    lower: 0.003, upper: 0.02,
  });
  assert.equal(updateTargetRange(range, 'upper', 1, 0.655).upper, 0.65);
});

test('boundaries are inclusive despite small floating-point rounding error', () => {
  const range = { lower: 0.3, upper: 0.6 };
  for (const value of [0.3, 0.1 + 0.2, 0.45, 0.6, 0.6 + 1e-12, 0.3 - 1e-12]) {
    assert.deepEqual(classifyTargetRange(value, range, 1.25), {
      status: 'within', alertStart: 0, alertFraction: 0,
    });
  }
  assert.equal(classifyTargetRange(0.299, range, 1.25).status, 'below');
  assert.equal(classifyTargetRange(0.601, range, 1.25).status, 'above');
});

test('only the shortfall or excess receives an alert segment on the fixed scale', () => {
  const range = { lower: 0.2, upper: 0.4 };
  const below = classifyTargetRange(0.1, range, 0.65);
  assert.equal(below.status, 'below');
  near(below.alertStart, 0.1 / 0.65);
  near(below.alertFraction, 0.1 / 0.65);
  const above = classifyTargetRange(0.55, range, 0.65);
  assert.equal(above.status, 'above');
  near(above.alertStart, 0.4 / 0.65);
  near(above.alertFraction, 0.15 / 0.65);
});

test('off-scale raw values retain their status while alert endpoints stay on the bar', () => {
  const range = { lower: 0.2, upper: 0.4 };
  assert.deepEqual(classifyTargetRange(-1, range, 1), { status: 'below', alertStart: 0, alertFraction: 0.2 });
  assert.deepEqual(classifyTargetRange(2, range, 1), { status: 'above', alertStart: 0.4, alertFraction: 0.6 });
  assert.deepEqual(classifyTargetRange(2, { lower: 0.2, upper: 1 }, 1), {
    status: 'above', alertStart: 1, alertFraction: 0,
  });
});

test('unavailable values and malformed ranges cannot show a target result', () => {
  const range = { lower: 0.1, upper: 0.4 };
  const unavailable = { status: 'unavailable', alertStart: 0, alertFraction: 0 };
  for (const value of [null, undefined, NaN, Infinity, -Infinity]) {
    assert.deepEqual(classifyTargetRange(value, range, 0.65), unavailable);
  }
  const malformed: TargetRange[] = [
    { lower: -0.1, upper: 0.4 }, { lower: 0.4, upper: 0.1 },
    { lower: 0.4, upper: 0.4 }, { lower: 0.4, upper: 0.405 },
    { lower: NaN, upper: 0.4 }, { lower: 0.1, upper: Infinity },
    { lower: 0.1, upper: 0.7 },
  ];
  for (const invalid of malformed) {
    assert.deepEqual(classifyTargetRange(0.2, invalid, 0.65), unavailable);
    assert.deepEqual(updateTargetRange(invalid, 'upper', 0.3, 0.65), invalid);
  }
  for (const max of [0, -1, 0.005, NaN, Infinity]) {
    assert.deepEqual(classifyTargetRange(0.2, range, max), unavailable);
    assert.deepEqual(updateTargetRange(range, 'upper', 0.3, max), range);
  }
  for (const value of [NaN, Infinity, -Infinity]) {
    const result = updateTargetRange(range, 'lower', value, 0.65);
    assert.deepEqual(result, range);
    assert.notEqual(result, range);
  }
});

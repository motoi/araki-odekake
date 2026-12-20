import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.runInNewContext(readFileSync(new URL('../public/schedule.js', import.meta.url), 'utf8'), { window: ctx, globalThis: ctx });
const S = ctx.Schedule;
const data = JSON.parse(readFileSync(new URL('../public/data/gatherings.json', import.meta.url), 'utf8'));
const on = (y, m, d) => data.gatherings.filter((g) => S.occursOn(g, new Date(y, m - 1, d))).map((g) => g.id).sort();

test('2026年12月4日（金・第1金曜）の集まり', () => {
  assert.deepEqual(on(2026, 12, 4), ['kougo-36', 'kougo-38', 'kougo-40', 'kougo-41', 'kusatsu-34', 'kusatsu-35', 'kusatsu-36'].sort());
});

test('第3水曜は「みんなで健康づくり」が休みで、かのえフレンドがある', () => {
  const ids = on(2026, 12, 16);
  assert.ok(!ids.includes('kusatsu-30') && !ids.includes('kusatsu-30b'));
  assert.ok(ids.includes('kusatsu-31'));
  assert.ok(on(2026, 12, 30).includes('kusatsu-30')); // 第5水曜は無料の回
});

test('8月は庚午中グループのグラウンドゴルフが休み', () => {
  assert.ok(!on(2026, 8, 3).includes('kougo-37'));
  assert.ok(on(2026, 9, 7).includes('kougo-37'));
});

test('卓球クラブは毎週土曜と第1・3月曜', () => {
  assert.ok(on(2026, 12, 5).includes('kougo-12'));
  assert.ok(on(2026, 12, 7).includes('kougo-12'));
  assert.ok(!on(2026, 12, 14).includes('kougo-12'));
});

test('印刷に出さない集まり（草津側）は出てこない', () => {
  assert.ok(!on(2026, 12, 7).includes('kusatsu-01'));
});

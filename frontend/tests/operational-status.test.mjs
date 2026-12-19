import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const compiled = ts.transpileModule(readFileSync(new URL('../src/operationalStatus.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText;
const { schedulerLabel, moduleLabel, planIssue } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('a failed scheduler never looks healthy when the last successful run is set', () => {
  const prior = { enabled: true, failed: true, lastSuccessAt: "2026-12-16T00:00:00Z" };
  assert.match(schedulerLabel(prior), /خطا/);
  assert.match(schedulerLabel({ ...prior, failed: false, lastSuccessAt: null }), /انتظار/);
  assert.match(schedulerLabel({ ...prior, enabled: false }), /غیرفعال/);
  assert.match(schedulerLabel({ ...prior, failed: false }), /موفق/);
});

test('missing and damaged OEE have distinct operator states, old backend stays unknown', () => {
  assert.match(moduleLabel('check'), /بررسی/);
  assert.match(moduleLabel('absent'), /نصب نشده/);
  assert.match(moduleLabel('installed'), /نصب شده/);
  assert.equal(moduleLabel(undefined), null);
});

test('only blocked legacy schedules require a reason', () => {
  assert.equal(planIssue(undefined), '');
  assert.match(planIssue('invalid-plan-body'), /اطلاعات/);
  assert.match(planIssue('invalid-interval'), /دوره/);
  assert.match(planIssue('invalid-due-date'), /تاریخ/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const compiled = ts.transpileModule(readFileSync(new URL('../src/OeeAssets.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
}).outputText;
const { assetBatches } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('a line with duplicate, empty and 101 distinct links produces two bounded batches', () => {
  const ids = Array.from({ length: 101 }, (_, i) => 'M' + i);
  const batches = assetBatches([null, '', ...ids, 'M1', undefined]);
  assert.deepEqual(batches.flat(), ids);
  assert.deepEqual(batches.map(batch => batch.length), [100, 1]);
  assert.deepEqual(assetBatches([]), []);
});

test('long asset IDs stay within the route and catalog limits without truncation', () => {
  const ids = Array.from({ length: 101 }, (_, i) => ('تجهیز' + i).padStart(100, 'T'));
  const batches = assetBatches(ids);
  assert.deepEqual(batches.flat(), ids);
  for (const batch of batches) {
    const query = batch.join(',');
    assert.ok(batch.length <= 100 && query.length <= 2000);
    assert.ok(encodeURIComponent(query).length <= 1850);
  }
});

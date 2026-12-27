import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(
  new URL('../src/utils/lyrics.js', import.meta.url),
  'utf8'
);
const module = new vm.SourceTextModule(source, {
  context: vm.createContext({}),
  identifier: 'lyrics.js',
});
await module.link(() => {
  throw new Error('lyrics.js should not import dependencies');
});
await module.evaluate();
const { parseLyric } = module.namespace;

test('LRC fractional timestamp precision is preserved across 1, 2 and 3 digits', () => {
  const parsed = parseLyric(
    '[00:01.5]tenths\n[00:02.05]hundredths\n[00:03.123]milliseconds'
  );
  assert.deepEqual(
    Array.from(parsed, ({ time }) => time),
    [1.5, 2.05, 3.123]
  );
});

test('LRC offset is applied in milliseconds and timestamp keys are canonical', () => {
  const parsed = parseLyric('[offset:-125]\n[00:01.5]first\n[00:02.500]second');
  assert.equal(parsed[0].time, 1.375);
  assert.equal(parsed[0].rawTime, '[00:01.500]');
  assert.equal(parsed[1].time, 2.375);
  assert.equal(parsed[1].rawTime, '[00:02.500]');
});

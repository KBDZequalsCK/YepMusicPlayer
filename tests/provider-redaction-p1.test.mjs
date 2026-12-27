import assert from 'node:assert/strict';
import { redact } from '../src/electron/providers/sessionStore.js';

const keys = [
  'qrsig',
  'ptqrtoken',
  'p_skey',
  'skey',
  'p_uin',
  'uin',
  'qqmusic_key',
  'qm_keyst',
  'g_tk',
  'sign',
  'authorization',
  'cookie',
  'set-cookie',
  'token',
];
const secret = 'synthetic-secret-not-a-real-credential';
let assertions = 0;

for (const key of keys) {
  const objectValue = redact({ [key]: secret });
  assert.equal(objectValue[key], '***');
  assert.equal(JSON.stringify(objectValue).includes(secret), false);
  assertions += 2;

  const jsonValue = redact(JSON.stringify({ [key]: secret }));
  assert.equal(JSON.parse(jsonValue)[key], '***');
  assert.equal(jsonValue.includes(secret), false);
  assertions += 2;

  const pairValue = redact(`${key}=${secret}`);
  assert.equal(pairValue, `${key}=***`);
  assert.equal(pairValue.includes(secret), false);
  assertions += 2;
}

const nested = redact({
  safe: 'public-value',
  nested: [{ QRSIG: secret, normal: 1 }],
});
assert.equal(nested.safe, 'public-value');
assert.equal(nested.nested[0].QRSIG, '***');
assert.equal(nested.nested[0].normal, 1);
assertions += 3;

const once = redact(`Authorization: Bearer ${secret}`);
assert.equal(once, 'Authorization: ***');
assert.equal(redact(once), once);
assertions += 2;

console.log(
  `PASS provider-redaction-p1：${keys.length} 个敏感键 × 对象/JSON/key=value，附加嵌套/大小写/Bearer/幂等检查；${assertions} 条断言`
);

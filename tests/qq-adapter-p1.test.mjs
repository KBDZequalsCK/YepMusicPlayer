import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ERROR_CODES } from '../src/electron/providers/types.js';
import { clear, dir, write } from '../src/electron/providers/sessionStore.js';
import { createQQAdapter } from '../src/electron/providers/qq/index.js';
import { hash33 } from '../src/electron/providers/qq/auth.js';
import {
  validateCheckSigUrl,
  validateOAuthCallbackUrl,
  validateLoginJumpUrl,
} from '../src/electron/providers/qq/endpoints.js';
import {
  mapPlaylist,
  mapPlaylistDetail,
  mapSearchPage,
  mapTrack,
  mapTrackList,
  mapUser,
} from '../src/electron/providers/qq/api.js';

const fixture = name =>
  JSON.parse(
    fs.readFileSync(new URL(`./fixtures/qq/${name}`, import.meta.url), 'utf8')
  );
const qrCreate = fixture('qr-create.json');
const qrPoll66 = fixture('qr-poll-66.json');
const readonlyFixture = fixture('readonly.json');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-qq-adapter-'));
process.env.YPM_PROVIDER_SESSION_DIR = tempRoot;
const sessionFile = () => path.join(dir(), 'qq.json');
const sessionFileExistsNonEmpty = () =>
  fs.existsSync(sessionFile()) && fs.statSync(sessionFile()).size > 0;

function createResponse() {
  return {
    status: qrCreate.status,
    headers: qrCreate.headers,
    data: Buffer.from(qrCreate.bodyBase64, 'base64'),
  };
}

function pollResponse(body = qrPoll66.body) {
  return { status: 200, headers: qrPoll66.headers, data: body };
}

function errorWith(code) {
  const error = new Error(`synthetic ${code}`);
  error.code = code;
  return error;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function withDeferredBackoff(run) {
  const originalSetTimeout = global.setTimeout;
  const started = deferred();
  let release;
  global.setTimeout = resolve => {
    release = resolve;
    started.resolve();
    return 0;
  };
  try {
    await run(started.promise, () => release());
  } finally {
    global.setTimeout = originalSetTimeout;
  }
}

function adapterWith(queue, cookies = []) {
  const calls = [];
  const clientOptions = [];
  const adapter = createQQAdapter({
    retryDelay: 0,
    createClient(id, options) {
      assert.equal(id, 'qq');
      clientOptions.push(options);
      return {
        async get(url, config) {
          calls.push({ url, config });
          assert.equal(queue.length > 0, true);
          const next = queue.shift();
          if (next instanceof Error) throw next;
          return typeof next === 'function' ? next(url, config) : next;
        },
        async post(url, data, config) {
          calls.push({ url, data, config });
          assert.equal(queue.length > 0, true);
          const next = queue.shift();
          if (next instanceof Error) throw next;
          return typeof next === 'function' ? next(url, data, config) : next;
        },
        jar: { all: () => cookies },
      };
    },
  });
  return { adapter, calls, clientOptions, queue };
}

async function expectCode(promise, code) {
  await assert.rejects(promise, error => {
    assert.equal(error.code, code);
    return true;
  });
}

async function captureWarnings(run) {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    await run();
  } finally {
    console.warn = originalWarn;
  }
  return warnings;
}

async function run() {
  clear('qq');
  assert.ok(validateCheckSigUrl('https://ssl.ptlogin2.qq.com/check_sig?x=1'));
  assert.ok(validateCheckSigUrl('https://SSL.PTLOGIN2.QQ.COM:443/check_sig'));
  assert.ok(
    validateCheckSigUrl(
      'https://ssl.ptlogin2.graph.qq.com/check_sig?uin=synthetic&token=secret'
    )
  );
  assert.ok(
    validateLoginJumpUrl('https://graph.qq.com/oauth2.0/login_jump?x=1')
  );
  assert.deepEqual(
    validateOAuthCallbackUrl(
      'https://y.qq.com/portal/wx_redirect.html?login_type=1&code=synthetic-code&state=synthetic-state',
      'synthetic-state'
    ),
    { code: 'synthetic-code', state: 'synthetic-state' }
  );
  assert.equal(
    validateOAuthCallbackUrl(
      'https://y.qq.com/portal/wx_redirect.html?login_type=1&code=synthetic-code&state=wrong',
      'synthetic-state'
    ),
    null
  );
  for (const invalid of [
    'http://ssl.ptlogin2.qq.com/check_sig',
    'https://ptlogin2.qq.com/check_sig',
    'https://ssl.ptlogin2.qq.com.:443/check_sig',
    'https://ssl.ptlogin2.qq.com:444/check_sig',
    'https://user@ssl.ptlogin2.qq.com/check_sig',
    'https://ssl.ptlogin2.qq.com/%63heck_sig',
    'https://ssl.ptlogin2.qq.com/a/../check_sig',
    'https://ssl.ptlogin2.qq.com/check_sig#x',
    'https://ssl.ptlogin2.qq.com/check_sig#',
    'https://ssl.ptlogin2.graph.qq.com.evil.example/check_sig',
    'https://ssl.ptlogin2.graph.qq.com:444/check_sig',
    'https://ssl.ptlogin2.graph.qq.com/check_sig#',
    'https://ssl.ptlogin2.qq.com\\\\@evil.example/check_sig',
  ])
    assert.equal(validateCheckSigUrl(invalid), null, invalid);
  assert.equal(
    validateLoginJumpUrl('https://graph.qq.com:444/oauth2.0/login_jump'),
    null
  );
  assert.equal(
    validateOAuthCallbackUrl(
      'https://y.qq.com.evil.example/portal/wx_redirect.html?login_type=1&code=x&state=synthetic-state',
      'synthetic-state'
    ),
    null
  );
  assert.equal(
    validateOAuthCallbackUrl(
      'https://y.qq.com/portal/wx_redirect.html?login_type=1&code=first&code=second&state=synthetic-state',
      'synthetic-state'
    ),
    null
  );
  const anonymous = adapterWith([createResponse(), pollResponse()]);
  assert.deepEqual(anonymous.adapter.status().session, {
    known: true,
    loggedIn: false,
    state: 'logged_out',
  });
  const created = await anonymous.adapter.invoke('auth.qr.create', {});
  assert.match(created.attemptId, /^[a-f0-9]{32}$/);
  assert.equal(created.attemptId.includes('synthetic-qrsig'), false);
  assert.equal(created.qrImage.startsWith('data:image/png;base64,'), true);
  assert.equal(created.expiresIn, null);
  assert.equal(anonymous.clientOptions[0].autoPersist, false);
  assert.equal(fs.existsSync(sessionFile()), false);
  assert.deepEqual(
    await anonymous.adapter.invoke('auth.qr.poll', {
      attemptId: created.attemptId,
    }),
    { state: 'waiting_scan' }
  );
  const pollUrl = new URL(anonymous.calls[1].url);
  assert.equal(
    pollUrl.searchParams.get('ptqrtoken'),
    String(hash33('synthetic-qrsig'))
  );
  assert.equal(anonymous.calls[0].config.maxRedirects, 0);
  assert.equal(anonymous.calls[1].config.maxRedirects, 0);
  assert.equal(fs.existsSync(sessionFile()), false);
  console.log(
    'PASS 匿名链路：200 PNG/无 Content-Type/qrsig/hash33/66，临时秘密零落盘'
  );

  const replacement = adapterWith([
    createResponse(),
    createResponse(),
    pollResponse(),
  ]);
  const first = await replacement.adapter.invoke('auth.qr.create', {});
  const second = await replacement.adapter.invoke('auth.qr.create', {});
  assert.notEqual(first.attemptId, second.attemptId);
  assert.deepEqual(
    await replacement.adapter.invoke('auth.qr.poll', {
      attemptId: first.attemptId,
    }),
    { state: 'expired' }
  );
  assert.deepEqual(
    await replacement.adapter.invoke('auth.qr.poll', {
      attemptId: second.attemptId,
    }),
    { state: 'waiting_scan' }
  );
  assert.equal(replacement.calls.length, 3);
  console.log(
    'PASS attempt：单 pendingAttempt，新 create 使旧 attempt expired'
  );

  const slowFirst = deferred();
  const fastSecond = deferred();
  const concurrent = adapterWith([
    slowFirst.promise,
    fastSecond.promise,
    pollResponse(),
  ]);
  const firstCreating = concurrent.adapter.invoke('auth.qr.create', {});
  const secondCreating = concurrent.adapter.invoke('auth.qr.create', {});
  assert.equal(concurrent.calls.length, 2);
  fastSecond.resolve(createResponse());
  const fastAttempt = await secondCreating;
  slowFirst.resolve(createResponse());
  const slowAttempt = await firstCreating;
  assert.notEqual(slowAttempt.attemptId, fastAttempt.attemptId);
  assert.deepEqual(
    await concurrent.adapter.invoke('auth.qr.poll', {
      attemptId: fastAttempt.attemptId,
    }),
    { state: 'waiting_scan' }
  );
  assert.deepEqual(
    await concurrent.adapter.invoke('auth.qr.poll', {
      attemptId: slowAttempt.attemptId,
    }),
    { state: 'expired' }
  );
  assert.equal(concurrent.calls.length, 3);
  console.log('PASS 竞态：concurrent-create 乱序响应仅最新 attempt 可提交');

  const slowCreate = deferred();
  const createLogout = adapterWith([
    slowCreate.promise,
    createResponse(),
    pollResponse(),
  ]);
  const creating = createLogout.adapter.invoke('auth.qr.create', {});
  assert.deepEqual(await createLogout.adapter.invoke('auth.logout', {}), {
    ok: true,
  });
  slowCreate.resolve(createResponse());
  const loggedOutAttempt = await creating;
  assert.deepEqual(
    await createLogout.adapter.invoke('auth.qr.poll', {
      attemptId: loggedOutAttempt.attemptId,
    }),
    { state: 'expired' }
  );
  const afterLogout = await createLogout.adapter.invoke('auth.qr.create', {});
  assert.deepEqual(
    await createLogout.adapter.invoke('auth.qr.poll', {
      attemptId: afterLogout.attemptId,
    }),
    { state: 'waiting_scan' }
  );
  assert.equal(createLogout.calls.length, 3);
  assert.equal(
    createLogout.clientOptions.every(o => !o.autoPersist),
    true
  );
  assert.equal(fs.existsSync(sessionFile()), false);
  console.log('PASS 竞态：logout 使在途 create 失效，之后新 create 可用');

  for (const outcome of ['resolve', 'reject']) {
    const pendingPoll = deferred();
    const pollLogout = adapterWith([createResponse(), pendingPoll.promise]);
    const attempt = await pollLogout.adapter.invoke('auth.qr.create', {});
    const polling = pollLogout.adapter.invoke('auth.qr.poll', {
      attemptId: attempt.attemptId,
    });
    assert.equal(pollLogout.calls.length, 2);
    await pollLogout.adapter.invoke('auth.logout', {});
    if (outcome === 'resolve') pendingPoll.resolve(pollResponse());
    else pendingPoll.reject(errorWith(ERROR_CODES.NETWORK_ERROR));
    assert.deepEqual(await polling, { state: 'expired' });
    assert.deepEqual(
      await pollLogout.adapter.invoke('auth.qr.poll', {
        attemptId: attempt.attemptId,
      }),
      { state: 'expired' }
    );
    assert.equal(pollLogout.calls.length, 2);
  }
  console.log('PASS 竞态：poll/logout 在途成功或 reject 均只返回 expired');

  const oldPoll = deferred();
  const pollCreate = adapterWith([
    createResponse(),
    oldPoll.promise,
    createResponse(),
    pollResponse(),
  ]);
  const oldAttempt = await pollCreate.adapter.invoke('auth.qr.create', {});
  const oldPolling = pollCreate.adapter.invoke('auth.qr.poll', {
    attemptId: oldAttempt.attemptId,
  });
  const freshAttempt = await pollCreate.adapter.invoke('auth.qr.create', {});
  oldPoll.resolve(pollResponse());
  assert.deepEqual(await oldPolling, { state: 'expired' });
  assert.deepEqual(
    await pollCreate.adapter.invoke('auth.qr.poll', {
      attemptId: freshAttempt.attemptId,
    }),
    { state: 'waiting_scan' }
  );
  assert.equal(pollCreate.calls.length, 4);

  const failedRefresh = adapterWith([
    createResponse(),
    errorWith(ERROR_CODES.NETWORK_ERROR),
  ]);
  const beforeFailure = await failedRefresh.adapter.invoke(
    'auth.qr.create',
    {}
  );
  await expectCode(
    failedRefresh.adapter.invoke('auth.qr.create', {}),
    ERROR_CODES.NETWORK_ERROR
  );
  assert.deepEqual(
    await failedRefresh.adapter.invoke('auth.qr.poll', {
      attemptId: beforeFailure.attemptId,
    }),
    { state: 'expired' }
  );
  assert.equal(failedRefresh.calls.length, 2);
  console.log(
    'PASS 竞态：poll/new-create 隔离，新 create 失败不复活旧 attempt'
  );

  const sharedPoll = deferred();
  const nextPoll = deferred();
  const duplicate = adapterWith([
    createResponse(),
    sharedPoll.promise,
    nextPoll.promise,
  ]);
  const duplicateAttempt = await duplicate.adapter.invoke('auth.qr.create', {});
  const pollA = duplicate.adapter.invoke('auth.qr.poll', {
    attemptId: duplicateAttempt.attemptId,
  });
  const pollB = duplicate.adapter.invoke('auth.qr.poll', {
    attemptId: duplicateAttempt.attemptId,
  });
  assert.equal(duplicate.calls.length, 2);
  sharedPoll.resolve(pollResponse());
  assert.deepEqual(await Promise.all([pollA, pollB]), [
    { state: 'waiting_scan' },
    { state: 'waiting_scan' },
  ]);
  assert.equal(duplicate.calls.length, 2);
  const laterPoll = duplicate.adapter.invoke('auth.qr.poll', {
    attemptId: duplicateAttempt.attemptId,
  });
  assert.equal(duplicate.calls.length, 3);
  nextPoll.resolve(pollResponse());
  assert.deepEqual(await laterPoll, { state: 'waiting_scan' });
  console.log('PASS 竞态：同 attempt 并发 poll 共享一个请求且结果一致');

  for (const action of ['logout', 'new-create']) {
    const limitedPoll = deferred();
    const retryQueue = [createResponse(), limitedPoll.promise];
    if (action === 'new-create') {
      retryQueue.push(createResponse(), pollResponse());
    }
    const backoff = adapterWith(retryQueue);
    const attempt = await backoff.adapter.invoke('auth.qr.create', {});
    const polling = backoff.adapter.invoke('auth.qr.poll', {
      attemptId: attempt.attemptId,
    });
    await withDeferredBackoff(async (started, release) => {
      limitedPoll.reject(errorWith(ERROR_CODES.RATE_LIMITED));
      await started;
      let freshAttempt;
      if (action === 'logout') await backoff.adapter.invoke('auth.logout', {});
      else {
        freshAttempt = await backoff.adapter.invoke('auth.qr.create', {});
      }
      release();
      assert.deepEqual(await polling, { state: 'expired' });
      if (action === 'new-create') {
        assert.deepEqual(
          await backoff.adapter.invoke('auth.qr.poll', {
            attemptId: freshAttempt.attemptId,
          }),
          { state: 'waiting_scan' }
        );
        assert.equal(backoff.calls.length, 4);
      } else {
        assert.deepEqual(
          await backoff.adapter.invoke('auth.qr.poll', {
            attemptId: attempt.attemptId,
          }),
          { state: 'expired' }
        );
        assert.equal(backoff.calls.length, 2);
      }
      assert.equal(fs.existsSync(sessionFile()), false);
    });
  }
  console.log('PASS 退避：poll 在 logout/new create 后醒来不再触网');

  for (const action of ['logout', 'new-create']) {
    const limitedCreate = deferred();
    const backoff = adapterWith([
      limitedCreate.promise,
      createResponse(),
      pollResponse(),
    ]);
    const creating = backoff.adapter.invoke('auth.qr.create', {});
    await withDeferredBackoff(async (started, release) => {
      limitedCreate.reject(errorWith(ERROR_CODES.RATE_LIMITED));
      await started;
      let freshAttempt;
      if (action === 'logout') await backoff.adapter.invoke('auth.logout', {});
      else {
        freshAttempt = await backoff.adapter.invoke('auth.qr.create', {});
      }
      release();
      await expectCode(creating, ERROR_CODES.UPSTREAM_ERROR);
      if (action === 'logout') {
        freshAttempt = await backoff.adapter.invoke('auth.qr.create', {});
      }
      assert.deepEqual(
        await backoff.adapter.invoke('auth.qr.poll', {
          attemptId: freshAttempt.attemptId,
        }),
        { state: 'waiting_scan' }
      );
      assert.equal(backoff.calls.length, 3);
      assert.equal(fs.existsSync(sessionFile()), false);
    });
  }
  console.log(
    'PASS 退避：create 在 logout/更新 create 后安全失败且不覆盖新 pending'
  );

  const retrySuccess = adapterWith([
    createResponse(),
    errorWith(ERROR_CODES.RATE_LIMITED),
    pollResponse(),
  ]);
  const retryAttempt = await retrySuccess.adapter.invoke('auth.qr.create', {});
  assert.deepEqual(
    await retrySuccess.adapter.invoke('auth.qr.poll', {
      attemptId: retryAttempt.attemptId,
    }),
    { state: 'waiting_scan' }
  );
  assert.equal(retrySuccess.calls.length, 3);
  const retryFailure = adapterWith([
    createResponse(),
    errorWith(ERROR_CODES.RATE_LIMITED),
    errorWith(ERROR_CODES.NETWORK_ERROR),
  ]);
  const retryFailureAttempt = await retryFailure.adapter.invoke(
    'auth.qr.create',
    {}
  );
  await expectCode(
    retryFailure.adapter.invoke('auth.qr.poll', {
      attemptId: retryFailureAttempt.attemptId,
    }),
    ERROR_CODES.NETWORK_ERROR
  );
  assert.equal(retryFailure.calls.length, 3);
  console.log('PASS 退避：未失效时第二次 resolve 66 与 reject 映射不变');

  const scannedSequence = adapterWith([
    createResponse(),
    pollResponse(),
    pollResponse("ptuiCB('67','0','','0','synthetic','');"),
    pollResponse(),
    pollResponse("ptuiCB('67','0','','0','synthetic','');"),
  ]);
  const scannedAttempt = await scannedSequence.adapter.invoke(
    'auth.qr.create',
    {}
  );
  const scannedStates = [];
  const scannedWarnings = await captureWarnings(async () => {
    for (let index = 0; index < 4; index += 1) {
      const result = await scannedSequence.adapter.invoke('auth.qr.poll', {
        attemptId: scannedAttempt.attemptId,
      });
      scannedStates.push(result.state);
    }
  });
  assert.deepEqual(scannedStates, [
    'waiting_scan',
    'scanned',
    'waiting_scan',
    'scanned',
  ]);
  assert.deepEqual(scannedWarnings, []);
  assert.equal(fs.existsSync(sessionFile()), false);

  for (const action of ['new-create', 'logout']) {
    const staleScanned = deferred();
    const queue = [
      createResponse(),
      pollResponse("ptuiCB('67','0','','0','synthetic','');"),
      staleScanned.promise,
    ];
    if (action === 'new-create') queue.push(createResponse());
    const current = adapterWith(queue);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    assert.deepEqual(
      await current.adapter.invoke('auth.qr.poll', {
        attemptId: attempt.attemptId,
      }),
      { state: 'scanned' }
    );
    const oldPolling = current.adapter.invoke('auth.qr.poll', {
      attemptId: attempt.attemptId,
    });
    if (action === 'new-create') {
      await current.adapter.invoke('auth.qr.create', {});
    } else {
      await current.adapter.invoke('auth.logout', {});
    }
    staleScanned.resolve(
      pollResponse("ptuiCB('67','0','','0','synthetic','');")
    );
    assert.deepEqual(await oldPolling, { state: 'expired' });
    assert.equal(current.calls.length, action === 'new-create' ? 4 : 3);
    assert.equal(fs.existsSync(sessionFile()), false);
  }
  console.log('PASS 已扫描：66/67 可继续，旧67在新create/logout后仅expired');

  for (const state of ['0']) {
    const body = `ptuiCB('${state}','0','','0','synthetic','');`;
    const current = adapterWith([createResponse(), pollResponse(body)]);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    const warnings = await captureWarnings(async () => {
      await expectCode(
        current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        ERROR_CODES.PARSE_ERROR
      );
    });
    assert.equal(current.calls.length, 2);
    assert.equal(fs.existsSync(sessionFile()), false);
    assert.equal(
      warnings.includes(`[provider] qq qr poll state=${state}`),
      true
    );
    assert.equal(warnings.join(' ').includes('synthetic'), false);
    if (state === '0') {
      assert.equal(
        warnings.includes('[provider] qq qr poll check_sig=unknown'),
        true
      );
    }
  }
  const malformed = adapterWith([
    createResponse(),
    pollResponse('<html>synthetic</html>'),
  ]);
  const malformedAttempt = await malformed.adapter.invoke('auth.qr.create', {});
  const malformedWarnings = await captureWarnings(async () => {
    await expectCode(
      malformed.adapter.invoke('auth.qr.poll', {
        attemptId: malformedAttempt.attemptId,
      }),
      ERROR_CODES.PARSE_ERROR
    );
  });
  assert.deepEqual(malformedWarnings, [
    '[provider] qq qr poll parse=invalid_callback',
    '[provider] qq qr poll callback_shape dataType=string length=22 startsWithPtuiCB=false singleQuotes=0 commas=0 hasSemicolon=false firstState=non_numeric printableAsciiRatio=1',
  ]);
  assert.equal(malformedWarnings.join(' ').includes('<html>'), false);

  const structureCases = [
    {
      data: "  ptuiCB( '66','0','','0','synthetic','','extra');",
      expected:
        'dataType=string startsWithPtuiCB=true singleQuotes=14 commas=6 hasSemicolon=true firstState=66 printableAsciiRatio=1',
    },
    {
      data: 'ptuiCB("67","0","","0","synthetic","");',
      expected:
        'dataType=string startsWithPtuiCB=true singleQuotes=0 commas=5 hasSemicolon=true firstState=67 printableAsciiRatio=1',
    },
    {
      data: Buffer.from("ptuiCB('65','0','','0','synthetic','');"),
      expected:
        'dataType=buffer startsWithPtuiCB=true singleQuotes=12 commas=5 hasSemicolon=true firstState=65 printableAsciiRatio=1',
    },
    {
      data: { body: '<html>synthetic</html>', secret: 'synthetic-secret' },
      expected:
        'dataType=object startsWithPtuiCB=false singleQuotes=0 commas=0 hasSemicolon=false firstState=non_numeric printableAsciiRatio=0',
    },
    {
      data: 123,
      expected:
        'dataType=number startsWithPtuiCB=false singleQuotes=0 commas=0 hasSemicolon=false firstState=non_numeric printableAsciiRatio=0',
    },
    {
      data: Buffer.from([0, 1, 2, 65, 10, 255]),
      expected:
        'dataType=buffer startsWithPtuiCB=false singleQuotes=0 commas=0 hasSemicolon=false firstState=non_numeric printableAsciiRatio=0.33',
    },
  ];
  for (const item of structureCases) {
    const current = adapterWith([createResponse(), pollResponse(item.data)]);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    const warnings = await captureWarnings(async () => {
      await expectCode(
        current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        ERROR_CODES.PARSE_ERROR
      );
    });
    const length = Buffer.isBuffer(item.data)
      ? item.data.length
      : typeof item.data === 'string'
      ? item.data.length
      : 0;
    const expected = item.expected.replace(
      'startsWithPtuiCB',
      `length=${length} startsWithPtuiCB`
    );
    assert.equal(
      warnings[1],
      `[provider] qq qr poll callback_shape ${expected}`
    );
    assert.equal(warnings.join(' ').includes('synthetic'), false);
    assert.equal(fs.existsSync(sessionFile()), false);
  }

  for (const body of [
    "ptuiCB( '66','0','','0','二维码未失效。','')",
    "ptuiCB('66', '0','','0','二维码未失效。','')",
    "ptuiCB('66','0','','0','二维码未失效。','' )",
    "ptuiCB(  '66' , '0' , '' , '0' , '二维码未失效。' , '' )",
  ]) {
    const current = adapterWith([createResponse(), pollResponse(body)]);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    const warnings = await captureWarnings(async () => {
      assert.deepEqual(
        await current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        { state: 'waiting_scan' }
      );
    });
    assert.deepEqual(warnings, []);
    assert.equal(warnings.join(' ').includes('invalid_callback'), false);
  }

  const quiet = adapterWith([createResponse(), pollResponse()]);
  const quietAttempt = await quiet.adapter.invoke('auth.qr.create', {});
  const quietWarnings = await captureWarnings(async () => {
    assert.deepEqual(
      await quiet.adapter.invoke('auth.qr.poll', {
        attemptId: quietAttempt.attemptId,
      }),
      { state: 'waiting_scan' }
    );
  });
  assert.deepEqual(quietWarnings, []);

  const nonNumeric = adapterWith([
    createResponse(),
    pollResponse("ptuiCB('abc','0','','0','synthetic','');"),
  ]);
  const nonNumericAttempt = await nonNumeric.adapter.invoke(
    'auth.qr.create',
    {}
  );
  const nonNumericWarnings = await captureWarnings(async () => {
    await expectCode(
      nonNumeric.adapter.invoke('auth.qr.poll', {
        attemptId: nonNumericAttempt.attemptId,
      }),
      ERROR_CODES.PARSE_ERROR
    );
  });
  assert.deepEqual(nonNumericWarnings, [
    '[provider] qq qr poll state=non_numeric',
  ]);

  const expired = adapterWith([
    createResponse(),
    pollResponse("ptuiCB('65','二维码已失效','','0','synthetic','');"),
  ]);
  const expiredAttempt = await expired.adapter.invoke('auth.qr.create', {});
  assert.deepEqual(
    await expired.adapter.invoke('auth.qr.poll', {
      attemptId: expiredAttempt.attemptId,
    }),
    { state: 'expired' }
  );
  assert.equal(fs.existsSync(sessionFile()), false);

  const readyUrl =
    'https://ssl.ptlogin2.qq.com/check_sig?uin=synthetic-uin&token=synthetic-token';
  const ready = adapterWith([
    createResponse(),
    pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
    {
      status: 302,
      headers: {
        'set-cookie': ['synthetic-cookie'],
        location:
          'https://graph.qq.com/oauth2.0/login_jump?code=synthetic-code',
      },
      data: '<html>synthetic-body</html>',
    },
    {
      status: 302,
      headers: { location: 'https://evil.example/third?token=never' },
      data: '<meta http-equiv="refresh" content="0;url=https://evil.example/body">',
    },
  ]);
  const readyAttempt = await ready.adapter.invoke('auth.qr.create', {});
  const readyWarnings = await captureWarnings(async () => {
    await expectCode(
      ready.adapter.invoke('auth.qr.poll', {
        attemptId: readyAttempt.attemptId,
      }),
      ERROR_CODES.UPSTREAM_ERROR
    );
  });
  assert.equal(
    readyWarnings.includes('[provider] qq qr poll check_sig=ready arg=3'),
    true
  );
  assert.equal(readyWarnings.join(' ').includes(readyUrl), false);
  assert.equal(readyWarnings.join(' ').includes('synthetic-uin'), false);
  assert.equal(readyWarnings.join(' ').includes('synthetic-token'), false);
  assert.equal(
    readyWarnings.includes(
      '[provider] qq qr poll check_sig_http status=302 set_cookie=present location=oauth_login_jump'
    ),
    true
  );
  assert.equal(
    readyWarnings.includes(
      '[provider] qq qr poll check_sig_body html length=27'
    ),
    true
  );
  assert.equal(ready.calls.length, 4);
  assert.equal(ready.calls[2].url, readyUrl);
  assert.equal(
    ready.calls[3].url,
    'https://graph.qq.com/oauth2.0/login_jump?code=synthetic-code'
  );
  assert.equal(ready.calls[3].config.maxRedirects, 0);
  assert.equal(ready.calls[3].config.responseType, 'text');
  assert.equal(ready.calls[3].config.validateStatus(), true);
  assert.equal(readyWarnings.join(' ').includes('never'), false);
  assert.equal(ready.calls[2].config.maxRedirects, 0);
  assert.equal(ready.calls[2].config.responseType, 'text');
  assert.equal(ready.calls[2].config.validateStatus(), true);
  assert.equal(readyWarnings.join(' ').includes('synthetic-code'), false);
  assert.equal(readyWarnings.join(' ').includes('synthetic-body'), false);
  assert.equal(readyWarnings.join(' ').includes('synthetic-cookie'), false);

  clear('qq');
  const currentCheckSigUrl =
    'https://ssl.ptlogin2.graph.qq.com/check_sig?uin=o123456&ptsigx=synthetic-signature';
  const loggedIn = adapterWith(
    [
      createResponse(),
      pollResponse(
        `ptuiCB('0','0','${currentCheckSigUrl}','0','synthetic','');`
      ),
      {
        status: 302,
        headers: {
          'set-cookie': ['p_skey=synthetic-p-skey; Domain=.qq.com; Path=/'],
          location:
            'https://graph.qq.com/oauth2.0/login_jump?client_id=100497308',
        },
        data: '',
      },
      { status: 200, headers: {}, data: 'authorized' },
      { status: 200, headers: {}, data: '<html>authorize</html>' },
      (url, data) => {
        assert.equal(url, 'https://graph.qq.com/oauth2.0/authorize');
        const form = new URLSearchParams(data);
        let gTk = 5381;
        for (const character of 'synthetic-p-skey') {
          gTk += (gTk << 5) + character.charCodeAt(0);
        }
        assert.equal(form.get('g_tk'), String(gTk & 0x7fffffff));
        assert.equal(form.get('client_id'), '100497308');
        assert.equal(form.get('response_type'), 'code');
        assert.equal(form.get('scope'), 'get_user_info,get_app_friends');
        assert.equal(form.get('from_ptlogin'), '1');
        assert.equal(form.get('src'), '1');
        assert.equal(form.get('update_auth'), '1');
        assert.equal(form.get('openapi'), '1010_1030');
        assert.equal(form.get('auth_time') !== '', true);
        assert.match(form.get('ui'), /^[a-f0-9-]{36}$/);
        return {
          status: 302,
          headers: {
            location: 'https://graph.qq.com/oauth2.0/authorize?error=100046',
          },
          data: '',
        };
      },
      (url, data) => {
        assert.equal(url, 'https://graph.qq.com/oauth2.0/authorize');
        const form = new URLSearchParams(data);
        assert.equal(form.get('g_tk'), '5381');
        return {
          status: 302,
          headers: {
            location: `https://y.qq.com/portal/wx_redirect.html?login_type=1&code=synthetic-code&state=${form.get(
              'state'
            )}`,
          },
          data: '',
        };
      },
      {
        status: 200,
        data: {
          req: {
            code: 0,
            data: { musicid: '123456', musickey: 'synthetic-music-key' },
          },
        },
      },
    ],
    [{ name: 'p_skey', value: 'synthetic-p-skey' }]
  );
  const loggedInAttempt = await loggedIn.adapter.invoke('auth.qr.create', {});
  const loginWarnings = await captureWarnings(async () => {
    assert.deepEqual(
      await loggedIn.adapter.invoke('auth.qr.poll', {
        attemptId: loggedInAttempt.attemptId,
      }),
      { state: 'success' }
    );
  });
  assert.equal(loggedIn.calls.length, 8);
  assert.equal(loggedIn.calls[2].url, currentCheckSigUrl);
  assert.equal(loggedIn.calls[4].url.includes('/oauth2.0/show?'), true);
  assert.equal(
    loggedIn.calls[5].url,
    'https://graph.qq.com/oauth2.0/authorize'
  );
  assert.equal(
    loggedIn.calls[6].url,
    'https://graph.qq.com/oauth2.0/authorize'
  );
  assert.equal(loggedIn.calls[7].url, 'https://u.y.qq.com/cgi-bin/musicu.fcg');
  assert.equal(loggedIn.calls[7].data.req.param.code, 'synthetic-code');
  assert.equal(loggedIn.calls[7].data.comm.platform, 'yqq');
  assert.equal(loggedIn.calls[7].data.comm.tmeLoginType, '2');
  assert.equal(loggedIn.calls[7].data.comm.uin, '123456');
  assert.deepEqual(loggedIn.adapter.status().session, {
    known: true,
    loggedIn: true,
    state: 'logged_in',
  });
  const loggedInFile = JSON.parse(fs.readFileSync(sessionFile(), 'utf8'));
  assert.equal(loggedInFile.state, 'logged_in');
  assert.equal(
    loggedInFile.cookies.some(cookie => cookie.name === 'qqmusic_key'),
    true
  );
  assert.equal(
    loggedInFile.cookies.some(cookie => cookie.name === 'qrsig'),
    false
  );
  assert.equal(JSON.stringify(loggedInFile).includes('synthetic-code'), false);
  assert.equal(loginWarnings.join(' ').includes('synthetic-signature'), false);
  assert.equal(loginWarnings.join(' ').includes('synthetic-music-key'), false);

  loggedIn.queue.push({
    status: 200,
    data: {
      req_0: {
        code: 0,
        data: {
          info: {
            uin: '123456',
            nick: '合成 QQ 用户',
            logo: 'https://example.invalid/qq-avatar.jpg',
          },
        },
      },
    },
  });
  assert.deepEqual(await loggedIn.adapter.invoke('user.profile', {}), {
    userId: '123456',
    uid: 'qq:123456',
    source: 'qq',
    nickname: '合成 QQ 用户',
    avatarUrl: 'https://example.invalid/qq-avatar.jpg',
  });
  assert.equal(
    loggedIn.calls[8].data.req_0.module,
    'music.UserInfo.userInfoServer'
  );
  assert.equal(loggedIn.calls[8].data.comm.uin, '123456');

  loggedIn.queue.push({
    status: 200,
    data: {
      req_0: {
        code: 0,
        data: {
          v_playlist: [{ tid: 'owned-1', dirName: '我的歌单', songNum: 7 }],
        },
      },
      req_1: {
        code: 0,
        data: {
          v_playlist: [{ tid: 'favorite-1', dirName: '我喜欢', songNum: 12 }],
        },
      },
    },
  });
  const playlists = await loggedIn.adapter.invoke('playlist.list', {
    limit: 50,
  });
  assert.deepEqual(
    playlists.map(item => ({
      id: item.id,
      name: item.name,
      count: item.trackCount,
    })),
    [
      { id: 'owned-1', name: '我的歌单', count: 7 },
      { id: 'favorite-1', name: '我喜欢', count: 12 },
    ]
  );
  assert.equal(
    loggedIn.calls[9].data.req_0.module,
    'music.musicasset.PlaylistBaseRead'
  );
  assert.equal(
    loggedIn.calls[9].data.req_1.module,
    'music.musicasset.PlaylistFavRead'
  );
  assert.equal('sin' in loggedIn.calls[9].data.req_0.param, false);
  assert.equal('ein' in loggedIn.calls[9].data.req_0.param, false);

  loggedIn.queue.push({
    status: 200,
    data: {
      req_0: {
        code: 0,
        data: {
          dirinfo: { dirName: '我的歌单', dirPicUrl: '' },
          total_song_num: 2,
          songlist: [
            { songmid: 'song-1', songname: '第一首', interval: 180 },
            { songmid: 'song-2', songname: '第二首', interval: 210 },
          ],
        },
      },
    },
  });
  const detail = await loggedIn.adapter.invoke('playlist.detail', {
    id: 'owned-1',
  });
  assert.equal(detail.playlist.id, 'owned-1');
  assert.equal(detail.playlist.trackCount, 2);
  assert.deepEqual(detail.playlist.trackIds, [
    { id: 'song-1' },
    { id: 'song-2' },
  ]);
  assert.deepEqual(
    detail.tracks.map(track => track.id),
    ['song-1', 'song-2']
  );
  assert.equal(
    loggedIn.calls[10].data.req_0.module,
    'music.srfDissInfo.DissInfo'
  );
  assert.equal(loggedIn.calls[10].data.req_0.param.song_begin, 0);

  loggedIn.queue.push({
    status: 200,
    data: {
      req_0: {
        code: 0,
        data: {
          body: {
            song: {
              list: [
                { songmid: 'search-1', songname: '搜索曲目', interval: 200 },
              ],
              totalnum: 1,
            },
          },
        },
      },
    },
  });
  const search = await loggedIn.adapter.invoke('search.tracks', {
    keywords: '搜索曲目',
    limit: 50,
    offset: 0,
  });
  assert.equal(search.total, 1);
  assert.equal(search.tracks[0].id, 'search-1');
  const searchCall = loggedIn.calls[11];
  const searchBody = searchCall.data;
  assert.equal(
    (searchBody['music.search.SearchCgiService'] || searchBody.req_0).module,
    'music.search.SearchCgiService'
  );
  assert.ok(searchCall.url.includes('musics.fcg?sign=zzc'));

  loggedIn.queue.push({
    status: 200,
    data: {
      req_0: {
        code: 0,
        data: {
          track_info: {
            id: 1001,
            mid: 'song-1',
            name: '第一首',
            interval: 180,
          },
        },
      },
    },
  });
  const trackDetail = await loggedIn.adapter.invoke('track.detail', {
    ids: ['song-1'],
  });
  assert.equal(trackDetail.tracks[0].id, 'song-1');
  assert.equal(
    loggedIn.calls[12].data.req_0.module,
    'music.pf_song_detail_svr'
  );
  assert.deepEqual(loggedIn.calls[12].data.req_0.param, {
    song_mid: 'song-1',
    song_type: 0,
  });

  loggedIn.queue.push({
    status: 200,
    data: {
      req_0: {
        code: 0,
        data: {
          v_hot: [
            {
              content_id: 'recommend-1',
              title: '推荐歌单',
              cover_url: 'https://example.invalid/recommend.jpg',
            },
          ],
        },
      },
    },
  });
  const recommendations = await loggedIn.adapter.invoke('playlist.recommend', {
    limit: 10,
  });
  assert.equal(recommendations[0].id, 'recommend-1');
  assert.equal(recommendations[0].name, '推荐歌单');
  assert.equal(
    loggedIn.calls[13].data.req_0.module,
    'playlist.HotRecommendServer'
  );

  assert.deepEqual(
    await loggedIn.adapter.invoke('auth.qr.poll', {
      attemptId: loggedInAttempt.attemptId,
    }),
    { state: 'success' }
  );
  assert.equal(loggedIn.calls.length, 14);
  clear('qq');

  const once = adapterWith([
    createResponse(),
    pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
    { status: 200, headers: {}, data: 'ok' },
    pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
  ]);
  const onceAttempt = await once.adapter.invoke('auth.qr.create', {});
  await captureWarnings(async () => {
    for (let index = 0; index < 2; index += 1) {
      await expectCode(
        once.adapter.invoke('auth.qr.poll', {
          attemptId: onceAttempt.attemptId,
        }),
        ERROR_CODES.UPSTREAM_ERROR
      );
    }
  });
  assert.equal(once.calls.filter(call => call.url === readyUrl).length, 1);

  const sevenBody = `ptuiCB('0','0','${readyUrl}','0','synthetic','','extra');`;
  const sevenProbeBody = "ptuiCB('66','0','','0','synthetic','');";
  const seven = adapterWith([
    createResponse(),
    pollResponse(sevenBody),
    { status: 200, headers: {}, data: sevenProbeBody },
  ]);
  const sevenAttempt = await seven.adapter.invoke('auth.qr.create', {});
  const sevenWarnings = await captureWarnings(async () => {
    await expectCode(
      seven.adapter.invoke('auth.qr.poll', {
        attemptId: sevenAttempt.attemptId,
      }),
      ERROR_CODES.UPSTREAM_ERROR
    );
  });
  assert.equal(seven.calls.length, 3);
  assert.equal(seven.calls[2].url, readyUrl);
  assert.equal(seven.calls[2].config.maxRedirects, 0);
  assert.equal(seven.calls[2].config.validateStatus(), true);
  assert.equal(
    sevenWarnings.includes(
      '[provider] qq qr poll check_sig_http status=200 set_cookie=absent location=none'
    ),
    true
  );
  assert.equal(
    sevenWarnings.includes(
      `[provider] qq qr poll check_sig_body ptuiCB length=${sevenProbeBody.length}`
    ),
    true
  );
  assert.equal(sevenWarnings.join(' ').includes(readyUrl), false);
  assert.equal(sevenWarnings.join(' ').includes(sevenProbeBody), false);

  for (const arg of [2, 4]) {
    const args = ['0', '0', '0', 'synthetic', '', ''];
    args[arg - 1] = readyUrl;
    const body = `ptuiCB(${args.map(value => `'${value}'`).join(',')});`;
    const current = adapterWith([
      createResponse(),
      pollResponse(body),
      { status: 200, headers: {}, data: 'ok' },
    ]);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    const warnings = await captureWarnings(async () => {
      await expectCode(
        current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        ERROR_CODES.UPSTREAM_ERROR
      );
    });
    assert.equal(current.calls.length, 3);
    assert.equal(current.calls[2].url, readyUrl);
    assert.equal(
      warnings.includes(`[provider] qq qr poll check_sig=ready arg=${arg}`),
      true
    );
  }

  const multipleUrls = adapterWith([
    createResponse(),
    pollResponse(
      `ptuiCB('0','https://example.invalid/check_sig','0','${readyUrl}','synthetic','');`
    ),
    { status: 200, headers: {}, data: 'ok' },
  ]);
  const multipleAttempt = await multipleUrls.adapter.invoke(
    'auth.qr.create',
    {}
  );
  await expectCode(
    multipleUrls.adapter.invoke('auth.qr.poll', {
      attemptId: multipleAttempt.attemptId,
    }),
    ERROR_CODES.PARSE_ERROR
  );
  assert.equal(multipleUrls.calls.length, 2);
  const duplicateUrls = adapterWith([
    createResponse(),
    pollResponse(`ptuiCB('0','${readyUrl}','${readyUrl}','0','synthetic','');`),
  ]);
  const duplicateUrlAttempt = await duplicateUrls.adapter.invoke(
    'auth.qr.create',
    {}
  );
  await expectCode(
    duplicateUrls.adapter.invoke('auth.qr.poll', {
      attemptId: duplicateUrlAttempt.attemptId,
    }),
    ERROR_CODES.PARSE_ERROR
  );
  assert.equal(duplicateUrls.calls.length, 2);

  for (const [value, expected] of [
    ['', 'arg3=empty url_args=none'],
    ['synthetic-text', 'arg3=text url_args=none'],
    [
      'https://example.invalid/check_sig?token=synthetic-secret',
      'arg3=url_other url_args=3',
    ],
  ]) {
    const args = ['0', '0', '0', 'synthetic', '', ''];
    args[2] = value;
    const body = `ptuiCB(${args.map(item => `'${item}'`).join(',')});`;
    const current = adapterWith([createResponse(), pollResponse(body)]);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    const warnings = await captureWarnings(async () => {
      await expectCode(
        current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        ERROR_CODES.PARSE_ERROR
      );
    });
    assert.equal(current.calls.length, 2);
    assert.equal(
      warnings.some(line =>
        line.startsWith(
          `[provider] qq qr poll check_sig_args ${expected} classes=`
        )
      ),
      true
    );
    if (value) assert.equal(warnings.join(' ').includes(value), false);
  }

  const emptyFragmentLocation = adapterWith([
    createResponse(),
    pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
    {
      status: 302,
      headers: { location: 'https://graph.qq.com/oauth2.0/login_jump#' },
      data: 'synthetic-body',
    },
  ]);
  const emptyFragmentAttempt = await emptyFragmentLocation.adapter.invoke(
    'auth.qr.create',
    {}
  );
  await captureWarnings(async () => {
    await expectCode(
      emptyFragmentLocation.adapter.invoke('auth.qr.poll', {
        attemptId: emptyFragmentAttempt.attemptId,
      }),
      ERROR_CODES.UPSTREAM_ERROR
    );
  });
  assert.equal(emptyFragmentLocation.calls.length, 3);
  assert.equal(emptyFragmentLocation.calls[2].url, readyUrl);

  for (const status of [
    200, 201, 300, 304, 305, 400, 403, 429, 500, 301, 302, 303, 307, 308,
  ]) {
    const redirect = [301, 302, 303, 307, 308].includes(status);
    const current = adapterWith([
      createResponse(),
      pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
      {
        status,
        headers: { location: 'https://graph.qq.com/oauth2.0/login_jump' },
        data: '<script>location="https://evil.example"</script>',
      },
      { status: 302, headers: { location: readyUrl }, data: readyUrl },
    ]);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    await captureWarnings(async () => {
      await expectCode(
        current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        [403, 429].includes(status)
          ? ERROR_CODES.RATE_LIMITED
          : ERROR_CODES.UPSTREAM_ERROR
      );
    });
    assert.equal(current.calls.length, redirect ? 4 : 3);
    assert.equal(
      current.calls.slice(2).every(call => call.config.maxRedirects === 0),
      true
    );
  }
  for (const secondHop of [false, true]) {
    const secret = 'diagnostic-secret-canary';
    const error = errorWith(ERROR_CODES.RATE_LIMITED);
    error.message = `${readyUrl}&secret=${secret}`;
    error.stack = secret;
    const queue = [
      createResponse(),
      pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
    ];
    if (secondHop)
      queue.push({
        status: 302,
        headers: { location: 'https://graph.qq.com/oauth2.0/login_jump' },
        data: secret,
      });
    queue.push(error);
    const current = adapterWith(queue);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    const warnings = await captureWarnings(async () => {
      await assert.rejects(
        current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        failure => {
          assert.equal(failure.code, ERROR_CODES.RATE_LIMITED);
          assert.equal(String(failure.stack).includes(secret), false);
          assert.equal(JSON.stringify(failure).includes(secret), false);
          return true;
        }
      );
    });
    assert.equal(current.calls.length, secondHop ? 4 : 3);
    assert.equal(warnings.join(' ').includes(secret), false);
    assert.equal(fs.existsSync(sessionFile()), false);
  }
  console.log('PASS 受限诊断：3xx白名单、至多两跳、无重试、异常秘密脱敏');

  const transport = adapterWith([
    createResponse(),
    pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
    errorWith(ERROR_CODES.NETWORK_ERROR),
  ]);
  const transportAttempt = await transport.adapter.invoke('auth.qr.create', {});
  const transportWarnings = await captureWarnings(async () => {
    await expectCode(
      transport.adapter.invoke('auth.qr.poll', {
        attemptId: transportAttempt.attemptId,
      }),
      ERROR_CODES.NETWORK_ERROR
    );
  });
  assert.equal(
    transportWarnings.includes(
      '[provider] qq qr poll check_sig_transport=network'
    ),
    true
  );
  assert.equal(transportWarnings.join(' ').includes('synthetic'), false);

  const lateProbe = deferred();
  const late = adapterWith([
    createResponse(),
    pollResponse(`ptuiCB('0','0','${readyUrl}','0','synthetic','');`),
    lateProbe.promise,
  ]);
  const lateAttempt = await late.adapter.invoke('auth.qr.create', {});
  const lateWarningsPromise = captureWarnings(async () => {
    const polling = late.adapter.invoke('auth.qr.poll', {
      attemptId: lateAttempt.attemptId,
    });
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
    assert.equal(late.calls.length, 3);
    await late.adapter.invoke('auth.logout', {});
    lateProbe.resolve({ status: 200, headers: {}, data: 'late-body' });
    assert.deepEqual(await polling, { state: 'expired' });
  });
  const lateWarnings = await lateWarningsPromise;
  assert.equal(lateWarnings.join(' ').includes('check_sig_http'), false);
  assert.equal(lateWarnings.join(' ').includes('late-body'), false);

  for (const state of ['66', '67']) {
    const body = `ptuiCB('${state}','0','','0','synthetic','','extra');`;
    const current = adapterWith([createResponse(), pollResponse(body)]);
    const attempt = await current.adapter.invoke('auth.qr.create', {});
    const warnings = await captureWarnings(async () => {
      await expectCode(
        current.adapter.invoke('auth.qr.poll', {
          attemptId: attempt.attemptId,
        }),
        ERROR_CODES.PARSE_ERROR
      );
    });
    assert.equal(current.calls.length, 2);
    assert.equal(
      warnings.includes('[provider] qq qr poll parse=invalid_callback'),
      true
    );
  }
  assert.equal(fs.existsSync(sessionFile()), false);

  for (const [status, expected] of [
    [503, '503'],
    ['invalid', 'unknown'],
  ]) {
    const response = pollResponse();
    response.status = status;
    const httpFailure = adapterWith([createResponse(), response]);
    const httpAttempt = await httpFailure.adapter.invoke('auth.qr.create', {});
    const httpWarnings = await captureWarnings(async () => {
      await expectCode(
        httpFailure.adapter.invoke('auth.qr.poll', {
          attemptId: httpAttempt.attemptId,
        }),
        ERROR_CODES.UPSTREAM_ERROR
      );
    });
    assert.deepEqual(httpWarnings, [
      `[provider] qq qr poll http_status=${expected}`,
    ]);
  }
  assert.equal(fs.existsSync(sessionFile()), false);
  console.log('PASS 未实测边界：65过期，未知0/畸形结构拒绝，67不写会话');

  const jpeg = createResponse();
  jpeg.data = Buffer.from([0xff, 0xd8, 0xff]);
  const jpegAdapter = adapterWith([jpeg]);
  const jpegResult = await jpegAdapter.adapter.invoke('auth.qr.create', {});
  assert.equal(jpegResult.qrImage.startsWith('data:image/jpeg;base64,'), true);
  const oversized = createResponse();
  oversized.data = Buffer.alloc(128 * 1024 + 1, 1);
  const oversizedAdapter = adapterWith([oversized]);
  await expectCode(
    oversizedAdapter.adapter.invoke('auth.qr.create', {}),
    ERROR_CODES.PARSE_ERROR
  );
  console.log('PASS 图片门禁：JPEG magic 可识别，超限/非法图片拒绝');

  write('qq', { state: 'logged_in', tokens: { synthetic: true } });
  const recovered = adapterWith([
    createResponse(),
    errorWith(ERROR_CODES.NETWORK_ERROR),
    pollResponse(),
  ]);
  const recoveredAttempt = await recovered.adapter.invoke('auth.qr.create', {});
  await expectCode(
    recovered.adapter.invoke('auth.qr.poll', {
      attemptId: recoveredAttempt.attemptId,
    }),
    ERROR_CODES.NETWORK_ERROR
  );
  assert.equal(recovered.adapter.status().session.state, 'logged_in');
  assert.deepEqual(
    await recovered.adapter.invoke('auth.qr.poll', {
      attemptId: recoveredAttempt.attemptId,
    }),
    { state: 'waiting_scan' }
  );
  console.log('PASS 失败恢复：网络错误不等于 expired，失败重登不清旧长期会话');
  clear('qq');

  const limited = adapterWith([
    createResponse(),
    errorWith(ERROR_CODES.RATE_LIMITED),
    errorWith(ERROR_CODES.RATE_LIMITED),
    errorWith(ERROR_CODES.RATE_LIMITED),
  ]);
  const limitedAttempt = await limited.adapter.invoke('auth.qr.create', {});
  await expectCode(
    limited.adapter.invoke('auth.qr.poll', {
      attemptId: limitedAttempt.attemptId,
    }),
    ERROR_CODES.RATE_LIMITED
  );
  assert.equal(limited.calls.length, 4);
  const unauthorized = adapterWith([
    createResponse(),
    errorWith(ERROR_CODES.SESSION_EXPIRED),
  ]);
  const unauthorizedAttempt = await unauthorized.adapter.invoke(
    'auth.qr.create',
    {}
  );
  await expectCode(
    unauthorized.adapter.invoke('auth.qr.poll', {
      attemptId: unauthorizedAttempt.attemptId,
    }),
    ERROR_CODES.UPSTREAM_ERROR
  );
  assert.equal(fs.existsSync(sessionFile()), false);
  console.log(
    'PASS 风控边界：限流最多 2 次退避重试，未实测 401 不伪造 SESSION_EXPIRED'
  );

  write('qq', { state: 'expired' });
  const lifecycle = adapterWith([createResponse()]);
  assert.deepEqual(lifecycle.adapter.status().session, {
    known: true,
    loggedIn: false,
    state: 'expired',
  });
  const logoutAttempt = await lifecycle.adapter.invoke('auth.qr.create', {});
  assert.deepEqual(await lifecycle.adapter.invoke('auth.logout', {}), {
    ok: true,
  });
  assert.deepEqual(await lifecycle.adapter.invoke('auth.logout', {}), {
    ok: true,
  });
  assert.deepEqual(
    await lifecycle.adapter.invoke('auth.qr.poll', {
      attemptId: logoutAttempt.attemptId,
    }),
    { state: 'expired' }
  );
  assert.equal(lifecycle.adapter.status().session.state, 'logged_out');
  await expectCode(
    lifecycle.adapter.invoke('user.profile', {}),
    ERROR_CODES.NOT_LOGGED_IN
  );
  await expectCode(
    lifecycle.adapter.invoke('playlist.list', { limit: 50 }),
    ERROR_CODES.NOT_LOGGED_IN
  );
  write('qq', { state: 'logged_in', tokens: { musicid: '123456' } });
  const play = adapterWith([
    {
      status: 200,
      data: {
        req_0: {
          code: 0,
          data: {
            sip: ['http://audio.qq.test/'],
            midurlinfo: [
              { purl: '' },
              { purl: 'C400syntheticmedia.m4a?token=test' },
            ],
          },
        },
      },
    },
  ]);
  const playUrl = await play.adapter.invoke('track.playUrl', {
    id: 'synthetic',
    mediaMid: 'syntheticmedia',
  });
  assert.match(
    playUrl.url,
    /^https:\/\/audio\.qq\.test\/C400syntheticmedia\.m4a/
  );
  assert.equal(play.calls[0].data.req_0.param.songmid[0], 'synthetic');
  // 上游 vkey 只给“请求列表里排第一且自己有的”文件签发 purl，
  // 因此音质按档位逐个请求：这里第一档是 M500。
  assert.deepEqual(play.calls[0].data.req_0.param.filename, [
    'M500syntheticmedia.mp3',
  ]);
  assert.equal(play.calls[0].data.req_0.param.uin, '123456');
  console.log('PASS 生命周期：同步三态、logout 幂等清本地、播放请求遵守登录态');

  const user = mapUser(readonlyFixture.user);
  assert.deepEqual(user, {
    userId: 'synthetic-user',
    uid: 'qq:synthetic-user',
    source: 'qq',
    nickname: '合成用户',
    avatarUrl: 'https://example.invalid/avatar.jpg',
  });
  const track = mapTrack(readonlyFixture.track);
  assert.equal(track.id, 'synthetic-songmid');
  assert.equal(track.uid, 'qq:synthetic-songmid');
  assert.equal(track.dt, 123000);
  assert.equal(track.playable, false);
  assert.deepEqual(track.privilege, { pl: 0, st: 0, fee: 0 });
  assert.equal(track.al.id, 'synthetic-albummid');
  assert.equal(
    mapTrack({ ...readonlyFixture.track, file: { media_mid: 'file-mid' } })
      .mediaMid,
    'file-mid'
  );
  assert.equal(track.ar[0].id, 'synthetic-singer-mid');
  const playlist = mapPlaylist(readonlyFixture.playlist);
  assert.equal(playlist.uid, 'qq:synthetic-playlist');
  assert.equal(playlist.trackCount, 1);
  assert.equal(mapPlaylist({}).trackCount, null);
  assert.equal(mapSearchPage(readonlyFixture.search).total, 1);
  assert.equal(mapSearchPage({}).total, null);
  assert.equal(
    mapPlaylistDetail({
      playlist: readonlyFixture.playlist,
      tracks: [readonlyFixture.track],
    }).tracks[0].id,
    'synthetic-songmid'
  );
  assert.equal(mapTrackList([readonlyFixture.track]).tracks.length, 1);
  console.log(
    'PASS 合成只读映射：字符串 songmid、NCM-shape、未知 total/trackCount=null'
  );

  // 未登录 QQ 公共浏览：游客请求使用独立 autoPersist:false 内存 client，不碰 qq.json，不串登录态
  write('qq', {
    cookies: [
      { name: 'qqmusic_key', value: 'stale-key', domain: 'qq.com', path: '/' },
    ],
    tokens: { musicid: '999999' },
    state: 'logged_out',
  });
  const beforeGuestBytes = fs.readFileSync(sessionFile(), 'utf8');
  const guestQueue = [
    {
      status: 200,
      data: {
        req_0: {
          code: 0,
          data: {
            v_hot: [
              {
                content_id: 12345,
                title: '游客可见推荐歌单',
                cover: 'https://qpic.test/cover.jpg',
              },
            ],
          },
        },
      },
    },
    {
      status: 200,
      data: {
        'music.search.SearchCgiService': {
          code: 0,
          data: {
            meta: { sum: 88 },
            body: {
              song: {
                list: [
                  {
                    mid: 'qq-song-mid',
                    name: 'QQ搜索歌',
                    interval: 200,
                    singer: [{ mid: 's1', name: 'QQ歌手' }],
                    album: { mid: 'al1', name: 'QQ专辑' },
                    file: { media_mid: 'media-1' },
                  },
                ],
              },
            },
          },
        },
      },
    },
    { status: 401, data: {} },
  ];
  const guest = adapterWith(guestQueue);
  const guestRecs = await guest.adapter.invoke('playlist.recommend', {
    limit: 10,
  });
  assert.equal(guestRecs.length, 1);
  assert.equal(guestRecs[0].id, '12345');
  assert.equal(guestRecs[0].name, '游客可见推荐歌单');
  assert.equal(guestRecs[0].source, 'qq');
  assert.equal(guest.calls[0].data.comm.uin, '0');

  const guestSearch = await guest.adapter.invoke('search.tracks', {
    keywords: 'QQ',
    limit: 20,
    offset: 0,
  });
  assert.equal(guestSearch.total, 88);
  assert.equal(guestSearch.tracks[0].id, 'qq-song-mid');
  assert.equal(guestSearch.tracks[0].uid, 'qq:qq-song-mid');
  assert.equal(guestSearch.tracks[0].source, 'qq');
  assert.equal(guest.calls[1].data.comm.uin, '0');
  assert.ok(guest.calls[1].url.includes('musics.fcg?sign=zzc'));
  assert.equal(
    guest.calls[1].config.headers['User-Agent'],
    'QQMusic 14090508(android 12)'
  );
  // 两次游客公共请求复用同一个内存 client，且只创建 autoPersist:false client（推荐 + 搜索）
  const guestClients = guest.clientOptions.filter(
    o => o && o.autoPersist === false
  );
  assert.equal(guestClients.length, 1);

  const callsBeforeProtected = guest.calls.length;
  for (const [action, params] of [
    ['playlist.list', { limit: 20 }],
    ['user.profile', {}],
  ]) {
    await expectCode(
      guest.adapter.invoke(action, params),
      ERROR_CODES.NOT_LOGGED_IN
    );
  }
  assert.equal(
    guest.calls.length,
    callsBeforeProtected,
    '需登录接口在游客态绝不发 HTTP 请求'
  );

  await expectCode(
    guest.adapter.invoke('playlist.recommend', { limit: 10 }),
    ERROR_CODES.UPSTREAM_ERROR
  );
  assert.equal(fs.readFileSync(sessionFile(), 'utf8'), beforeGuestBytes);
  assert.equal(sessionFileExistsNonEmpty(), true);

  // track.detail 只读游客可用：复用同一个 autoPersist:false 内存 guest client，uin='0'，不改 qq.json
  guest.queue.push(
    {
      status: 200,
      data: {
        req_0: {
          code: 0,
          data: { track_info: { id: 11, mid: 'qqsongmid1', name: '游客曲1' } },
        },
      },
    },
    {
      status: 200,
      data: {
        req_0: {
          code: 0,
          data: { track_info: { id: 12, mid: 'qqsongmid2', name: '游客曲2' } },
        },
      },
    }
  );
  const guestDetail = await guest.adapter.invoke('track.detail', {
    ids: ['qqsongmid1', 'qqsongmid2'],
  });
  assert.deepEqual(
    guestDetail.tracks.map(t => t.id),
    ['qqsongmid1', 'qqsongmid2']
  );
  for (const call of guest.calls.slice(callsBeforeProtected + 1)) {
    assert.equal(call.data.comm.uin, '0');
    assert.deepEqual(call.data.req_0.param.song_type, 0);
  }
  assert.equal(
    guest.clientOptions.filter(o => o && o.autoPersist === false).length,
    1
  );
  assert.equal(fs.readFileSync(sessionFile(), 'utf8'), beforeGuestBytes);

  // 游客免费曲播放地址（zzcSign PC 协议）：有 purl 返回 https 链接，VIP 空 purl 抛 NO_PLAY_URL，会话文件零改动
  const guestPlayOk = adapterWith([
    {
      status: 200,
      data: {
        'vkey.GetVkeyServer': {
          code: 0,
          data: {
            sip: ['http://aqqmusic.tc.qq.com/'],
            midurlinfo: [{ purl: 'M500fm1.mp3?vkey=guesttoken' }],
          },
        },
      },
    },
  ]);
  const freeUrl = await guestPlayOk.adapter.invoke('track.playUrl', {
    id: 'qqsongmid',
    mediaMid: 'fm1',
  });
  assert.equal(
    freeUrl.url,
    'https://aqqmusic.tc.qq.com/M500fm1.mp3?vkey=guesttoken'
  );
  assert.ok(guestPlayOk.calls[0].url.includes('musics.fcg?sign=zzc'));
  assert.equal(guestPlayOk.calls[0].data.comm.uin, '0');
  assert.equal(guestPlayOk.clientOptions[0]?.autoPersist, false);

  // 音质按档位逐个请求：standard 档先 M500 再 C400，两档都空才判无可用地址
  const guestPlayVip = adapterWith([
    {
      status: 200,
      data: {
        'vkey.GetVkeyServer': {
          code: 0,
          data: {
            sip: ['http://aqqmusic.tc.qq.com/'],
            midurlinfo: [{ purl: '' }],
          },
        },
      },
    },
    {
      status: 200,
      data: {
        'vkey.GetVkeyServer': {
          code: 0,
          data: {
            sip: ['http://aqqmusic.tc.qq.com/'],
            midurlinfo: [{ purl: '' }],
          },
        },
      },
    },
  ]);
  await expectCode(
    guestPlayVip.adapter.invoke('track.playUrl', { id: 'qqsongmid' }),
    ERROR_CODES.NO_PLAY_URL
  );
  assert.equal(fs.readFileSync(sessionFile(), 'utf8'), beforeGuestBytes);

  // 已登录搜索仍带真实 uin 并使用非游客 client（可持久 Cookie）
  write('qq', { state: 'logged_in', tokens: { musicid: '123456' } });
  const loggedSearch = adapterWith([
    {
      status: 200,
      data: {
        'music.search.SearchCgiService': {
          code: 0,
          data: { meta: { sum: 1 }, body: { song: { list: [] } } },
        },
      },
    },
  ]);
  const ls = await loggedSearch.adapter.invoke('search.tracks', {
    keywords: 'test',
  });
  assert.equal(ls.total, 1);
  assert.equal(loggedSearch.calls[0].data.comm.uin, '123456');
  assert.notEqual(loggedSearch.clientOptions[0]?.autoPersist, false);

  // 搜索临时上游错误自动重试：首次业务码非零失败后换 searchid 重试成功
  write('qq', { state: 'logged_out', cookies: [], tokens: null });
  const retryAdapter = adapterWith([
    {
      status: 200,
      data: {
        'music.search.SearchCgiService': { code: 1001, data: {} },
      },
    },
    {
      status: 200,
      data: {
        'music.search.SearchCgiService': {
          code: 0,
          data: { meta: { sum: 7 }, body: { song: { list: [] } } },
        },
      },
    },
  ]);
  const retried = await retryAdapter.adapter.invoke('search.tracks', {
    keywords: 'retry-test',
  });
  assert.equal(retried.total, 7);
  assert.equal(retryAdapter.calls.length, 2);
  const sid0 =
    retryAdapter.calls[0].data['music.search.SearchCgiService'].param.searchid;
  const sid1 =
    retryAdapter.calls[1].data['music.search.SearchCgiService'].param.searchid;
  assert.notEqual(sid0, sid1);

  // 限流（HTTP 429）不重试，立即报错退出
  const rateAdapter = adapterWith([
    { status: 429, data: {} },
    {
      status: 200,
      data: {
        'music.search.SearchCgiService': {
          code: 0,
          data: { meta: { sum: 1 }, body: { song: { list: [] } } },
        },
      },
    },
  ]);
  await expectCode(
    rateAdapter.adapter.invoke('search.tracks', { keywords: 'rate-test' }),
    ERROR_CODES.RATE_LIMITED
  );
  assert.equal(rateAdapter.calls.length, 1);
  console.log(
    'PASS QQ 游客公共浏览：推荐/搜索免登录、会话零落盘、需登录接口拦截且不串平台、临时错误重试与限流熔断'
  );
}

run()
  .then(() =>
    console.log(
      'PASS qq-adapter-p1：匿名与合成 fixture 全部通过；真实账号门禁未执行'
    )
  )
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

#!/usr/bin/env node
/**
 * U-010 脱敏检查：静态扫描 provider 相关源码的日志调用，确认不会把 cookie/token 等敏感值写进日志。
 * 对应 02 §F.3「脱敏检查：grep 新增代码 console，确认无 cookie/token 明文」与 §B.2。
 * 同时执行 §G.6 合成样例、检测器负控制与文本扫描，不引入 eslint 插件。
 *
 * 用法（项目根目录）：
 *   node --experimental-default-type=module scripts/check-redaction.mjs
 *   node --experimental-default-type=module scripts/check-redaction.mjs --verbose
 *
 * 扫描范围：src/electron/providers/**\/*.js、src/services/music/**\/*.js
 * 判定：日志调用（console.* / logger.* / log(...)）的参数里出现敏感标识符 → FAIL 并给出 文件:行号。
 * 白名单（避免误报）：注释行；被 redact(...) 包裹的表达式；单/双引号字符串与模板静态文本
 *   （那只是文案、不是值插值）；types.js 的 typedef 行。
 * 退出码：0 = 无命中；1 = 有命中或扫描不到文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INLINE_KEYS,
  redact,
  SENSITIVE_KEY,
} from '../src/electron/providers/sessionStore.js';

const ROOTS = ['src/electron/providers', 'src/services/music'];

/** 日志调用：console.xxx( / logger.xxx( / electronLog.xxx( / log( */
const LOG_CALL_RE =
  /\b(?:console|logger|electronLog|log)(?:\s*\.\s*[A-Za-z_$][\w$]*)?\s*\(/;

// 表达式标识符逐个复用生产键规则，避免扫描清单与 redact 漂移及普通文本误报
const EXPRESSION_IDENTIFIER_RE = /[A-Za-z_$][\w$]*/g;

const blank = ch => (ch === '\n' ? '\n' : ' ');

// 仅 obj['key'] / obj["key"] 保留静态键；['key'] 数组字面量与普通文案仍遮蔽
function isStaticMemberKey(text, quoteIndex) {
  let open = quoteIndex - 1;
  while (open >= 0 && /\s/.test(text[open])) open -= 1;
  if (text[open] !== '[') return false;
  let owner = open - 1;
  while (owner >= 0 && /\s/.test(text[owner])) owner -= 1;
  if (!/[A-Za-z0-9_$\])]/.test(text[owner] || '')) return false;

  let close = quoteIndex + 1;
  const quote = text[quoteIndex];
  while (close < text.length) {
    if (text[close] === '\\') close += 2;
    else if (text[close++] === quote) break;
  }
  while (close < text.length && /\s/.test(text[close])) close += 1;
  return text[close] === ']';
}

/**
 * 把"字面量静态文本"替换成空格（保持长度与换行，偏移量不变），只留下真正会被求值的表达式。
 * 目的：console.log('cookie 缺失') 这类纯文案不算泄漏，console.log(`c=${cookie}`) 才要报。
 */
function maskStatic(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const preserveKey = isStaticMemberKey(text, i);
      out += blank(ch);
      i += 1;
      while (i < text.length && text[i] !== ch) {
        if (text[i] === '\\' && i + 1 < text.length) {
          out += blank(text[i]) + blank(text[i + 1]);
          i += 2;
        } else {
          out += preserveKey ? text[i] : blank(text[i]);
          i += 1;
        }
      }
      if (i < text.length) {
        out += blank(text[i]);
        i += 1;
      }
      continue;
    }
    if (ch === '`') {
      out += blank(ch);
      i += 1;
      while (i < text.length && text[i] !== '`') {
        if (text[i] === '\\' && i + 1 < text.length) {
          out += blank(text[i]) + blank(text[i + 1]);
          i += 2;
          continue;
        }
        // 模板里的 ${...} 是值插值，保留；其余静态文本清空
        if (text[i] === '$' && text[i + 1] === '{') {
          out += '  ';
          i += 2;
          let depth = 1;
          while (i < text.length && depth > 0) {
            if (text[i] === '{') depth += 1;
            else if (text[i] === '}') {
              depth -= 1;
              if (depth === 0) {
                out += blank(text[i]);
                i += 1;
                break;
              }
            }
            out += text[i];
            i += 1;
          }
          continue;
        }
        out += blank(text[i]);
        i += 1;
      }
      if (i < text.length) {
        out += blank(text[i]);
        i += 1;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function lineStartsOf(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

/** 偏移量 → 1-based 行号（二分） */
function lineOf(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** 从 '(' 开始找配对的 ')'（日志调用可能跨多行，不能只看第一行） */
function findCallEnd(masked, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < masked.length; i += 1) {
    if (masked[i] === '(') depth += 1;
    else if (masked[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return masked.length - 1;
}

/** 该偏移是否落在某个 redact(...) 的括号范围内（脱敏函数的入参是被允许的） */
function insideRedact(maskedCall, index) {
  const re = /\bredact\s*\(/g;
  let m;
  while ((m = re.exec(maskedCall))) {
    const open = m.index + m[0].length - 1;
    const close = findCallEnd(maskedCall, open);
    if (index > open && index < close) return true;
  }
  return false;
}

function isCommentLine(line) {
  const t = line.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

/**
 * 扫描一段源码文本。
 * @returns {{calls: Array<{line:number, violations:number}>, violations: Array<object>}}
 */
export function scanText(text, file = '<text>') {
  const masked = maskStatic(text);
  const starts = lineStartsOf(text);
  const lines = text.split('\n');
  const calls = [];
  const violations = [];
  let re = new RegExp(LOG_CALL_RE.source, 'g');
  let m;
  while ((m = re.exec(masked))) {
    const open = masked.indexOf('(', m.index);
    const end = findCallEnd(masked, open);
    const callStart = m.index;
    const callText = text.slice(callStart, end + 1);
    const maskedCall = masked.slice(callStart, end + 1);
    const line = lineOf(starts, callStart);
    const callViolations = [];

    const sre = new RegExp(EXPRESSION_IDENTIFIER_RE.source, 'g');
    let sm;
    while ((sm = sre.exec(maskedCall))) {
      if (!SENSITIVE_KEY.test(sm[0])) continue;
      const abs = callStart + sm.index;
      const hitLine = lineOf(starts, abs);
      const srcLine = lines[hitLine - 1] || '';
      const isTypedef = /@typedef|@property/.test(srcLine);
      if (isCommentLine(srcLine)) continue;
      if (isTypedef) continue;
      if (insideRedact(maskedCall, sm.index)) continue;
      callViolations.push({
        file,
        line: hitLine,
        token: sm[0],
        snippet: srcLine.trim(),
      });
    }

    calls.push({
      file,
      line,
      endLine: lineOf(starts, end),
      violations: callViolations.length,
      text: callText,
    });
    callViolations.forEach(v => violations.push(v));
    re.lastIndex = end + 1; // 跳过整个调用，避免把续行重复计数
  }
  return { calls, violations };
}

function listJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listJsFiles(full, out);
    else if (/\.(js|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const REDACTION_KEYS = INLINE_KEYS.split('|');

/** §G.6 合成样例：只报告键/形式，不打印样例秘密或处理结果。 */
function redactionSampleFailures(redactor) {
  const failures = [];
  const secret = 'synthetic-secret-for-redaction-check';
  for (const key of REDACTION_KEYS) {
    const objectValue = redactor({ [key]: secret });
    if (
      !objectValue ||
      objectValue[key] !== '***' ||
      JSON.stringify(objectValue).includes(secret)
    ) {
      failures.push(`${key}:object`);
    }
    const jsonValue = redactor(JSON.stringify({ [key]: secret }));
    if (typeof jsonValue !== 'string' || jsonValue.includes(secret)) {
      failures.push(`${key}:json`);
    }
    const pairValue = redactor(`${key}=${secret}`);
    if (typeof pairValue !== 'string' || pairValue.includes(secret)) {
      failures.push(`${key}:key=value`);
    }
  }
  const bearer = redactor(`Authorization: Bearer ${secret}`);
  if (typeof bearer !== 'string' || bearer.includes(secret)) {
    failures.push('authorization:Bearer');
  }
  return failures;
}

function parseArgs(argv) {
  const opts = { verbose: false, help: false };
  for (const arg of argv) {
    if (arg === '--verbose' || arg === '-v') opts.verbose = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
  }
  return opts;
}

function usage() {
  console.log(`
用法: node --experimental-default-type=module scripts/check-redaction.mjs [options]

  --verbose, -v   额外打印每个日志调用的完整代码片段
  --help, -h      显示本帮助

扫描范围: ${ROOTS.join('、')}
`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return 0;
  }

  console.log(`Node ${process.version}：§G.6 样例与检测器负控制`);
  const sampleFailures = redactionSampleFailures(redact);
  const brokenRedactorFailures = redactionSampleFailures(value => value);
  const safeLog = scanText(
    'console.log(`token=${redact(token)}`);',
    '<safe-redacted-log>'
  );
  const safeStaticText = scanText(
    "console.log('sign/token 缺失', assignment);",
    '<safe-static-text>'
  );
  const detectorFailures = [];
  if (brokenRedactorFailures.length === 0) {
    detectorFailures.push('样例断言未识别原样返回秘密的坏 redactor');
  }
  for (const key of REDACTION_KEYS) {
    const direct = scanText(`console.log(${key});`, '<direct-sensitive>');
    const interpolated = scanText(
      'console.log(`value=${' + key.toUpperCase() + '}`);',
      '<interpolated-sensitive>'
    );
    const singleMember = scanText(
      `console.log(session['${key}']);`,
      '<single-member-sensitive>'
    );
    const doubleMember = scanText(
      `console.log(session["${key.toUpperCase()}"]);`,
      '<double-member-sensitive>'
    );
    if (direct.violations.length === 0) {
      detectorFailures.push(`${key}:direct`);
    }
    if (interpolated.violations.length === 0) {
      detectorFailures.push(`${key}:template`);
    }
    if (singleMember.violations.length === 0) {
      detectorFailures.push(`${key}:single-member`);
    }
    if (doubleMember.violations.length === 0) {
      detectorFailures.push(`${key}:double-member`);
    }
  }
  const nestedMembers = scanText(
    'console.log(session[\'qrsig\'].nested["P_UIN"]);',
    '<nested-member-sensitive>'
  );
  const safeMember = scanText(
    "console.log(redact(session['qrsig']));",
    '<safe-redacted-member>'
  );
  const mixedMembers = scanText(
    'console.log(redact(session[\'qrsig\']), session["P_UIN"]);',
    '<mixed-member-sensitive>'
  );
  const arrayLiterals = scanText(
    "console.log(['qrsig'], \"P_UIN\", 'sign');",
    '<safe-array-literals>'
  );
  if (nestedMembers.violations.length !== 2) {
    detectorFailures.push('嵌套成员静态键未被完整识别');
  }
  if (safeMember.violations.length !== 0) {
    detectorFailures.push('成员访问的 redact(...) 安全日志被误报');
  }
  if (mixedMembers.violations.length !== 1) {
    detectorFailures.push('同一日志其它未脱敏成员参数未命中');
  }
  if (arrayLiterals.violations.length !== 0) {
    detectorFailures.push('数组字面量或普通静态文案被误报');
  }
  if (safeLog.violations.length !== 0) {
    detectorFailures.push('源码扫描误报 redact(...) 安全日志');
  }
  if (safeStaticText.violations.length !== 0) {
    detectorFailures.push('源码扫描误报静态文案或普通标识符');
  }
  if (sampleFailures.length || detectorFailures.length) {
    sampleFailures.forEach(item =>
      console.error(`  [FAIL] redact 样例 ${item}`)
    );
    detectorFailures.forEach(item => console.error(`  [FAIL] ${item}`));
    return 1;
  }
  console.log(
    `  [PASS] ${REDACTION_KEYS.length} 类键 × 对象/JSON/key=value + Bearer；坏 redactor 与故意泄漏均被负控制识别`
  );

  const files = [];
  for (const root of ROOTS) {
    if (!fs.existsSync(root)) {
      console.log(`  [WARN] 目录不存在，跳过：${root}`);
      continue;
    }
    listJsFiles(root, files);
  }
  if (files.length === 0) {
    console.error('未找到任何待扫描文件（请在项目根目录运行）');
    return 1;
  }

  console.log('== 脱敏检查（日志调用中的敏感标识符）==');
  console.log(`扫描文件 ${files.length} 个: ${files.join(', ')}`);

  const allViolations = [];
  let callCount = 0;
  for (const file of files.sort()) {
    const text = fs.readFileSync(file, 'utf8');
    const { calls, violations } = scanText(text, file);
    callCount += calls.length;
    for (const call of calls) {
      console.log(
        `  [${call.violations === 0 ? 'PASS' : 'FAIL'}] ${file}:${call.line}${
          call.endLine > call.line ? `-${call.endLine}` : ''
        } 日志调用`
      );
      if (opts.verbose) {
        console.log(call.text.replace(/^/gm, '        | '));
      }
    }
    violations.forEach(v => allViolations.push(v));
  }

  console.log(
    `\n日志调用 ${callCount} 处，敏感值插值命中 ${allViolations.length} 处`
  );
  if (allViolations.length === 0) {
    console.log('PASS check-redaction：未发现敏感标识符被写入日志');
    return 0;
  }
  console.log(
    'FAIL check-redaction：以下日志调用会输出敏感值，请用 redact() 包裹或改为只打码值：'
  );
  allViolations.forEach(v =>
    console.log(`  ${v.file}:${v.line}  (命中 "${v.token}")  ${v.snippet}`)
  );
  return 1;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  process.exit(main());
}

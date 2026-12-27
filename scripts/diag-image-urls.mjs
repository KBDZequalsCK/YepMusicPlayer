#!/usr/bin/env node
/**
 * U-001 取证脚本：抽样真实封面/头像地址，验证 H1（?param= 撞已有 query）、H2（空值拼接）、H3（写死老地址）。
 * 零依赖（Node 22 自带 fetch），不写任何文件。
 *
 * 用法：
 *   node --experimental-default-type=module scripts/diag-image-urls.mjs
 *   node --experimental-default-type=module scripts/diag-image-urls.mjs --limit 50
 *   node --experimental-default-type=module scripts/diag-image-urls.mjs --urls samples.txt
 *
 * 注意：默认从本地网易云 API（http://127.0.0.1:10754）匿名接口取样，会发出较多外网 HEAD 请求；
 * 服务未启动时打印提示并以 exit 0 退出（不让 CI / 其他任务卡误判失败）。
 */
import { readFileSync } from 'node:fs';
import { normalizeImageUrl } from '../src/utils/imageUrl.js';

const API_BASE = process.env.NETEASE_API_BASE || 'http://127.0.0.1:10754';
const TIMEOUT_MS = 8000;
const CONCURRENCY = 8;

// 匿名可用的取样接口（可用性【待实测】，取不到就换下一个；全部失败则提示改用 --urls）
const SAMPLE_ENDPOINTS = [
  '/personalized/newsong?limit=100',
  '/top/playlist?limit=100&order=hot',
  '/artist/top/song?id=6452',
];

const IMAGE_KEYS = new Set([
  'picUrl',
  'coverImgUrl',
  'img1v1Url',
  'avatarUrl',
  'coverUrl',
]);

function usage() {
  console.log(`
用法: node --experimental-default-type=module scripts/diag-image-urls.mjs [options]

  --limit <n>     最多取样 n 条（默认 200）
  --urls <file>   从文本文件读取待测地址（每行一条，# 开头为注释），不请求本地 API
  --api <base>    本地网易云 API 地址（默认 ${API_BASE}，也可用环境变量 NETEASE_API_BASE）
  --help          显示本帮助
`);
}

function parseArgs(argv) {
  const opts = { limit: 200, urls: '', api: API_BASE, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--limit') opts.limit = Number(argv[++i]) || 200;
    else if (arg === '--urls') opts.urls = argv[++i] || '';
    else if (arg === '--api') opts.api = argv[++i] || API_BASE;
  }
  return opts;
}

function collectImageUrls(node, out) {
  if (Array.isArray(node)) {
    node.forEach(item => collectImageUrls(item, out));
    return;
  }
  if (node && typeof node === 'object') {
    Object.entries(node).forEach(([key, value]) => {
      if (typeof value === 'string' && IMAGE_KEYS.has(key)) out.push(value);
      else collectImageUrls(value, out);
    });
  }
}

async function fetchSamples(api, limit) {
  const urls = [];
  for (const path of SAMPLE_ENDPOINTS) {
    if (urls.length >= limit) break;
    try {
      const res = await fetch(`${api}${path}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        console.log(`  ! ${path} → HTTP ${res.status}`);
        continue;
      }
      collectImageUrls(await res.json(), urls);
      console.log(`  · ${path} → 累计 ${urls.length} 条`);
    } catch (e) {
      console.log(`  ! ${path} → ${e.message}`);
    }
  }
  return urls;
}

function readUrlsFile(file) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
}

// 4 个变体：原件 / 旧代码裸拼 +param（H1 复现）/ 去 param 原图 / 归一化（https 化 + 单组 param）
function buildVariants(url) {
  return {
    original: url,
    plusParam: `${url}?param=224y224`, // 复现旧代码的裸拼（filters.js:69），用于验证 H1
    stripParam: normalizeImageUrl(url, { stripParam: true }) || url,
    normalized: normalizeImageUrl(url) || url,
  };
}

async function request(url, method) {
  const res = await fetch(url, {
    method,
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const info = {
    status: res.status,
    contentType: res.headers.get('content-type') || '',
    bytes: Number(res.headers.get('content-length')) || 0,
  };
  // GET 兜底时只看响应头，立即丢弃 body，避免把 200 张图真的下载下来
  if (res.body) await res.body.cancel().catch(() => {});
  return info;
}

async function probe(url) {
  try {
    let info = await request(url, 'HEAD');
    // 少数 CDN 不支持 HEAD（405/501），退回 GET 再判一次
    if (info.status === 405 || info.status === 501) {
      info = await request(url, 'GET');
    }
    return info;
  } catch (e) {
    return { status: 0, contentType: '', bytes: 0, error: e.message };
  }
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index], index);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
  return results;
}

function emptyStats() {
  return { 200: 0, 403: 0, 404: 0, other: 0, image: 0, total: 0, bytes: 0 };
}

function addResult(stats, result) {
  stats.total += 1;
  if (result.status === 200) stats[200] += 1;
  else if (result.status === 403) stats[403] += 1;
  else if (result.status === 404) stats[404] += 1;
  else stats.other += 1;
  if (result.contentType.startsWith('image/')) stats.image += 1;
  stats.bytes += result.bytes;
}

function ratio(hit, total) {
  if (!total) return '0.0%';
  return `${((hit / total) * 100).toFixed(1)}%`;
}

function printStats(label, stats) {
  const avgBytes = stats.total
    ? Math.round(stats.bytes / stats.total / 1024)
    : 0;
  console.log(
    `  ${label.padEnd(11)} n=${stats.total}  200=${stats[200]}  403=${
      stats[403]
    }  404=${stats[404]}  other=${stats.other}  image/*=${ratio(
      stats.image,
      stats.total
    )}  平均 ${avgBytes}KB`
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return 0;
  }

  console.log(`\n=== 图片地址取证 (limit=${opts.limit}) ===\n`);

  let samples;
  if (opts.urls) {
    console.log(`[1] 读取地址样本: ${opts.urls}`);
    samples = readUrlsFile(opts.urls);
  } else {
    console.log(`[1] 从本地 API 取样: ${opts.api}`);
    try {
      const ping = await fetch(`${opts.api}/personalized/newsong?limit=1`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!ping.ok) throw new Error(`HTTP ${ping.status}`);
    } catch (e) {
      console.log(
        `\n未检测到可用的本地网易云 API（${opts.api}）：${e.message}\n` +
          '请先启动 `yarn netease_api:run`，或用 --urls <file> 提供地址清单。本次不执行探测。\n'
      );
      return 0;
    }
    samples = await fetchSamples(opts.api, opts.limit);
  }

  // H2 只能从原始样本里看出来（空值/字符串化的 undefined|null 会被归一化吃掉，必须统计入参本身）
  const h2Hit = samples.filter(
    raw =>
      typeof raw !== 'string' ||
      ['', 'undefined', 'null'].includes(String(raw).trim())
  ).length;
  const validSamples = samples
    .filter(raw => typeof raw === 'string' && raw.trim() !== '')
    .slice(0, opts.limit);

  if (validSamples.length === 0) {
    console.log('\n未取到任何可用地址样本，跳过探测。\n');
    return 0;
  }

  console.log(`\n[2] 样本: ${validSamples.length} 条`);
  const h1Hit = validSamples.filter(url => url.includes('?')).length;
  const h3Hit = validSamples.filter(url =>
    /s4\.music\.126\.net|default_avatar|VnZiScyynLG7atLIZ2YPkw|UeTuwE7pvjBpypWLudqukA/.test(
      url
    )
  ).length;
  console.log(`  H1 命中（原串已含 ?query，裸拼会重复）: ${ratio(h1Hit, validSamples.length)}`);
  console.log(`  H2 命中（空值 / 'undefined' / 'null'）  : ${ratio(h2Hit, samples.length)}`);
  console.log(`  H3 命中（写死老图床默认图）            : ${ratio(h3Hit, validSamples.length)}`);

  console.log('\n[3] 变体探测（HEAD，失败退 GET）');
  const labels = ['original', 'plusParam', 'stripParam', 'normalized'];
  const stats = { original: emptyStats(), plusParam: emptyStats(), stripParam: emptyStats(), normalized: emptyStats() };
  const jobs = [];
  validSamples.forEach(url => {
    const variants = buildVariants(url);
    labels.forEach(label => {
      jobs.push({ label, url: variants[label] });
    });
  });

  const results = await mapLimit(jobs, CONCURRENCY, job => probe(job.url));
  results.forEach((result, index) => addResult(stats[jobs[index].label], result));

  labels.forEach(label => printStats(label, stats[label]));
  console.log('');
  return 0;
}

main()
  .then(code => process.exit(code))
  .catch(e => {
    // 取证脚本失败不应影响其他任务卡判定
    console.log(`\n取证脚本异常：${e.message}\n`);
    process.exit(0);
  });

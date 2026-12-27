/**
 * U-001 自测：normalizeImageUrl / placeholderImage 纯函数单测（零依赖，直接 node 运行）。
 * 运行：node --experimental-default-type=module tests/imageUrl.test.mjs
 */
import assert from 'node:assert/strict';
import {
  normalizeImageUrl,
  placeholderImage,
  inferImageSource,
} from '../src/utils/imageUrl.js';

let passed = 0;
const failures = [];

function check(name, actual, expected) {
  try {
    assert.strictEqual(actual, expected);
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(
      `  ✗ ${name}\n      期望: ${JSON.stringify(
        expected
      )}\n      实际: ${JSON.stringify(actual)}`
    );
  }
}

function checkIdempotent(name, raw, opts) {
  check(
    `幂等 · ${name}`,
    normalizeImageUrl(normalizeImageUrl(raw, opts), opts),
    normalizeImageUrl(raw, opts)
  );
}

const NET = 'https://p2.music.126.net/a.jpg';

console.log('\n[1] 空值 / 非字符串 → null（H2）');
check('空串', normalizeImageUrl(''), null);
check('undefined', normalizeImageUrl(undefined), null);
check('null', normalizeImageUrl(null), null);
check("字符串 'undefined'", normalizeImageUrl('undefined'), null);
check("字符串 'null'", normalizeImageUrl('null'), null);
check('纯空白', normalizeImageUrl('   '), null);
check('数字（非字符串）', normalizeImageUrl(123), null);
check('对象（非字符串）', normalizeImageUrl({}), null);

console.log('\n[2] 协议处理（H7 / 白名单）');
check(
  'http + 白名单内 → https',
  normalizeImageUrl('http://p1.music.126.net/a.jpg'),
  'https://p1.music.126.net/a.jpg'
);
check(
  'http + s4 老域名（白名单内）→ https',
  normalizeImageUrl(
    'http://s4.music.126.net/style/web2/img/default/default_avatar.jpg'
  ),
  'https://s4.music.126.net/style/web2/img/default/default_avatar.jpg'
);
check(
  'http + 白名单外 → 保留 http',
  normalizeImageUrl('http://example.com/a.jpg'),
  'http://example.com/a.jpg'
);
check(
  '协议相对 // → https:',
  normalizeImageUrl('//p1.music.126.net/a.jpg'),
  'https://p1.music.126.net/a.jpg'
);
check(
  '协议相对 // + size → https: 且带 param',
  normalizeImageUrl('//p1.music.126.net/a.jpg', { size: 224 }),
  'https://p1.music.126.net/a.jpg?param=224y224'
);

console.log('\n[3] param 处理（H1 单组 param / 脏值 / stripParam）');
check(
  'size=0 保留上游已带 param',
  normalizeImageUrl(`${NET}?param=512y512`),
  `${NET}?param=512y512`
);
check(
  '已有 param + size → 替换为单一 param',
  normalizeImageUrl(`${NET}?param=512y512`, { size: 224 }),
  `${NET}?param=224y224`
);
check(
  '无 param + size → 追加 param',
  normalizeImageUrl(NET, { size: 224 }),
  `${NET}?param=224y224`
);
check(
  '脏 param（512y512?param=224y224）+ size=0 → 删除',
  normalizeImageUrl(`${NET}?param=512y512?param=224y224`),
  NET
);
check(
  '脏 param + size → 只留一组正确 param',
  normalizeImageUrl(`${NET}?param=512y512?param=224y224`, { size: 224 }),
  `${NET}?param=224y224`
);
check('空 param → 删除', normalizeImageUrl(`${NET}?param=`), NET);
check(
  'stripParam=true → 只删不追加（重试原图）',
  normalizeImageUrl(`${NET}?param=512y512`, {
    size: 224,
    stripParam: true,
  }),
  NET
);
check(
  'stripParam=true 且 size 缺省 → 删除 param',
  normalizeImageUrl(`${NET}?param=512y512`, { stripParam: true }),
  NET
);
check(
  '其它 query 保留 + param 追加',
  normalizeImageUrl(`${NET}?foo=1`, { size: 224 }),
  `${NET}?foo=1&param=224y224`
);
check(
  '未知来源（qq）不追加尺寸参数',
  normalizeImageUrl(NET, { size: 224, source: 'qq' }),
  NET
);
check(
  '未知来源保留上游 param（宁可慢，不拼坏）',
  normalizeImageUrl(`${NET}?param=512y512`, { size: 224, source: 'qq' }),
  `${NET}?param=512y512`
);
check(
  '非方形尺寸（MV）→ 464y260，保持原始宽高比',
  normalizeImageUrl(NET, { size: 464, height: 260 }),
  `${NET}?param=464y260`
);
check(
  '非方形尺寸替换旧 param → 仍只有一组',
  normalizeImageUrl(`${NET}?param=464y464`, { size: 464, height: 260 }),
  `${NET}?param=464y260`
);

console.log('\n[4] data: / blob: / 解析失败');
const svgUri = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E';
check('data URI 原样返回', normalizeImageUrl(svgUri, { size: 224 }), svgUri);
check(
  'blob URI 原样返回',
  normalizeImageUrl('blob:http://localhost:27232/abc-1'),
  'blob:http://localhost:27232/abc-1'
);
check(
  '解析失败（含空格）→ 原样返回',
  normalizeImageUrl('not a url'),
  'not a url'
);
check(
  '解析失败（缺协议）→ 原样返回',
  normalizeImageUrl('p1.music.126.net/a.jpg'),
  'p1.music.126.net/a.jpg'
);
check(
  '占位图可安全回灌 normalize（幂等）',
  normalizeImageUrl(placeholderImage('cover'), { size: 224 }),
  placeholderImage('cover')
);

console.log('\n[5] 幂等性');
checkIdempotent('http 白名单内', 'http://p1.music.126.net/a.jpg', {});
checkIdempotent('协议相对', '//p1.music.126.net/a.jpg', { size: 224 });
checkIdempotent('已有 param + size', `${NET}?param=512y512`, { size: 224 });
checkIdempotent('脏 param', `${NET}?param=512y512?param=224y224`, {});
checkIdempotent('stripParam', `${NET}?param=512y512`, { stripParam: true });
checkIdempotent('data URI', svgUri, { size: 224 });
checkIdempotent('解析失败串', 'not a url', {});

console.log('\n[6] placeholderImage');
const cover = placeholderImage('cover');
const avatar = placeholderImage('avatar');
const mv = placeholderImage('mv');
check('默认 kind = cover', placeholderImage(), cover);
check('未知 kind 回落 cover', placeholderImage('whatever'), cover);
check(
  'data URI 前缀正确',
  cover.startsWith('data:image/svg+xml;charset=utf-8,'),
  true
);
check('三种 kind 互不相同', new Set([cover, avatar, mv]).size, 3);
check(
  '不引用任何外部图床',
  /music\.126\.net|https?:\/\/(?!www\.w3\.org)/.test(cover),
  false
);
check('输出内无未编码的 #', cover.includes('#'), false);
// 括号/引号必须被编码，否则 Cover.vue 的 `background-image: url(...)` 会被截断
check('不含圆括号与引号（可安全放进 CSS url()）', /[()'"]/.test(cover), false);
check(
  '解码后是合法 svg 根节点',
  decodeURIComponent(cover.split(',').slice(1).join(',')).startsWith('<svg'),
  true
);
check(
  '自带 viewBox（保证布局不塌）',
  decodeURIComponent(cover.split(',').slice(1).join(',')).includes('viewBox'),
  true
);

console.log(
  '\n[7] inferImageSource（来源推断，与 https 白名单同一份域名清单）'
);
check(
  'http 网易云图床 → netease',
  inferImageSource('http://p1.music.126.net/a.jpg'),
  'netease'
);
check(
  '协议相对 → netease',
  inferImageSource('//p2.music.126.net/a.jpg'),
  'netease'
);
check(
  'nosdn 图床 → netease',
  inferImageSource('https://p1.nosdn.127.net/a.jpg'),
  'netease'
);
check(
  '未知域名 → 空串（不追加尺寸）',
  inferImageSource('https://y.gtimg.cn/a.jpg'),
  ''
);
check('空值 → 空串', inferImageSource(''), '');
check('undefined → 空串', inferImageSource(undefined), '');
check('脏串 → 空串', inferImageSource('undefined'), '');
check(
  'data URI → 空串',
  inferImageSource('data:image/svg+xml;charset=utf-8,%3Csvg%3E'),
  ''
);

console.log(`\n———— 通过 ${passed} 条，失败 ${failures.length} 条 ————\n`);
if (failures.length > 0) {
  console.log('失败用例：\n  - ' + failures.join('\n  - '));
  process.exit(1);
}

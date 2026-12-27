/**
 * 图片地址归一化 + 内联占位图（全站唯一图片出口的底层，契约见 02 §5.6）。
 * 约定：不抛异常、幂等（normalize(normalize(x)) === normalize(x)）、不新增二进制资源。
 */

// 网易云图床域名清单：同时用于 (a) http→https 白名单 (b) AppImage 的来源推断，加域名只改这一处。
// 只升级/识别确认支持 https 的图床，未知域名保留原协议，避免"升级反而全挂"。
const NETEASE_IMAGE_HOSTS = ['music.126.net', 'nosdn.127.net'];

// 占位图统一灰阶半透明、无文字、无外链；preserveAspectRatio=slice 保证任意盒子下不变形、不塌陷。
// 用 hex + fill-opacity 而不是 rgba()：编码后不含圆括号，可直接塞进 CSS url()（Cover 的 shadow 用得上）。
const PLACEHOLDER_SVG = {
  cover:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">' +
    '<rect width="120" height="120" fill="#808080" fill-opacity="0.16"/>' +
    '<circle cx="60" cy="60" r="30" fill="none" stroke="#808080" stroke-opacity="0.48" stroke-width="6"/>' +
    '<circle cx="60" cy="60" r="7" fill="#808080" fill-opacity="0.48"/>' +
    '</svg>',
  avatar:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">' +
    '<rect width="120" height="120" fill="#808080" fill-opacity="0.16"/>' +
    '<circle cx="60" cy="46" r="20" fill="#808080" fill-opacity="0.48"/>' +
    '<path d="M20 112c0-22 18-36 40-36s40 14 40 36z" fill="#808080" fill-opacity="0.48"/>' +
    '</svg>',
  mv:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">' +
    '<rect width="160" height="90" fill="#808080" fill-opacity="0.16"/>' +
    '<rect x="18" y="14" width="124" height="62" rx="6" fill="none" stroke="#808080" stroke-opacity="0.48" stroke-width="5"/>' +
    '<path d="M70 30l26 15-26 15z" fill="#808080" fill-opacity="0.48"/>' +
    '</svg>',
};

function isNeteaseImageHost(hostname) {
  return NETEASE_IMAGE_HOSTS.some(
    host => hostname === host || hostname.endsWith(`.${host}`)
  );
}

/**
 * 从地址推断来源（只认网易云图床）。识别不出返回 ''，调用方不得追加尺寸参数。
 * @param {string|null|undefined} raw
 * @returns {'netease'|''}
 */
export function inferImageSource(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  try {
    const url = new URL(
      trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
    );
    return isNeteaseImageHost(url.hostname) ? 'netease' : '';
  } catch (e) {
    return '';
  }
}

/**
 * @param {string|null|undefined} raw 原始地址（允许 undefined / 空串 / http:// / 已带 ?param= / //host）
 * @param {{size?: number, height?: number, source?: string, stripParam?: boolean}} [opts]
 * @returns {string|null} 可直接用于 <img src>；null 表示无有效地址，调用方渲染占位
 */
export function normalizeImageUrl(raw, opts = {}) {
  const {
    size = 0,
    height = 0,
    source = 'netease',
    stripParam = false,
  } = opts || {};

  // R0 非字符串 / 空串 / 空白 / 字符串化的 undefined|null → null，从源头根治 H2
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === 'undefined' || trimmed === 'null') {
    return null;
  }

  // R1 data:/blob: 原样返回：占位图自身也是 data URI，不能再被二次加工
  if (/^(data|blob):/i.test(trimmed)) return raw;

  // R2 协议相对 //host → https:（根治 H7，取代原来的 slice(0,5)/slice(4) 拼法）
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;

  let url;
  try {
    url = new URL(absolute);
  } catch (e) {
    // R4 解析失败（相对路径 / 脏串）→ 原样返回，绝不抛错
    return trimmed;
  }

  // R3 仅白名单图床升级到 https
  if (url.protocol === 'http:' && isNeteaseImageHost(url.hostname)) {
    url.protocol = 'https:';
  }

  // 尺寸参数只对 http(s) 图床有意义，其它协议不碰
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return url.toString();
  }

  // R5 param 处理：先删后加，保证 URL 里只有一组 param（根治 H1）
  const params = url.searchParams;
  const param = params.get('param');
  // 历史脏值 param=512y512?param=224y224（裸拼 query 造成）或空 param：无论 size 取值一律清掉
  const isDirtyParam = param !== null && (param === '' || param.includes('?'));
  // 只有网易云来源且显式给了 size 才追加尺寸；stripParam 用于"去尺寸的原图"重试
  const wantSize = size > 0 && source === 'netease' && !stripParam;

  if (param !== null && (isDirtyParam || stripParam || wantSize)) {
    params.delete('param');
  }
  // MV 等非方图可用 height 保持 464y260 这类原始比例；缺省仍为正方形 NyN
  if (wantSize) params.set('param', `${size}y${height > 0 ? height : size}`);

  return url.toString();
}

/**
 * 内联占位图（不新增任何图片文件）。
 * @param {'cover'|'avatar'|'mv'} [kind] 未知值回落 cover
 * @returns {string} data:image/svg+xml 字符串
 */
export function placeholderImage(kind = 'cover') {
  const svg =
    typeof PLACEHOLDER_SVG[kind] === 'string'
      ? PLACEHOLDER_SVG[kind]
      : PLACEHOLDER_SVG.cover;
  // encodeURIComponent 会把 # / 引号 / 中文等编码，保证 data URI 能直接放进 <img src>
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

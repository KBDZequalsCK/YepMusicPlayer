/**
 * QQ 专辑 / 歌手详情 P1：provider 解析、action 契约同步、页面与路由接线。
 * 运行：node --experimental-vm-modules --test tests/qq-album-artist-p1.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { after } from 'node:test';
import vm from 'node:vm';
import {
  ACTION_WHITELIST,
  ERROR_CODES,
} from '../src/electron/providers/types.js';
import { createQQAdapter } from '../src/electron/providers/qq/index.js';
import { supportsAction } from '../src/services/music/capabilities.js';

const require = createRequire(import.meta.url);
const compiler = require('vue-template-compiler');

/** 在 VM 里加载视图 SFC 的 script，桩掉 provider 与子组件，返回可调用方法的 ctx */
async function mountView(relative, musicStub, routeId) {
  const source = await fs.promises.readFile(
    new URL(`../${relative}`, import.meta.url),
    'utf8'
  );
  const sfc = compiler.parseComponent(source);
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    process: { env: { IS_ELECTRON: true, NODE_ENV: 'production' } },
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  const module = new vm.SourceTextModule(sfc.script.content, {
    context,
    identifier: relative,
  });
  const stubs = {
    '@/services/music': { invokeProvider: musicStub.invokeProvider },
    '@/components/AppImage.vue': { default: {} },
    '@/components/ReadOnlyTrackList.vue': { default: {} },
  };
  await module.link(specifier => {
    if (stubs[specifier]) {
      return new vm.SyntheticModule(
        Object.keys(stubs[specifier]),
        function () {
          for (const [key, value] of Object.entries(stubs[specifier])) {
            this.setExport(key, value);
          }
        },
        { context }
      );
    }
    throw new Error(`未预期的模块依赖 ${relative} -> ${specifier}`);
  });
  await module.evaluate();
  const options = module.namespace.default;
  const ctx = {
    ...options.data(),
    $route: { params: { id: routeId } },
    $store: {
      state: { player: { playQQTrack() {} } },
      dispatch: () => Promise.resolve(),
    },
  };
  for (const [key, fn] of Object.entries(options.methods)) {
    ctx[key] = fn.bind(ctx);
  }
  return { ctx, options };
}

const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'ypm-qq-album-'));
const previousSessionEnv = process.env.YPM_PROVIDER_SESSION_DIR;
process.env.YPM_PROVIDER_SESSION_DIR = tempBase;

after(() => {
  if (previousSessionEnv === undefined) {
    delete process.env.YPM_PROVIDER_SESSION_DIR;
  } else {
    process.env.YPM_PROVIDER_SESSION_DIR = previousSessionEnv;
  }
  fs.rmSync(tempBase, { recursive: true, force: true });
});

const ALBUM_MID = '000y5gq7449K9I';
const SINGER_MID = '001BLpXF2DyJe2';

function albumCgiOk() {
  return {
    status: 200,
    data: {
      code: 0,
      data: {
        name: '第二天堂',
        mid: ALBUM_MID,
        singermid: SINGER_MID,
        singername: '林俊杰',
        desc: '专辑简介',
        company: '海蝶音乐',
        aDate: '2004-06-04',
        genre: 'Pop 流行',
        total_song_num: 2,
        list: [
          {
            songmid: '002HRCpS1lmsVT',
            songname: '一开始 (Demo)',
            albummid: ALBUM_MID,
            albumname: '第二天堂',
            interval: 68,
            singer: [{ mid: SINGER_MID, name: '林俊杰' }],
            pay: { pay_play: 0, price_track: 0 },
          },
          {
            songmid: '003Nnm3o4Z9iVJ',
            songname: '江南',
            albummid: ALBUM_MID,
            albumname: '第二天堂',
            interval: 260,
            singer: [{ mid: SINGER_MID, name: '林俊杰' }],
            pay: { pay_play: 1, price_track: 1 },
          },
        ],
      },
    },
  };
}

function singerCgiOk() {
  return {
    status: 200,
    data: {
      code: 0,
      data: {
        singer_mid: SINGER_MID,
        singer_name: '林俊杰',
        total: 1,
        list: [
          {
            albumMID: '001IV22P1RDX7p',
            albumName: '新地球 - 人 (Special Edition)',
            albumtype: '录音室专辑',
            company: '华纳唱片',
            pubTime: '2015-01-29',
            singerMID: SINGER_MID,
            singerName: '林俊杰',
            latest_song: { song_count: 13 },
          },
        ],
      },
    },
  };
}

function makeHarness(onRequest) {
  const calls = [];
  const clientOptions = [];
  const createClient = (id, options) => {
    clientOptions.push({ id, options });
    return {
      jar: { all: () => [] },
      async get(url, config) {
        calls.push({ url, config, method: 'get' });
        if (!onRequest) throw new Error(`意外 HTTP 请求：${url}`);
        const result = await onRequest({ url, calls });
        if (result instanceof Error) throw result;
        return result;
      },
      async post(url, data, config) {
        calls.push({ url, data, config, method: 'post' });
        if (!onRequest) throw new Error(`意外 HTTP 请求：${url}`);
        const result = await onRequest({ url, data, calls });
        if (result instanceof Error) throw result;
        return result;
      },
    };
  };
  const adapter = createQQAdapter({ createClient, retryDelay: 0 });
  return { adapter, calls, clientOptions };
}

test('action 契约：album.detail / artist.detail 已同步白名单、QQ ACTIONS 与 capabilities', () => {
  for (const action of ['album.detail', 'artist.detail']) {
    assert.ok(ACTION_WHITELIST[action], `ACTION_WHITELIST 缺少 ${action}`);
    assert.equal(ACTION_WHITELIST[action].phase, 'P1');
    assert.equal(
      supportsAction('qq', action),
      true,
      `supportsAction 缺少 ${action}`
    );
    assert.equal(supportsAction('netease', action), false);
  }
  assert.equal(ACTION_WHITELIST['album.detail'].params.id.required, true);
  assert.equal(ACTION_WHITELIST['album.detail'].params.id.minLength, 1);
  assert.equal(ACTION_WHITELIST['artist.detail'].params.id.required, true);
});

test('album.detail：解析专辑资料与曲目，封面按 albumMid 拼接，不写会话文件', async () => {
  const { adapter, calls, clientOptions } = makeHarness(({ url }) => {
    assert.match(url, /fcg_v8_album_info_cp\.fcg/);
    assert.match(url, new RegExp(`albummid=${ALBUM_MID}`));
    return albumCgiOk();
  });

  const album = await adapter.invoke('album.detail', { id: ALBUM_MID });
  assert.equal(album.id, ALBUM_MID);
  assert.equal(album.name, '第二天堂');
  assert.equal(album.company, '海蝶音乐');
  assert.equal(album.publishDate, '2004-06-04');
  assert.equal(album.artist.id, SINGER_MID);
  assert.equal(album.artist.name, '林俊杰');
  assert.equal(album.total, 2);
  assert.equal(
    album.cover,
    `https://y.gtimg.cn/music/photo_new/T002R500x500M000${ALBUM_MID}_3.jpg`
  );
  assert.equal(album.tracks.length, 2);
  assert.equal(album.tracks[0].id, '002HRCpS1lmsVT');
  assert.equal(album.tracks[0].source, 'qq');
  assert.equal(album.tracks[0].dt, 68000);
  assert.equal(album.tracks[0].al.id, ALBUM_MID);
  assert.equal(album.tracks[0].al.picUrl, album.cover);
  assert.equal(album.tracks[0].ar[0].id, SINGER_MID);
  assert.equal(album.tracks[1].pay.playRequired, true);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'get');
  // 公开接口必须走不落盘的内存 client
  assert.equal(clientOptions[0].options.autoPersist, false);
  assert.equal(
    fs.existsSync(path.join(tempBase, 'providers', 'qq.json')),
    false,
    '游客公开接口不应写会话文件'
  );
});

test('artist.detail：解析歌手资料与专辑列表', async () => {
  const { adapter, calls } = makeHarness(({ url }) => {
    assert.match(url, /fcg_v8_singer_album\.fcg/);
    assert.match(url, new RegExp(`singermid=${SINGER_MID}`));
    return singerCgiOk();
  });

  const artist = await adapter.invoke('artist.detail', { id: SINGER_MID });
  assert.equal(artist.id, SINGER_MID);
  assert.equal(artist.name, '林俊杰');
  assert.equal(artist.total, 1);
  assert.equal(
    artist.avatar,
    `https://y.gtimg.cn/music/photo_new/T001R300x300M000${SINGER_MID}.jpg`
  );
  assert.equal(artist.albums.length, 1);
  assert.equal(artist.albums[0].id, '001IV22P1RDX7p');
  assert.equal(artist.albums[0].name, '新地球 - 人 (Special Edition)');
  assert.equal(artist.albums[0].type, '录音室专辑');
  assert.equal(artist.albums[0].trackCount, 13);
  assert.equal(calls.length, 1);
});

test('album.detail / artist.detail：参数为空、上游异常与限流都映射为契约错误码', async () => {
  const empty = makeHarness(() => albumCgiOk());
  await assert.rejects(
    empty.adapter.invoke('album.detail', { id: '  ' }),
    e => {
      assert.equal(e.code, ERROR_CODES.PARSE_ERROR);
      return true;
    }
  );

  const badCode = makeHarness(() => ({
    status: 200,
    data: { code: -1, data: {} },
  }));
  await assert.rejects(
    badCode.adapter.invoke('artist.detail', { id: SINGER_MID }),
    e => {
      assert.equal(e.code, ERROR_CODES.UPSTREAM_ERROR);
      return true;
    }
  );

  const limited = makeHarness(() => ({ status: 429, data: {} }));
  await assert.rejects(
    limited.adapter.invoke('album.detail', { id: ALBUM_MID }),
    e => {
      assert.equal(e.code, ERROR_CODES.RATE_LIMITED);
      return true;
    }
  );

  const broken = makeHarness(() => new Error('socket hang up'));
  await assert.rejects(
    broken.adapter.invoke('album.detail', { id: ALBUM_MID }),
    e => {
      assert.equal(e.code, ERROR_CODES.NETWORK_ERROR);
      return true;
    }
  );
});

test('页面与路由：QQ 专辑/歌手页存在，路由带 provider 标记且未登录可浏览', async () => {
  const fsPromises = await import('node:fs/promises');
  const albumView = await fsPromises.readFile(
    new URL('../src/views/qqAlbum.vue', import.meta.url),
    'utf8'
  );
  const artistView = await fsPromises.readFile(
    new URL('../src/views/qqArtist.vue', import.meta.url),
    'utf8'
  );
  const router = await fsPromises.readFile(
    new URL('../src/router/index.js', import.meta.url),
    'utf8'
  );

  assert.match(albumView, /invokeProvider\('qq', 'album\.detail'/);
  assert.match(artistView, /invokeProvider\('qq', 'artist\.detail'/);
  assert.match(albumView, /\/qq\/artist\/\$\{album\.artist\.id\}/);
  assert.match(router, /path: '\/qq\/album\/:id'/);
  assert.match(router, /path: '\/qq\/artist\/:id'/);
  assert.match(router, /meta: \{ provider: 'qq' \}/);
  assert.match(router, /'qqAlbum',\s*\n\s*'qqArtist',/);
});

test('图标尺寸与配色变量：共享行组件的 play/volume 图标显式尺寸，新页面使用合法变量', async () => {
  const fsPromises = await import('node:fs/promises');
  const rowSource = await fsPromises.readFile(
    new URL('../src/components/TrackRow.vue', import.meta.url),
    'utf8'
  );
  // svg-icon 没有全局尺寸规则，不显式给宽高会按 sprite 原始尺寸渲染成巨型图标
  const playIdx = rowSource.indexOf('icon-class="play"');
  const volIdx = rowSource.indexOf('icon-class="volume"');
  assert.ok(playIdx > 0 && volIdx > 0, 'TrackRow 应包含 play 与 volume 图标');
  assert.match(rowSource.slice(playIdx, playIdx + 120), /width: 14px/);
  assert.match(rowSource.slice(volIdx, volIdx + 120), /width: 16px/);

  for (const view of ['src/views/qqAlbum.vue', 'src/views/qqArtist.vue']) {
    const source = await fsPromises.readFile(
      new URL('../' + view, import.meta.url),
      'utf8'
    );
    assert.doesNotMatch(source, /--color-text-2/);
    assert.match(source, /color: var\(--color-text\)/);
    assert.match(source, /color: var\(--color-secondary\)/);
  }
});

test('视图按 provider 信封取值：ok=true 时填充专辑/歌手，ok=false 时给出错误文案', async () => {
  const albumCtx = await mountView(
    'src/views/qqAlbum.vue',
    {
      invokeProvider: async () => ({
        ok: true,
        data: {
          id: ALBUM_MID,
          name: '第二天堂',
          cover: 'https://y.gtimg.cn/cover.jpg',
          artist: { id: SINGER_MID, name: '林俊杰' },
          total: 1,
          tracks: [{ id: 'mid1', name: '江南', source: 'qq' }],
        },
      }),
    },
    ALBUM_MID
  );
  await albumCtx.ctx.load();
  assert.equal(albumCtx.ctx.album.name, '第二天堂');
  assert.equal(albumCtx.ctx.album.artist.id, SINGER_MID);
  assert.equal(albumCtx.ctx.album.tracks.length, 1);
  assert.equal(albumCtx.ctx.error, '');
  assert.equal(albumCtx.ctx.loading, false);

  const failedCtx = await mountView(
    'src/views/qqAlbum.vue',
    {
      invokeProvider: async () => ({
        ok: false,
        error: { code: 'RATE_LIMITED', message: 'busy' },
      }),
    },
    ALBUM_MID
  );
  await failedCtx.ctx.load();
  assert.equal(failedCtx.ctx.error, '请求过于频繁，请稍后再试');
  assert.equal(failedCtx.ctx.album.total, 0);

  const artistCtx = await mountView(
    'src/views/qqArtist.vue',
    {
      invokeProvider: async () => ({
        ok: true,
        data: {
          id: SINGER_MID,
          name: '林俊杰',
          avatar: 'https://y.gtimg.cn/avatar.jpg',
          total: 1,
          albums: [{ id: '001IV22P1RDX7p', name: '新地球' }],
        },
      }),
    },
    SINGER_MID
  );
  await artistCtx.ctx.load();
  assert.equal(artistCtx.ctx.artist.name, '林俊杰');
  assert.equal(artistCtx.ctx.artist.albums.length, 1);
});

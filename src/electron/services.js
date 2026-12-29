// 必须在 @neteaseapireborn/api/server 之前执行，确保 anonymous_token 文件已创建
import '../utils/checkAuthToken';
import clc from 'cli-color';
import server from '@neteaseapireborn/api/server';

export async function startNeteaseMusicApi() {
  // Let user know that the service is starting
  console.log(`${clc.redBright('[NetEase API]')} initiating NCM API`);

  // Load the NCM API.
  await server.serveNcmApi({
    port: 10754,
    moduleDefs: require('../ncmModDef'),
  });
}

export const isMac = process.platform === 'darwin';
export const isDevelopment = process.env.NODE_ENV === 'development';

export const isCreateTray = isMac;

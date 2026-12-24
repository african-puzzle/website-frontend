import site from '../content/settings/site.json';

// A store link shows only after the launch, and only when its address is filled in
export const appStoreUrl = site.launched ? site.appStoreUrl : '';
export const playStoreUrl = site.launched ? site.playStoreUrl : '';
export const storesReady = Boolean(appStoreUrl || playStoreUrl);

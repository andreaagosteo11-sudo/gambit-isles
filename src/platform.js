/* ===== Gambit Isles — platform layer: web, Android (Capacitor), desktop (Tauri) ===== */
const Platform = (() => {
'use strict';
const cap = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() ? window.Capacitor : null;
const tauri = window.__TAURI__ || null;
const kind = cap ? 'android' : tauri ? 'desktop' : 'web';
const KEYS = ['gambit-isles-save-1', 'gambit-isles-prefs-1'];
const plug = name => (cap && cap.Plugins && cap.Plugins[name]) || null;

// Saves live in localStorage for speed and are mirrored to native app storage,
// so a WebView cache clear on Android cannot wipe a game in progress.
async function ready() {
  const prefs = plug('Preferences');
  if (!prefs) return;
  for (const key of KEYS) {
    try {
      const { value } = await prefs.get({ key });
      if (value != null && localStorage.getItem(key) == null) localStorage.setItem(key, value);
    } catch (e) { /* keep going with what we have */ }
  }
}
function persist(key, value) {
  const prefs = plug('Preferences'); if (!prefs) return;
  (value == null ? prefs.remove({ key }) : prefs.set({ key, value })).catch(() => {});
}
function onBack(handler) {
  const app = plug('App');
  if (app) app.addListener('backButton', () => handler());
}
function onPause(handler) {
  document.addEventListener('visibilitychange', () => handler(document.hidden));
  const app = plug('App');
  if (app) app.addListener('appStateChange', s => handler(!s.isActive));
}
function exit() {
  const app = plug('App');
  if (app) return app.exitApp();
  if (tauri && tauri.window) return tauri.window.getCurrentWindow().close();
}
async function toggleFullscreen() {
  if (tauri && tauri.window) {
    const w = tauri.window.getCurrentWindow();
    return w.setFullscreen(!(await w.isFullscreen()));
  }
  try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen(); } catch (e) { /* refused */ }
}
return { kind, native: kind !== 'web', ready, persist, onBack, onPause, exit, toggleFullscreen, version: '__VERSION__' };
})();

// A headless Chromium over the DevTools protocol, and a small static server. No package.
// CHROME_PATH sets the browser. Default: the newest Chromium that Playwright left on this machine.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '../..');
export const testOut = join(root, 'node_modules/.cache/help-test');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mp4': 'video/mp4',
  '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

/** Serves the first directory that has the file. Answers byte ranges, which video needs. */
export async function serve(...dirs) {
  let videoDelay = 0;
  const server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = dirs.map((d) => join(d, path)).find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) return res.writeHead(404).end();
    const body = readFileSync(file);
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    if (type === 'video/mp4' && videoDelay) await sleep(videoDelay);
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
    if (!range) {
      res.writeHead(200, { 'content-type': type, 'content-length': body.length, 'accept-ranges': 'bytes' });
      return res.end(body);
    }
    const from = Number(range[1]);
    const to = range[2] ? Number(range[2]) : body.length - 1;
    res.writeHead(206, {
      'content-type': type, 'content-length': to - from + 1,
      'content-range': `bytes ${from}-${to}/${body.length}`, 'accept-ranges': 'bytes',
    });
    res.end(body.subarray(from, to + 1));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    /** Each video answer waits this long: a slow network with a late first frame. */
    delayVideo: (ms) => (videoDelay = ms),
    close: () => (server.closeAllConnections(), server.close()),
  };
}

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const dir = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  return join(cache, dir, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
}

export async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'help-chrome-'));
  const proc = spawn(chromePath(), [
    '--headless=new', '--use-mock-keychain', '--password-store=basic', `--user-data-dir=${profile}`,
    '--remote-debugging-port=0', '--no-first-run', '--hide-scrollbars', '--mute-audio', 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); i++) {
    if (i > 600) throw new Error('Chromium did not start');
    await sleep(100);
  }
  const [port, path] = readFileSync(portFile, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((ok, no) => ((socket.onopen = ok), (socket.onerror = no)));
  let id = 0;
  const waiting = new Map();
  const listeners = new Set();
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { ok, no } = waiting.get(m.id);
      waiting.delete(m.id);
      return m.error ? no(new Error(m.error.message)) : ok(m.result);
    }
    for (const f of listeners) f(m);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((ok, no) => {
      waiting.set(++id, { ok, no });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  async function page({ width = 360, height = 640, dark = false, js = true } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const requests = [];
    let loadedEvent;
    listeners.add((m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
      if (m.method === 'Page.loadEventFired') loadedEvent?.();
    });
    await call('Page.enable');
    await call('Network.enable');
    await call('Network.setCacheDisabled', { cacheDisabled: true });
    const size = (w, h) => call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: w < 768 });
    await size(width, height);
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    if (!js) await call('Emulation.setScriptExecutionDisabled', { value: true });
    const run = async (expression) => {
      const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      call, run, requests, size,
      async open(url) {
        const done = new Promise((ok) => (loadedEvent = ok));
        await call('Page.navigate', { url });
        await done;
        await run('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))))');
      },
      /** A real click at the centre of the element, so that the browser counts it as a user action. */
      async tap(selector, dy = 0) {
        const p = await run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'center', behavior: 'instant' });
          const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 + ${dy} }; })()`);
        for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 });
      },
      async key(key, code, vk) {
        for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, text: type === 'keyDown' && key === 'Enter' ? '\r' : undefined });
      },
      async shot(full = true) {
        const params = { format: 'png', captureBeyondViewport: full };
        if (full) {
          const { cssContentSize: s } = await call('Page.getLayoutMetrics');
          params.clip = { x: 0, y: 0, width: s.width, height: s.height, scale: 1 };
        }
        return Buffer.from((await call('Page.captureScreenshot', params)).data, 'base64');
      },
      close: () => send('Target.closeTarget', { targetId }),
    };
  }

  return {
    page,
    async close() {
      await send('Browser.close').catch(() => {});
      await new Promise((ok) => (proc.exitCode === null ? proc.once('exit', ok) : ok()));
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

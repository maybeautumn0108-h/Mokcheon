/**
 * Automated UI Smoke Test for Age of Sail Simulator.
 *
 * Verifies Lobby -> Solo Practice -> all 4 main tabs (조타실 / 사분의 / 교역소 / 설정)
 * render cleanly with ZERO uncaught runtime exceptions and ZERO ErrorBoundary hits.
 *
 * Usage:
 *   node scripts/smoke-test.mjs                         (builds to temp dir & serves locally)
 *   node scripts/smoke-test.mjs --url=https://...       (tests an already-hosted URL)
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const urlArg = process.argv.find((a) => a.startsWith('--url='));
const targetUrlArg = urlArg ? urlArg.slice('--url='.length) : null;

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromePath) {
  console.error('Could not locate Chrome/Edge binary. Set CHROME_PATH env var.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startStaticServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = (req.url || '/').split('?')[0];
      let filePath = path.join(dir, cleanPath === '/' ? 'index.html' : cleanPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(dir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function main() {
  let tempDist = null;
  let server = null;
  let baseUrl = targetUrlArg;

  if (!baseUrl) {
    tempDist = path.join(os.tmpdir(), `aos_smoke_dist_${Date.now()}`);
    console.log(`[smoke] Building app into ${tempDist}...`);
    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    execSync(`${npxCmd} vite build --outDir "${tempDist}"`, {
      cwd: ROOT_DIR,
      stdio: 'pipe',
    });
    const started = await startStaticServer(tempDist);
    server = started.server;
    baseUrl = started.url;
  }

  const cdpPort = 9240 + Math.floor(Math.random() * 50);
  const profileDir = path.join(os.tmpdir(), `aos_smoke_chrome_${Date.now()}`);
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profileDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const errors = [];
  let ws = null;

  try {
    let wsUrl = null;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const list = await res.json();
        const page = list.find((t) => t.type === 'page');
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // Wait for Chrome CDP to bind
      }
      await sleep(250);
    }
    if (!wsUrl) throw new Error('Chrome CDP endpoint did not become ready');

    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });

    let msgId = 1;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        errors.push(`${d.text}: ${d.exception?.description || ''}`);
      }
    };

    const send = (method, params = {}) =>
      new Promise((res) => {
        const id = msgId++;
        pending.set(id, res);
        ws.send(JSON.stringify({ id, method, params }));
      });

    const evalJson = async (expr) => {
      const r = await send('Runtime.evaluate', {
        expression: `JSON.stringify((() => { ${expr} })())`,
      });
      return JSON.parse(r.result?.result?.value || 'null');
    };

    const clickButtonContaining = async (label) => {
      const clicked = await evalJson(`
        const btns = Array.from(document.querySelectorAll('button'));
        const hit = btns.find((b) => (b.innerText || '').includes(${JSON.stringify(label)}));
        if (!hit) return false;
        hit.click();
        return true;
      `);
      await sleep(450);
      return clicked;
    };

    await send('Runtime.enable');
    await send('Page.enable');
    console.log(`[smoke] Navigating to ${baseUrl}`);
    await send('Page.navigate', { url: baseUrl });
    await sleep(2200);

    const lobbyCheck = await evalJson(`
      const txt = document.body.innerText || '';
      return {
        hasTitle: txt.includes('대항해시대'),
        hasErrorBoundary: txt.includes('일시적인 화면 오류가 발생했습니다'),
      };
    `);
    if (!lobbyCheck?.hasTitle || lobbyCheck.hasErrorBoundary) {
      throw new Error(`Lobby check failed: ${JSON.stringify(lobbyCheck)}`);
    }
    console.log('[smoke] Lobby rendered OK');

    // Start Solo Practice
    const startedSolo = await clickButtonContaining('혼자 연습하기');
    if (!startedSolo) throw new Error('Could not find Solo Practice button on Lobby');
    await sleep(600);

    // Dismiss mission briefing modal if present
    await clickButtonContaining('출항 준비 완료');
    await sleep(400);

    // Cycle through all 4 bottom nav tabs
    const tabExpectations = [
      { tab: '조타실', expected: '1단계 항해 실행' },
      { tab: '사분의', expected: '태양 적위(δ) 보정표' },
      { tab: '교역소', expected: '보유 특산품' },
      { tab: '설정', expected: '수업방 접속 & 선단 설정' },
    ];

    for (const { tab, expected } of tabExpectations) {
      const clicked = await clickButtonContaining(tab);
      if (!clicked) throw new Error(`Failed to click bottom tab: ${tab}`);
      await sleep(500);
      const check = await evalJson(`
        const txt = document.body.innerText || '';
        return {
          ok: txt.includes(${JSON.stringify(expected)}),
          hasErrorBoundary: txt.includes('일시적인 화면 오류가 발생했습니다'),
        };
      `);
      if (!check?.ok || check.hasErrorBoundary) {
        throw new Error(`Tab "${tab}" check failed (expected "${expected}"): ${JSON.stringify(check)}`);
      }
      console.log(`[smoke] Tab "${tab}" rendered OK`);
    }

    if (errors.length > 0) {
      throw new Error(`Uncaught runtime exceptions detected:\n${errors.join('\n')}`);
    }

    console.log('[smoke] PASS: All 4 tabs verified with 0 runtime errors!');
  } finally {
    if (ws) ws.close();
    proc.kill();
    if (server) server.close();
    await sleep(300);
    if (tempDist) {
      try {
        fs.rmSync(tempDist, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // Ignore transient Windows file-handle lock on temp dir
      }
    }
    try {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Ignore transient Windows file-handle lock on Chrome profile dir
    }
  }
}

main().catch((err) => {
  console.error('[smoke] FAIL:', err.message);
  process.exit(1);
});

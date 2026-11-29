'use strict';
/** 
 *   GET /            HTML page (differs per version: pages/v1.html, v2.html, v3.html)
 *   GET /api/info    JSON { version, pod, ... }  -> what the monitors poll
 *   GET /healthz     liveness probe   (is the process alive?)
 *   GET /readyz      readiness probe  (should the Service send traffic to me?)
 *   GET /live.js     browser-side live traffic strip
 
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT || 3000);
const VERSION = process.env.APP_VERSION || 'dev';
const COLOR = process.env.APP_COLOR || 'gray';
const POD = process.env.POD_NAME || os.hostname();
const ERROR_RATE = Number(process.env.ERROR_RATE || 0);
const STARTUP_DELAY_MS = Number(process.env.STARTUP_DELAY_SECONDS || 0) * 1000;
const FORCE_EXIT_MS = 10_000; // safety net if connections never drain

const startedAt = Date.now();
let ready = false;
let shuttingDown = false;

// One JSON object per line -> easy to read with `kubectl logs` and easy to parse later.
const log = (msg, extra = {}) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), pod: POD, version: VERSION, msg, ...extra }));

// In the Docker image the right page is copied to ./page.html.
// When running locally (`node server.js`) we fall back to ./pages/<version>.html.
const pageCandidates = [
  path.join(__dirname, 'page.html'),
  path.join(__dirname, 'pages', `${VERSION}.html`),
];
const pageFile = pageCandidates.find((f) => fs.existsSync(f));
const pageTemplate = pageFile
  ? fs.readFileSync(pageFile, 'utf8')
  : '<h1>{{VERSION}} served by {{POD}}</h1><p>No page file found.</p>';
const liveJs = fs.readFileSync(path.join(__dirname, 'live.js'), 'utf8');

const renderPage = () =>
  pageTemplate
    .replaceAll('{{VERSION}}', VERSION)
    .replaceAll('{{POD}}', POD)
    .replaceAll('{{COLOR}}', COLOR);

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');

  const send = (status, body, type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      // Close every connection. With keep-alive a client keeps talking to the SAME pod
      // (kube-proxy balances per *connection*), so you would never see traffic switch.
      // Real apps use keep-alive; here we want every request to be balanced separately.
      Connection: 'close',
      'X-App-Version': VERSION,
      'X-Pod': POD,
    });
    res.end(body);
  };

  // A "bad release" fails real user traffic but still passes the probes below.
  // That is exactly why readiness probes alone cannot protect you from every bad deploy.
  const simulateFailure = () => ERROR_RATE > 0 && Math.random() < ERROR_RATE;

  switch (pathname) {
    case '/healthz':
      return send(200, 'ok');

    case '/readyz':
      if (shuttingDown) return send(503, 'shutting down');
      return ready ? send(200, 'ready') : send(503, 'starting');

    case '/api/info':
      if (simulateFailure()) {
        return send(500, JSON.stringify({ error: 'simulated failure', version: VERSION, pod: POD }), 'application/json');
      }
      return send(
        200,
        JSON.stringify({
          version: VERSION,
          color: COLOR,
          pod: POD,
          uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
          time: new Date().toISOString(),
        }),
        'application/json',
      );

    case '/live.js':
      return send(200, liveJs, 'application/javascript; charset=utf-8');

    case '/':
      log('page request');
      if (simulateFailure()) return send(500, 'Internal Server Error');
      return send(200, renderPage(), 'text/html; charset=utf-8');

    default:
      return send(404, 'not found');
  }
});

server.listen(PORT, () => {
  log('server listening', { port: PORT, startupDelayMs: STARTUP_DELAY_MS, errorRate: ERROR_RATE });
  setTimeout(() => {
    ready = true;
    log('ready: /readyz now returns 200');
  }, STARTUP_DELAY_MS);
});

// ---- Graceful shutdown ------------------------------------------------------------------
// Kubernetes sends SIGTERM when it wants a pod gone (rollout, scale down, delete).
// A good app: stop accepting new work, finish what is running, then exit 0.
// If it ignores SIGTERM, Kubernetes sends SIGKILL after terminationGracePeriodSeconds.
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`${signal} received: readiness now fails, draining connections`);
  server.close(() => {
    log('all connections closed, exiting with code 0');
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => {
    log('drain timeout, forcing exit');
    process.exit(1);
  }, FORCE_EXIT_MS).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

#!/usr/bin/env node
'use strict';
/**
 * Live traffic monitor for the demo app. Zero dependencies.
 *
 *   node tools/monitor.js http://localhost:8081
 *   node tools/monitor.js http://localhost:8082 --interval 100 --quiet
 *
 * It sends one request after another (new TCP connection each time, so every request is load
 * balanced separately) and prints which VERSION and POD answered. It measures REAL downtime:
 * nothing is faked, every failure you see is a request that really failed.
 *
 * Two kinds of failure are tracked separately:
 *   down   no answer at all (connection refused/reset, timeout)  -> counted as an OUTAGE
 *   error  a pod answered with HTTP 5xx (e.g. the buggy v3)      -> counted as an error
 */
const http = require('http');
const https = require('https');

const USAGE = `Usage: node tools/monitor.js <base-url> [options]

Options:
  --interval <ms>   pause between requests            (default 200)
  --timeout <ms>    give up on a request after        (default 1000)
  --path <path>     path to request                   (default /api/info)
  --summary <sec>   print a window summary every N s  (default 10, 0 = off)
  --quiet           do not print one line per request, only events + summaries
  --no-color        disable colours
  -h, --help        show this help

Stop with Ctrl+C to get the final report.`;

// ---- arguments ------------------------------------------------------------------------
const opt = { interval: 200, timeout: 1000, path: '/api/info', summary: 10, quiet: false, color: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR };
let target = null;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === '--interval') opt.interval = Number(argv[++i]);
  else if (a === '--timeout') opt.timeout = Number(argv[++i]);
  else if (a === '--path') opt.path = argv[++i];
  else if (a === '--summary') opt.summary = Number(argv[++i]);
  else if (a === '--quiet') opt.quiet = true;
  else if (a === '--no-color') opt.color = false;
  else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
  else target = a;
}
if (!target) { console.error(USAGE); process.exit(1); }
try { new URL(opt.path, target); } catch { console.error(`Invalid URL: ${target}`); process.exit(1); }

// ---- output helpers -------------------------------------------------------------------
const paint = (code, s) => (opt.color ? `\x1b[${code}m${s}\x1b[0m` : s);
const VERSION_COLORS = { v1: 34, v2: 32, v3: 33 };
const versionPaint = (v, s) => paint(VERSION_COLORS[v] || 35, s);
const clock = (ms = Date.now()) => new Date(ms).toLocaleTimeString('en-GB', { hour12: false }) + '.' + String(ms % 1000).padStart(3, '0');
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const print = (s) => console.log(s);
const event = (s) => print(paint('1;36', `${clock()}  ── ${s}`));

// ---- one request ----------------------------------------------------------------------
const agents = { 'http:': new http.Agent({ keepAlive: false }), 'https:': new https.Agent({ keepAlive: false }) };

function probe() {
  return new Promise((resolve) => {
    const started = process.hrtime.bigint();
    let settled = false;
    const done = (r) => {
      if (settled) return;
      settled = true;
      resolve({ ...r, ms: Number((process.hrtime.bigint() - started) / 1_000_000n) });
    };
    const url = new URL(opt.path, target);
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, { method: 'GET', agent: agents[url.protocol], headers: { Connection: 'close' }, timeout: opt.timeout }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('error', (e) => done({ kind: 'down', reason: e.code || e.message }));
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(body); } catch { /* not JSON, fine */ }
        const version = json.version || res.headers['x-app-version'] || '?';
        const pod = json.pod || res.headers['x-pod'] || '?';
        if (res.statusCode >= 200 && res.statusCode < 300) done({ kind: 'ok', version, pod });
        else done({ kind: 'error', version, pod, reason: `HTTP ${res.statusCode}` });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => done({ kind: 'down', reason: e.code || e.message }));
    req.end();
  });
}

// ---- statistics -----------------------------------------------------------------------
const stats = {
  startedAt: Date.now(),
  total: 0,
  ok: 0,
  errors: 0, // HTTP 5xx answers
  down: 0, // no answer
  versions: new Map(), // version -> { count, first, last }
  pods: new Map(), // pod -> { version, count }
  outages: [], // { ms, failed }
};
let outage = null; // { start, failed }
let lastVersion = null;
let windowStats = { versions: new Map(), errors: 0, down: 0 };

function handle(r) {
  const now = Date.now();
  stats.total += 1;

  if (r.kind === 'ok') {
    stats.ok += 1;
    if (outage) {
      const ms = now - outage.start;
      stats.outages.push({ ms, failed: outage.failed });
      event(`SERVICE BACK after ${secs(ms)} of downtime (${outage.failed} failed requests)`);
      outage = null;
    }
    const v = stats.versions.get(r.version) || { count: 0, first: now, last: now };
    v.count += 1;
    v.last = now;
    stats.versions.set(r.version, v);
    const p = stats.pods.get(r.pod) || { version: r.version, count: 0 };
    p.count += 1;
    stats.pods.set(r.pod, p);
    windowStats.versions.set(r.version, (windowStats.versions.get(r.version) || 0) + 1);

    if (lastVersion === null) event(`first answer: version ${r.version}`);
    else if (r.version !== lastVersion && !stats.versions.get(r.version).announced) event(`first answer from ${r.version} (previous answer was ${lastVersion})`);
    stats.versions.get(r.version).announced = true;
    lastVersion = r.version;

    if (!opt.quiet) print(`${clock(now)}  ${paint(32, 'OK  ')} ${versionPaint(r.version, r.version.padEnd(4))} ${r.pod.padEnd(34)} ${String(r.ms).padStart(4)} ms`);
    return;
  }

  if (r.kind === 'error') {
    stats.errors += 1;
    windowStats.errors += 1;
    if (!opt.quiet) print(`${clock(now)}  ${paint(31, 'ERR ')} ${versionPaint(r.version, r.version.padEnd(4))} ${r.pod.padEnd(34)} ${paint(31, r.reason)}`);
    return;
  }

  // kind === 'down'
  stats.down += 1;
  windowStats.down += 1;
  if (!outage) {
    outage = { start: now, failed: 0 };
    event('SERVICE DOWN: requests are failing');
  }
  outage.failed += 1;
  if (!opt.quiet) print(`${clock(now)}  ${paint(31, 'DOWN')} ${paint(31, r.reason.padEnd(38))} (down for ${secs(now - outage.start)})`);
}

// ---- reports --------------------------------------------------------------------------
function windowSummary() {
  const parts = [...windowStats.versions.entries()].sort().map(([v, n]) => versionPaint(v, `${v}=${n}`));
  print(paint(2, `${clock()}  ── last ${opt.summary}s: `) + (parts.join(' ') || 'no successful answers') + paint(2, `  | errors=${windowStats.errors} down=${windowStats.down}`));
  windowStats = { versions: new Map(), errors: 0, down: 0 };
}

function finalReport() {
  if (outage) { stats.outages.push({ ms: Date.now() - outage.start, failed: outage.failed }); }
  const elapsed = Date.now() - stats.startedAt;
  print('\n' + paint('1', '=== Final report ==='));
  print(`Duration: ${secs(elapsed)}   requests: ${stats.total}   ok: ${stats.ok}   http errors: ${stats.errors}   no answer: ${stats.down}`);
  print(`Availability (answered with 2xx): ${stats.total ? ((stats.ok / stats.total) * 100).toFixed(2) : '0'}%`);

  const versions = [...stats.versions.entries()].sort((a, b) => a[1].first - b[1].first);
  print('\nResponses per version:');
  versions.forEach(([v, s]) => print(`  ${versionPaint(v, v.padEnd(5))} ${String(s.count).padStart(6)}  (${((s.count / (stats.ok || 1)) * 100).toFixed(1)}%)   first ${clock(s.first)}   last ${clock(s.last)}`));

  for (let i = 0; i + 1 < versions.length; i += 1) {
    const [a, sa] = versions[i];
    const [b, sb] = versions[i + 1];
    if (sa.last > sb.first) print(`  -> ${a} and ${b} served traffic side by side for ${secs(sa.last - sb.first)}`);
    else print(`  -> nobody answered between the last ${a} and the first ${b} for ${secs(sb.first - sa.last)} (a gap, not an overlap)`);
  }

  print('\nPods that answered:');
  [...stats.pods.entries()].sort((a, b) => a[1].version.localeCompare(b[1].version)).forEach(([pod, s]) => print(`  ${versionPaint(s.version, s.version.padEnd(5))} ${pod.padEnd(36)} ${s.count}`));

  print('\nOutages (no answer at all):');
  if (stats.outages.length === 0) print('  none');
  stats.outages.forEach((o, i) => print(`  #${i + 1}: ${secs(o.ms)}  (${o.failed} failed requests)`));
  print('');
}

// ---- main loop ------------------------------------------------------------------------
let running = true;
process.on('SIGINT', () => { running = false; });
process.on('SIGTERM', () => { running = false; });

(async () => {
  print(paint('1', `Monitoring ${new URL(opt.path, target).href}  every ${opt.interval} ms (timeout ${opt.timeout} ms). Ctrl+C for the report.`));
  const summaryTimer = opt.summary > 0 ? setInterval(windowSummary, opt.summary * 1000) : null;
  while (running) {
    const r = await probe();
    handle(r);
    await new Promise((res) => setTimeout(res, Math.max(0, opt.interval - r.ms)));
  }
  if (summaryTimer) clearInterval(summaryTimer);
  finalReport();
  process.exit(0);
})();

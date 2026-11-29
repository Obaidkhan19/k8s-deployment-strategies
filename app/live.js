 
(() => {
  'use strict';
  const root = document.getElementById('live');
  if (!root) return;

  const POLL_MS = 500;
  const TIMEOUT_MS = 1500;
  const STRIP_LENGTH = 60;
  const PALETTE = { v1: '#2563eb', v2: '#16a34a', v3: '#ea580c' };
  const FALLBACK = ['#7c3aed', '#db2777', '#0891b2', '#ca8a04'];
  const FAIL_COLOR = '#dc2626';

  const colorOf = (version) =>
    PALETTE[version] || FALLBACK[[...String(version)].reduce((a, c) => a + c.charCodeAt(0), 0) % FALLBACK.length];

  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    Object.assign(node, props);
    children.forEach((c) => node.append(c));
    return node;
  };

  // ---- state ----
  const state = {
    total: 0,
    failed: 0,
    strip: [], // last N results
    pods: new Map(), // pod -> { version, hits, lastSeen }
    outageStart: null, // set while requests are failing without any answer
    longestOutageMs: 0,
  };

  // ---- UI ----
  const status = el('span', { className: 'live-status' });
  const counters = el('span', { className: 'live-counters' });
  const strip = el('div', { className: 'live-strip' });
  const cells = Array.from({ length: STRIP_LENGTH }, () => strip.appendChild(el('span', { className: 'live-cell' })));
  const podBody = el('tbody');
  const table = el(
    'table',
    { className: 'live-table' },
    el('thead', {}, el('tr', {}, el('th', { textContent: 'Pod' }), el('th', { textContent: 'Version' }), el('th', { textContent: 'Answers' }), el('th', { textContent: 'Last seen' }))),
    podBody,
  );
  root.append(
    el('div', { className: 'live-head' }, el('strong', { textContent: 'Live traffic (polling /api/info every 500 ms)' }), status),
    counters,
    strip,
    table,
  );

  const style = el('style', {
    textContent: `
    #live{margin-top:1.5rem;padding:1rem;border:1px solid #0002;border-radius:12px;background:#fff8;font-size:.9rem}
    .live-head{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;margin-bottom:.4rem}
    .live-status{font-weight:700}
    .live-counters{display:block;margin-bottom:.6rem;opacity:.8}
    .live-strip{display:flex;gap:2px;margin-bottom:.8rem}
    .live-cell{flex:1;min-width:4px;height:22px;border-radius:2px;background:#0001}
    .live-table{width:100%;border-collapse:collapse}
    .live-table th,.live-table td{text-align:left;padding:.25rem .4rem;border-bottom:1px solid #0001}
    .live-tag{display:inline-block;padding:0 .5rem;border-radius:999px;color:#fff;font-weight:700}
    .live-stale{opacity:.4}`,
  });
  document.head.append(style);

  // ---- logic ----
  function record(result) {
    const now = Date.now();
    state.total += 1;
    state.strip.push(result);
    if (state.strip.length > STRIP_LENGTH) state.strip.shift();

    if (result.ok) {
      if (state.outageStart !== null) {
        state.longestOutageMs = Math.max(state.longestOutageMs, now - state.outageStart);
        state.outageStart = null;
      }
      const pod = state.pods.get(result.pod) || { version: result.version, hits: 0, lastSeen: 0 };
      pod.hits += 1;
      pod.lastSeen = now;
      pod.version = result.version;
      state.pods.set(result.pod, pod);
    } else {
      state.failed += 1;
      // "Outage" = nobody answered at all (network error / timeout). HTTP 500 means a pod answered.
      if (!result.answered && state.outageStart === null) state.outageStart = now;
    }
  }

  function render() {
    const now = Date.now();
    const down = state.outageStart !== null;
    status.textContent = down ? `DOWN for ${((now - state.outageStart) / 1000).toFixed(1)} s` : 'UP';
    status.style.color = down ? FAIL_COLOR : '#16a34a';
    counters.textContent =
      `requests: ${state.total}  |  failed: ${state.failed}  |  longest outage: ${(state.longestOutageMs / 1000).toFixed(1)} s`;

    cells.forEach((cell, i) => {
      const r = state.strip[state.strip.length - STRIP_LENGTH + i];
      cell.style.background = !r ? '' : r.ok ? colorOf(r.version) : FAIL_COLOR;
      cell.title = !r ? '' : r.ok ? `${r.version} / ${r.pod} / ${r.ms} ms` : `${r.reason} (${r.ms} ms)`;
    });

    podBody.replaceChildren(
      ...[...state.pods.entries()]
        .sort((a, b) => b[1].lastSeen - a[1].lastSeen)
        .map(([name, p]) => {
          const age = (now - p.lastSeen) / 1000;
          const tag = el('span', { className: 'live-tag', textContent: p.version });
          tag.style.background = colorOf(p.version);
          return el(
            'tr',
            { className: age > 3 ? 'live-stale' : '' },
            el('td', { textContent: name }),
            el('td', {}, tag),
            el('td', { textContent: String(p.hits) }),
            el('td', { textContent: age < 1 ? 'now' : `${age.toFixed(0)} s ago` }),
          );
        }),
    );
  }

  async function tick() {
    const t0 = performance.now();
    const ms = () => Math.round(performance.now() - t0);
    let result;
    try {
      const res = await fetch('/api/info', { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) {
        const body = await res.json();
        result = { ok: true, version: body.version, pod: body.pod, ms: ms() };
      } else {
        result = { ok: false, answered: true, reason: `HTTP ${res.status}`, version: res.headers.get('X-App-Version'), ms: ms() };
      }
    } catch (err) {
      result = { ok: false, answered: false, reason: err.name === 'TimeoutError' ? 'timeout' : 'connection failed', ms: ms() };
    }
    record(result);
    render();
    setTimeout(tick, POLL_MS);
  }

  tick();
})();

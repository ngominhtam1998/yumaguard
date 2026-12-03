import { fetchNetworkTelemetry, fetchSubnetHyperparams } from './lib/rpc.mjs';
import {
  SCENARIO_IDS,
  SCENARIO_META,
  DEFAULT_VULNERABLE_PARAMS,
  DEFAULT_HARDENED_PARAMS,
  simulateScenario,
  compareHardening,
  runFullAudit,
} from './lib/yuma.mjs';

const state = {
  activeTab: 'telemetry',
  activeScenario: 'weight-copy',
  activeNetuid: 19,
  profileLabel: 'Vulnerable Baseline',
  matrixMode: 'weights',
  params: { ...DEFAULT_VULNERABLE_PARAMS },
  networks: { finney: null, testnet: null },
  subnets: [],
  snapshotCapturedAt: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function fmtNum(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function shortHash(h) {
  if (!h || h.length < 18) return h || '—';
  return `${h.slice(0, 12)}…${h.slice(-10)}`;
}

function riskBadgeClass(level) {
  if (level === 'LOW') return 'badge-emerald';
  if (level === 'MEDIUM') return 'badge-amber';
  return 'badge-crimson';
}

function scoreColor(score) {
  if (score >= 82) return '#10b981';
  if (score >= 65) return '#f59e0b';
  return '#ef4444';
}

function setStatusPill(text, syncing = false) {
  $('#global-status-text').textContent = text;
  const dot = $('#global-status-dot');
  dot.classList.toggle('syncing', syncing);
}

/* ==================== TAB 1: LIVE NETWORK TELEMETRY ==================== */

function renderNetworkCards() {
  const container = $('#network-cards');
  const order = [
    { key: 'finney', title: 'Bittensor Finney Mainnet', badge: 'MAINNET' },
    { key: 'testnet', title: 'Bittensor Testnet', badge: 'TESTNET' },
  ];

  container.innerHTML = order
    .map(({ key, title, badge }) => {
      const net = state.networks[key];
      if (!net) {
        return `<div class="card"><h2 class="card-title">${title}</h2><p class="card-sub">Loading telemetry...</p></div>`;
      }
      const st = net.storage || {};
      const srcLabel = net.source === 'live-rpc' ? `LIVE RPC (${net.latencyMs} ms)` : 'VERIFIED SNAPSHOT';
      const srcClass = net.source === 'live-rpc' ? 'badge-emerald' : 'badge-cyan';

      return `
        <article class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${title}</h2>
              <p class="card-sub mono">${net.endpoint}</p>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <span class="badge ${srcClass}">${srcLabel}</span>
              <span class="badge badge-cyan">${badge}</span>
            </div>
          </div>

          <div class="kv-grid">
            <div class="kv-box">
              <div class="kv-label">Live Block Height</div>
              <div class="kv-value mono" style="color:var(--accent-cyan)">#${fmtNum(net.blockNumber)}</div>
              <div class="kv-meta mono">specVersion ${net.specVersion} (${net.specName})</div>
            </div>
            <div class="kv-box">
              <div class="kv-label">Active Subnets</div>
              <div class="kv-value mono">${fmtNum(st.totalNetworks)} <span style="font-size:12px;color:var(--text-muted)">/ ${fmtNum(st.subnetLimit)}</span></div>
              <div class="kv-meta mono">SubtensorModule::TotalNetworks</div>
            </div>
            <div class="kv-box">
              <div class="kv-label">Total Stake (TAO)</div>
              <div class="kv-value mono">${fmtNum(st.totalStakeTaoNumber, 2)} τ</div>
              <div class="kv-meta mono">Issuance: ${fmtNum(st.totalIssuanceTaoNumber, 2)} τ</div>
            </div>
            <div class="kv-box">
              <div class="kv-label">Block Emission &amp; Limit</div>
              <div class="kv-value mono">${st.blockEmissionTao || '—'} τ</div>
              <div class="kv-meta mono">NetRateLimit: ${fmtNum(st.networkRateLimitBlocks)} blks</div>
            </div>
          </div>

          <div class="ratio-bar-wrap">
            <div class="ratio-bar-head mono">
              <span>Network Staking Ratio (TotalStake / TotalIssuance)</span>
              <strong style="color:var(--accent-emerald)">${st.stakingRatioPct ?? '—'}%</strong>
            </div>
            <div class="ratio-track">
              <div class="ratio-fill" style="width:${Math.min(100, Math.max(0, st.stakingRatioPct || 0))}%"></div>
            </div>
          </div>

          <div class="hash-line mono">
            <div>Block Hash: ${shortHash(net.blockHash)} &nbsp;|&nbsp; Node: ${net.nodeVersion}</div>
            <div style="margin-top:3px;color:var(--text-muted)">
              Raw SCALE Proofs: TotalNetworks=${net.proofs?.rawHex?.totalNetworks || '—'} · BlockEmission=${net.proofs?.rawHex?.blockEmission || '—'}
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:8px;flex-wrap:wrap">
            <span class="mono" style="font-size:11px;color:var(--text-muted)">UTC ${net.fetchedAt}</span>
            <button class="btn btn-sm" data-ping-net="${key}" type="button">Ping ${key === 'finney' ? 'Finney' : 'Testnet'} Live</button>
          </div>
        </article>
      `;
    })
    .join('');

  $$('[data-ping-net]').forEach((btn) => {
    btn.addEventListener('click', () => pingSingleNetwork(btn.dataset.pingNet));
  });
}

function subnetToSimParams(sub) {
  return {
    ...DEFAULT_VULNERABLE_PARAMS,
    kappa: sub.kappa || 0.5,
    commitRevealEnabled: Boolean(sub.commitRevealWeightsEnabled),
    commitRevealInterval: sub.commitRevealWeightsEnabled ? Math.max(1, sub.revealPeriodEpochs || 1) : 0,
    liquidAlphaEnabled: Boolean(sub.liquidAlphaOn),
    alphaLow: sub.alphaLow || 0.15,
    alphaHigh: sub.alphaHigh || 0.85,
    bondsMovingAvg: sub.bondsMovingAverage > 0 ? sub.bondsMovingAverage : 900000,
    immunityPeriod: sub.immunityPeriod || 7200,
    minAllowedWeights: Math.max(1, sub.minAllowedWeights || 1),
  };
}

function renderSubnetTable() {
  const tbody = $('#subnet-table-body');
  tbody.innerHTML = state.subnets
    .map((sub) => {
      const audit = runFullAudit(subnetToSimParams(sub), sub.netuid);
      const badgeCls =
        audit.compositeScore >= 80
          ? 'badge-emerald'
          : audit.compositeScore >= 60
          ? 'badge-amber'
          : 'badge-crimson';

      return `
        <tr>
          <td>
            <div style="font-weight:700">${sub.label || `SN${sub.netuid} (Live Query)`}</div>
            <div class="mono" style="font-size:11px;color:var(--text-muted)">netuid=${sub.netuid} · ${sub.network}</div>
          </td>
          <td class="mono">${sub.subnetworkN} / ${sub.maxAllowedUids}</td>
          <td class="mono">${sub.tempo} blks</td>
          <td class="mono">${sub.kappa.toFixed(2)}</td>
          <td>
            <span class="badge ${sub.commitRevealWeightsEnabled ? 'badge-emerald' : 'badge-crimson'}">
              ${sub.commitRevealWeightsEnabled ? `ON (${sub.revealPeriodEpochs}e)` : 'OFF'}
            </span>
          </td>
          <td>
            <span class="badge ${sub.liquidAlphaOn ? 'badge-emerald' : 'badge-amber'}">
              ${sub.liquidAlphaOn ? 'ON' : 'OFF'}
            </span>
          </td>
          <td class="mono">${fmtNum(sub.immunityPeriod)} blks</td>
          <td class="mono">${sub.minAllowedWeights}</td>
          <td>
            <span class="badge ${badgeCls}">${audit.compositeScore}/100 (${audit.grade})</span>
          </td>
          <td>
            <button class="btn btn-primary btn-sm" data-load-subnet="${sub.netuid}" type="button">
              Load into Lab &rarr;
            </button>
          </td>
        </tr>
      `;
    })
    .join('');

  $$('[data-load-subnet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const uid = Number(btn.dataset.loadSubnet);
      const found = state.subnets.find((s) => s.netuid === uid);
      if (!found) return;
      state.activeNetuid = uid;
      state.profileLabel = `Live On-Chain SN${uid} (${found.network})`;
      state.params = subnetToSimParams(found);
      syncControlsFromState();
      switchTab('lab');
      renderAllAnalytics();
    });
  });
}

async function pingSingleNetwork(network) {
  setStatusPill(`Pinging live ${network} RPC...`, true);
  try {
    const live = await fetchNetworkTelemetry(network);
    state.networks[network] = live;
    renderNetworkCards();
    const f = state.networks.finney;
    setStatusPill(`FINNEY #${fmtNum(f.blockNumber)} · specVersion ${f.specVersion} · LIVE`, false);
  } catch (err) {
    setStatusPill(`RPC fallback active (${err.message.slice(0, 42)})`, false);
  }
}

async function pingAllNetworks() {
  setStatusPill('Pinging Finney & Testnet live RPC...', true);
  try {
    const [finney, testnet] = await Promise.all([
      fetchNetworkTelemetry('finney'),
      fetchNetworkTelemetry('testnet'),
    ]);
    state.networks.finney = finney;
    state.networks.testnet = testnet;
    renderNetworkCards();
    setStatusPill(
      `FINNEY #${fmtNum(finney.blockNumber)} · specVersion ${finney.specVersion} · LIVE (${finney.latencyMs}ms)`,
      false
    );
  } catch (err) {
    setStatusPill(`Snapshot mode (live ping unavailable)`, false);
  }
}

async function queryCustomSubnet() {
  const uid = Math.max(1, Math.min(160, Number($('#custom-netuid').value) || 1));
  const btn = $('#btn-query-subnet');
  btn.textContent = 'Querying...';
  btn.disabled = true;
  try {
    const data = await fetchSubnetHyperparams(uid, 'finney');
    const label = `SN${uid} — Live Finney Query`;
    const existingIdx = state.subnets.findIndex((s) => s.netuid === uid);
    if (existingIdx >= 0) {
      state.subnets[existingIdx] = { ...state.subnets[existingIdx], ...data };
    } else {
      state.subnets.unshift({ ...data, label });
    }
    renderSubnetTable();
    setStatusPill(`Fetched live SN${uid} (${data.subnetworkN} UIDs, tempo ${data.tempo})`, false);
  } catch (err) {
    setStatusPill(`Subnet query error: ${err.message.slice(0, 42)}`, false);
  } finally {
    btn.textContent = 'Fetch Live Subnet RPC';
    btn.disabled = false;
  }
}

/* ==================== TAB 2: ADVERSARIAL ATTACK LAB ==================== */

function renderScenarioStrip(fullAudit) {
  const strip = $('#scenario-strip');
  strip.innerHTML = fullAudit.scenarios
    .map((res) => {
      const id = res.scenario.id;
      const active = id === state.activeScenario ? 'active' : '';
      const cls = riskBadgeClass(res.metrics.riskLevel);
      return `
        <button class="scenario-pill ${active}" data-scenario="${id}" type="button">
          <div class="scenario-pill-top">
            <span class="scenario-pill-name">${res.scenario.shortName}</span>
            <span class="badge ${cls}">${res.metrics.securityScore}</span>
          </div>
          <div class="scenario-pill-cat">${res.scenario.category} · Drain ${res.metrics.attackerDrainPct}%</div>
        </button>
      `;
    })
    .join('');

  $$('[data-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeScenario = btn.dataset.scenario;
      renderAllAnalytics();
    });
  });
}

function renderTrajectorySvg(vulnTraj, hardTraj) {
  const W = 680;
  const H = 164;
  const pad = { top: 16, right: 24, bottom: 24, left: 42 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxY = Math.max(
    40,
    Math.ceil(
      Math.max(...vulnTraj.map((d) => d.drainPct), ...hardTraj.map((d) => d.drainPct)) / 10
    ) * 10
  );

  const xAt = (i) => pad.left + (i / Math.max(1, vulnTraj.length - 1)) * plotW;
  const yAt = (v) => pad.top + plotH - (Math.min(maxY, Math.max(0, v)) / maxY) * plotH;

  const vPts = vulnTraj.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.drainPct).toFixed(1)}`).join(' ');
  const hPts = hardTraj.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.drainPct).toFixed(1)}`).join(' ');

  const areaPoly = [
    ...vulnTraj.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.drainPct).toFixed(1)}`),
    ...hardTraj
      .slice()
      .reverse()
      .map((d, idx) => {
        const i = hardTraj.length - 1 - idx;
        return `${xAt(i).toFixed(1)},${yAt(d.drainPct).toFixed(1)}`;
      }),
  ].join(' ');

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const val = Math.round(maxY * f);
      const y = yAt(val).toFixed(1);
      return `
        <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="rgba(148,178,214,0.12)" stroke-dasharray="3,4"/>
        <text x="${pad.left - 8}" y="${Number(y) + 4}" fill="#647894" font-size="10.5" text-anchor="end" font-family="monospace">${val}%</text>
      `;
    })
    .join('');

  const xTicks = [0, 5, 11, vulnTraj.length - 1]
    .map((i) => {
      const x = xAt(i).toFixed(1);
      return `<text x="${x}" y="${H - 8}" fill="#647894" font-size="10.5" text-anchor="middle" font-family="monospace">E${i + 1}</text>`;
    })
    .join('');

  const lastV = vulnTraj[vulnTraj.length - 1];
  const lastH = hardTraj[hardTraj.length - 1];

  return `
    <svg class="svg-responsive" viewBox="0 0 ${W} ${H}" role="img" aria-label="Attacker drain trajectory">
      <defs>
        <linearGradient id="mitigationGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.22" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.06" />
        </linearGradient>
      </defs>
      ${gridLines}
      ${xTicks}
      <polygon points="${areaPoly}" fill="url(#mitigationGrad)" />
      <polyline points="${vPts}" fill="none" stroke="#ef4444" stroke-width="2.6" stroke-linejoin="round" />
      <polyline points="${hPts}" fill="none" stroke="#10b981" stroke-width="2.6" stroke-linejoin="round" />
      <circle cx="${xAt(vulnTraj.length - 1)}" cy="${yAt(lastV.drainPct)}" r="4.5" fill="#ef4444" stroke="#070b12" stroke-width="1.5"/>
      <circle cx="${xAt(hardTraj.length - 1)}" cy="${yAt(lastH.drainPct)}" r="4.5" fill="#10b981" stroke="#070b12" stroke-width="1.5"/>
      <text x="${xAt(vulnTraj.length - 1) - 8}" y="${Math.max(14, yAt(lastV.drainPct) - 8)}" fill="#f87171" font-size="11" font-weight="700" text-anchor="end" font-family="monospace">${lastV.drainPct}%</text>
      <text x="${xAt(hardTraj.length - 1) - 8}" y="${Math.min(H - 32, yAt(lastH.drainPct) + 15)}" fill="#34d399" font-size="11" font-weight="700" text-anchor="end" font-family="monospace">${lastH.drainPct}%</text>
    </svg>
  `;
}

function renderSuiteBarsSvg(curAudit, hardAudit) {
  const W = 680;
  const H = 180;
  const pad = { top: 20, right: 16, bottom: 32, left: 36 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const groupW = plotW / SCENARIO_IDS.length;
  const barW = Math.min(34, groupW * 0.28);

  const yAt = (v) => pad.top + plotH - (v / 100) * plotH;

  const grid = [0, 50, 75, 100]
    .map((v) => {
      const y = yAt(v).toFixed(1);
      const isGate = v === 75;
      return `
        <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}"
          stroke="${isGate ? 'rgba(34,211,238,0.45)' : 'rgba(148,178,214,0.12)'}"
          stroke-dasharray="${isGate ? '5,3' : '2,4'}"/>
        <text x="${pad.left - 6}" y="${Number(y) + 4}" fill="${isGate ? '#22d3ee' : '#647894'}" font-size="10" text-anchor="end" font-family="monospace">${v}</text>
      `;
    })
    .join('');

  const bars = curAudit.scenarios
    .map((cur, i) => {
      const hrd = hardAudit.scenarios[i];
      const cx = pad.left + i * groupW + groupW / 2;
      const cH = (cur.metrics.securityScore / 100) * plotH;
      const hH = (hrd.metrics.securityScore / 100) * plotH;
      const cY = yAt(cur.metrics.securityScore);
      const hY = yAt(hrd.metrics.securityScore);
      const isSel = cur.scenario.id === state.activeScenario;

      return `
        <rect x="${(cx - barW - 3).toFixed(1)}" y="${cY.toFixed(1)}" width="${barW}" height="${Math.max(2, cH).toFixed(1)}" rx="3" fill="#f59e0b" opacity="${isSel ? 1 : 0.78}" />
        <text x="${(cx - barW / 2 - 3).toFixed(1)}" y="${(cY - 4).toFixed(1)}" fill="#fbbf24" font-size="10" font-weight="700" text-anchor="middle" font-family="monospace">${cur.metrics.securityScore}</text>
        <rect x="${(cx + 3).toFixed(1)}" y="${hY.toFixed(1)}" width="${barW}" height="${Math.max(2, hH).toFixed(1)}" rx="3" fill="#22d3ee" opacity="${isSel ? 1 : 0.85}" />
        <text x="${(cx + barW / 2 + 3).toFixed(1)}" y="${(hY - 4).toFixed(1)}" fill="#67e8f9" font-size="10" font-weight="700" text-anchor="middle" font-family="monospace">${hrd.metrics.securityScore}</text>
        <text x="${cx.toFixed(1)}" y="${H - 10}" fill="${isSel ? '#eef4fc' : '#98abc4'}" font-size="10.5" font-weight="${isSel ? 700 : 500}" text-anchor="middle">${cur.scenario.shortName}</text>
      `;
    })
    .join('');

  return `
    <svg class="svg-responsive" viewBox="0 0 ${W} ${H}" role="img" aria-label="Five adversarial scenario security scores">
      ${grid}
      ${bars}
    </svg>
  `;
}

/* ==================== TAB 3: MATRIX EXPLORER ==================== */

function renderMatrixExplorer(sim) {
  const { finalState, roles, scenario, metrics } = sim;
  $('#matrix-title').textContent = `Validator × Miner Yuma Consensus Matrix — ${scenario.name}`;
  $('#badge-sum-i').textContent = `sum(I) = ${metrics.incentiveSum.toFixed(6)}`;
  $('#badge-sum-d').textContent = `sum(D) = ${metrics.dividendSum.toFixed(6)}`;

  let mat;
  let hueRgb = '34, 211, 238';
  if (state.matrixMode === 'weights') {
    mat = finalState.weights;
    hueRgb = '34, 211, 238';
  } else if (state.matrixMode === 'clipped') {
    mat = finalState.clipped;
    hueRgb = '56, 189, 248';
  } else if (state.matrixMode === 'bonds') {
    mat = finalState.bonds;
    hueRgb = '16, 185, 129';
  } else {
    mat = finalState.weights.map((row, i) =>
      row.map((w, j) => Math.max(0, w - finalState.clipped[i][j]))
    );
    hueRgb = '239, 68, 68';
  }

  let maxVal = 0.001;
  for (const row of mat) for (const v of row) if (v > maxVal) maxVal = v;

  const cols = roles.miners;
  const gridCols = `96px repeat(${cols}, minmax(22px, 1fr))`;

  let html = `<div class="heatmap-grid" style="grid-template-columns:${gridCols}">`;
  html += `<div class="hm-head" style="text-align:left">Val \\ Miner</div>`;
  for (let j = 0; j < cols; j++) {
    const isAdvM = roles.adversarialMiners.includes(j);
    html += `<div class="hm-head ${isAdvM ? 'adv' : ''}">M${j}${isAdvM ? '*' : ''}</div>`;
  }

  for (let i = 0; i < roles.validators; i++) {
    const isAdvV = roles.adversarialValidators.includes(i);
    html += `<div class="hm-row-label ${isAdvV ? 'adv' : ''}">V${i} (${(finalState.stakes[i] * 100).toFixed(0)}%)${isAdvV ? ' ADV' : ''}</div>`;
    for (let j = 0; j < cols; j++) {
      const val = mat[i][j];
      const norm = Math.min(1, val / maxVal);
      const alpha = (0.06 + norm * 0.86).toFixed(2);
      const label = val >= 0.01 ? (val * 100).toFixed(0) : '';
      html += `<div class="hm-cell" style="background:rgba(${hueRgb},${alpha})" title="V${i} -> M${j}: ${(val * 100).toFixed(2)}%">${label}</div>`;
    }
  }
  html += `</div>`;
  $('#matrix-heatmap').innerHTML = html;

  // Miner Incentive Split SVG
  const W = 580;
  const H = 200;
  const pad = { top: 18, right: 12, bottom: 26, left: 38 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const maxI = Math.max(0.08, ...finalState.incentive) * 1.15;
  const bw = plotW / cols - 4;

  const minerBars = finalState.incentive
    .map((inc, j) => {
      const x = pad.left + j * (plotW / cols) + 2;
      const h = (inc / maxI) * plotH;
      const y = pad.top + plotH - h;
      const isAdv = roles.adversarialMiners.includes(j);
      const color = isAdv ? '#ef4444' : '#22d3ee';
      const showLbl = j % 3 === 0 || isAdv;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(4, bw).toFixed(1)}" height="${Math.max(1.5, h).toFixed(1)}" rx="2" fill="${color}" />
        ${showLbl ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 8}" fill="${isAdv ? '#f87171' : '#647894'}" font-size="9.5" text-anchor="middle" font-family="monospace">M${j}</text>` : ''}
      `;
    })
    .join('');

  $('#chart-miner-split').innerHTML = `
    <svg class="svg-responsive" viewBox="0 0 ${W} ${H}">
      <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="rgba(148,178,214,0.2)"/>
      <text x="${pad.left - 6}" y="${pad.top + 8}" fill="#647894" font-size="10" text-anchor="end" font-family="monospace">${(maxI * 100).toFixed(0)}%</text>
      <text x="${pad.left - 6}" y="${pad.top + plotH}" fill="#647894" font-size="10" text-anchor="end" font-family="monospace">0%</text>
      ${minerBars}
    </svg>
  `;

  // Validator Stake vs Dividend SVG
  const vCount = roles.validators;
  const maxV = Math.max(0.15, ...finalState.stakes, ...finalState.dividends) * 1.15;
  const vGroup = plotW / vCount;
  const vBar = Math.max(5, vGroup * 0.34);

  const valBars = finalState.stakes
    .map((st, i) => {
      const div = finalState.dividends[i];
      const cx = pad.left + i * vGroup + vGroup / 2;
      const sH = (st / maxV) * plotH;
      const dH = (div / maxV) * plotH;
      const isAdv = roles.adversarialValidators.includes(i);
      return `
        <rect x="${(cx - vBar - 1).toFixed(1)}" y="${(pad.top + plotH - sH).toFixed(1)}" width="${vBar.toFixed(1)}" height="${Math.max(1.5, sH).toFixed(1)}" rx="2" fill="rgba(148,178,214,0.45)" />
        <rect x="${(cx + 1).toFixed(1)}" y="${(pad.top + plotH - dH).toFixed(1)}" width="${vBar.toFixed(1)}" height="${Math.max(1.5, dH).toFixed(1)}" rx="2" fill="${isAdv ? '#ef4444' : '#10b981'}" />
        <text x="${cx.toFixed(1)}" y="${H - 8}" fill="${isAdv ? '#f87171' : '#647894'}" font-size="9.5" text-anchor="middle" font-family="monospace">V${i}</text>
      `;
    })
    .join('');

  $('#chart-validator-split').innerHTML = `
    <svg class="svg-responsive" viewBox="0 0 ${W} ${H}">
      <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="rgba(148,178,214,0.2)"/>
      <text x="${pad.left - 6}" y="${pad.top + 8}" fill="#647894" font-size="10" text-anchor="end" font-family="monospace">${(maxV * 100).toFixed(0)}%</text>
      <text x="${pad.left - 6}" y="${pad.top + plotH}" fill="#647894" font-size="10" text-anchor="end" font-family="monospace">0%</text>
      ${valBars}
    </svg>
  `;
}

/* ==================== TAB 4: CI/CD HARDENING DIFF & EXPORT ==================== */

function renderExportTab(fullAudit) {
  const plan = fullAudit.hardeningPlan;
  const gain = fullAudit.hardenedCompositeScore - fullAudit.compositeScore;
  const drainCut = Number(Math.max(0, fullAudit.avgDrainPct - fullAudit.hardenedAvgDrainPct).toFixed(2));

  $('#export-summary-banner').innerHTML = `
    <div>
      <div class="mono" style="font-size:11px;color:var(--accent-cyan);letter-spacing:0.06em">COMPOSITE SUBNET INCENTIVE AUDIT · SN${state.activeNetuid}</div>
      <div style="font-size:20px;font-weight:800;margin-top:3px">
        Score <span class="mono" style="color:${scoreColor(fullAudit.compositeScore)}">${fullAudit.compositeScore}/100 (Grade ${fullAudit.grade})</span>
        &rarr; Hardened Target <span class="mono" style="color:var(--accent-emerald)">${fullAudit.hardenedCompositeScore}/100 (Grade A)</span>
      </div>
      <div style="font-size:12.5px;color:var(--text-secondary);margin-top:2px">
        Average attacker drain drops from <strong>${fullAudit.avgDrainPct}%</strong> to <strong>${fullAudit.hardenedAvgDrainPct}%</strong> (-${drainCut} pp) across all 5 adversarial vectors.
      </div>
    </div>
    <div style="display:flex;gap:8px;align-items:center">
      <span class="badge ${gain > 0 ? 'badge-emerald' : 'badge-cyan'}">+${Math.max(0, gain)} SCORE PTS POTENTIAL</span>
    </div>
  `;

  $('#diff-table-body').innerHTML = plan.diff
    .map(
      (row) => `
      <tr>
        <td class="mono" style="font-weight:700">${row.param}</td>
        <td class="mono" style="color:var(--text-secondary)">${row.onChainField}</td>
        <td><span class="badge ${row.changed ? 'badge-amber' : 'badge-emerald'}">${row.current}</span></td>
        <td><span class="badge badge-cyan">${row.recommended}</span></td>
        <td style="color:var(--text-secondary)">${row.rationale}</td>
      </tr>
    `
    )
    .join('');

  $('#btcli-subtitle').textContent = `Executable Bittensor CLI commands for Subnet SN${state.activeNetuid}`;
  $('#code-btcli').textContent = plan.btcliCommands.join('\n');

  const ghaYaml = `name: YumaGuard Subnet Incentive Gate
on: [pull_request, push]

jobs:
  incentive-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - name: Run 5-Attack Yuma Consensus Adversarial Suite
        run: |
          node bin/yumaguard.mjs audit \\
            --scenario all \\
            --profile hardened \\
            --min-score 75 \\
            --json > yumaguard-audit.json
      - name: Verify Live Finney Subnet Parameters
        run: node bin/yumaguard.mjs subnet --netuid ${state.activeNetuid} --network finney`;

  $('#code-gha').textContent = ghaYaml;
}

/* ==================== MASTER ANALYTICS RENDER ==================== */

function renderAllAnalytics() {
  const fullAudit = runFullAudit(state.params, state.activeNetuid);
  const hardAudit = runFullAudit({ ...state.params, ...DEFAULT_HARDENED_PARAMS }, state.activeNetuid);
  const cmp = compareHardening(state.activeScenario, state.params, {}, state.activeNetuid);

  renderScenarioStrip(fullAudit);

  const cur = cmp.vulnerable;
  const hrd = cmp.hardened;

  $('#active-profile-label').textContent = `Profile: ${state.profileLabel}`;
  $('#lab-scenario-title').textContent = cur.scenario.name;
  $('#lab-scenario-desc').textContent = `${cur.scenario.summary} Defense: ${cur.scenario.primaryDefense}`;
  const riskEl = $('#lab-risk-badge');
  riskEl.textContent = `${cur.metrics.riskLevel} RISK`;
  riskEl.className = `badge ${riskBadgeClass(cur.metrics.riskLevel)}`;

  $('#lab-kpis').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-title">Security Score</div>
      <div class="kpi-big mono" style="color:${scoreColor(cur.metrics.securityScore)}">${cur.metrics.securityScore}<span style="font-size:13px;color:var(--text-muted)">/100</span></div>
      <div class="kpi-delta mono">Hardened: <strong style="color:#34d399">${hrd.metrics.securityScore}/100</strong> (+${Math.max(0, cmp.delta.scoreGain)})</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-title">Attacker Emission Drain</div>
      <div class="kpi-big mono" style="color:${cur.metrics.attackerDrainPct > 15 ? '#f87171' : '#34d399'}">${cur.metrics.attackerDrainPct}%</div>
      <div class="kpi-delta mono">Hardened: <strong style="color:#34d399">${hrd.metrics.attackerDrainPct}%</strong> (-${cmp.delta.relativeDrainCutPct}% cut)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-title">Honest Miner / Val Share</div>
      <div class="kpi-big mono" style="color:#22d3ee">${cur.metrics.honestSharePct}%</div>
      <div class="kpi-delta mono">Hardened: <strong style="color:#34d399">${hrd.metrics.honestSharePct}%</strong></div>
    </div>
    <div class="kpi-card">
      <div class="kpi-title">Gini / Nakamoto</div>
      <div class="kpi-big mono">${cur.metrics.gini.toFixed(2)} <span style="font-size:14px;color:var(--text-muted)">/ N=${cur.metrics.nakamoto}</span></div>
      <div class="kpi-delta mono">Hardened: ${hrd.metrics.gini.toFixed(2)} / N=${hrd.metrics.nakamoto}</div>
    </div>
  `;

  $('#chart-trajectory').innerHTML = renderTrajectorySvg(cur.trajectory, hrd.trajectory);
  $('#chart-suite-bars').innerHTML = renderSuiteBarsSvg(fullAudit, hardAudit);

  renderMatrixExplorer(cur);
  renderExportTab(fullAudit);
}

/* ==================== CONTROLS & EVENTS ==================== */

function syncControlsFromState() {
  const p = state.params;
  $('#ctrl-cr-enabled').checked = Boolean(p.commitRevealEnabled);
  $('#ctrl-la-enabled').checked = Boolean(p.liquidAlphaEnabled);
  $('#ctrl-kappa').value = p.kappa;
  $('#val-kappa').textContent = Number(p.kappa).toFixed(2);
  $('#ctrl-cartel').value = p.cartelStakePct;
  $('#val-cartel').textContent = `${p.cartelStakePct}%`;
  $('#ctrl-cr-interval').value = p.commitRevealInterval;
  $('#val-cr-interval').textContent = `${p.commitRevealInterval}e`;
  $('#ctrl-alpha-high').value = p.alphaHigh;
  $('#val-alpha-high').textContent = Number(p.alphaHigh).toFixed(2);
  $('#ctrl-bma').value = p.bondsMovingAvg;
  $('#val-bma').textContent = fmtNum(p.bondsMovingAvg);
  $('#ctrl-immunity').value = p.immunityPeriod;
  $('#val-immunity').textContent = fmtNum(p.immunityPeriod);
  $('#ctrl-min-weights').value = p.minAllowedWeights;
  $('#val-min-weights').textContent = String(p.minAllowedWeights);
}

function bindEvents() {
  $$('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('#btn-ping-all').addEventListener('click', pingAllNetworks);
  $('#btn-query-subnet').addEventListener('click', queryCustomSubnet);

  $('#preset-vulnerable').addEventListener('click', () => {
    state.profileLabel = 'Vulnerable Baseline';
    state.params = { ...DEFAULT_VULNERABLE_PARAMS };
    syncControlsFromState();
    renderAllAnalytics();
  });

  $('#preset-hardened').addEventListener('click', () => {
    state.profileLabel = 'Hardened Recommended';
    state.params = { ...DEFAULT_VULNERABLE_PARAMS, ...DEFAULT_HARDENED_PARAMS };
    syncControlsFromState();
    renderAllAnalytics();
  });

  $('#preset-sn19').addEventListener('click', () => {
    const sn19 = state.subnets.find((s) => s.netuid === 19);
    if (sn19) {
      state.activeNetuid = 19;
      state.profileLabel = 'Live Finney SN19 (Nineteen)';
      state.params = subnetToSimParams(sn19);
      syncControlsFromState();
      renderAllAnalytics();
    }
  });

  const onParamChange = () => {
    state.profileLabel = 'Custom Interactive Config';
    state.params.commitRevealEnabled = $('#ctrl-cr-enabled').checked;
    state.params.liquidAlphaEnabled = $('#ctrl-la-enabled').checked;
    state.params.kappa = Number($('#ctrl-kappa').value);
    state.params.cartelStakePct = Number($('#ctrl-cartel').value);
    state.params.copierStakePct = Math.min(44, Math.max(8, Math.round(state.params.cartelStakePct * 0.68)));
    state.params.commitRevealInterval = Number($('#ctrl-cr-interval').value);
    if (state.params.commitRevealEnabled && state.params.commitRevealInterval === 0) {
      state.params.commitRevealInterval = 2;
    }
    state.params.alphaHigh = Number($('#ctrl-alpha-high').value);
    state.params.bondsMovingAvg = Number($('#ctrl-bma').value);
    state.params.immunityPeriod = Number($('#ctrl-immunity').value);
    state.params.minAllowedWeights = Number($('#ctrl-min-weights').value);
    state.params.maxWeightCap =
      state.params.minAllowedWeights >= 12
        ? 0.10
        : state.params.minAllowedWeights >= 6
        ? 0.20
        : 1.0;

    syncControlsFromState();
    renderAllAnalytics();
  };

  [
    '#ctrl-cr-enabled',
    '#ctrl-la-enabled',
    '#ctrl-kappa',
    '#ctrl-cartel',
    '#ctrl-cr-interval',
    '#ctrl-alpha-high',
    '#ctrl-bma',
    '#ctrl-immunity',
    '#ctrl-min-weights',
  ].forEach((sel) => {
    $(sel).addEventListener('input', onParamChange);
    $(sel).addEventListener('change', onParamChange);
  });

  $$('#matrix-mode-buttons [data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.matrixMode = btn.dataset.mode;
      $$('#matrix-mode-buttons [data-mode]').forEach((b) =>
        b.classList.toggle('btn-primary', b.dataset.mode === state.matrixMode)
      );
      renderMatrixExplorer(simulateScenario(state.activeScenario, state.params));
    });
  });

  $('#btn-copy-btcli').addEventListener('click', async () => {
    await navigator.clipboard?.writeText($('#code-btcli').textContent);
    $('#btn-copy-btcli').textContent = 'Copied!';
    setTimeout(() => ($('#btn-copy-btcli').textContent = 'Copy Commands'), 1400);
  });

  $('#btn-copy-gha').addEventListener('click', async () => {
    await navigator.clipboard?.writeText($('#code-gha').textContent);
    $('#btn-copy-gha').textContent = 'Copied!';
    setTimeout(() => ($('#btn-copy-gha').textContent = 'Copy YAML'), 1400);
  });

  $('#btn-download-json').addEventListener('click', () => {
    const audit = runFullAudit(state.params, state.activeNetuid);
    const payload = {
      tool: 'YumaGuard v1.0.0',
      exportedAt: new Date().toISOString(),
      finneyBlock: state.networks.finney?.blockNumber ?? null,
      compositeScore: audit.compositeScore,
      grade: audit.grade,
      hardenedCompositeScore: audit.hardenedCompositeScore,
      scenarios: audit.scenarios.map((s) => ({
        id: s.scenario.id,
        name: s.scenario.name,
        metrics: s.metrics,
      })),
      hardeningDiff: audit.hardeningPlan.diff,
      btcliCommands: audit.hardeningPlan.btcliCommands,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yumaguard-audit-sn${state.activeNetuid}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

function switchTab(tabId) {
  state.activeTab = tabId;
  $$('.tab-btn').forEach((b) => {
    const active = b.dataset.tab === tabId;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  $$('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${tabId}`);
  });
}

async function init() {
  bindEvents();
  syncControlsFromState();

  try {
    const res = await fetch('./data/live_finney_snapshot.json');
    const snap = await res.json();
    state.snapshotCapturedAt = snap.capturedAt;
    state.networks.finney = { ...snap.networks.finney, source: 'verified-snapshot' };
    state.networks.testnet = { ...snap.networks.testnet, source: 'verified-snapshot' };
    state.subnets = snap.finneySubnets || [];
    setStatusPill(
      `FINNEY #${fmtNum(snap.networks.finney.blockNumber)} · specVersion ${snap.networks.finney.specVersion}`,
      false
    );
  } catch {
    setStatusPill('Ready — Click Live RPC Ping', false);
  }

  renderNetworkCards();
  renderSubnetTable();
  renderAllAnalytics();
}

init();

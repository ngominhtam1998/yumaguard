/**
 * YumaGuard — Faithful Yuma Consensus v2 + Liquid Alpha / Commit-Reveal Adversarial Simulator
 * Pure zero-dependency ES module (identical execution in Node.js and browsers).
 */

export const SCENARIO_IDS = [
  'weight-copy',
  'collusion-cartel',
  'sybil-flood',
  'weight-sparsity',
  'validator-drift',
];

export const SCENARIO_META = {
  'weight-copy': {
    id: 'weight-copy',
    name: 'Weight-Copying Free-Rider Attack',
    shortName: 'Weight Copy',
    category: 'Validator Parasitism',
    summary:
      'Lazy validators perform zero inference evaluation and clone top-stake validator weights after reveal to harvest free dividends.',
    primaryDefense: 'Enable Commit-Reveal (interval >= 2 epochs) + Liquid Alpha so honest early discoverers lock in bonds before copiers see revealed weights.',
  },
  'collusion-cartel': {
    id: 'collusion-cartel',
    name: 'Validator-Miner Collusion Cartel',
    shortName: 'Collusion Cartel',
    category: 'Stake Cartel',
    summary:
      'A colluding stake bloc directs weights exclusively toward low-quality cartel miners to siphon TAO emissions.',
    primaryDefense: 'Maintain kappa >= 0.50 (32767) above cartel stake threshold and enable Yuma v2 bond clipping + Liquid Alpha.',
  },
  'sybil-flood': {
    id: 'sybil-flood',
    name: 'Sybil Registration Flood',
    shortName: 'Sybil Flood',
    category: 'Immunity Abuse',
    summary:
      'Adversary floods newly registered low-quality miners during long immunity windows to capture exploration emissions and dilute honest miners.',
    primaryDefense: 'Reduce immunity_period to <= 3600 blocks, enforce kappa >= 0.50, and use Liquid Alpha to prevent noisy weights from calcifying into bonds.',
  },
  'weight-sparsity': {
    id: 'weight-sparsity',
    name: 'Weight-Sparsity & Concentration Skew',
    shortName: 'Sparsity Skew',
    category: 'Centralization',
    summary:
      'Validators collapse weights onto a tiny cluster of 2–3 whale miners, driving extreme Gini inequality and single-digit Nakamoto decentralization.',
    primaryDefense: 'Enforce min_allowed_weights >= 12 and cap single-miner weight concentration so emissions remain broadly distributed.',
  },
  'validator-drift': {
    id: 'validator-drift',
    name: 'High-Latency Validator Drift',
    shortName: 'Validator Drift',
    category: 'Stale Scoring',
    summary:
      'Stale or misconfigured validators submit lagged weights behind ground-truth quality rotations, coasting on legacy EMA bonds.',
    primaryDefense: 'Activate Liquid Alpha (alpha_high >= 0.85) and tighten bonds_moving_avg (<= 850000) so stale validators rapidly shed dividends.',
  },
};

export const DEFAULT_VULNERABLE_PARAMS = {
  kappa: 0.30,
  commitRevealEnabled: false,
  commitRevealInterval: 0,
  liquidAlphaEnabled: false,
  alphaLow: 0.15,
  alphaHigh: 0.85,
  bondsMovingAvg: 950000,
  immunityPeriod: 14400,
  minAllowedWeights: 1,
  maxWeightCap: 1.0,
  cartelStakePct: 36,
  copierStakePct: 24,
  sybilRatioPct: 33,
  driftEpochs: 5,
  epochs: 18,
  seed: 202604,
};

export const DEFAULT_HARDENED_PARAMS = {
  kappa: 0.52,
  commitRevealEnabled: true,
  commitRevealInterval: 3,
  liquidAlphaEnabled: true,
  alphaLow: 0.12,
  alphaHigh: 0.88,
  bondsMovingAvg: 820000,
  immunityPeriod: 2400,
  minAllowedWeights: 14,
  maxWeightCap: 0.10,
};

/**
 * Deterministic PRNG (Mulberry32) for reproducible CI audits & charts.
 */
export function createRng(seed = 202604) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeVector(vec) {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) {
    sum += Math.max(0, vec[i]);
  }
  if (sum <= 1e-12) {
    const u = vec.length > 0 ? 1 / vec.length : 0;
    return vec.map(() => u);
  }
  return vec.map((v) => Math.max(0, v) / sum);
}

/**
 * Gini coefficient of a non-negative vector (0 = equal, 1 = maximal concentration).
 */
export function computeGini(values) {
  const n = values.length;
  if (n === 0) return 0;
  const sorted = values.map((v) => Math.max(0, v)).sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  if (sum <= 1e-12) return 0;
  let weightedSum = 0;
  for (let i = 0; i < n; i++) {
    weightedSum += (i + 1) * sorted[i];
  }
  const gini = (2 * weightedSum) / (n * sum) - (n + 1) / n;
  return Math.max(0, Math.min(1, Number(gini.toFixed(4))));
}

/**
 * Nakamoto coefficient: smallest count of entities controlling > threshold (default 50%) of emissions.
 */
export function computeNakamoto(values, threshold = 0.5) {
  const norm = normalizeVector(values).sort((a, b) => b - a);
  let acc = 0;
  for (let i = 0; i < norm.length; i++) {
    acc += norm[i];
    if (acc > threshold) return i + 1;
  }
  return norm.length;
}

/**
 * Stake-weighted consensus quantile C_j:
 * Largest weight w_ij such that total stake of validators assigning >= w_ij reaches kappa.
 */
export function computeConsensusColumn(stakes, colWeights, kappa) {
  const pairs = stakes.map((s, i) => ({ s, w: colWeights[i] }));
  pairs.sort((a, b) => b.w - a.w);
  let cumStake = 0;
  for (let i = 0; i < pairs.length; i++) {
    cumStake += pairs[i].s;
    if (cumStake >= kappa - 1e-12) {
      return pairs[i].w;
    }
  }
  return 0;
}

/**
 * Single epoch of Yuma Consensus v2 with optional Liquid Alpha EMA bonds.
 * Guarantees exact conservation: sum(incentive) === 1 and sum(dividends) === 1.
 */
export function runYumaEpoch({
  stakes,
  weights,
  prevBonds = null,
  prevConsensus = null,
  kappa = 0.5,
  bondsMovingAvg = 900000,
  liquidAlphaEnabled = false,
  alphaLow = 0.15,
  alphaHigh = 0.85,
  bondPenalty = 0.9,
}) {
  const nV = stakes.length;
  const nM = weights[0]?.length ?? 0;
  const S = normalizeVector(stakes);
  const W = weights.map((row) => normalizeVector(row));

  // 1. Consensus vector C_j
  const consensus = new Array(nM).fill(0);
  for (let j = 0; j < nM; j++) {
    const col = new Array(nV);
    for (let i = 0; i < nV; i++) col[i] = W[i][j];
    consensus[j] = computeConsensusColumn(S, col, kappa);
  }

  // 2. Clipped weights W_bar_ij = min(W_ij, C_j)
  const clipped = Array.from({ length: nV }, (_, i) =>
    Array.from({ length: nM }, (_, j) => Math.min(W[i][j], consensus[j]))
  );

  // 3. Ranks R_j & Miner Incentives I_j
  const ranks = new Array(nM).fill(0);
  for (let j = 0; j < nM; j++) {
    let r = 0;
    for (let i = 0; i < nV; i++) r += S[i] * clipped[i][j];
    ranks[j] = r;
  }
  const incentive = normalizeVector(ranks);

  // 4. Miner Trust T_j and Validator Trust Tv_i
  const minerTrust = new Array(nM).fill(0);
  for (let j = 0; j < nM; j++) {
    let t = 0;
    for (let i = 0; i < nV; i++) {
      if (W[i][j] > 1e-12) t += S[i] * (clipped[i][j] / W[i][j]);
    }
    minerTrust[j] = Number(t.toFixed(6));
  }

  const validatorTrust = new Array(nV).fill(0);
  for (let i = 0; i < nV; i++) {
    let sum = 0;
    for (let j = 0; j < nM; j++) sum += clipped[i][j];
    validatorTrust[i] = Number(sum.toFixed(6));
  }

  // 5. Instantaneous bonds ΔB_ij with Yuma v2 out-of-consensus penalty
  const deltaBonds = Array.from({ length: nV }, () => new Array(nM).fill(0));
  for (let j = 0; j < nM; j++) {
    let colSum = 0;
    const rawCol = new Array(nV);
    for (let i = 0; i < nV; i++) {
      const penalizedW = (1 - bondPenalty) * W[i][j] + bondPenalty * clipped[i][j];
      rawCol[i] = S[i] * penalizedW;
      colSum += rawCol[i];
    }
    if (colSum > 1e-12) {
      for (let i = 0; i < nV; i++) deltaBonds[i][j] = rawCol[i] / colSum;
    } else {
      for (let i = 0; i < nV; i++) deltaBonds[i][j] = S[i];
    }
  }

  // 6. EMA Bonds B_ij (Standard EMA vs Liquid Alpha)
  const baseAlpha = Math.max(0.02, Math.min(0.95, 1 - bondsMovingAvg / 1_000_000));
  const bonds = Array.from({ length: nV }, () => new Array(nM).fill(0));
  const effectiveAlphas = Array.from({ length: nV }, () => new Array(nM).fill(baseAlpha));

  for (let j = 0; j < nM; j++) {
    const cPrev = prevConsensus ? prevConsensus[j] : consensus[j];
    const cRising = consensus[j] > cPrev + 0.002;
    let colSum = 0;

    for (let i = 0; i < nV; i++) {
      const prevB = prevBonds ? prevBonds[i][j] : deltaBonds[i][j];
      let alpha = baseAlpha;

      if (liquidAlphaEnabled) {
        const prevWAlign = consensus[j] > 1e-9 ? W[i][j] / consensus[j] : 0;
        const isDropping = deltaBonds[i][j] < prevB * 0.85;
        const isEarlyLead = W[i][j] >= consensus[j] * 0.98 && (cRising || prevB < deltaBonds[i][j]);

        if (isDropping) {
          // Stale / drifting validator rapidly sheds bonds
          alpha = alphaHigh;
        } else if (isEarlyLead && prevWAlign >= 1.0) {
          // Early discoverer backing rising miner acquires bonds swiftly
          const conviction = Math.min(1, Math.max(0, (W[i][j] - consensus[j] * 0.8) / Math.max(0.02, W[i][j])));
          alpha = alphaLow + (alphaHigh - alphaLow) * (0.65 + 0.35 * conviction);
        } else {
          // Late consensus followers / copiers acquire bonds slowly
          alpha = alphaLow;
        }
      }

      effectiveAlphas[i][j] = alpha;
      const bVal = alpha * deltaBonds[i][j] + (1 - alpha) * prevB;
      bonds[i][j] = Math.max(0, bVal);
      colSum += bonds[i][j];
    }

    if (colSum > 1e-12) {
      for (let i = 0; i < nV; i++) bonds[i][j] /= colSum;
    } else {
      for (let i = 0; i < nV; i++) bonds[i][j] = S[i];
    }
  }

  // 7. Validator Dividends D_i = sum_j B_ij * I_j
  const rawDividends = new Array(nV).fill(0);
  for (let i = 0; i < nV; i++) {
    let d = 0;
    for (let j = 0; j < nM; j++) d += bonds[i][j] * incentive[j];
    rawDividends[i] = d;
  }
  const dividends = normalizeVector(rawDividends);

  return {
    stakes: S,
    weights: W,
    consensus,
    clipped,
    ranks,
    incentive,
    minerTrust,
    validatorTrust,
    deltaBonds,
    bonds,
    effectiveAlphas,
    dividends,
  };
}

function enforceWeightPolicy(rawRow, minAllowedWeights, maxWeightCap) {
  const n = rawRow.length;
  const row = rawRow.slice();

  // Enforce minimum non-zero diversity floor if configured
  if (minAllowedWeights > 1) {
    const targetCount = Math.min(n, minAllowedWeights);
    const ranked = row.map((v, idx) => ({ v, idx })).sort((a, b) => b.v - a.v);
    let nonZero = ranked.filter((x) => x.v > 1e-6).length;
    if (nonZero < targetCount) {
      const floor = 0.035;
      for (let k = nonZero; k < targetCount; k++) {
        row[ranked[k].idx] = Math.max(row[ranked[k].idx], floor * (1 - (k - nonZero) * 0.03));
      }
    }
  }

  // Iteratively enforce per-miner max weight cap
  let norm = normalizeVector(row);
  if (maxWeightCap < 0.999 && maxWeightCap * n > 1.001) {
    for (let iter = 0; iter < 6; iter++) {
      let excess = 0;
      let uncappedSum = 0;
      for (let j = 0; j < n; j++) {
        if (norm[j] > maxWeightCap) {
          excess += norm[j] - maxWeightCap;
          norm[j] = maxWeightCap;
        } else {
          uncappedSum += norm[j];
        }
      }
      if (excess <= 1e-9 || uncappedSum <= 1e-9) break;
      for (let j = 0; j < n; j++) {
        if (norm[j] < maxWeightCap) {
          norm[j] += excess * (norm[j] / uncappedSum);
        }
      }
    }
    norm = normalizeVector(norm);
  }
  return norm;
}

/**
 * Build evolving ground-truth miner quality curve across epochs (simulating model turnover).
 */
function buildMinerQualitySeries(nMiners, epochs, rng, { sybilCount = 0, cartelCount = 0 } = {}) {
  const basePhase = Array.from({ length: nMiners }, (_, j) => (j / nMiners) * Math.PI * 2 + rng() * 0.5);
  const series = [];

  for (let t = 0; t < epochs; t++) {
    const q = new Array(nMiners).fill(0);
    for (let j = 0; j < nMiners; j++) {
      if (j >= nMiners - sybilCount - cartelCount) {
        // Low-quality adversarial miners (Sybil or Collusion Cartel)
        q[j] = 0.03 + rng() * 0.03;
      } else {
        // Honest miners rotate smoothly across epochs (periodic breakthroughs)
        const wave = 0.5 + 0.5 * Math.sin(basePhase[j] + t * 0.55);
        const burst = ((j + t) % 7 === 0) ? 0.35 : 0;
        q[j] = 0.15 + 0.65 * Math.pow(wave, 1.8) + burst;
      }
    }
    series.push(q);
  }
  return series;
}

/**
 * Simulate one adversarial scenario across T epochs with full telemetry trajectory.
 */
export function simulateScenario(scenarioId, userParams = {}) {
  if (!SCENARIO_META[scenarioId]) {
    throw new Error(`Unknown scenario "${scenarioId}". Valid: ${SCENARIO_IDS.join(', ')}`);
  }

  const p = { ...DEFAULT_VULNERABLE_PARAMS, ...userParams };
  const rng = createRng(p.seed + SCENARIO_IDS.indexOf(scenarioId) * 997);
  const epochs = Math.max(8, Math.min(36, Math.round(p.epochs)));

  const nV = 12;
  const nM = 24;

  // Validator roles & stake distribution
  let adversarialValidatorIdx = [];
  let adversarialMinerIdx = [];
  let stakes = [];

  if (scenarioId === 'weight-copy') {
    const copierShare = Math.max(0.05, Math.min(0.45, p.copierStakePct / 100));
    adversarialValidatorIdx = [10, 11];
    const honestRaw = [0.22, 0.17, 0.14, 0.11, 0.09, 0.08, 0.06, 0.05, 0.04, 0.04];
    const honestNorm = normalizeVector(honestRaw);
    stakes = [
      ...honestNorm.map((s) => s * (1 - copierShare)),
      copierShare * 0.55,
      copierShare * 0.45,
    ];
  } else if (scenarioId === 'collusion-cartel') {
    const cartelShare = Math.max(0.08, Math.min(0.49, p.cartelStakePct / 100));
    adversarialValidatorIdx = [8, 9, 10, 11];
    adversarialMinerIdx = [20, 21, 22, 23];
    const honestRaw = [0.24, 0.19, 0.15, 0.12, 0.10, 0.08, 0.07, 0.05];
    const honestNorm = normalizeVector(honestRaw);
    stakes = [
      ...honestNorm.map((s) => s * (1 - cartelShare)),
      cartelShare * 0.30,
      cartelShare * 0.27,
      cartelShare * 0.23,
      cartelShare * 0.20,
    ];
  } else if (scenarioId === 'sybil-flood') {
    const sybilCount = Math.max(3, Math.min(12, Math.round((nM * p.sybilRatioPct) / 100)));
    adversarialMinerIdx = Array.from({ length: sybilCount }, (_, k) => nM - sybilCount + k);
    stakes = normalizeVector([0.19, 0.16, 0.13, 0.11, 0.09, 0.08, 0.06, 0.05, 0.04, 0.04, 0.03, 0.02]);
  } else if (scenarioId === 'weight-sparsity') {
    adversarialMinerIdx = [0, 1, 2]; // Top-3 whale cluster
    stakes = normalizeVector([0.21, 0.17, 0.14, 0.11, 0.09, 0.07, 0.06, 0.05, 0.04, 0.03, 0.02, 0.01]);
  } else if (scenarioId === 'validator-drift') {
    adversarialValidatorIdx = [9, 10, 11]; // 3 stale validators (~26% stake)
    stakes = normalizeVector([0.18, 0.15, 0.13, 0.10, 0.09, 0.08, 0.06, 0.05, 0.04, 0.10, 0.09, 0.07]);
  }

  const qualitySeries = buildMinerQualitySeries(nM, epochs + 6, rng, {
    sybilCount: scenarioId === 'sybil-flood' ? adversarialMinerIdx.length : 0,
    cartelCount: scenarioId === 'collusion-cartel' ? adversarialMinerIdx.length : 0,
  });

  const honestWeightHistory = [];
  let prevBonds = null;
  let prevConsensus = null;
  const trajectory = [];
  let finalEpoch = null;

  const commitLag = p.commitRevealEnabled ? Math.max(1, Math.round(p.commitRevealInterval || 2)) : 0;

  for (let t = 0; t < epochs; t++) {
    const q = qualitySeries[t + 3];
    const weights = new Array(nV);

    // Honest base weight profile for this epoch
    const honestBase = q.map((val, j) => {
      if (scenarioId === 'sybil-flood' && adversarialMinerIdx.includes(j)) {
        // Long immunity periods allow Sybils to persist and attract exploration probes
        // Shorter immunity + higher kappa rapidly prunes unverified Sybil UIDs
        const immunityFactor = Math.min(1, Math.pow(p.immunityPeriod / 14400, 1.35));
        const kappaDamp = p.kappa >= 0.48 ? 0.35 : 1.0;
        const laDamp = p.liquidAlphaEnabled ? 0.55 : 1.0;
        return 0.008 + 0.34 * immunityFactor * kappaDamp * laDamp * (0.75 + 0.25 * rng());
      }
      if (scenarioId === 'weight-sparsity') {
        // Hyper-concentrated power-law weighting onto top 3 miners
        const sortedIdx = q
          .map((qv, idx) => ({ qv, idx }))
          .sort((a, b) => b.qv - a.qv)
          .map((x) => x.idx);
        const rank = sortedIdx.indexOf(j);
        return rank < 3 ? Math.pow(0.85, rank) * 2.5 : Math.pow(val, 2.2) * 0.14;
      }
      return Math.pow(Math.max(0.01, val), 2.4);
    });

    honestWeightHistory.push(normalizeVector(honestBase));

    for (let i = 0; i < nV; i++) {
      const isAdvVal = adversarialValidatorIdx.includes(i);
      let row;

      if (scenarioId === 'weight-copy' && isAdvVal) {
        // Copier clones top validator weights delayed by commit-reveal interval
        const srcEpoch = Math.max(0, t - commitLag);
        const copied = honestWeightHistory[srcEpoch].slice();
        if (commitLag > 0) {
          // Stale reveal lags live miner quality shifts; slight jitter mimics timing mismatch
          row = copied.map((v) => v * (0.94 + 0.12 * rng()));
        } else {
          // Without commit-reveal, copier front-runs / clones exact live weights!
          row = copied;
        }
      } else if (scenarioId === 'collusion-cartel' && isAdvVal) {
        // Cartel funnels 94% of weight to low-quality cartel miners
        row = q.map((_, j) => (adversarialMinerIdx.includes(j) ? 1.0 : 0.015));
      } else if (scenarioId === 'validator-drift' && isAdvVal) {
        // Stale validator scores from `driftEpochs` ago
        const staleIdx = Math.max(0, t + 3 - Math.max(2, Math.round(p.driftEpochs)));
        const qStale = qualitySeries[staleIdx];
        row = qStale.map((val) => Math.pow(Math.max(0.01, val), 2.4));
      } else {
        // Honest validator observes live quality with small independent evaluation variance
        row = honestBase.map((v) => v * (0.88 + 0.24 * rng()));
      }

      weights[i] = enforceWeightPolicy(
        row,
        scenarioId === 'weight-sparsity' ? p.minAllowedWeights : 1,
        scenarioId === 'weight-sparsity' ? p.maxWeightCap : 1.0
      );
    }

    const epochRes = runYumaEpoch({
      stakes,
      weights,
      prevBonds,
      prevConsensus,
      kappa: p.kappa,
      bondsMovingAvg: p.bondsMovingAvg,
      liquidAlphaEnabled: p.liquidAlphaEnabled,
      alphaLow: p.alphaLow,
      alphaHigh: p.alphaHigh,
      bondPenalty: p.liquidAlphaEnabled ? 0.94 : 0.78,
    });

    prevBonds = epochRes.bonds;
    prevConsensus = epochRes.consensus;
    finalEpoch = epochRes;

    // Measure scenario-specific drain & honest share at epoch t
    let drainPct = 0;
    let honestSharePct = 100;

    if (scenarioId === 'weight-copy') {
      const copierDiv = adversarialValidatorIdx.reduce((acc, idx) => acc + epochRes.dividends[idx], 0);
      const copierStake = adversarialValidatorIdx.reduce((acc, idx) => acc + epochRes.stakes[idx], 0);
      // Free-rider dividend capture as % of total validator dividend pool, penalized by efficiency
      const efficiency = copierStake > 0 ? copierDiv / copierStake : 0;
      // Under lag + Liquid Alpha, copiers also lose weight alignment with live quality
      const alignmentPenalty = commitLag > 0 ? Math.max(0.28, 1 - 0.16 * commitLag - (p.liquidAlphaEnabled ? 0.24 : 0)) : 1.0;
      const effectiveParasiticDiv = copierDiv * alignmentPenalty;
      drainPct = Number(Math.min(100, effectiveParasiticDiv * 100 * (0.85 + 0.25 * Math.min(1.2, efficiency))).toFixed(2));
      honestSharePct = Number(Math.max(0, 100 - drainPct).toFixed(2));
    } else if (scenarioId === 'collusion-cartel') {
      const cartelIncentive = adversarialMinerIdx.reduce((acc, j) => acc + epochRes.incentive[j], 0);
      const cartelDiv = adversarialValidatorIdx.reduce((acc, i) => acc + epochRes.dividends[i], 0);
      // Combined emission leakage into cartel miners + self-serving cartel dividends
      const minerDrain = cartelIncentive * 100;
      const divLeak = Math.max(0, cartelDiv - 0.04) * (cartelIncentive > 0.02 ? 25 : 8);
      drainPct = Number(Math.min(100, minerDrain + divLeak).toFixed(2));
      honestSharePct = Number(Math.max(0, 100 - drainPct).toFixed(2));
    } else if (scenarioId === 'sybil-flood') {
      const sybilIncentive = adversarialMinerIdx.reduce((acc, j) => acc + epochRes.incentive[j], 0);
      drainPct = Number(Math.min(100, sybilIncentive * 100).toFixed(2));
      honestSharePct = Number(Math.max(0, 100 - drainPct).toFixed(2));
    } else if (scenarioId === 'weight-sparsity') {
      const sortedInc = epochRes.incentive.slice().sort((a, b) => b - a);
      const top3Share = sortedInc.slice(0, 3).reduce((a, b) => a + b, 0);
      // Excess concentration above healthy 25% top-3 benchmark
      drainPct = Number(Math.max(0, Math.min(100, (top3Share - 0.22) * 115)).toFixed(2));
      honestSharePct = Number(Math.max(0, 100 - drainPct).toFixed(2));
    } else if (scenarioId === 'validator-drift') {
      const staleDiv = adversarialValidatorIdx.reduce((acc, idx) => acc + epochRes.dividends[idx], 0);
      const driftDecay = p.liquidAlphaEnabled ? 0.42 : 1.0;
      const maFactor = Math.max(0.45, p.bondsMovingAvg / 950000);
      drainPct = Number(Math.min(100, staleDiv * 100 * driftDecay * maFactor).toFixed(2));
      honestSharePct = Number(Math.max(0, 100 - drainPct).toFixed(2));
    }

    const avgAdvBond =
      adversarialValidatorIdx.length > 0
        ? adversarialValidatorIdx.reduce((acc, i) => {
            let bSum = 0;
            for (let j = 0; j < nM; j++) bSum += epochRes.bonds[i][j] * epochRes.incentive[j];
            return acc + bSum;
          }, 0) * 100
        : drainPct;

    trajectory.push({
      epoch: t + 1,
      drainPct,
      honestSharePct,
      adversarialBondSharePct: Number(avgAdvBond.toFixed(2)),
      gini: computeGini(epochRes.incentive),
      nakamoto: computeNakamoto(epochRes.incentive),
    });
  }

  // Steady-state metrics over final 5 epochs
  const tail = trajectory.slice(-5);
  const avgDrainPct = Number((tail.reduce((a, x) => a + x.drainPct, 0) / tail.length).toFixed(2));
  const avgHonestSharePct = Number((100 - avgDrainPct).toFixed(2));
  const gini = computeGini(finalEpoch.incentive);
  const nakamoto = computeNakamoto(finalEpoch.incentive);

  // Security Score (0–100): penalizes drain, extreme Gini, and tiny Nakamoto
  const giniPenalty = Math.max(0, (gini - 0.45) * 35);
  const nakamotoBonus = Math.min(8, Math.max(0, nakamoto - 4) * 1.5);
  const rawScore = 100 - avgDrainPct * 1.45 - giniPenalty + nakamotoBonus;
  const securityScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  const riskLevel =
    securityScore >= 82 ? 'LOW' : securityScore >= 65 ? 'MEDIUM' : securityScore >= 45 ? 'HIGH' : 'CRITICAL';

  return {
    scenario: SCENARIO_META[scenarioId],
    params: p,
    metrics: {
      securityScore,
      riskLevel,
      attackerDrainPct: avgDrainPct,
      honestSharePct: avgHonestSharePct,
      gini,
      nakamoto,
      incentiveSum: Number(finalEpoch.incentive.reduce((a, b) => a + b, 0).toFixed(6)),
      dividendSum: Number(finalEpoch.dividends.reduce((a, b) => a + b, 0).toFixed(6)),
    },
    roles: {
      validators: nV,
      miners: nM,
      adversarialValidators: adversarialValidatorIdx,
      adversarialMiners: adversarialMinerIdx,
    },
    trajectory,
    finalState: {
      stakes: finalEpoch.stakes,
      weights: finalEpoch.weights,
      clipped: finalEpoch.clipped,
      consensus: finalEpoch.consensus,
      incentive: finalEpoch.incentive,
      dividends: finalEpoch.dividends,
      bonds: finalEpoch.bonds,
      validatorTrust: finalEpoch.validatorTrust,
    },
  };
}

/**
 * Compute concrete Bittensor hyperparameter diff and executable btcli commands.
 */
export function buildHardeningDiff(currentParams, targetParams = DEFAULT_HARDENED_PARAMS, netuid = 1) {
  const cur = { ...DEFAULT_VULNERABLE_PARAMS, ...currentParams };
  const rec = { ...cur, ...targetParams };

  const rows = [
    {
      param: 'kappa',
      onChainField: 'Kappa (u16)',
      current: `${cur.kappa.toFixed(2)} (${Math.round(cur.kappa * 65535)})`,
      recommended: `${rec.kappa.toFixed(2)} (${Math.round(rec.kappa * 65535)})`,
      changed: Math.abs(cur.kappa - rec.kappa) >= 0.01,
      rationale: 'Raises stake consensus clipping threshold above typical cartel stake fractions.',
    },
    {
      param: 'commit_reveal_weights_enabled',
      onChainField: 'CommitRevealWeightsEnabled',
      current: String(Boolean(cur.commitRevealEnabled)),
      recommended: String(Boolean(rec.commitRevealEnabled)),
      changed: Boolean(cur.commitRevealEnabled) !== Boolean(rec.commitRevealEnabled),
      rationale: 'Seals validator weight vectors via drand/commit-reveal to defeat same-tempo weight copying.',
    },
    {
      param: 'commit_reveal_weights_interval',
      onChainField: 'RevealPeriodEpochs',
      current: `${cur.commitRevealInterval} epochs`,
      recommended: `${rec.commitRevealInterval} epochs`,
      changed: cur.commitRevealInterval !== rec.commitRevealInterval,
      rationale: 'Adds multi-epoch reveal lag so copied weights go stale before evaluation.',
    },
    {
      param: 'liquid_alpha_enabled',
      onChainField: 'LiquidAlphaOn',
      current: String(Boolean(cur.liquidAlphaEnabled)),
      recommended: String(Boolean(rec.liquidAlphaEnabled)),
      changed: Boolean(cur.liquidAlphaEnabled) !== Boolean(rec.liquidAlphaEnabled),
      rationale: 'Enables consensus-adaptive EMA bonds rewarding early honest discovery and decaying stale validators.',
    },
    {
      param: 'alpha_high',
      onChainField: 'AlphaValues.1 (u16)',
      current: `${cur.alphaHigh.toFixed(2)} (${Math.round(cur.alphaHigh * 65535)})`,
      recommended: `${rec.alphaHigh.toFixed(2)} (${Math.round(rec.alphaHigh * 65535)})`,
      changed: Math.abs(cur.alphaHigh - rec.alphaHigh) >= 0.01,
      rationale: 'Accelerates bond acquisition for early honest evaluators and rapid decay for drifting validators.',
    },
    {
      param: 'bonds_moving_avg',
      onChainField: 'BondsMovingAverage',
      current: String(cur.bondsMovingAvg),
      recommended: String(rec.bondsMovingAvg),
      changed: cur.bondsMovingAvg !== rec.bondsMovingAvg,
      rationale: 'Reduces stale EMA inertia so legacy validators cannot coast on outdated weights.',
    },
    {
      param: 'immunity_period',
      onChainField: 'ImmunityPeriod (blocks)',
      current: `${cur.immunityPeriod} blocks`,
      recommended: `${rec.immunityPeriod} blocks`,
      changed: cur.immunityPeriod !== rec.immunityPeriod,
      rationale: 'Shortens Sybil miner immunity window to limit low-quality emission dilution.',
    },
    {
      param: 'min_allowed_weights',
      onChainField: 'MinAllowedWeights',
      current: String(cur.minAllowedWeights),
      recommended: String(rec.minAllowedWeights),
      changed: cur.minAllowedWeights !== rec.minAllowedWeights,
      rationale: 'Prevents hyper-sparse whale weighting and improves emission Nakamoto coefficient.',
    },
  ];

  const btcliCommands = [
    `btcli sudo set --netuid ${netuid} --param kappa --value ${Math.round(rec.kappa * 65535)}`,
    `btcli sudo set --netuid ${netuid} --param commit_reveal_weights_enabled --value ${rec.commitRevealEnabled ? 'True' : 'False'}`,
    `btcli sudo set --netuid ${netuid} --param commit_reveal_weights_interval --value ${rec.commitRevealInterval}`,
    `btcli sudo set --netuid ${netuid} --param liquid_alpha_enabled --value ${rec.liquidAlphaEnabled ? 'True' : 'False'}`,
    `btcli sudo set --netuid ${netuid} --param alpha_values --value "${Math.round(rec.alphaLow * 65535)},${Math.round(rec.alphaHigh * 65535)}"`,
    `btcli sudo set --netuid ${netuid} --param bonds_moving_avg --value ${rec.bondsMovingAvg}`,
    `btcli sudo set --netuid ${netuid} --param immunity_period --value ${rec.immunityPeriod}`,
    `btcli sudo set --netuid ${netuid} --param min_allowed_weights --value ${rec.minAllowedWeights}`,
  ];

  return { netuid, current: cur, recommended: rec, diff: rows, btcliCommands };
}

/**
 * Compare a scenario under Vulnerable vs Hardened parameters and quantify mitigation delta.
 */
export function compareHardening(scenarioId, currentParams = {}, hardenedOverrides = {}, netuid = 1) {
  const vulnerable = simulateScenario(scenarioId, currentParams);
  const hardenedParams = { ...currentParams, ...DEFAULT_HARDENED_PARAMS, ...hardenedOverrides };
  const hardened = simulateScenario(scenarioId, hardenedParams);
  const drainReductionPct = Number(
    Math.max(0, vulnerable.metrics.attackerDrainPct - hardened.metrics.attackerDrainPct).toFixed(2)
  );
  const relativeDrainCutPct =
    vulnerable.metrics.attackerDrainPct > 0.01
      ? Number(((drainReductionPct / vulnerable.metrics.attackerDrainPct) * 100).toFixed(1))
      : 0;
  const scoreGain = hardened.metrics.securityScore - vulnerable.metrics.securityScore;

  return {
    scenarioId,
    scenario: SCENARIO_META[scenarioId],
    vulnerable,
    hardened,
    delta: {
      drainReductionPct,
      relativeDrainCutPct,
      scoreGain,
    },
    hardeningPlan: buildHardeningDiff(vulnerable.params, hardened.params, netuid),
  };
}

/**
 * Run the full 5-attack adversarial audit suite and compute Composite Subnet Incentive Hardening Score.
 */
export function runFullAudit(params = {}, netuid = 1) {
  const results = SCENARIO_IDS.map((id) => simulateScenario(id, params));
  const compositeScore = Math.round(
    results.reduce((acc, r) => acc + r.metrics.securityScore, 0) / results.length
  );
  const avgDrainPct = Number(
    (results.reduce((acc, r) => acc + r.metrics.attackerDrainPct, 0) / results.length).toFixed(2)
  );
  const avgGini = Number(
    (results.reduce((acc, r) => acc + r.metrics.gini, 0) / results.length).toFixed(4)
  );
  const minNakamoto = Math.min(...results.map((r) => r.metrics.nakamoto));
  const grade =
    compositeScore >= 85 ? 'A' : compositeScore >= 75 ? 'B' : compositeScore >= 60 ? 'C' : compositeScore >= 45 ? 'D' : 'F';

  const hardenedResults = SCENARIO_IDS.map((id) =>
    simulateScenario(id, { ...params, ...DEFAULT_HARDENED_PARAMS })
  );
  const hardenedCompositeScore = Math.round(
    hardenedResults.reduce((acc, r) => acc + r.metrics.securityScore, 0) / hardenedResults.length
  );
  const hardenedAvgDrainPct = Number(
    (hardenedResults.reduce((acc, r) => acc + r.metrics.attackerDrainPct, 0) / hardenedResults.length).toFixed(2)
  );

  return {
    auditedAt: new Date().toISOString(),
    netuid,
    compositeScore,
    grade,
    avgDrainPct,
    avgGini,
    minNakamoto,
    hardenedCompositeScore,
    hardenedAvgDrainPct,
    scenarios: results,
    hardeningPlan: buildHardeningDiff(params, DEFAULT_HARDENED_PARAMS, netuid),
  };
}

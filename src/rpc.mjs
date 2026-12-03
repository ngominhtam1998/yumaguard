/**
 * YumaGuard — Zero-Dependency Bittensor Subtensor HTTPS JSON-RPC Client
 * Queries live Finney Mainnet and Bittensor Testnet chain state & SubtensorModule storage.
 */

import {
  storageKey,
  storageMapKeyU16,
  decodeU16LE,
  decodeU64LE,
  decodeBool,
  decodeU16Tuple,
  decodeHexInt,
  raoToTao,
  raoToTaoNumber,
} from './scale.mjs';

export const NETWORK_ENDPOINTS = {
  finney: 'https://entrypoint-finney.opentensor.ai',
  testnet: 'https://test.finney.opentensor.ai',
};

const MAX_BATCH_SIZE = 16;

// Subtensor pallet default constants (used strictly as documented runtime defaults when storage returns null)
export const SUBTENSOR_DEFAULTS = {
  tempo: 360,
  kappaRaw: 32767,
  immunityPeriod: 4096,
  commitRevealWeightsEnabled: false,
  revealPeriodEpochs: 1,
  liquidAlphaOn: false,
  alphaLowRaw: 45875,   // ~0.70
  alphaHighRaw: 58982,  // ~0.90
  bondsMovingAverage: 900000,
  yuma3On: false,
};

export function resolveEndpoint(network = 'finney') {
  if (network.startsWith('http://') || network.startsWith('https://')) {
    return network;
  }
  const url = NETWORK_ENDPOINTS[network.toLowerCase()];
  if (!url) {
    throw new Error(`Unknown Bittensor network "${network}". Use "finney", "testnet", or an https:// RPC URL.`);
  }
  return url;
}

async function fetchJsonWithTimeout(url, payload, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Subtensor RPC HTTP ${res.status} (${res.statusText})`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function rpcCall(endpoint, method, params = [], opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const data = await fetchJsonWithTimeout(
    endpoint,
    { jsonrpc: '2.0', id: 1, method, params },
    timeoutMs
  );
  if (data.error) {
    throw new Error(`RPC ${method} failed: ${data.error.message || JSON.stringify(data.error)}`);
  }
  return data.result;
}

/**
 * Execute batched JSON-RPC calls while respecting Subtensor RPC batch limits.
 */
export async function rpcBatch(endpoint, calls, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const results = new Array(calls.length);

  for (let start = 0; start < calls.length; start += MAX_BATCH_SIZE) {
    const slice = calls.slice(start, start + MAX_BATCH_SIZE);
    const payload = slice.map((c, idx) => ({
      jsonrpc: '2.0',
      id: idx + 1,
      method: c.method,
      params: c.params ?? [],
    }));
    const resp = await fetchJsonWithTimeout(endpoint, payload, timeoutMs);
    if (!Array.isArray(resp)) {
      throw new Error(`RPC batch error: ${JSON.stringify(resp)}`);
    }
    const byId = new Map(resp.map((item) => [item.id, item]));
    for (let i = 0; i < slice.length; i++) {
      const item = byId.get(i + 1);
      if (!item || item.error) {
        throw new Error(`RPC batch item ${slice[i].method} failed: ${JSON.stringify(item?.error)}`);
      }
      results[start + i] = item.result;
    }
  }
  return results;
}

/**
 * Fetch live chain header, runtime version, and verified SubtensorModule global storage.
 */
export async function fetchNetworkTelemetry(network = 'finney', opts = {}) {
  const endpoint = resolveEndpoint(network);
  const t0 = performance.now();

  const keys = {
    totalNetworks: storageKey('SubtensorModule', 'TotalNetworks'),
    subnetLimit: storageKey('SubtensorModule', 'SubnetLimit'),
    blockEmission: storageKey('SubtensorModule', 'BlockEmission'),
    totalIssuance: storageKey('SubtensorModule', 'TotalIssuance'),
    totalStake: storageKey('SubtensorModule', 'TotalStake'),
    networkRateLimit: storageKey('SubtensorModule', 'NetworkRateLimit'),
  };

  const [
    chain,
    nodeVersion,
    runtimeVersion,
    header,
    finalizedHash,
    rawTotalNetworks,
    rawSubnetLimit,
    rawBlockEmission,
    rawTotalIssuance,
    rawTotalStake,
    rawNetworkRateLimit,
  ] = await rpcBatch(
    endpoint,
    [
      { method: 'system_chain' },
      { method: 'system_version' },
      { method: 'state_getRuntimeVersion' },
      { method: 'chain_getHeader' },
      { method: 'chain_getFinalizedHead' },
      { method: 'state_getStorage', params: [keys.totalNetworks] },
      { method: 'state_getStorage', params: [keys.subnetLimit] },
      { method: 'state_getStorage', params: [keys.blockEmission] },
      { method: 'state_getStorage', params: [keys.totalIssuance] },
      { method: 'state_getStorage', params: [keys.totalStake] },
      { method: 'state_getStorage', params: [keys.networkRateLimit] },
    ],
    opts
  );

  const blockNumber = decodeHexInt(header?.number);
  const blockHash = await rpcCall(endpoint, 'chain_getBlockHash', [blockNumber], opts);
  const latencyMs = Math.round(performance.now() - t0);

  const totalNetworks = decodeU16LE(rawTotalNetworks);
  const subnetLimit = decodeU16LE(rawSubnetLimit);
  const blockEmissionRao = decodeU64LE(rawBlockEmission);
  const totalIssuanceRao = decodeU64LE(rawTotalIssuance);
  const totalStakeRao = decodeU64LE(rawTotalStake);
  const networkRateLimitBlocks = decodeU64LE(rawNetworkRateLimit);

  const stakingRatioPct =
    totalIssuanceRao && totalStakeRao && totalIssuanceRao > 0n
      ? Number(((totalStakeRao * 10000n) / totalIssuanceRao)) / 100
      : null;

  return {
    network,
    endpoint,
    source: 'live-rpc',
    fetchedAt: new Date().toISOString(),
    latencyMs,
    chain,
    nodeVersion,
    specName: runtimeVersion?.specName ?? null,
    specVersion: runtimeVersion?.specVersion ?? null,
    implVersion: runtimeVersion?.implVersion ?? null,
    blockNumber,
    blockHash,
    finalizedHash,
    parentHash: header?.parentHash ?? null,
    stateRoot: header?.stateRoot ?? null,
    storage: {
      totalNetworks,
      subnetLimit,
      blockEmissionRao: blockEmissionRao?.toString() ?? null,
      blockEmissionTao: raoToTao(blockEmissionRao, 4),
      totalIssuanceRao: totalIssuanceRao?.toString() ?? null,
      totalIssuanceTao: raoToTao(totalIssuanceRao, 4),
      totalIssuanceTaoNumber: raoToTaoNumber(totalIssuanceRao),
      totalStakeRao: totalStakeRao?.toString() ?? null,
      totalStakeTao: raoToTao(totalStakeRao, 4),
      totalStakeTaoNumber: raoToTaoNumber(totalStakeRao),
      stakingRatioPct,
      networkRateLimitBlocks: networkRateLimitBlocks !== null ? Number(networkRateLimitBlocks) : null,
    },
    proofs: {
      keys,
      rawHex: {
        totalNetworks: rawTotalNetworks,
        subnetLimit: rawSubnetLimit,
        blockEmission: rawBlockEmission,
        totalIssuance: rawTotalIssuance,
        totalStake: rawTotalStake,
        networkRateLimit: rawNetworkRateLimit,
      },
    },
  };
}

/**
 * Fetch live per-subnet Yuma Consensus hyperparameters directly from SubtensorModule storage maps.
 */
export async function fetchSubnetHyperparams(netuid, network = 'finney', opts = {}) {
  const endpoint = resolveEndpoint(network);
  const uid = Number(netuid);
  if (!Number.isInteger(uid) || uid < 0 || uid > 65535) {
    throw new RangeError(`Invalid netuid: ${netuid}`);
  }

  const keySpecs = [
    ['tempo', 'Tempo', 'Identity'],
    ['kappa', 'Kappa', 'Identity'],
    ['subnetworkN', 'SubnetworkN', 'Identity'],
    ['maxAllowedUids', 'MaxAllowedUids', 'Identity'],
    ['maxAllowedValidators', 'MaxAllowedValidators', 'Identity'],
    ['immunityPeriod', 'ImmunityPeriod', 'Identity'],
    ['minAllowedWeights', 'MinAllowedWeights', 'Identity'],
    ['weightsSetRateLimit', 'WeightsSetRateLimit', 'Identity'],
    ['commitRevealWeightsEnabled', 'CommitRevealWeightsEnabled', 'Identity'],
    ['revealPeriodEpochs', 'RevealPeriodEpochs', 'Twox64Concat'],
    ['liquidAlphaOn', 'LiquidAlphaOn', 'Blake2_128Concat'],
    ['alphaValues', 'AlphaValues', 'Identity'],
    ['bondsMovingAverage', 'BondsMovingAverage', 'Identity'],
    ['yuma3On', 'Yuma3On', 'Blake2_128Concat'],
  ];

  const storageKeys = keySpecs.map(([, item, hasher]) =>
    storageMapKeyU16('SubtensorModule', item, uid, hasher)
  );

  const rawValues = await rpcBatch(
    endpoint,
    storageKeys.map((k) => ({ method: 'state_getStorage', params: [k] })),
    opts
  );

  const rawMap = {};
  for (let i = 0; i < keySpecs.length; i++) {
    rawMap[keySpecs[i][0]] = rawValues[i];
  }

  const tempoRaw = decodeU16LE(rawMap.tempo);
  const kappaRaw = decodeU16LE(rawMap.kappa);
  const subnetworkN = decodeU16LE(rawMap.subnetworkN);
  const maxAllowedUids = decodeU16LE(rawMap.maxAllowedUids);
  const maxAllowedValidators = decodeU16LE(rawMap.maxAllowedValidators);
  const immunityPeriodRaw = decodeU16LE(rawMap.immunityPeriod);
  const minAllowedWeights = decodeU16LE(rawMap.minAllowedWeights);
  const weightsSetRateLimitRaw = decodeU64LE(rawMap.weightsSetRateLimit);
  const commitRevealRaw = decodeBool(rawMap.commitRevealWeightsEnabled);
  const revealPeriodRaw = decodeU64LE(rawMap.revealPeriodEpochs);
  const liquidAlphaRaw = decodeBool(rawMap.liquidAlphaOn);
  const alphaTuple = decodeU16Tuple(rawMap.alphaValues);
  const bondsMaRaw = decodeU64LE(rawMap.bondsMovingAverage);
  const yuma3Raw = decodeBool(rawMap.yuma3On);

  const effectiveKappaRaw = kappaRaw ?? SUBTENSOR_DEFAULTS.kappaRaw;
  const alphaLowRaw = alphaTuple ? alphaTuple[0] : SUBTENSOR_DEFAULTS.alphaLowRaw;
  const alphaHighRaw = alphaTuple ? alphaTuple[1] : SUBTENSOR_DEFAULTS.alphaHighRaw;

  return {
    netuid: uid,
    network,
    fetchedAt: new Date().toISOString(),
    existsOnChain: subnetworkN !== null || tempoRaw !== null,
    tempo: tempoRaw ?? SUBTENSOR_DEFAULTS.tempo,
    kappaRaw: effectiveKappaRaw,
    kappa: Number((effectiveKappaRaw / 65535).toFixed(4)),
    subnetworkN: subnetworkN ?? 0,
    maxAllowedUids: maxAllowedUids ?? 0,
    maxAllowedValidators: maxAllowedValidators ?? 0,
    immunityPeriod: immunityPeriodRaw ?? SUBTENSOR_DEFAULTS.immunityPeriod,
    minAllowedWeights: minAllowedWeights ?? 0,
    weightsSetRateLimit: weightsSetRateLimitRaw !== null ? Number(weightsSetRateLimitRaw) : 100,
    commitRevealWeightsEnabled: commitRevealRaw ?? SUBTENSOR_DEFAULTS.commitRevealWeightsEnabled,
    revealPeriodEpochs: revealPeriodRaw !== null ? Number(revealPeriodRaw) : SUBTENSOR_DEFAULTS.revealPeriodEpochs,
    liquidAlphaOn: liquidAlphaRaw ?? SUBTENSOR_DEFAULTS.liquidAlphaOn,
    alphaLow: Number((alphaLowRaw / 65535).toFixed(4)),
    alphaHigh: Number((alphaHighRaw / 65535).toFixed(4)),
    bondsMovingAverage: bondsMaRaw !== null ? Number(bondsMaRaw) : SUBTENSOR_DEFAULTS.bondsMovingAverage,
    yuma3On: yuma3Raw ?? SUBTENSOR_DEFAULTS.yuma3On,
    rawHex: rawMap,
  };
}

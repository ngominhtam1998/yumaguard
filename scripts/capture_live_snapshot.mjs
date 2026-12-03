/**
 * Captures verified live Bittensor Finney Mainnet & Testnet chain telemetry
 * plus real on-chain hyperparameters for flagship Finney subnets (SN1, SN8, SN19, SN64).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchNetworkTelemetry, fetchSubnetHyperparams } from '../src/rpc.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = resolve(root, 'docs', 'data', 'live_finney_snapshot.json');

const FLAGSHIP_SUBNETS = [
  { netuid: 1, label: 'SN1 — Apex (Inference)' },
  { netuid: 8, label: 'SN8 — Proprietary Trading' },
  { netuid: 19, label: 'SN19 — Nineteen (Vision/LLM)' },
  { netuid: 64, label: 'SN64 — Chutes (Serverless AI)' },
];

async function main() {
  console.log('Querying live Bittensor Finney Mainnet & Testnet RPC...');
  const [finney, testnet] = await Promise.all([
    fetchNetworkTelemetry('finney'),
    fetchNetworkTelemetry('testnet'),
  ]);

  const subnets = [];
  for (const s of FLAGSHIP_SUBNETS) {
    const data = await fetchSubnetHyperparams(s.netuid, 'finney');
    subnets.push({ ...s, ...data });
  }

  const snapshot = {
    schemaVersion: '1.0.0',
    capturedAt: new Date().toISOString(),
    networks: { finney, testnet },
    finneySubnets: subnets,
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');

  console.log(`Saved verified live snapshot -> ${outPath}`);
  console.log(
    `Finney  #${finney.blockNumber} (specVersion ${finney.specVersion}) | ${finney.storage.totalNetworks} subnets | ${finney.storage.totalStakeTao} / ${finney.storage.totalIssuanceTao} TAO (${finney.storage.stakingRatioPct}%)`
  );
  console.log(
    `Testnet #${testnet.blockNumber} (specVersion ${testnet.specVersion}) | ${testnet.storage.totalNetworks} subnets | ${testnet.storage.totalStakeTao} / ${testnet.storage.totalIssuanceTao} TAO (${testnet.storage.stakingRatioPct}%)`
  );
  for (const s of subnets) {
    console.log(
      `  ${s.label.padEnd(32)} | UIDs=${s.subnetworkN} | tempo=${s.tempo} | kappa=${s.kappa} | CR=${s.commitRevealWeightsEnabled} | LA=${s.liquidAlphaOn} | imm=${s.immunityPeriod}`
    );
  }
}

main().catch((err) => {
  console.error('Failed to capture live snapshot:', err);
  process.exit(1);
});

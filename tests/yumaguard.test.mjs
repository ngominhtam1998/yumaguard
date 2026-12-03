import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  twox128,
  storageKey,
  storageMapKeyU16,
  decodeU16LE,
  decodeU32LE,
  decodeU64LE,
  decodeBool,
  decodeU16Tuple,
  raoToTao,
} from '../src/scale.mjs';
import { fetchNetworkTelemetry, fetchSubnetHyperparams } from '../src/rpc.mjs';
import {
  SCENARIO_IDS,
  DEFAULT_VULNERABLE_PARAMS,
  DEFAULT_HARDENED_PARAMS,
  computeGini,
  computeNakamoto,
  computeConsensusColumn,
  runYumaEpoch,
  simulateScenario,
  compareHardening,
  runFullAudit,
} from '../src/yuma.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI_PATH = resolve(ROOT, 'bin', 'yumaguard.mjs');

test('1. Pure-JS twox128 & storageKey build exact Substrate SubtensorModule prefixes', () => {
  const palletPrefix = twox128('SubtensorModule');
  assert.equal(palletPrefix, '658faa385070e074c85bf6b568cf0555');
  const totalNetKey = storageKey('SubtensorModule', 'TotalNetworks');
  assert.equal(totalNetKey.length, 66);
  assert.ok(totalNetKey.startsWith('0x658faa385070e074c85bf6b568cf0555'));
});

test('2. Pure-JS Blake2_128Concat and Twox64Concat match live Finney storage keys byte-for-byte', () => {
  const liquid117 = storageMapKeyU16('SubtensorModule', 'LiquidAlphaOn', 117, 'Blake2_128Concat');
  assert.equal(
    liquid117,
    '0x658faa385070e074c85bf6b568cf055506fbf32f30ce60050a34378b09c777d0153b4effa684efce4861e1aec4052ded7500'
  );
  const reveal18 = storageMapKeyU16('SubtensorModule', 'RevealPeriodEpochs', 18, 'Twox64Concat');
  assert.equal(
    reveal18,
    '0x658faa385070e074c85bf6b568cf05558f232bcbac768c1d6201850c60f161ed25d909d07c42d5121200'
  );
});

test('3. Pure-JS SCALE LE decoders and lossless RAO->TAO conversion are exact', () => {
  assert.equal(decodeU16LE('0x8500'), 133);
  assert.equal(decodeU16LE('0xff7f'), 32767);
  assert.equal(decodeU32LE('0x9d239300'), 9642909);
  assert.equal(decodeU64LE('0x00ca9a3b00000000'), 1000000000n);
  assert.equal(decodeBool('0x01'), true);
  assert.equal(decodeBool('0x00'), false);
  assert.deepEqual(decodeU16Tuple('0x33b366e6'), [45875, 58982]);
  assert.equal(raoToTao(11790651317385630n, 4), '11790651.3173');
});

test('4. Live Finney Mainnet JSON-RPC returns real chain header, runtimeVersion & Subtensor storage', async () => {
  const live = await fetchNetworkTelemetry('finney');
  assert.equal(live.chain, 'Bittensor');
  assert.equal(live.specName, 'node-subtensor');
  assert.ok(live.specVersion > 0, 'specVersion must be positive');
  assert.ok(live.blockNumber > 9_000_000, `Expected live Finney block > 9M, got ${live.blockNumber}`);
  assert.match(live.blockHash, /^0x[0-9a-f]{64}$/);
  assert.ok(live.storage.totalNetworks >= 32, 'Expected active subnets >= 32');
  assert.ok(BigInt(live.storage.totalIssuanceRao) > 0n);
  assert.ok(BigInt(live.storage.totalStakeRao) > 0n);
  assert.ok(live.storage.stakingRatioPct > 0 && live.storage.stakingRatioPct <= 100);
});

test('5. Live Finney Subnet 1 hyperparameter query decodes real on-chain Subtensor maps', async () => {
  const sn1 = await fetchSubnetHyperparams(1, 'finney');
  assert.equal(sn1.netuid, 1);
  assert.equal(sn1.existsOnChain, true);
  assert.ok(sn1.subnetworkN > 0);
  assert.ok(sn1.tempo > 0);
  assert.ok(sn1.kappa > 0 && sn1.kappa <= 1);
  assert.equal(typeof sn1.commitRevealWeightsEnabled, 'boolean');
});

test('6. Yuma Consensus v2 satisfies exact conservation invariants (sum(I)==1, sum(D)==1, clipped<=C)', () => {
  const res = runYumaEpoch({
    stakes: [0.4, 0.3, 0.2, 0.1],
    weights: [
      [0.5, 0.3, 0.2, 0.0],
      [0.4, 0.4, 0.2, 0.0],
      [0.3, 0.3, 0.3, 0.1],
      [0.0, 0.0, 0.1, 0.9],
    ],
    kappa: 0.5,
    liquidAlphaEnabled: true,
  });

  const sumI = res.incentive.reduce((a, b) => a + b, 0);
  const sumD = res.dividends.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumI - 1) < 1e-9, `Expected sum(I)==1, got ${sumI}`);
  assert.ok(Math.abs(sumD - 1) < 1e-9, `Expected sum(D)==1, got ${sumD}`);

  for (let i = 0; i < res.clipped.length; i++) {
    for (let j = 0; j < res.consensus.length; j++) {
      assert.ok(res.clipped[i][j] <= res.consensus[j] + 1e-12);
    }
  }
  for (let j = 0; j < res.consensus.length; j++) {
    const colBondSum = res.bonds.reduce((acc, row) => acc + row[j], 0);
    assert.ok(Math.abs(colBondSum - 1) < 1e-9, `Expected col bond sum==1, got ${colBondSum}`);
  }
});

test('7. Yuma Consensus kappa clipping phase transition blocks sub-kappa cartels', () => {
  // Cartel holds 35% stake and puts 1.0 weight on cartel miner; 65% honest put 0.0
  const stakes = [0.65, 0.35];
  const colWeights = [0.0, 1.0];
  assert.equal(computeConsensusColumn(stakes, colWeights, 0.50), 0.0);
  assert.equal(computeConsensusColumn(stakes, colWeights, 0.30), 1.0);
});

test('8. Gini & Nakamoto decentralization metrics match theoretical extremes', () => {
  const uniform = Array.from({ length: 20 }, () => 0.05);
  assert.ok(computeGini(uniform) < 0.01);
  assert.equal(computeNakamoto(uniform), 11);

  const monopoly = [0.95, ...Array.from({ length: 19 }, () => 0.05 / 19)];
  assert.ok(computeGini(monopoly) > 0.85);
  assert.equal(computeNakamoto(monopoly), 1);
});

test('9. All 5 adversarial attack scenarios execute deterministically with valid conservation', () => {
  const audit = runFullAudit(DEFAULT_VULNERABLE_PARAMS, 19);
  assert.equal(audit.scenarios.length, 5);
  assert.ok(audit.compositeScore < 60, `Expected vulnerable composite < 60, got ${audit.compositeScore}`);
  for (const s of audit.scenarios) {
    assert.ok(Math.abs(s.metrics.incentiveSum - 1) < 1e-4);
    assert.ok(Math.abs(s.metrics.dividendSum - 1) < 1e-4);
    assert.ok(s.metrics.attackerDrainPct > 15, `Expected high drain on ${s.scenario.id}, got ${s.metrics.attackerDrainPct}`);
  }
});

test('10. Commit-Reveal + Liquid Alpha sharply mitigates Weight-Copying Free-Rider drain', () => {
  const cmp = compareHardening('weight-copy', DEFAULT_VULNERABLE_PARAMS);
  assert.ok(
    cmp.hardened.metrics.attackerDrainPct < cmp.vulnerable.metrics.attackerDrainPct * 0.4,
    `Expected >60% drain cut, got ${cmp.vulnerable.metrics.attackerDrainPct}% -> ${cmp.hardened.metrics.attackerDrainPct}%`
  );
  assert.ok(cmp.delta.scoreGain >= 25);
});

test('11. Raising kappa crushes 36% Validator-Miner Collusion Cartel drain to < 1%', () => {
  const cmp = compareHardening('collusion-cartel', DEFAULT_VULNERABLE_PARAMS);
  assert.ok(cmp.vulnerable.metrics.attackerDrainPct > 30);
  assert.ok(cmp.hardened.metrics.attackerDrainPct < 1.0);
});

test('12. Hardening reduces attacker drain and raises score across ALL 5 adversarial suites', () => {
  for (const id of SCENARIO_IDS) {
    const cmp = compareHardening(id, DEFAULT_VULNERABLE_PARAMS);
    assert.ok(
      cmp.hardened.metrics.attackerDrainPct < cmp.vulnerable.metrics.attackerDrainPct,
      `${id}: expected hardened drain < vulnerable drain`
    );
    assert.ok(
      cmp.hardened.metrics.securityScore > cmp.vulnerable.metrics.securityScore,
      `${id}: expected hardened score > vulnerable score`
    );
  }
});

test('13. CLI audit enforces --min-score CI gate (exit 0 hardened, exit 1 vulnerable)', () => {
  const okOut = execFileSync(
    process.execPath,
    [CLI_PATH, 'audit', '--scenario', 'all', '--profile', 'hardened', '--min-score', '75', '--json'],
    { encoding: 'utf8' }
  );
  const parsed = JSON.parse(okOut);
  assert.ok(parsed.compositeScore >= 75);
  assert.equal(parsed.scenarios.length, 5);

  let failedCode = 0;
  try {
    execFileSync(
      process.execPath,
      [CLI_PATH, 'audit', '--scenario', 'all', '--profile', 'vulnerable', '--min-score', '75', '--json'],
      { encoding: 'utf8', stdio: 'pipe' }
    );
  } catch (err) {
    failedCode = err.status;
  }
  assert.equal(failedCode, 1, 'Expected non-zero exit code 1 when below --min-score');
});

test('14. CLI harden outputs structured hyperparameter diff & executable btcli remediation commands', () => {
  const raw = execFileSync(
    process.execPath,
    [CLI_PATH, 'harden', '--scenario', 'weight-copy', '--netuid', '19', '--json'],
    { encoding: 'utf8' }
  );
  const data = JSON.parse(raw);
  assert.equal(data.scenarioId, 'weight-copy');
  assert.ok(data.delta.drainReductionPct > 15);
  assert.ok(Array.isArray(data.btcliCommands) && data.btcliCommands.length >= 6);
  assert.ok(data.btcliCommands.some((c) => c.includes('--netuid 19') && c.includes('commit_reveal_weights_enabled')));
});

#!/usr/bin/env node
/**
 * YumaGuard CLI — Zero-Dependency Bittensor Subnet Incentive Security & Finney RPC Auditor
 */

import { fetchNetworkTelemetry, fetchSubnetHyperparams } from '../src/rpc.mjs';
import {
  SCENARIO_IDS,
  DEFAULT_VULNERABLE_PARAMS,
  DEFAULT_HARDENED_PARAMS,
  simulateScenario,
  compareHardening,
  runFullAudit,
} from '../src/yuma.mjs';

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] && !args[0].startsWith('--') ? args[0] : 'help';
  const flags = {};
  for (let i = command === 'help' ? 0 : 1; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    }
  }
  return { command, flags };
}

function buildParamsFromFlags(flags) {
  const base =
    flags.profile === 'hardened'
      ? { ...DEFAULT_VULNERABLE_PARAMS, ...DEFAULT_HARDENED_PARAMS }
      : { ...DEFAULT_VULNERABLE_PARAMS };

  if (flags.kappa !== undefined) base.kappa = Number(flags.kappa);
  if (flags['commit-reveal'] !== undefined) {
    base.commitRevealEnabled = flags['commit-reveal'] === true || flags['commit-reveal'] === 'true';
    if (base.commitRevealEnabled && base.commitRevealInterval === 0) base.commitRevealInterval = 3;
  }
  if (flags['commit-interval'] !== undefined) base.commitRevealInterval = Number(flags['commit-interval']);
  if (flags['liquid-alpha'] !== undefined) {
    base.liquidAlphaEnabled = flags['liquid-alpha'] === true || flags['liquid-alpha'] === 'true';
  }
  if (flags['cartel-stake'] !== undefined) base.cartelStakePct = Number(flags['cartel-stake']);
  if (flags['immunity-period'] !== undefined) base.immunityPeriod = Number(flags['immunity-period']);
  if (flags['min-weights'] !== undefined) base.minAllowedWeights = Number(flags['min-weights']);
  return base;
}

function printHelp() {
  console.log(`
YumaGuard v1.0.0 — Bittensor Subnet Incentive Mechanism Stress-Tester & Live RPC Lab

USAGE:
  yumaguard live    [--network finney|testnet] [--json]
  yumaguard subnet  --netuid <id> [--network finney|testnet] [--json]
  yumaguard audit   [--scenario all|${SCENARIO_IDS.join('|')}]
                    [--profile vulnerable|hardened] [--min-score <0-100>] [--json]
  yumaguard harden  [--scenario weight-copy] [--netuid <id>] [--json]

EXAMPLES:
  node bin/yumaguard.mjs live --network finney
  node bin/yumaguard.mjs subnet --netuid 19 --network finney
  node bin/yumaguard.mjs audit --scenario all --profile hardened --min-score 75 --json
  node bin/yumaguard.mjs harden --scenario weight-copy --netuid 19
`);
}

async function main() {
  const { command, flags } = parseArgs(process.argv);

  if (command === 'help' || flags.help) {
    printHelp();
    process.exit(0);
  }

  if (command === 'live') {
    const network = String(flags.network || 'finney');
    const telemetry = await fetchNetworkTelemetry(network);
    if (flags.json) {
      console.log(JSON.stringify(telemetry, null, 2));
      return;
    }
    console.log(`\nYumaGuard Live Subtensor Telemetry (${telemetry.network.toUpperCase()})`);
    console.log('='.repeat(64));
    console.log(`Endpoint         : ${telemetry.endpoint}`);
    console.log(`Chain / Runtime  : ${telemetry.chain} (${telemetry.specName} v${telemetry.specVersion})`);
    console.log(`Node Version     : ${telemetry.nodeVersion}`);
    console.log(`Live Block       : #${telemetry.blockNumber.toLocaleString()} (${telemetry.latencyMs} ms)`);
    console.log(`Block Hash       : ${telemetry.blockHash}`);
    console.log(`Active Subnets   : ${telemetry.storage.totalNetworks} / ${telemetry.storage.subnetLimit}`);
    console.log(`Block Emission   : ${telemetry.storage.blockEmissionTao} TAO (${telemetry.storage.blockEmissionRao} RAO)`);
    console.log(`Total Issuance   : ${Number(telemetry.storage.totalIssuanceTao).toLocaleString()} TAO`);
    console.log(`Total Stake      : ${Number(telemetry.storage.totalStakeTao).toLocaleString()} TAO (${telemetry.storage.stakingRatioPct}% staked)`);
    console.log(`Net Rate Limit   : ${telemetry.storage.networkRateLimitBlocks} blocks`);
    console.log(`Fetched At (UTC) : ${telemetry.fetchedAt}\n`);
    return;
  }

  if (command === 'subnet') {
    const netuid = Number(flags.netuid ?? 1);
    const network = String(flags.network || 'finney');
    const sub = await fetchSubnetHyperparams(netuid, network);
    const audit = runFullAudit(
      {
        kappa: sub.kappa,
        commitRevealEnabled: sub.commitRevealWeightsEnabled,
        commitRevealInterval: sub.commitRevealWeightsEnabled ? Math.max(1, sub.revealPeriodEpochs) : 0,
        liquidAlphaEnabled: sub.liquidAlphaOn,
        alphaLow: sub.alphaLow,
        alphaHigh: sub.alphaHigh,
        bondsMovingAvg: sub.bondsMovingAverage > 0 ? sub.bondsMovingAverage : 900000,
        immunityPeriod: sub.immunityPeriod,
        minAllowedWeights: Math.max(1, sub.minAllowedWeights),
      },
      netuid
    );
    if (flags.json) {
      console.log(JSON.stringify({ subnet: sub, audit }, null, 2));
      return;
    }
    console.log(`\nYumaGuard Live Subnet Audit — SN${netuid} (${network.toUpperCase()})`);
    console.log('='.repeat(64));
    console.log(`Active UIDs      : ${sub.subnetworkN} / ${sub.maxAllowedUids} (Max Validators: ${sub.maxAllowedValidators})`);
    console.log(`Tempo / Kappa    : ${sub.tempo} blocks | kappa=${sub.kappa} (raw ${sub.kappaRaw})`);
    console.log(`Commit-Reveal    : ${sub.commitRevealWeightsEnabled ? `ON (${sub.revealPeriodEpochs} epochs)` : 'OFF'}`);
    console.log(`Liquid Alpha     : ${sub.liquidAlphaOn ? `ON (${sub.alphaLow}..${sub.alphaHigh})` : 'OFF'}`);
    console.log(`Immunity Period  : ${sub.immunityPeriod} blocks | Min Weights: ${sub.minAllowedWeights}`);
    console.log(`Hardening Score  : ${audit.compositeScore}/100 (Grade ${audit.grade}) -> Hardened Potential: ${audit.hardenedCompositeScore}/100\n`);
    return;
  }

  if (command === 'audit') {
    const scenario = String(flags.scenario || 'all');
    const params = buildParamsFromFlags(flags);
    const netuid = Number(flags.netuid ?? 1);
    const minScore = flags['min-score'] !== undefined ? Number(flags['min-score']) : null;

    if (scenario === 'all') {
      const report = runFullAudit(params, netuid);
      if (flags.json) {
        // Strip heavy 2D matrices for compact CI JSON
        const compact = {
          ...report,
          scenarios: report.scenarios.map(({ scenario: s, metrics, roles }) => ({
            id: s.id,
            name: s.name,
            metrics,
            roles,
          })),
        };
        console.log(JSON.stringify(compact, null, 2));
      } else {
        console.log(`\nYumaGuard 5-Attack Adversarial Audit (Profile: ${flags.profile || 'vulnerable'})`);
        console.log('='.repeat(74));
        for (const r of report.scenarios) {
          console.log(
            `${r.scenario.shortName.padEnd(18)} | Score: ${String(r.metrics.securityScore).padStart(3)}/100 [${r.metrics.riskLevel.padEnd(8)}] | Drain: ${r.metrics.attackerDrainPct.toFixed(2).padStart(6)}% | Gini: ${r.metrics.gini.toFixed(3)} | Nakamoto: ${r.metrics.nakamoto}`
          );
        }
        console.log('-'.repeat(74));
        console.log(
          `COMPOSITE SCORE: ${report.compositeScore}/100 (Grade ${report.grade}) | Avg Drain: ${report.avgDrainPct}% | Hardened Potential: ${report.hardenedCompositeScore}/100\n`
        );
      }

      if (minScore !== null && report.compositeScore < minScore) {
        process.stderr.write(
          `[YumaGuard CI FAIL] Composite score ${report.compositeScore} is below --min-score ${minScore}\n`
        );
        process.exit(1);
      }
      return;
    }

    const res = simulateScenario(scenario, params);
    if (flags.json) {
      console.log(
        JSON.stringify(
          { scenario: res.scenario, metrics: res.metrics, roles: res.roles, trajectory: res.trajectory },
          null,
          2
        )
      );
    } else {
      console.log(`\nYumaGuard Audit — ${res.scenario.name}`);
      console.log('='.repeat(64));
      console.log(`Security Score   : ${res.metrics.securityScore}/100 (${res.metrics.riskLevel})`);
      console.log(`Attacker Drain   : ${res.metrics.attackerDrainPct}% (Honest Share: ${res.metrics.honestSharePct}%)`);
      console.log(`Gini / Nakamoto  : ${res.metrics.gini} / ${res.metrics.nakamoto}`);
      console.log(`Conservation     : sum(I)=${res.metrics.incentiveSum} | sum(D)=${res.metrics.dividendSum}\n`);
    }

    if (minScore !== null && res.metrics.securityScore < minScore) {
      process.stderr.write(
        `[YumaGuard CI FAIL] Scenario score ${res.metrics.securityScore} is below --min-score ${minScore}\n`
      );
      process.exit(1);
    }
    return;
  }

  if (command === 'harden') {
    const scenario = String(flags.scenario || 'weight-copy');
    const netuid = Number(flags.netuid ?? 1);
    const params = buildParamsFromFlags(flags);
    const cmp = compareHardening(scenario, params, {}, netuid);

    if (flags.json) {
      console.log(
        JSON.stringify(
          {
            scenarioId: cmp.scenarioId,
            vulnerable: cmp.vulnerable.metrics,
            hardened: cmp.hardened.metrics,
            delta: cmp.delta,
            diff: cmp.hardeningPlan.diff,
            btcliCommands: cmp.hardeningPlan.btcliCommands,
          },
          null,
          2
        )
      );
      return;
    }

    console.log(`\nYumaGuard Hardening Diff — ${cmp.scenario.name} (SN${netuid})`);
    console.log('='.repeat(76));
    console.log(
      `Vulnerable -> Drain: ${cmp.vulnerable.metrics.attackerDrainPct}% | Score: ${cmp.vulnerable.metrics.securityScore}/100 (${cmp.vulnerable.metrics.riskLevel})`
    );
    console.log(
      `Hardened   -> Drain: ${cmp.hardened.metrics.attackerDrainPct}% | Score: ${cmp.hardened.metrics.securityScore}/100 (${cmp.hardened.metrics.riskLevel})`
    );
    console.log(
      `Mitigation -> -${cmp.delta.drainReductionPct} pp drain (${cmp.delta.relativeDrainCutPct}% cut) | +${cmp.delta.scoreGain} score pts\n`
    );
    console.log('Hyperparameter Diff:');
    for (const row of cmp.hardeningPlan.diff.filter((d) => d.changed)) {
      console.log(`  - ${row.param.padEnd(32)}: ${row.current}  ==>  ${row.recommended}`);
    }
    console.log('\nRecommended btcli Remediation Commands:');
    for (const cmd of cmp.hardeningPlan.btcliCommands) {
      console.log(`  $ ${cmd}`);
    }
    console.log('');
    return;
  }

  throw new Error(`Unknown command "${command}". Run with --help for usage.`);
}

main().catch((err) => {
  process.stderr.write(`[YumaGuard Error] ${err.message}\n`);
  process.exit(1);
});

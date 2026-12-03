# YumaGuard

**Zero-Dependency Bittensor Subnet Incentive Mechanism Stress-Tester, Yuma Consensus v2 + Liquid Alpha Adversarial Simulator, and Live Finney / Testnet Subtensor RPC Lab.**

Built for the **2026 Bittensor Global Hackathon** (Track 2: Developer Tools & Infrastructure).

- **Live Web Studio (GitHub Pages):** https://ngominhtam1998.github.io/yumaguard/
- **License:** MIT
- **Runtime Dependencies:** `0` (pure ES Modules for Node.js >=20 and modern browsers)

---

## Why YumaGuard?

Bittensor subnet owners deploy millions of dollars of TAO emissions on top of Yuma Consensus hyperparameters (`kappa`, `commit_reveal_weights_enabled`, `commit_reveal_weights_interval`, `liquid_alpha_enabled`, `alpha_values`, `bonds_moving_avg`, `immunity_period`, `min_allowed_weights`). Yet a single misconfiguration — such as disabling Commit-Reveal, leaving `immunity_period` excessively long, or lowering `kappa` below a stake cartel's fraction — silently drains 25%–80% of subnet emissions to weight-copiers, colluding cartels, or Sybil floods.

**YumaGuard** solves this with three zero-dependency layers:

1. **Live Subtensor HTTPS JSON-RPC + Pure-JS Substrate Storage Client (`src/scale.mjs`, `src/rpc.mjs`)**
   - Implements pure-JS `xxHash64` (`twox128`, `twox64Concat`), RFC-7693 `BLAKE2b-128` (`blake2_128Concat`), and SCALE little-endian decoders with zero external packages.
   - Connects directly to live **Finney Mainnet** (`https://entrypoint-finney.opentensor.ai`) and **Bittensor Testnet** (`https://test.finney.opentensor.ai`), decoding global chain storage (`TotalNetworks`, `SubnetLimit`, `BlockEmission`, `TotalIssuance`, `TotalStake`, `NetworkRateLimit`) and live per-subnet hyperparameter maps (`Tempo`, `Kappa`, `SubnetworkN`, `ImmunityPeriod`, `CommitRevealWeightsEnabled`, `RevealPeriodEpochs`, `LiquidAlphaOn`, `AlphaValues`, `BondsMovingAverage`, `MinAllowedWeights`).
2. **Faithful Yuma Consensus v2 + Liquid Alpha Adversarial Engine (`src/yuma.mjs`)**
   - Models stake-weighted consensus clipping $C_j$, clipped weights $\bar{W}_{ij} = \min(W_{ij}, C_j)$, miner incentives $I_j$ ($\sum_j I_j = 1$), Yuma v2 out-of-consensus bond penalty, standard vs Liquid Alpha adaptive EMA bonds $B_{ij}$, validator dividends $D_i$ ($\sum_i D_i = 1$), and multi-epoch Commit-Reveal lag.
   - Ships **5 deterministic adversarial attack suites**:
     1. **Weight-Copying Free-Rider Attack** (lazy validator clones revealed weights; measures parasitic dividend capture with Commit-Reveal OFF vs ON + Liquid Alpha ON).
     2. **Validator-Miner Collusion Cartel** (10%–48% stake cartel weights low-quality cartel miners; exposes exact $\kappa$-clipping phase transition).
     3. **Sybil Registration Flood** (burst of low-quality miners exploiting long immunity windows).
     4. **Weight-Sparsity & Concentration Skew** (whale weighting; computes exact Gini coefficient & Nakamoto coefficient).
     5. **High-Latency Validator Drift** (stale validators lagging ground-truth rotations; measures legacy EMA inertia vs Liquid Alpha decay).
3. **CI/CD Hardening CLI & Interactive Browser Studio (`bin/yumaguard.mjs`, `docs/`)**
   - Gate subnet hyperparameter pull requests via `yumaguard audit --min-score 75`.
   - Generate concrete Bittensor hyperparameter diffs and ready-to-run `btcli sudo set` remediation commands.

---

## Architecture

```text
+-----------------------------------------------------------------------------+
|                         YumaGuard (0 Runtime Deps)                          |
+-----------------------------------------------------------------------------+
|  src/scale.mjs                 |  src/rpc.mjs                               |
|  - Pure-JS xxHash64 / twox128  |  - Live Finney & Testnet HTTPS JSON-RPC    |
|  - Pure-JS RFC-7693 BLAKE2b    |  - Safe chunked RPC batching               |
|  - Twox64Concat/Blake2_128Con  |  - Global + Per-Subnet storage decoders    |
|  - Lossless SCALE LE & RAO->τ  |  - Live snapshot generator                 |
+--------------------------------+--------------------------------------------+
|  src/yuma.mjs                                                               |
|  - Exact Yuma Consensus v2 (C_j, W̄_ij, I_j, T_j, ΔB_ij, B_ij, D_i)         |
|  - Liquid Alpha adaptive EMA + Commit-Reveal epoch lag                      |
|  - 5 Adversarial Attack Suites + Gini / Nakamoto / Composite Score (0-100)  |
|  - Hyperparameter Diff + btcli sudo set + GitHub Actions CI YAML            |
+--------------------------------+--------------------------------------------+
|  bin/yumaguard.mjs (CLI SDK)   |  docs/ (GitHub Pages Interactive Studio)   |
|  - live / subnet / audit /     |  - 01 Live Network Telemetry & Subnet RPC  |
|    harden (--json, --min-score)|  - 02 Adversarial Attack Lab (SVG charts)  |
|                                |  - 03 12x24 Yuma Matrix Explorer           |
|                                |  - 04 CI/CD Hardening Diff & JSON Export   |
+-----------------------------------------------------------------------------+
```

---

## Verified Benchmark Results (Deterministic Seed `202604`)

| Adversarial Attack Suite | Vulnerable Drain | Vulnerable Score | Hardened Drain | Hardened Score | Drain Cut |
|---|---:|---:|---:|---:|---:|
| **Weight-Copying Free-Rider** | 26.87% | 56/100 (HIGH) | **1.91%** | **92/100 (LOW)** | **-92.9%** |
| **Validator-Miner Collusion Cartel (36% Stake)** | 44.08% | 39/100 (CRITICAL) | **0.11%** | **95/100 (LOW)** | **-99.8%** |
| **Sybil Registration Flood** | 48.79% | 34/100 (CRITICAL) | **4.38%** | **88/100 (LOW)** | **-91.0%** |
| **Weight-Sparsity & Concentration Skew** | 80.87% | 0/100 (CRITICAL) | **9.81%** | **87/100 (LOW)** | **-87.9%** |
| **High-Latency Validator Drift** | 23.05% | 65/100 (MEDIUM) | **2.03%** | **96/100 (LOW)** | **-91.2%** |
| **Composite 5-Attack Hardening Score** | **44.73% avg** | **39/100 (Grade F)** | **3.65% avg** | **92/100 (Grade A)** | **+53 pts** |

---

## Quick Start (Zero `npm install` Required)

Requires **Node.js >= 20**.

```bash
# 1. Query LIVE Bittensor Finney Mainnet JSON-RPC & on-chain Subtensor storage
node bin/yumaguard.mjs live --network finney

# 2. Audit any LIVE Finney Subnet's actual on-chain hyperparameters (e.g., SN1, SN8, SN19, SN64)
node bin/yumaguard.mjs subnet --netuid 19 --network finney

# 3. Run all 5 adversarial attack simulations with CI exit-code gate
node bin/yumaguard.mjs audit --scenario all --profile hardened --min-score 75 --json

# 4. Generate concrete before/after hyperparameter diff & executable btcli commands
node bin/yumaguard.mjs harden --scenario weight-copy --netuid 19

# 5. Run all 14 automated unit, mathematical conservation, live Finney RPC & CLI tests
npm test
```

---

## Live Mainnet Verification Snapshot

Captured live against `https://entrypoint-finney.opentensor.ai` (`node-subtensor` runtime `specVersion 498`) and stored in [`docs/data/live_finney_snapshot.json`](docs/data/live_finney_snapshot.json):

- **Finney Mainnet:** Block `#9,642,946` · `133 / 160` active subnets · `7,479,905.0022 TAO` staked / `11,790,670.2316 TAO` issuance (`63.43%` staking ratio) · `1.0000 TAO` `BlockEmission`
- **Bittensor Testnet:** Block `#8,581,435` · `667 / 1024` active subnets · `4,978,779.5952 TAO` staked / `18,797,985.8421 TAO` issuance (`26.48%` staking ratio)
- **Live Flagship Subnet Audits:**
  - `SN1` (Apex): `tempo=99`, `kappa=0.50`, `Commit-Reveal=ON`, `LiquidAlpha=OFF`, `immunity=7200` -> `60/100 (Grade C)`
  - `SN19` (Nineteen): `tempo=7200`, `kappa=0.50`, `Commit-Reveal=OFF`, `LiquidAlpha=OFF`, `immunity=21600` -> `55/100 (Grade D)`

---

## License

MIT License — see [LICENSE](LICENSE).

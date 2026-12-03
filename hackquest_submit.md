# YumaGuard — 2026 Bittensor Global Hackathon Submission Pack

## Project Name
YumaGuard

## Tagline
Zero-dependency Bittensor subnet incentive mechanism stress-tester, Yuma Consensus v2 + Liquid Alpha adversarial simulator, and live Finney/Testnet Subtensor RPC lab.

## Track
Track 2: Developer Tools & Infrastructure

## Key URLs
- **GitHub Repository (MIT, Public):** https://github.com/ngominhtam1998/yumaguard
- **Live Web Studio (GitHub Pages):** https://ngominhtam1998.github.io/yumaguard/
- **GitHub Release v1.0.0:** https://github.com/ngominhtam1998/yumaguard/releases/tag/v1.0.0

---

## Full Technical Overview

### Problem
Bittensor subnets route real TAO emissions through Yuma Consensus, yet subnet owners still tune mission-critical on-chain hyperparameters (`kappa`, `commit_reveal_weights_enabled`, `commit_reveal_weights_interval`, `liquid_alpha_enabled`, `alpha_values`, `bonds_moving_avg`, `immunity_period`, `min_allowed_weights`) mostly by trial and error. A single misconfigured parameter — such as leaving Commit-Reveal disabled, keeping `immunity_period` at 21,600 blocks, or allowing `kappa` below a colluding stake bloc — quietly drains 25% to 80% of subnet emissions to weight-copying free-riders, validator-miner collusion cartels, or Sybil registration floods.

### Solution & Architecture
**YumaGuard** is a 100% zero-dependency ES Module toolkit (Node.js 20+ CLI + interactive browser Web Studio) that lets subnet developers, validators, and auditors test, quantify, and harden Yuma Consensus incentive configurations against adversarial exploits before and after mainnet deployment:

1. **Zero-Dependency Subtensor JSON-RPC & Pure-JS Substrate Storage Engine (`src/scale.mjs`, `src/rpc.mjs`)**
   - Implements pure JavaScript `xxHash64` (`twox128`, `twox64Concat`), RFC-7693 `BLAKE2b-128` (`blake2_128Concat`), and lossless little-endian SCALE / RAO-to-TAO decoders with zero external packages.
   - Connects directly over HTTPS JSON-RPC to live **Bittensor Finney Mainnet** (`https://entrypoint-finney.opentensor.ai`) and **Bittensor Testnet** (`https://test.finney.opentensor.ai`), querying real chain headers, `specVersion`, global Subtensor storage (`TotalNetworks`, `SubnetLimit`, `BlockEmission`, `TotalIssuance`, `TotalStake`, `NetworkRateLimit`), and live per-subnet hyperparameter storage maps (`Tempo`, `Kappa`, `SubnetworkN`, `ImmunityPeriod`, `CommitRevealWeightsEnabled`, `RevealPeriodEpochs`, `LiquidAlphaOn`, `AlphaValues`, `BondsMovingAverage`, `MinAllowedWeights`).
   - Verified live on Finney Mainnet (`specVersion 498`, Block `#9,642,946+`, `133 / 160` active subnets, `63.43%` staking ratio) and audited live flagship subnets (`SN1 Apex`, `SN8 Trading`, `SN19 Nineteen`, `SN64 Chutes`) directly from on-chain state.

2. **Faithful Yuma Consensus v2 + Liquid Alpha / Commit-Reveal Simulator (`src/yuma.mjs`)**
   - Models normalized stake `S`, weight matrix `W`, stake-weighted consensus quantile `C_j` (kappa clipping threshold), clipped weights `W_bar_ij = min(W_ij, C_j)`, exact miner incentives `I_j` (`sum(I) == 1.000000`), trust `T_j`, Yuma v2 out-of-consensus bond penalties, standard vs Liquid Alpha adaptive EMA bonds `B_ij`, validator dividends `D_i` (`sum(D) == 1.000000`), and multi-epoch Commit-Reveal lag.
   - Executes **5 deterministic adversarial attack suites**:
     1. **Weight-Copying Free-Rider Attack:** Lazy validators clone top-stake weights after reveal -> Hardening cuts drain from `26.87%` to `1.91%` (`-92.9%`, Score `56 -> 92`).
     2. **Validator-Miner Collusion Cartel (36% Stake):** Colluding validators route weights to low-quality cartel miners -> Raising `kappa` from `0.30` to `0.52` triggers consensus clipping and crushes cartel drain from `44.08%` to `0.11%` (`-99.8%`, Score `39 -> 95`).
     3. **Sybil Registration Flood:** Low-quality Sybil miners exploit long immunity windows -> Hardening cuts dilution from `48.79%` to `4.38%` (`-91.0%`, Score `34 -> 88`).
     4. **Weight-Sparsity & Concentration Skew:** Whale weighting drives Gini to `0.84` and Nakamoto to `2` -> Hardening cuts concentration drain from `80.87%` to `9.81%` (`-87.9%`, Score `0 -> 87`, Nakamoto `2 -> 6`).
     5. **High-Latency Validator Drift:** Stale validators coast on sluggish EMA bonds -> Liquid Alpha + tighter `bonds_moving_avg` cuts stale dividend drain from `23.05%` to `2.03%` (`-91.2%`, Score `65 -> 96`).
   - Composite Subnet Hardening Score rises from **39/100 (Grade F)** to **92/100 (Grade A)**, reducing average drain across all 5 vectors from **44.73%** to **3.65%**.

3. **Zero-Dep CI/CD CLI SDK & 4-Tab Interactive Web Studio (`bin/yumaguard.mjs`, `docs/`)**
   - CLI commands: `live`, `subnet --netuid <id>`, `audit --scenario all --min-score 75 --json` (CI exit-code gate), and `harden --scenario <id> --netuid <id>` (outputs exact hyperparameter diff and executable `btcli sudo set` commands).
   - 4-tab browser Web Studio hosted on GitHub Pages with live Finney RPC ping, real-time interactive sliders, dual-line SVG trajectory charts, 12x24 Yuma Matrix Heatmap Explorer, and 1-click JSON/YAML/`btcli` export.
   - **14/14 automated tests passing (`node --test`)** covering pure-JS SCALE/Blake2b/xxHash64 byte-for-byte Finney key proofs, live Finney RPC queries, exact conservation invariants, all 5 attack mitigations, and CLI exit codes.

---

## Go-To-Market (GTM) Pitch

### Target Market
133+ active Bittensor Finney subnets (expanding toward the 160-subnet cap and dynamic TAO dTAO alpha markets), 600+ active testnet subnet prototypes, independent subnet security auditors, and institutional staking/validator operators protecting over 7.48M staked TAO.

### Distribution Strategy (Developer-First Open-Core Funnel)
1. **Zero-Friction Bottom-Up Adoption (Months 1–2):**
   - Publish `yumaguard` as an MIT-licensed zero-dependency CLI (`npx yumaguard subnet --netuid <id>`) and reusable GitHub Action (`yumaguard-ci-gate`) so any subnet team can drop incentive-regression testing into PR workflows in under 2 minutes with zero Python/Rust toolchain conflicts.
   - Publish weekly automated **Finney Subnet Incentive Health Reports** (scoring live on-chain `CommitReveal`, `LiquidAlpha`, `ImmunityPeriod`, and `Kappa` hygiene across all 133 active subnets) in Bittensor Discord, X, and developer forums to drive organic inbound adoption from subnet owners.
2. **Ecosystem Integrations (Months 3–4):**
   - Integrate YumaGuard Hardening Badges and live risk telemetry into Bittensor explorers, validator dashboards, and subnet launchpad templates (`bittensor-subnet-template` CI preset).
   - Add live full-metagraph snapshot ingestion (`MetagraphInfo` runtime API) so teams stress-test against their actual live stake vector rather than synthetic distributions.
3. **Monetization & Sustainability (Months 4–12):**
   - **Open-Source Core (Free Forever, MIT):** Local simulator, CLI, GitHub Action, and browser Web Studio.
   - **YumaGuard Sentinel Cloud ($199–$499/mo per subnet):** Continuous 24/7 mainnet monitoring with real-time Telegram/Slack/PagerDuty alerts on sudden weight-copying spikes, stake-cartel concentration crossing `0.85 * kappa`, or anomalous Sybil registration bursts.
   - **Pre-Launch Subnet Incentive Audits ($3,500–$8,000 fixed scope):** Custom adversarial modeling for newly launching dTAO subnets seeking institutional delegator trust prior to mainnet registration.

---

## YouTube Demo Video Metadata (ZERO Angle Brackets)

### YouTube Title
YumaGuard: Bittensor Yuma Consensus v2 Adversarial Stress-Tester & Live Finney RPC Lab

### YouTube Description
YumaGuard is an open-source, zero-dependency Bittensor subnet incentive mechanism stress-tester, Yuma Consensus v2 plus Liquid Alpha adversarial simulator, and live Finney and Testnet Subtensor RPC lab built for the 2026 Bittensor Global Hackathon (Track 2: Developer Tools and Infrastructure).

Live Interactive Web Studio: https://ngominhtam1998.github.io/yumaguard/
Open-Source MIT Repository: https://github.com/ngominhtam1998/yumaguard
Release v1.0.0: https://github.com/ngominhtam1998/yumaguard/releases/tag/v1.0.0

What You Will See in This Demo:
00:00 Opening: Why misconfigured Yuma Consensus parameters silently drain Bittensor TAO emissions
00:17 Zero-Dependency Live Finney Mainnet and Testnet HTTPS JSON-RPC (pure-JS xxHash64, BLAKE2b-128, SCALE)
00:34 Auditing Live Mainnet Subnets On-Chain (SN1, SN8, SN19, SN64 live hyperparameter scores)
00:54 Attack Suite 1: Weight-Copying Free-Rider Attack mitigated 92.9 percent via Commit-Reveal plus Liquid Alpha
01:12 Attack Suite 2: 36 Percent Validator-Miner Collusion Cartel crushed 99.8 percent via Kappa clipping
01:31 Yuma Consensus 12x24 Matrix Explorer with exact incentive and dividend conservation proofs
01:48 Zero-Dependency CLI SDK, GitHub Actions CI Gate (min-score 75), btcli remediation diff, and 14/14 passing tests
02:08 Composite Hardening Results (Score 39 Grade F to Score 92 Grade A) and Open-Source Links

Key Verified Benchmarks:
- Weight-Copying Free-Rider Drain: 26.87 percent down to 1.91 percent (92.9 percent reduction)
- 36 Percent Collusion Cartel Drain: 44.08 percent down to 0.11 percent (99.8 percent reduction)
- Sybil Immunity Flood Drain: 48.79 percent down to 4.38 percent (91.0 percent reduction)
- Weight-Sparsity Skew Drain: 80.87 percent down to 9.81 percent (87.9 percent reduction)
- High-Latency Validator Drift Drain: 23.05 percent down to 2.03 percent (91.2 percent reduction)
- Composite Hardening Score: 39/100 (Grade F) upgraded to 92/100 (Grade A)

Built with pure ES Modules and zero runtime dependencies for Node.js 20 and modern browsers. Licensed under MIT.

#Bittensor #TAO #YumaConsensus #Web3Security #DevTools #Substrate #HackQuest #BittensorHackathon

---

## Verified Local Submission Asset Paths
- **Cover Image (1280x720 PNG):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\yumaguard_cover_1280x720.png`
- **Gallery 01 (Live Finney & Testnet Telemetry):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\01_live_finney_telemetry.png`
- **Gallery 02 (Weight-Copying Free-Rider Lab):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\02_attack_weight_copy.png`
- **Gallery 03 (36% Collusion Cartel Lab):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\03_attack_collusion_cartel.png`
- **Gallery 04 (Hardened Recommended Profile):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\04_hardened_profile.png`
- **Gallery 05 (12x24 Yuma Matrix Explorer):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\05_yuma_matrix_explorer.png`
- **Gallery 06 (CI/CD Hardening Diff & Export):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\06_cicd_hardening_export.png`
- **Broadcast Demo Video (1080p 30fps MP4):** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\yumaguard_demo_1080p.mp4`
- **Gate-3 Encoded Frame 0:** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\frame0_real_encoded.jpg`
- **Gate-3 3x3 Contact Sheet:** `C:\Users\DELL\.gemini\antigravity\brain\42fa84e1-fd78-4339-a700-a3c1e7a7aec2\scratch\yumaguard-demo\contact_sheet.jpg`

#!/usr/bin/env python3
"""
Scaffold a working Web3 project wired to a GetBlock endpoint.

Emits a runnable project — dependencies, config, .env, .gitignore, and one working
script that makes a real call. Does not touch the network and does not install anything.

    setup_project.py --framework viem    --chain base --dir my-app
    setup_project.py --framework hardhat --chain ethereum --network sepolia --dir my-app
    setup_project.py --framework viem    --chain ethereum --with-screening --dir my-app
    setup_project.py --solution solana-trading-backend --dir my-app
    setup_project.py --solution crypto-payment-backend --dir my-app
    setup_project.py --solution wallet-monitor --dir my-app
    setup_project.py --list

--with-screening adds a pre-transaction wallet screening gate using Address Audit.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

# chain -> (viem chain export, chain id, CU multiplier, address-audit code or None)
CHAINS = {
    "ethereum": ("mainnet", 1, 20, "ETH"),
    "sepolia": ("sepolia", 11155111, 20, None),
    "base": ("base", 8453, 20, "BASE"),
    "base-sepolia": ("baseSepolia", 84532, 20, None),
    "polygon": ("polygon", 137, 20, "POLY"),
    "arbitrum": ("arbitrum", 42161, 20, None),
    "optimism": ("optimism", 10, 20, None),
    "bnb": ("bsc", 56, 20, "BNB"),
    "avalanche": ("avalanche", 43114, 20, None),
    "linea": ("linea", 59144, 20, None),
    "solana": (None, None, 50, None),
}

FRAMEWORKS = ["viem", "ethers", "hardhat", "foundry", "web3py", "solana"]

# Complete starters, copied from templates/<name>/, and the chain each one uses
SOLUTIONS = {
    "solana-trading-backend": "solana",
    "crypto-payment-backend": "ethereum",
    "wallet-monitor": "ethereum",
}

# Dependency versions, verified against npm and PyPI on 2026-09-14.
# Re-check before a release: `npm view <pkg> version`. Stale pins here are the most
# likely way this scaffolder starts emitting broken projects.
V = {
    "viem": "^2.56.5",
    "ethers": "^6.17.0",
    "hardhat": "^3.16.0",
    "hardhat-toolbox-viem": "^5.0.7",
    "solana-kit": "^8.3.0",
    "typescript": "^5.9.0",   # TS 7 is out; 5.9 is the conservative pin for scaffolds
    "tsx": "^4.23.13",
    "dotenv": "^17.4.2",
    "node-types": "^22.10.0",
    "web3py": ">=8.0.0",
    "python-dotenv": ">=1.0.0",
    "solc": "0.8.28",
}

GITIGNORE = """node_modules/
dist/
out/
cache/
artifacts/
broadcast/
__pycache__/
.venv/
.env
"""


def env_file(chain: str, with_screening: bool) -> str:
    lines = [
        "# GetBlock node access. The token goes in the URL PATH, never a header.",
        "# Copy this URL from your dashboard exactly as issued, trailing slash included.",
        "# Tokens are REGION-BOUND: a token used against the wrong region returns",
        "# '401 Unknown token', which looks identical to a bad token.",
        "GETBLOCK_RPC_URL=https://shared.eu-central-1.getblock.io/<ACCESS_TOKEN>/",
        "",
        f"# Used for cost estimation only.",
        f"GETBLOCK_CHAIN={chain}",
    ]
    if with_screening:
        lines += [
            "",
            "# Address Audit — a DIFFERENT credential from node access: bearer header,",
            "# services.getblock.io. Create it under Products -> Address Audit -> API Key.",
            "GETBLOCK_ADDRESS_AUDIT_API_KEY=",
        ]
    lines += ["", "# Never commit this file. The token is billable and is the whole credential."]
    return "\n".join(lines) + "\n"


def screening_ts(chain_code: str | None) -> str:
    code = chain_code or "ETH"
    return f'''/**
 * Pre-transaction screening gate (GetBlock Address Audit).
 *
 * Screens the recipient before signing. Sub-100ms, so it fits inside a checkout.
 *
 * Three things this file is deliberate about:
 *   1. It screens the RESOLVED address, not an ENS name the user typed.
 *   2. probabilityFraud is a STRING in the response — it is parsed, not compared raw.
 *   3. Screening failure is handled by explicit policy, not by whatever a bare
 *      try/catch happens to do.
 *
 * Address Audit covers EOAs only. Use /v1/rug-pull/check for contracts.
 */

const SCREEN_URL = "https://services.getblock.io/v1/wallet-audit/check";
const NETWORK = "{code}";

/** What to do when screening itself fails. Decide this on purpose. */
const ON_SCREENING_ERROR: "allow" | "block" = "block";

export type Verdict = "allow" | "review" | "block";

export interface Decision {{
  verdict: Verdict;
  risk: number;      // 0-1, higher is riskier
  trustPct: number;  // 0-100, higher is safer. Computed — NOT returned by the API.
  reasons: string[];
  hardOverride: boolean;
}}

const FLAG_KEYS = [
  "cybercrime", "money_laundering", "number_of_malicious_contracts_created",
  "gas_abuse", "financial_crime", "darkweb_transactions", "reinit",
  "phishing_activities", "fake_kyc", "blacklist_doubt", "fake_standard_interface",
  "stealing_attack", "blackmail_activities", "sanctioned",
  "malicious_mining_activities", "mixer", "fake_token", "honeypot_related_address",
] as const;
// note: forensic_details also carries `data_source`, which is free text, not a flag.

export async function screenAddress(address: string): Promise<Decision> {{
  const key = process.env.GETBLOCK_ADDRESS_AUDIT_API_KEY;
  if (!key) throw new Error("GETBLOCK_ADDRESS_AUDIT_API_KEY is not set.");

  let data: any;
  try {{
    const res = await fetch(SCREEN_URL, {{
      method: "POST",
      headers: {{ Authorization: `Bearer ${{key}}`, "Content-Type": "application/json" }},
      body: JSON.stringify({{ network: NETWORK, address }}),
    }});

    if (!res.ok) {{
      // 402 = prepaid balance exhausted. 401/403 = wrong key for this product.
      // None of these are retryable; retrying a 402 spends time for nothing.
      throw new Error(`Screening failed: HTTP ${{res.status}}`);
    }}
    // res.json() is typed `unknown` under strict TypeScript — cast at the boundary.
    data = ((await res.json()) as {{ data: any }}).data;
  }} catch (e) {{
    return {{
      verdict: ON_SCREENING_ERROR,
      risk: NaN,
      trustPct: NaN,
      reasons: [`Screening unavailable (${{String(e)}}); applied ON_SCREENING_ERROR`],
      hardOverride: false,
    }};
  }}

  const risk = Number.parseFloat(data.probabilityFraud);   // STRING in the response
  const trustPct = Math.round((1 - risk) * 1000) / 10;

  const flags = FLAG_KEYS.filter((k) => data.forensic_details?.[k] === "1");
  const sanctions = (data.sanctionData ?? []).filter((s: any) => s.isSanctioned === true);

  // Any single flag forces probabilityFraud to exactly 1.0 WITHOUT running the model.
  // That is a categorical finding, not model certainty — say so, and name the flag.
  const hardOverride = flags.length > 0;

  const reasons: string[] = [];
  for (const f of flags) reasons.push(`AML flag: ${{f.replace(/_/g, " ")}}`);
  for (const s of sanctions) reasons.push(`Sanctions match${{s.name ? `: ${{s.name}}` : ""}}`);
  if (data.status === "New Address") {{
    reasons.push("Insufficient history — needs 10-15 transactions for a reliable score");
  }}
  if (reasons.length === 0) reasons.push(`No AML flags; fraud probability ${{risk.toFixed(4)}}`);

  let verdict: Verdict = risk >= 0.5 ? "block" : risk < 0.2 ? "allow" : "review";
  if (flags.length > 0 || sanctions.length > 0) verdict = "block";
  // A fresh wallet is neither a pass nor a fail. Never let it fall through to allow.
  if (data.status === "New Address" && verdict === "allow") verdict = "review";

  return {{ verdict, risk, trustPct, reasons, hardOverride }};
}}

if (import.meta.url === `file://${{process.argv[1]}}`) {{
  const target = process.argv[2];
  if (!target) {{
    console.error("usage: npm run screen -- <address>");
    process.exit(1);
  }}
  let d: Decision;
  try {{
    d = await screenAddress(target);
  }} catch (e) {{
    console.error(`\\n  ${{e instanceof Error ? e.message : String(e)}}`);
    console.error("  Create a key under Products -> Address Audit -> API Key, then set");
    console.error("  GETBLOCK_ADDRESS_AUDIT_API_KEY in .env.\\n");
    process.exit(1);
  }}
  console.log(`\\n  ${{target}}`);
  console.log(`  verdict  ${{d.verdict.toUpperCase()}}`);
  console.log(`  trust    ${{Number.isFinite(d.trustPct) ? d.trustPct + "%" : "n/a"}}`);
  if (d.hardOverride) console.log(`  (forced by an AML flag — the model was not invoked)`);
  for (const r of d.reasons) console.log(`  - ${{r}}`);
  console.log("");
}}
'''


def ts_config(include: str = "src/**/*.ts") -> str:
    """Shared tsconfig. Every TypeScript scaffold needs one — without it `tsc` walks up
    to the filesystem root and reports 'No inputs were found'."""
    return json.dumps({
        "compilerOptions": {
            "target": "ES2022", "module": "ES2022", "moduleResolution": "bundler",
            "lib": ["ES2022"], "strict": True, "skipLibCheck": True, "noEmit": True,
            "types": ["node"],
        },
        "include": [include],
    }, indent=2) + "\n"


def build_viem(chain: str, with_screening: bool) -> dict[str, str]:
    viem_chain, _cid, _m, code = CHAINS[chain]
    scripts = {"start": "tsx src/index.ts", "verify": "node scripts/verify_setup.mjs"}
    deps = {"viem": V["viem"], "dotenv": V["dotenv"]}
    if with_screening:
        scripts["screen"] = "tsx src/screening.ts"

    files = {
        "package.json": json.dumps({
            "name": f"getblock-{chain}-app", "private": True, "type": "module",
            "scripts": scripts, "dependencies": deps,
            "devDependencies": {"tsx": V["tsx"], "typescript": V["typescript"], "@types/node": V["node-types"]},
        }, indent=2) + "\n",
        "tsconfig.json": ts_config(),
        "src/client.ts": f'''import {{ createPublicClient, http }} from "viem";
import {{ {viem_chain} }} from "viem/chains";

const url = process.env.GETBLOCK_RPC_URL;
if (!url) throw new Error("GETBLOCK_RPC_URL is not set. Copy it from your GetBlock dashboard.");

// The access token is already inside this URL — GetBlock authenticates from the path,
// not from a header. Never ship this URL to a browser bundle: it is billable and any
// visitor can read it. Proxy through your own backend instead.
export const client = createPublicClient({{
  chain: {viem_chain},
  transport: http(url),
}});
''',
        "src/index.ts": f'''import "dotenv/config";
import {{ client }} from "./client.js";

const block = await client.getBlockNumber();
console.log(`{chain} block: ${{block}}`);

// Cost note: on {chain} this call costs {CHAINS[chain][2]} CU. A CU is not a request —
// see the GetBlock skill's compute-units reference before sizing a plan.
''',
    }
    if with_screening:
        files["src/screening.ts"] = screening_ts(code)
    return files


def build_ethers(chain: str, with_screening: bool) -> dict[str, str]:
    _vc, _cid, mult, code = CHAINS[chain]
    scripts = {"start": "tsx src/index.ts", "verify": "node scripts/verify_setup.mjs"}
    if with_screening:
        scripts["screen"] = "tsx src/screening.ts"
    files = {
        "package.json": json.dumps({
            "name": f"getblock-{chain}-app", "private": True, "type": "module",
            "scripts": scripts,
            "dependencies": {"ethers": V["ethers"], "dotenv": V["dotenv"]},
            "devDependencies": {"tsx": V["tsx"], "typescript": V["typescript"], "@types/node": V["node-types"]},
        }, indent=2) + "\n",
        "tsconfig.json": ts_config(),
        "src/index.ts": f'''import "dotenv/config";
import {{ JsonRpcProvider }} from "ethers";

const url = process.env.GETBLOCK_RPC_URL;
if (!url) throw new Error("GETBLOCK_RPC_URL is not set.");

// The token lives in the URL path. ethers needs nothing else configured.
const provider = new JsonRpcProvider(url);

const block = await provider.getBlockNumber();
console.log(`{chain} block: ${{block}}`);   // costs {mult} CU on {chain}
''',
    }
    if with_screening:
        files["src/screening.ts"] = screening_ts(code)
    return files


def build_hardhat(chain: str, network: str, with_screening: bool) -> dict[str, str]:
    """Hardhat 3 project.

    Hardhat 3 is NOT Hardhat 2 with a version bump. The config uses defineConfig, a
    `plugins` array (not side-effect imports), networks need an explicit `type`, and
    secrets come from configVariable() rather than process.env. Scripts connect via
    network.connect() instead of reaching into a global `hre`.
    """
    _vc, _cid, _m, code = CHAINS[chain]

    scripts = {
        "verify": "node scripts/verify_setup.mjs",
        "compile": "hardhat compile",
        "block": "hardhat run scripts/block.ts --network getblock",
    }
    if with_screening:
        scripts["gate"] = "tsx scripts/predeploy-gate.ts"
        scripts["predeploy"] = "npm run gate && hardhat compile"

    files = {
        "package.json": json.dumps({
            "name": f"getblock-{chain}-contracts", "private": True, "type": "module",
            "scripts": scripts,
            "dependencies": {"dotenv": V["dotenv"]},
            "devDependencies": {
                "hardhat": V["hardhat"],
                "@nomicfoundation/hardhat-toolbox-viem": V["hardhat-toolbox-viem"],
                "tsx": V["tsx"], "typescript": V["typescript"],
                "@types/node": V["node-types"],
            },
        }, indent=2) + "\n",

        "tsconfig.json": ts_config("**/*.ts"),
        "hardhat.config.ts": f'''import "dotenv/config";
import {{ configVariable, defineConfig }} from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({{
  plugins: [hardhatToolboxViem],
  solidity: {{
    version: "{V["solc"]}",
    settings: {{ optimizer: {{ enabled: true, runs: 200 }} }},
  }},
  networks: {{
    getblock: {{
      // Hardhat 3 requires an explicit network type.
      type: "http",
      chainType: "l1",
      // The GetBlock access token is inside this URL, in the path. configVariable is
      // lazy — it resolves only when a task actually needs the network, so `compile`
      // works without any credentials set.
      url: configVariable("GETBLOCK_RPC_URL"),
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    }},
  }},
}});
''',

        "scripts/block.ts": '''import {{ network }} from "hardhat";

// Hardhat 3 connects explicitly rather than exposing a global `hre.ethers`.
const {{ viem }} = await network.connect("getblock");
const publicClient = await viem.getPublicClient();

console.log(`block: ${{await publicClient.getBlockNumber()}}`);
'''.replace("{{", "{").replace("}}", "}"),

        "contracts/Counter.sol": '''// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract Counter {
    uint256 public count;

    event Increment(uint256 by);

    function incBy(uint256 by) public {
        require(by > 0, "incBy: increment should be positive");
        count += by;
        emit Increment(by);
    }
}
''',
    }

    if with_screening:
        files["scripts/screening.ts"] = screening_ts(code)
        files["scripts/predeploy-gate.ts"] = '''/**
 * Pre-deploy gate: screen the deployer before a deployment writes anything on-chain.
 *
 *   npm run predeploy     # gate, then compile
 *
 * A treasury or signer address can be flagged between one deploy and the next. Catching
 * it here costs one API request. Catching it after the constructor has written it into
 * immutable storage costs a redeploy.
 */
import "dotenv/config";
import { screenAddress } from "./screening.js";

const deployer = process.env.DEPLOYER_ADDRESS;
if (!deployer) {
  console.error("Set DEPLOYER_ADDRESS to screen it before deploying.");
  process.exit(1);
}

const d = await screenAddress(deployer);
console.log(`\n  ${deployer}  ->  ${d.verdict.toUpperCase()}`);
for (const r of d.reasons) console.log(`  - ${r}`);

if (d.verdict === "block") {
  console.error("\nPre-deploy gate FAILED. Deployment aborted.\n");
  process.exit(1);
}
console.log("\nPre-deploy gate passed.\n");
'''
    return files


def build_foundry(chain: str, with_screening: bool) -> dict[str, str]:
    files = {
        "foundry.toml": f'''[profile.default]
src = "src"
out = "out"
libs = ["lib"]
solc = "{V["solc"]}"
optimizer = true

[rpc_endpoints]
# The GetBlock access token is inside GETBLOCK_RPC_URL, in the path.
{chain} = "${{GETBLOCK_RPC_URL}}"
''',
        "src/Counter.sol": '''// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract Counter {
    uint256 public count;

    function increment() external {
        count += 1;
    }
}
''',
        "script/Deploy.s.sol": '''// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {Counter} from "../src/Counter.sol";

contract DeployScript is Script {
    function run() external {
        vm.startBroadcast();
        Counter c = new Counter();
        vm.stopBroadcast();
        console.log("Counter", address(c));
    }
}
''',
        "README.md": f'''# GetBlock Foundry project ({chain})

```bash
forge install foundry-rs/forge-std
cp .env.example .env          # paste your GetBlock endpoint URL
source .env

forge script script/Deploy.s.sol --rpc-url {chain} --broadcast
cast block-number --rpc-url {chain}
```

Solidity cannot make HTTP requests, so any address screening runs before `forge`, not
inside it.
''',
    }
    return files


def build_web3py(chain: str) -> dict[str, str]:
    mult = CHAINS[chain][2]
    return {
        "requirements.txt": f"web3{V['web3py']}\npython-dotenv{V['python-dotenv']}\n",
        "main.py": f'''import os

from dotenv import load_dotenv
from web3 import Web3

load_dotenv()

url = os.environ.get("GETBLOCK_RPC_URL")
if not url:
    raise SystemExit("GETBLOCK_RPC_URL is not set. Copy it from your GetBlock dashboard.")

# The access token is already in the URL path. GetBlock does not accept it in a header.
w3 = Web3(Web3.HTTPProvider(url))

print(f"connected: {{w3.is_connected()}}")
print(f"{chain} block: {{w3.eth.block_number}}")   # {mult} CU on {chain}
''',
    }


def build_solana() -> dict[str, str]:
    return {
        "package.json": json.dumps({
            "name": "getblock-solana-app", "private": True, "type": "module",
            "scripts": {"start": "tsx src/index.ts", "verify": "node scripts/verify_setup.mjs"},
            "dependencies": {"@solana/kit": V["solana-kit"], "dotenv": V["dotenv"]},
            "devDependencies": {"tsx": V["tsx"], "typescript": V["typescript"], "@types/node": V["node-types"]},
        }, indent=2) + "\n",
        "tsconfig.json": ts_config(),
        "src/index.ts": '''import "dotenv/config";
import { createSolanaRpc } from "@solana/kit";

const url = process.env.GETBLOCK_RPC_URL;
if (!url) throw new Error("GETBLOCK_RPC_URL is not set.");

const rpc = createSolanaRpc(url);

const slot = await rpc.getSlot().send();
console.log(`solana slot: ${slot}`);

// Solana's CU chain multiplier is 50 — 2.5x Ethereum's. Budget accordingly.
// For real-time streaming use Yellowstone gRPC (dedicated node add-on), not polling.
''',
    }


SOLANA_TRADING_ENV = """# Where prices come from:
#   market-data  Solana Market Data subscription (recommended)
#   rpc          shared-node WebSocket, for trying it without a subscription
DATA_SOURCE=market-data

# Always needed: a Solana mainnet JSON-RPC token, used to simulate transactions.
# It is region-bound: the wrong region returns '401 Unknown token'.
GETBLOCK_RPC_URL=https://shared.eu-central-1.getblock.io/<JSON_RPC_TOKEN>/

# Needed for market-data. Dashboard -> Products -> Solana Market Data -> API Key.
GETBLOCK_MARKET_DATA_API_KEY=

# Needed for rpc: a second, DIFFERENT token (API type: ws), and a Raydium AMM v4 pool.
GETBLOCK_WS_URL=wss://shared.eu-central-1.getblock.io/<WS_TOKEN>/
POOL_ADDRESS=58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2

# The market: SOL priced in USDC
BASE_MINT=So11111111111111111111111111111111111111112
QUOTE_MINT=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v

# A funded PUBLIC address, used only as the fee payer in simulations. Nothing is signed.
# This default is a public Raydium account. Replace it with your own public address.
# Never put a private key in this file.
SIMULATION_PAYER=5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1

# Risk limits, in the quote token (USDC). Orders are blocked when data is older than STALE_MS.
MAX_ORDER=100
MAX_POSITION=300
STALE_MS=30000

# Minimum time between prices. Defaults: 1000 for market-data, 10000 for rpc.
# PRICE_INTERVAL_MS=1000

# Stops the app at this estimated shared-node CU use per run. 0 turns it off.
# With rpc, every WebSocket event is billed too, about 50 CU each.
CU_BUDGET=1000000

PORT=8787
"""


CRYPTO_PAYMENT_ENV = """# Ethereum mainnet, JSON-RPC.
GETBLOCK_RPC_URL=https://shared.<region>.getblock.io/<JSON_RPC_TOKEN>/

# Account API key, from the GetBlock dashboard. Manages the webhook and screens payments.
GETBLOCK_API_KEY=

# Filled in by: npm run webhook -- create <public https URL>
APP_API_KEY=
WEBHOOK_SECRETS=
WEBHOOK_ID=
ADDRESS_LIST_ID=

# Blocks to wait before a payment counts, 2 to 96. 96 is about 20 minutes and the safest.
# Keep 96 while screening is on: very new payments cannot be screened yet.
# After changing it, run the create command again.
CONFIRMATIONS=96
# How long a customer has to pay.
INVOICE_MINUTES=60
# How often to look for payments the webhook missed.
SCAN_MINUTES=10

# Crypto AML screening: on or off. Each check is billed to your credits.
SCREENING=on
# Payments that score this or higher (0 to 100) are held for review.
MAX_RISK_SCORE=50

PORT=8787
"""

ADDRESSES_TXT = """# Your receiving addresses on Ethereum, one per line. Public addresses only.
# Use addresses from a wallet you control. Each invoice uses up one address for good.
"""

WALLET_MONITOR_ENV = """# Ethereum mainnet, JSON-RPC.
GETBLOCK_RPC_URL=https://shared.<region>.getblock.io/<JSON_RPC_TOKEN>/

# Account API key, from the GetBlock dashboard. Manages the webhook and runs risk checks.
GETBLOCK_API_KEY=

# Where alerts go: a Slack or Discord incoming webhook, or any URL that accepts JSON.
# Keep it secret. Leave it empty to only print alerts.
ALERT_URL=

# Filled in by: npm run webhook -- create <public https URL>
WEBHOOK_SECRETS=
WEBHOOK_ID=
ADDRESS_LIST_ID=

# Risk checks on the other party, at most this many a day. 0 is off.
# 5 a day are free, then each one is billed.
RISK_CHECKS_PER_DAY=0
# How often to look for token transfers the webhook missed.
SCAN_MINUTES=10

PORT=8787
"""

WALLETS_TXT = """# The wallets to watch on Ethereum: a public address and a label on each line.
# 0x1234... Treasury
"""


def build_solution(name: str) -> dict[str, str]:
    root = Path(__file__).resolve().parent.parent / "templates" / name
    files = {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8")
             for p in sorted(root.rglob("*")) if p.suffix in (".ts", ".json")}
    if "src/index.ts" not in files:
        raise FileNotFoundError(f"Template files are missing from {root}. Reinstall the skill.")
    files["README.md"] = (root / "project-readme.md").read_text(encoding="utf-8")

    node = ">=22"
    scripts = {
        "start": "tsx src/index.ts",
        "verify": "node scripts/verify_setup.mjs",
        "typecheck": "tsc --noEmit",
        "check": "npm run typecheck && npm run verify && tsx scripts/check.ts",
    }
    if name == "solana-trading-backend":
        dependencies = {"@solana/kit": V["solana-kit"], "dotenv": V["dotenv"]}
        files[".env.example"] = SOLANA_TRADING_ENV
        files[".gitignore"] = GITIGNORE + "KILL\n"
    else:
        node = ">=22.13"  # built-in SQLite
        scripts["webhook"] = "tsx scripts/webhook.ts"
        dependencies = {"viem": V["viem"], "dotenv": V["dotenv"]}
        if name == "wallet-monitor":
            files[".env.example"] = WALLET_MONITOR_ENV
            files["wallets.txt"] = WALLETS_TXT
        else:
            files[".env.example"] = CRYPTO_PAYMENT_ENV
            files["addresses.txt"] = ADDRESSES_TXT
        files[".gitignore"] = GITIGNORE + "*.db\n*.db-*\n"

    files["package.json"] = json.dumps({
        "name": name, "private": True, "type": "module", "engines": {"node": node},
        "scripts": scripts, "dependencies": dependencies,
        "devDependencies": {"tsx": V["tsx"], "typescript": V["typescript"], "@types/node": V["node-types"]},
    }, indent=2) + "\n"
    tsconfig = json.loads(ts_config())
    tsconfig["include"].append("scripts/**/*.ts")
    files["tsconfig.json"] = json.dumps(tsconfig, indent=2) + "\n"
    return files


def main() -> int:
    p = argparse.ArgumentParser(description="Scaffold a GetBlock-wired Web3 project.")
    p.add_argument("--framework", choices=FRAMEWORKS)
    p.add_argument("--solution", choices=SOLUTIONS, help="Scaffold a complete starter instead of a framework")
    p.add_argument("--chain", default="ethereum")
    p.add_argument("--network", default="mainnet")
    p.add_argument("--dir", help="Target directory")
    p.add_argument("--with-screening", action="store_true",
                   help="Add an Address Audit screening gate")
    p.add_argument("--force", action="store_true")
    p.add_argument("--list", action="store_true", help="Show supported frameworks and chains")
    args = p.parse_args()

    if args.list:
        print("frameworks:", ", ".join(FRAMEWORKS))
        print("chains:    ", ", ".join(CHAINS))
        print("solutions: ", ", ".join(SOLUTIONS))
        print("\nscreening is available on:",
              ", ".join(c for c, v in CHAINS.items() if v[3]))
        return 0

    if not args.dir or bool(args.framework) == bool(args.solution):
        p.error("--dir and one of --framework or --solution are required (or use --list)")
    if args.solution:
        if args.with_screening:
            p.error("--with-screening is not available with --solution")
        args.chain = SOLUTIONS[args.solution]

    if args.chain not in CHAINS:
        print(f"Unknown chain '{args.chain}'. Supported: {', '.join(CHAINS)}", file=sys.stderr)
        return 1

    if args.framework == "solana" and args.chain != "solana":
        args.chain = "solana"
    if args.framework and args.chain == "solana" and args.framework not in ("solana", "web3py"):
        print("Chain 'solana' needs --framework solana.", file=sys.stderr)
        return 1

    if args.with_screening and not CHAINS[args.chain][3]:
        print(f"Address Audit does not cover '{args.chain}'. Screening is available on: "
              f"{', '.join(c for c, v in CHAINS.items() if v[3])}", file=sys.stderr)
        return 1

    target = Path(args.dir)
    if target.exists() and any(target.iterdir()) and not args.force:
        print(f"{target} exists and is not empty. Use --force.", file=sys.stderr)
        return 1

    if args.solution:
        files = build_solution(args.solution)
    elif args.framework == "viem":
        files = build_viem(args.chain, args.with_screening)
    elif args.framework == "ethers":
        files = build_ethers(args.chain, args.with_screening)
    elif args.framework == "hardhat":
        files = build_hardhat(args.chain, args.network, args.with_screening)
    elif args.framework == "foundry":
        files = build_foundry(args.chain, args.with_screening)
    elif args.framework == "web3py":
        files = build_web3py(args.chain)
    else:
        files = build_solana()

    files.setdefault(".env.example", env_file(args.chain, args.with_screening))
    files.setdefault(".gitignore", GITIGNORE)

    for rel, content in files.items():
        path = target / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)

    skill_dir = Path(__file__).resolve().parent
    verify_src = skill_dir / "verify_setup.mjs"
    if verify_src.exists():
        dest = target / "scripts" / "verify_setup.mjs"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(verify_src.read_text())
        os.chmod(dest, 0o755)

    print(f"\nCreated {args.solution or args.framework} project for {args.chain} at {target}\n")
    for rel in sorted(files):
        print(f"  {rel}")

    print("\nNext:")
    print(f"  cd {target}")
    print("  cp .env.example .env       # paste your GetBlock endpoint URL")
    if args.framework == "web3py":
        print("  pip install -r requirements.txt")
        print("  python main.py")
    elif args.framework == "foundry":
        print("  forge install foundry-rs/forge-std")
        print(f"  cast block-number --rpc-url {args.chain}")
    else:
        print("  npm install")
        if args.solution:
            print("  npm run check             # runs the full done checklist")
        else:
            print("  npm run verify            # confirm the endpoint before writing code")
        print("  npm start")
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
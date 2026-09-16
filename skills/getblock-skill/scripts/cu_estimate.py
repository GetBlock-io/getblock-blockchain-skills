#!/usr/bin/env python3
"""
GetBlock Compute Unit estimator.

Implements the published formula:

    Total CU = Chain Multiplier x Method Multiplier x Archive Modifier

Chain multipliers are the published table. Method multipliers are only partly published,
so unknown methods are FLAGGED rather than silently assumed to be 1 -- an estimate that
quietly guesses is worse than one that says it does not know.

Examples
--------
    cu_estimate.py --chain ethereum --method eth_blockNumber --calls 1000000
    cu_estimate.py --chain solana --method getBlock --calls 500000 --archive
    cu_estimate.py --chain ethereum --poll-interval 1s --method eth_blockNumber
    cu_estimate.py --chain moonbeam --method eth_blockNumber --calls 1000 --compare-plans
    cu_estimate.py --list-chains
"""

from __future__ import annotations

import argparse
import re
import sys

# --------------------------------------------------------------------- data

# Published chain multipliers. Keys are lowercased display names.
CHAIN_MULTIPLIERS: dict[str, int] = {}


def _add(multiplier: int, names: str) -> None:
    for n in names.split(","):
        CHAIN_MULTIPLIERS[n.strip().lower()] = multiplier


_add(10, "Algorand, Bitcoin, Bitcoin Cash, Dash, Dogecoin, Ethereum Classic, Litecoin,"
         " Near, Rootstock, Sonic, Telos, Zcash")
_add(20, "Aptos, Arbitrum, Avalanche, BNB Smart Chain, Base, Blast, Cosmos, Cronos,"
         " Ethereum, Flow, Gnosis, Harmony, Kaia, Linea, OKT, Optimism, Polygon,"
         " Polygon zkEVM, Tezos, Tron, XRP, opBNB")
_add(30, "Allora, Avail, Bahamut, Chiliz, Zilliqa, Xphere")
_add(50, "0g, Akash, Atleta, Berachain, Bitlayer, Botanix, Cardano, Core, Cronos zkEVM,"
         " Etherlink, Flare, Goat, Gravity, IOTA, IOTA EVM, Immutable zkEVM, Matchain,"
         " Metis, Midnight, Monad, Movement, Nervos, Oasis, Rollux, Siacoin, Solana,"
         " Somnia, Soneium, Stacks, Stellar, Swellchain, TON, Taiko, Tenet, XDC, Xai, Zora")
_add(60, "Kusama, Polkadot")
_add(80, "ZKsync")
_add(100, "Arbitrum Nova, Celo, Corn, Ink, Lens, Scroll, Shiba Inu, StarkNet, Sui, TAC,"
          " Unichain")
_add(140, "Filecoin")
_add(180, "Ronin")
_add(200, "B3, Electroneum, Incentiv")
_add(300, "Moonbeam, Sei")

# Common aliases so a ticker or protocol id resolves.
ALIASES = {
    "eth": "ethereum", "btc": "bitcoin", "bch": "bitcoin cash", "ltc": "litecoin",
    "doge": "dogecoin", "etc": "ethereum classic", "bsc": "bnb smart chain",
    "bnb": "bnb smart chain", "matic": "polygon", "pol": "polygon", "arb": "arbitrum",
    "op": "optimism", "avax": "avalanche", "sol": "solana", "dot": "polkadot",
    "ksm": "kusama", "fil": "filecoin", "trx": "tron", "xrpl": "xrp",
    "zksync era": "zksync", "glmr": "moonbeam",
}

# Only the multipliers GetBlock actually publishes. Anything else is reported unknown.
PUBLISHED_METHOD_MULTIPLIERS: dict[str, int] = {
    "eth_blocknumber": 1,
    "eth_gettransactionbyhash": 1,
    "debug_tracetransaction": 2,
    "debug_traceblock": 2,
    "trace_call": 2,
    "trace_transaction": 2,
    "txpool_status": 2,
    "trace_replaytransaction": 4,
}

# plan -> (monthly price, CU per month, RPS, tokens). Free is expressed per day.
PLANS = [
    ("Free",       0,      50_000 * 30,   20,   2),
    ("Starter",    49,     90_000_000,    250,  30),
    ("Growth",     99,     185_000_000,   300,  45),
    ("Advanced",   199,    385_000_000,   450,  75),
    ("Scale",      349,    700_000_000,   600,  105),
    ("Pro",        499,    1_000_000_000, 800,  150),
    ("Premium",    699,    1_600_000_000, 800,  225),
]

PRICING_URL = "https://getblock.io/pricing/compute-units/"

# --------------------------------------------------------------------- core


def resolve_chain(name: str) -> tuple[str, int]:
    key = ALIASES.get(name.strip().lower(), name.strip().lower())
    if key not in CHAIN_MULTIPLIERS:
        matches = [c for c in CHAIN_MULTIPLIERS if key in c]
        hint = f" Did you mean: {', '.join(sorted(matches)[:5])}?" if matches else ""
        raise SystemExit(
            f"Unknown chain '{name}'. Not in the published multiplier table.{hint}\n"
            f"Run --list-chains, or check {PRICING_URL}."
        )
    return key, CHAIN_MULTIPLIERS[key]


def resolve_method(method: str | None) -> tuple[int, bool]:
    """Return (multiplier, is_published). Unpublished methods assume 1 but are flagged."""
    if not method:
        return 1, True
    m = PUBLISHED_METHOD_MULTIPLIERS.get(method.strip().lower())
    if m is None:
        return 1, False
    return m, True


def parse_interval(text: str) -> float:
    """'1s', '500ms', '2m', '1h' -> seconds."""
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(ms|s|m|h)", text.strip().lower())
    if not match:
        raise SystemExit(f"Cannot parse interval '{text}'. Use e.g. 500ms, 1s, 2m, 1h.")
    value, unit = float(match.group(1)), match.group(2)
    return value * {"ms": 0.001, "s": 1, "m": 60, "h": 3600}[unit]


def human(n: float) -> str:
    for limit, suffix in ((1e9, "B"), (1e6, "M"), (1e3, "K")):
        if abs(n) >= limit:
            return f"{n / limit:.2f}{suffix}"
    return f"{n:,.0f}"


# --------------------------------------------------------------------- main


def main() -> int:
    p = argparse.ArgumentParser(
        description="Estimate GetBlock Compute Unit consumption.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    p.add_argument("--chain", help="Chain name or ticker, e.g. ethereum, sol, moonbeam")
    p.add_argument("--method", help="RPC method, e.g. eth_blockNumber")
    p.add_argument("--calls", type=float, help="Number of calls to price")
    p.add_argument("--poll-interval", help="Instead of --calls: price a continuous poll "
                                           "at this interval, e.g. 1s, 500ms")
    p.add_argument("--archive", action="store_true",
                   help="Price against an archive endpoint (modifier 2)")
    p.add_argument("--compare-plans", action="store_true",
                   help="Show which shared plans cover the monthly volume")
    p.add_argument("--list-chains", action="store_true", help="Print the multiplier table")
    args = p.parse_args()

    if args.list_chains:
        by_mult: dict[int, list[str]] = {}
        for chain, mult in CHAIN_MULTIPLIERS.items():
            by_mult.setdefault(mult, []).append(chain)
        for mult in sorted(by_mult):
            print(f"{mult:>4}  {', '.join(sorted(by_mult[mult]))}")
        return 0

    if not args.chain:
        p.error("--chain is required (or use --list-chains)")
    if not args.calls and not args.poll_interval:
        p.error("give either --calls or --poll-interval")

    chain, chain_mult = resolve_chain(args.chain)
    method_mult, published = resolve_method(args.method)
    archive_mod = 2 if args.archive else 1
    cu_per_call = chain_mult * method_mult * archive_mod

    print()
    print(f"  chain             {chain}  (multiplier {chain_mult})")
    print(f"  method            {args.method or '<unspecified>'}  (multiplier {method_mult})")
    print(f"  archive modifier  {archive_mod}")
    print(f"  CU per call       {chain_mult} x {method_mult} x {archive_mod} = {cu_per_call}")

    if not published:
        print()
        print(f"  ! '{args.method}' is not in GetBlock's published multiplier sample.")
        print(f"    Assumed 1. Verify at {PRICING_URL} before quoting this.")

    if args.poll_interval:
        seconds = parse_interval(args.poll_interval)
        per_day = 86_400 / seconds
        print()
        print(f"  polling every {args.poll_interval} = {human(per_day)} calls/day")
        calls_per_day = per_day
    else:
        calls_per_day = args.calls / 30.0
        print()
        print(f"  {human(args.calls)} calls  = {human(calls_per_day)}/day over 30 days")

    cu_day = calls_per_day * cu_per_call
    cu_month = cu_day * 30

    print(f"  CU per day        {human(cu_day)}")
    print(f"  CU per month      {human(cu_month)}")

    # The comparison that matters most: what does this cost on a full endpoint?
    if args.archive:
        print(f"  on a FULL endpoint this would be {human(cu_month / 2)} CU/month "
              f"— the archive modifier is doubling it")

    if args.compare_plans:
        print()
        print("  plan        price   CU/month    RPS   verdict")
        print("  " + "-" * 58)
        for name, price, cu, rps, _tokens in PLANS:
            if cu >= cu_month:
                headroom = cu / cu_month if cu_month else float("inf")
                verdict = f"fits ({headroom:.1f}x headroom)"
            else:
                verdict = f"short by {human(cu_month - cu)} CU"
            note = " *daily reset" if name == "Free" else ""
            print(f"  {name:<10} ${price:<5}  {human(cu):>9}  {rps:>5}   {verdict}{note}")

        peak_rps = calls_per_day / 86_400
        print()
        print(f"  sustained rate  {peak_rps:.2f} RPS average — size for PEAK, not average.")
        if peak_rps > 20:
            print("  Free's 20 RPS ceiling is already exceeded by the average alone.")

    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())

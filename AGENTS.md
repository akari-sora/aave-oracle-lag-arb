# Notes for coding agents

Running or operating the bot (install, wallet, start, scheduled check, alerts, exit): follow
`skills/aave-oracle-lag-arb/SKILL.md`. This file is for changing the code.

## Layout

| Path | What |
|---|---|
| `src/OracleLagArb.sol` | the contract: flash-swap `open`/`close` on Uniswap V3, flash-loan `openVia`/`closeVia` through an allowlisted aggregator router |
| `test/` | Foundry fork tests against real chains (`ForkBase.sol` shared, `OracleLagArb.t.sol` mainnet, `L2Fork.t.sol` Arbitrum/Base/Optimism) |
| `bot/start.ts` | CLI entry: wallet, deploy, deposit, run, exit, status, watch, check, whoami |
| `bot/core.ts` | chain table, market reads, sending, the per-block decision loop, findings and webhook |
| `bot/keys.ts` | private key / mnemonic / keystore / 1Password / macOS Keychain parsing |
| `bot/OracleLagArb.json` | ABI + bytecode the bot deploys, with a sha256 of `src/` |
| `bot/test/` | offline unit tests (`npm test`): key parsing, findings, emergency sizing, artifact vs `src/` and the bot's ABI |
| `lib/` | git submodules, pinned: forge-std v1.18.0, OpenZeppelin Contracts v5.4.0 |
| `.github/workflows/ci.yml` | CI for the GitHub mirror: scripts, bot, contract build; fork tests only on a manual run |
| `deploy/` | Linux install, supervisor (`trader.sh`), `set-wallet.sh`, `set-alerts.sh` |
| `skills/aave-oracle-lag-arb/` | the agent skill; `.claude/skills/` and `.agents/skills/` link to it |

## Checks before you call a change done

```bash
git submodule update --init                         # once per clone: lib/forge-std and lib/openzeppelin-contracts
forge build && forge test -vv                       # fork tests; RPCs from ETH_RPC_URL, ARB_RPC_URL, BASE_RPC_URL, OP_RPC_URL
cd bot && npm install && npm run typecheck && npm test && npm run bundle
bash -n deploy/*.sh && shellcheck -S warning deploy/*.sh
```

- Changed anything in `src/`: run `forge build && node bot/export-artifact.ts`, or `start.ts` refuses to deploy (source hash mismatch).
- Fork tests unfreeze Aave by impersonating the ACL admin; the bot's own rehearsals use anvil forks. Don't point either at a funded key.
- `npm test` is offline (no RPC, no wallet). Its vectors are public ones that hold nothing (private key 1, the all-zero BIP39 mnemonic); never
  replace them with a real key. Logic that can be checked without a chain gets a test there.
- Bumping a library in `lib/` changes the compiled contract: rebuild, re-export the artifact and run the fork tests in the same change.
- Node 22.18+ runs `bot/*.ts` directly; the deployed bot is the esbuild bundle (`npm run bundle`, target node20).

## Conventions

- User-facing messages go through `tr(zh, en)` from `bot/i18n.ts`; write both languages (Traditional Chinese default,
  English with `BOT_LANG=en`). Don't call `tr` at module top level. Code comments are Traditional Chinese.
- Keys never go on a command line, into logs, or into files other than the 600 env file written by `set-wallet.sh`.
- Every on-chain action is simulated first; the contract enforces price limits against the Aave oracle on-chain, so keep
  slippage protection in the contract, not only in the bot.

# Security

## Status

- **Unaudited.** Neither the contract (`src/OracleLagArb.sol`) nor the bot has had a professional security audit.
  What exists is fork tests and local rehearsals; see [Tests](README.md#tests) and the [disclaimer](DISCLAIMER.md).
- The contract holds its owner's position on Aave and can be operated only by the address that deployed it.
  Each user deploys their own copy; there is no shared deployment and no upgrade mechanism.
- Only the latest commit on `main` is maintained.

## Reporting a vulnerability

Please report privately first.

1. Open a **confidential issue** on the canonical repository:
   https://gitlab.com/aa22396584/aave-oracle-lag-arb/-/issues/new
   (tick "This issue is confidential" before submitting).
   The GitHub repository is a mirror with issues turned off.
2. Say which file and function is affected, on which chain, what an attacker gains, and how to reproduce it
   **on a local fork** (a `forge test` case or an anvil script is ideal).
3. Leave out private keys, mnemonics and RPC keys, including in logs and screenshots.

Please do not:

- open a public issue or merge request that describes the problem before it is fixed;
- try anything against mainnet, an L2, or a contract someone else deployed. Use a fork.

This is a personal open-source project: there is no bug bounty and no guaranteed response time. Reports are read and
answered as time allows, and reporters are credited in the fix unless they ask not to be.

## Scope

In scope:

- `src/`: anything that lets someone other than the owner move funds, a callback that accepts a caller it should not,
  a path that sells below or buys above the on-chain oracle limit, or an approval that outlives its transaction.
- `bot/`: key handling (`keys.ts`), a transaction sent without a passing simulation, sizing or deleveraging logic that
  contradicts the README, a key or mnemonic reaching a log, a command line, the webhook body or `state.json`.
- `deploy/` and `skills/`: file permissions, a key printed or passed as an argument, a download that is not checked.

Out of scope:

- Aave, Uniswap, Chainlink, KyberSwap, Aerodrome/Velodrome, Flashbots and RPC providers themselves. Report those upstream.
- The market risks the README already describes (the oracle catching up, liquidation when ETH rises, a transaction
  that never lands).
- A machine that is already compromised. Anyone who can read the bot's process can read its key; see
  [Keeping the key safe](README.md#keeping-the-key-safe).

## If you run the bot

- Use a dedicated wallet that holds only what this strategy needs.
- Give it the key through `set-wallet.sh` (a mode 600 file), 1Password or the macOS Keychain. Never put a key in
  `bot/.env.example`, a commit, an issue or a chat.
- Rehearse on an anvil fork with an empty test wallet before funding anything.

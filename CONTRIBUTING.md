# Contributing

Thanks for looking. The canonical repository is https://gitlab.com/aa22396584/aave-oracle-lag-arb; issues and merge
requests go there. The GitHub repository is a read-only mirror.

For a security problem, follow [SECURITY.md](SECURITY.md) and do not open a public issue.

## Setup

- Node 22.18+ (it runs the `.ts` files directly) and npm.
- [Foundry](https://getfoundry.sh) for the contract and the fork tests.
- Optional: [shellcheck](https://www.shellcheck.net) for `deploy/*.sh`.

```bash
cd bot && npm install
```

## Checks before you send a change

```bash
forge build && forge test -vv                               # fork tests; public RPCs by default, see README "Tests"
cd bot && npm run typecheck && npm run bundle               # the bot
bash -n deploy/*.sh && shellcheck -S warning deploy/*.sh    # the scripts
```

- Changed anything under `src/`: run `forge build && node bot/export-artifact.ts` and commit the new
  `bot/OracleLagArb.json`. `start.ts` refuses to deploy when the source hash does not match.
- Fork tests and rehearsals run against local forks only. Never point them at a funded key, and never commit a key,
  a mnemonic or a private RPC URL. Test vectors must be public ones that hold nothing.
- Say in the merge request what you ran and what it showed. If something could only be confirmed on a live chain,
  say that too.

## Conventions

The full list is in [AGENTS.md](AGENTS.md). The ones that trip people up:

- Every user-facing bot message goes through `tr(zh, en)` from `bot/i18n.ts`, in both languages. Do not call `tr` at
  module top level.
- Code comments are in Traditional Chinese.
- Price protection stays in the contract. The bot may add checks, but it must not be the only thing between a
  transaction and a bad fill.
- Every on-chain action is simulated before it is sent.
- Keys never go on a command line, into a log, or into any file other than the mode 600 env file `set-wallet.sh` writes.

## Documentation

`README.md` is the source. When you change it, make the same change in `README.zh-TW.md`, `README.zh-CN.md`,
`README.ja.md` and `README.ko.md` (and the matching `DISCLAIMER.*` file if you touch the disclaimer). If you cannot
write one of the languages, say so in the merge request so someone else can.

Numbers in the README (test counts, profit figures, rehearsal results) come from real runs. Update them only from a
run you made, and give the date.

## License

By contributing you agree that your work is released under [AGPL-3.0-only](LICENSE), the license of this project.

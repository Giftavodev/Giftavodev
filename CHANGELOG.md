# Changelog

All notable changes are listed here, newest first (Keep a Changelog). Sections: Mainnet, Contracts, Security, Added,
Changed, Fixed.

## Unreleased

### Added
- Repo layout: `contracts/` (Foundry), `src/`, `apps/web/`, `packages/config/`, `scripts/`, `tools/`, `docs/`.
- `packages/config/limits.ts`: the spec's working numbers; `packages/config/chains.ts`: endpoints and addresses.
- M0 day-1 verification runner (`scripts/m0/`): reads chain 4663, testnet 46630 and the issuer's pages, writes
  `chain-facts.json`; `scripts/m0/check.ts` fails the build if a required row is missing.
- Copy linter (`tools/banned-words.ts`), secrets check, commit check, publish script (check only).
- CI: forge build and test, typecheck, bun test, M0 facts check, secrets, banned words, commit authors, Slither.

### Contracts
- `SpecConstants`: fee ceilings and the fixed fee split.
- `DeploySettings` (script library): every delay as a deploy setting; mainnet refuses non-spec values and needs
  `CONFIRM_MAINNET=4663`.

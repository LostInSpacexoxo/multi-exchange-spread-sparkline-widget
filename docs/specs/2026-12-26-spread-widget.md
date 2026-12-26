# Spread widget v0.1.0

## Goal
Deliver a typed Node ESM library, CLI and embeddable browser widget for rolling
bid/ask spreads and cross-venue dispersion using the ten requested Siebly SDKs.

## Decisions
- Poll public spot books through a loopback proxy. Keep symbols and quote
  currencies distinct, isolate failed venues and rank only current valid books.
- Retain bounded histories in memory. Use deterministic fixtures for offline use.
- Keep signing in Node. Preview limit orders and owned cancellations by default.
  Require explicit live intent, environment credentials, fixed risk limits and
  a durable local journal. Preserve SDK attribution and disclose Hyperliquid fees.
- Ship dependency-free browser IIFE and ESM builds with script and iframe demos.

## Acceptance criteria
All ten adapters support public books, limit placement and owned cancellation.
Snapshots expose per-symbol ranked spreads, rolling statistics, SVG paths and
dispersion. The demo updates without credentials. Errors and logs omit secrets.
The packed CLI, imports and declarations work outside the repository.

## Test plan
Cover calculations, partial failures, fixtures, embedding, loopback serving,
order guards and real SDK signed requests against offline mocks. Run typecheck,
build, lint, offline tests and package verification. Verify the live public test
fails closed without its opt-in. Do not contact production during development.

## Implementation details
- Time out a venue after 9.5 seconds and share overlapping polls. Use exact
  spot symbols, including UBTC/USDC for Hyperliquid in the gated smoke test.
- Require the winning venue and a price bound on live submissions. Reserve
  rounded-up cents before signing. Limit orders to 25 quote units, 75 per
  process, 150 per rolling day and four open reservations per local journal.
- Bind cancellation to the journal reference and credential fingerprint.
  Reject numeric order IDs that cannot round-trip exactly.

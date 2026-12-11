# Disclosure

## Reused code

REWA is built on the author's own earlier project, **Twinport** (this repository, MIT licensed). Twinport's first commit is `c47bb98` on 2026-12-08, inside the Relate by Neo4j contest period (which opened 2026-11-11). It was first written for the Infer-a-thon (Superlinked) event, and its full git history is kept here so the provenance of every line is visible. The `master` branch still holds that Twinport entry, unchanged.

Twinport provides the record, replay, fuzz and gate engine, the language adapters, the MCP server and the plugins.

## New for the Relate entry

Everything from commit `512cb42` (2026-12-10) onward on the `feat/rewa` and `feat/rewa-release` branches, including:

- the Relate behaviour graph: `src/rewa/graph/` (facts, call-graph extraction with the TypeScript compiler API, the Relate store and the `graph next` ranking), `graph build`, `graph next` and `graph query`;
- the committed stores `examples/date-fns-isvalid/rewa.rl` and `examples/relate-lookup/impact.rl`;
- the contract, `rewa check`, `rewa verify`, receipts, `evidence show`, and the scorer fixes (contract-typed inputs, error matching);
- the date-fns `isValid` example, the 8-step `npm run rewa:demo` walkthrough, the README and the demo video.

## Third-party software and data

- [Relate](https://github.com/relatedb/relate) `@relate/relate` 1.6.0 (embedded graph database, Cypher).
- [date-fns](https://github.com/date-fns/date-fns) at `a9739fb` (cloned at run time into `vendor/`, MIT), escape-html and inflection as benchmark subjects.
- Node.js, TypeScript, Go, vitest, fast-check, zod and the MCP TypeScript SDK.

## AI use

The code, tests and documentation were written with the help of AI coding assistants (OpenAI Codex / ChatGPT and Hark), directed and reviewed by the author. The historical Twinport benchmark used StepFun `step-5` and OpenAI Codex as the agents under test. The REWA `check`, `verify` and `graph` commands call no model and need no API key.

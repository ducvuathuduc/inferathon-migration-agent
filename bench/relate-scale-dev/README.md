# Persistent source graphs on date-fns and Zod

The TypeScript compiler extracted module-level value imports, re-exports and statically resolved cross-module call sites. The runner inserted the same facts into a Relate store and a JavaScript adjacency map. Two fresh read-only Relate processes per corpus recovered the complete expected node/edge digest, including source line information.

| Corpus | Modules | Typed relationships | Query cases | Warm executions per backend | Median warm query, Relate / flat |
|---|---:|---:|---:|---:|---:|
| date-fns core, tz, utc at `a9739fb` | 1,416 | 4,620 | 44 | 440 | 0.188 ms / 0.0026 ms |
| Zod 3.25.76 shipped source | 90 | 269 | 48 | 480 | 0.121 ms / 0.0014 ms |

All 920 paired warm results had identical sorted target IDs. Cases exercise one- and three-hop traversals, incoming and outgoing dependencies, hubs and misses. The flat implementation was faster for these bounded module traversals. Query timing starts after setup. Separate extraction, indexing, reopen and first-query timings, source coverage and hashes are in [results.json](results.json).

The extracted call edges describe callable bindings referenced by the source, including initialized function variables. They do not prove an execution path at runtime. Multiple source references of one kind between the same modules share an edge. This experiment measures storage, retrieval and agreement at module scale. It does not perform a whole-project migration or measure agent repair outcomes.

From the checkout with dependencies installed and date-fns pinned as in the release walkthrough, run `node bench/relate-scale-dev/run.mjs <new-results.json>`. It builds temporary stores from both corpora, checks representative source lines, verifies both readers, then removes temporary files. [Protocol](protocol.md)

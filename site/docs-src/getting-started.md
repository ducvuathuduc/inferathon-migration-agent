---
title: Getting started
summary: Ask your coding agent to port a function and compare its answers. Explore caller impact separately with the date-fns Relate graph.
---

# Getting started

[Connect your agent](../install/) with one command. Start a new chat and ask “Use REWA to list the supported language pairs.”

## Port a function

Install Go for this example. Open a TypeScript project and replace `src/slug.ts#slugify` with your file and function. Adapt the exported Go name to match.

Use REWA to port `src/slug.ts#slugify` to Go. Call `plan` with pair `typescript->go`. Write the port in `./rewa-port`. Use `module twinport-port` in `go.mod`, `package port` and export `Slugify`. Call `fuzz` with that `portDir` and fix the port until the verdict is `parity`.

In the [video](../../#demo), the input `.f` produces `f` in TypeScript and `-f` in Go. Trimming both ends fixes the difference. The repaired port matches all 56 inputs. The number of failures depends on the port and seed.

## Trace callers with Relate

This optional CLI example uses the [date-fns fixture](https://github.com/ducvuathuduc/twinport/tree/feat/rewa-release/examples/date-fns-isvalid). It runs independently of your agent. With [the prerequisites](../install/#cli) installed, run this in a fresh folder on macOS, Linux or PowerShell 7.

```bash
git clone --branch feat/rewa-release https://github.com/ducvuathuduc/twinport.git rewa && cd rewa && npm ci && npm run rewa:demo
```

The original Go port passed its own five tests but differed on 10 of 118 inputs. After the range fix, a separate trace exposed a valid date rejected by Go, January 1 of year 0001.

The local Relate file `rewa.rl` connects that failure to eight verified callers. The repair matches 118/118 and 27/27 on the two overlapping traces. The public caller `format` still needs a test for its exception. [Explore the graph and replay commands](https://github.com/ducvuathuduc/twinport/tree/feat/rewa-release#explore-the-graph).

---
title: Install
summary: Connect Claude Code or Codex with one command. npx loads rewa-mcp from npm without a clone or global install.
---

# Install

Use Node.js 22 or later and your agent CLI. In your project, run **one** command for your agent and operating system. The package is `rewa-mcp` on npm. Its name inside your agent is `rewa`.

## Claude Code

macOS / Linux

```bash
claude mcp add rewa -- npx -y rewa-mcp --approve
```

Windows PowerShell

```bash
claude.cmd mcp add rewa -- cmd /c npx -y rewa-mcp --approve
```

## Codex

macOS / Linux

```bash
codex mcp add rewa -- npx -y rewa-mcp --approve
```

Windows PowerShell

```bash
codex.cmd mcp add rewa -- cmd /c npx -y rewa-mcp --approve
```

## Check the connection

Open a new chat in your project. Ask “Use REWA to list the supported language pairs.” You should see TypeScript to Go, Python to Go, JavaScript to TypeScript and Python to TypeScript. [Try your first port](../getting-started/#port-a-function).

The `--approve` flag allows record, replay, fuzz and gate to save traces and reports under `~/.twinport/runs`. Your agent writes the port in your project. Omit the flag for read-only use.

## Cursor

Use the [MCP settings](#mcp) in your project’s Cursor configuration.

## MCP

For a stdio client, name the server `rewa`, use `npx` as the command and pass `["-y", "rewa-mcp", "--approve"]`. On Windows use `cmd` with `["/c", "npx", "-y", "rewa-mcp", "--approve"]`.

## CLI

Only the [local Relate walkthrough](../getting-started/#trace-callers-with-relate) needs a release checkout. It requires Node.js 22+, Git and Go 1.23+ on your PATH. No model key or database server is needed.

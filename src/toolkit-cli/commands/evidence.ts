// `rewa evidence show <id> --page <n>` (task 2.3; Requirement 4.8): one page
// of at most 20 cases of a root-cause group, from a check run directory.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Divergence } from "../../engine/types.js";
import type { CommandSpec } from "../command.js";
import { CliStop } from "../shared.js";
import { rewaRunsDir } from "./check.js";

export const PAGE_SIZE = 20;
export const EVIDENCE_PAGE_SCHEMA = "rewa.evidence-page/1";

type Groups = Record<string, { obligation: string; class: string; cases: Divergence[] }>;

/** Page `page` (1-based) of a group. Pages reassemble the group in order (Property 8). */
export function evidencePage(id: string, g: Groups[string], page: number, run: string) {
  const pages = Math.max(1, Math.ceil(g.cases.length / PAGE_SIZE));
  const cases = g.cases.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((d) => ({
    input: d.case,
    env: { zone: d.zone, locale: d.locale },
    origin: d.origin,
    kind: d.kind,
    expected: d.source,
    actual: d.target,
  }));
  return { schema: EVIDENCE_PAGE_SCHEMA, evidence: id, obligation: g.obligation, class: g.class, run, page, pages, total: g.cases.length, cases };
}

function findRun(runsDir: string, id: string): { dir: string; groups: Groups } | undefined {
  if (!existsSync(runsDir)) return undefined;
  const dirs = readdirSync(runsDir)
    .map((n) => join(runsDir, n))
    .filter((d) => existsSync(join(d, "groups.json")))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const d of dirs) {
    const groups = JSON.parse(readFileSync(join(d, "groups.json"), "utf8")) as Groups;
    if (groups[id] !== undefined) return { dir: d, groups };
  }
  return undefined;
}

export const evidenceCommand: CommandSpec = {
  name: "evidence show",
  summary: "print one page (20 cases) of a Witness group from a check run",
  usesLlm: false,
  positional: "id",
  flags: [
    { name: "id", kind: "string", value: "<evidence-id>", description: "Evidence ID from a Check_Result, e.g. ev:date-fns.isValid.ts-go:ISVALID-RANGE-001:g1.", required: true, example: "--id ev:date-fns.isValid.ts-go:ISVALID-RANGE-001:g1" },
    { name: "page", kind: "int", value: "<n>", description: "1-based page. Default: 1.", example: "--page 1" },
    { name: "run", kind: "dir", value: "<dir>", description: "Check run directory. Default: the newest run under runs/ that holds the ID.", example: "--run runs/<run>" },
    { name: "runs-dir", kind: "path", value: "<dir>", description: "Where to look for runs. Default: runs/ under the working directory.", example: "--runs-dir runs" },
  ],
  examples: ["evidence show ev:date-fns.isValid.ts-go:ISVALID-RANGE-001:g1 --page 1"],
  async run(flags, ctx) {
    const id = flags.id as string;
    const page = (flags.page as number | undefined) ?? 1;
    if (page < 1) throw new CliStop(2, "--page must be 1 or more", true);
    let found: { dir: string; groups: Groups } | undefined;
    if (flags.run !== undefined) {
      const f = join(flags.run as string, "groups.json");
      if (!existsSync(f)) throw new CliStop(2, `no groups.json in ${flags.run as string}`);
      const groups = JSON.parse(readFileSync(f, "utf8")) as Groups;
      if (groups[id] !== undefined) found = { dir: flags.run as string, groups };
    } else found = findRun(rewaRunsDir(flags, ctx), id);
    if (found === undefined) throw new CliStop(2, `no check run holds evidence ${id}; run \`check\` first or pass --run`);
    const p = evidencePage(id, found.groups[id], page, found.dir.split(/[\\/]/).pop() ?? "");
    if (page > p.pages) throw new CliStop(2, `page ${page} is past the last page ${p.pages}`);
    ctx.io.out(`${JSON.stringify(p, null, 2)}\n`);
    return 0;
  },
};

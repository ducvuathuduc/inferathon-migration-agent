// Contract schema `rewa.contract/1`, loader and digest (design 5.3; task 2.1;
// Requirements 2.1 to 2.5).
//
// The published JSON Schema is `schemas/rewa.contract-1.json`. This module
// validates with zod against the same shape (the fallback task 2.1 allows) and
// reports every violation as a JSON pointer. Unknown keys are errors, so no
// unvalidated field reaches the engine. The digest covers the document as
// written, through the canonical form of `canonical.ts`.

import { readFileSync } from "node:fs";
import { z } from "zod";
import { canonicalDigest } from "./canonical.js";

export const CONTRACT_SCHEMA = "rewa.contract/1";

const HEX64 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const OBLIGATION_ID = /^[A-Z][A-Z0-9]*(-[A-Z0-9]+)+$/;
const UNIT_REF = /^[^#\s]+#[A-Za-z_$][A-Za-z0-9_$]*$/;
const LANGUAGES = ["typescript", "javascript", "python", "go"] as const;

const wireType = z.enum(["datetime", "float", "int", "str", "null", "bool", "list", "map", "set", "bytes"]);

const numericPolicy = z
  .object({
    mode: z.enum(["exact", "absolute", "relative"]),
    tolerance: z.string().optional(),
    nanEqualsNan: z.boolean(),
    signedZero: z.boolean(),
    typeTagObservable: z.boolean(),
  })
  .strict();

const errorMapRow = z.object({ source: z.string().min(1), target: z.string().min(1) }).strict();

const policy = z
  .object({
    id: z.string().min(1),
    version: z.number().int().positive(),
    setOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    numeric: numericPolicy,
    errorMap: z.union([z.literal("pair-default"), z.array(errorMapRow)]),
    messages: z.enum(["ignore", "exact"]),
    rationale: z.string().min(1),
  })
  .strict();

const oracle = z
  .object({
    kind: z.literal("trace"),
    path: z.string().min(1),
    sha256: z.string().regex(HEX64, "expected 64 lowercase hex digits"),
  })
  .strict();

const obligation = z
  .object({
    id: z.string().regex(OBLIGATION_ID, "expected an ID like ISVALID-RANGE-001"),
    criticality: z.enum(["required", "optional"]),
    surface: z.enum(["function", "module", "cli", "http", "file-format", "event"]),
    entry: z.string().regex(UNIT_REF, 'expected "<file>#<symbol>"'),
    public: z.boolean().optional(),
    domain: z.object({ args: z.array(z.object({ types: z.array(wireType).min(1) }).strict()) }).strict().optional(),
    observe: z.array(z.enum(["outcome", "return.value", "return.type", "throw.class", "throw.message", "mutation"])).min(1),
    oracle: oracle.nullable(),
    check: z.literal("replay"),
    note: z.string().optional(),
  })
  .strict();

/** `{ "arg": 0, "t": "str" }` matches a Case whose argument 0 has wire tag `str` (and value `v` when given). */
const predicate = z.object({ arg: z.number().int().min(0), t: wireType, v: z.unknown().optional() }).strict();

const exclusion = z.object({ rule: z.string().min(1), obligations: z.array(z.string()).optional(), predicate, reason: z.string().min(1) }).strict();

const delta = z
  .object({
    id: z.string().min(1),
    obligations: z.array(z.string()).min(1),
    predicate,
    oracle: oracle.nullable(),
    rationale: z.string().min(1),
    approvedBy: z.string().optional(),
    approvedOn: z.string().optional(),
    introducedIn: z.number().int().positive(),
  })
  .strict();

export const contractSchema = z
  .object({
    $schema: z.string().optional(),
    schema: z.literal(CONTRACT_SCHEMA),
    id: z.string().min(1),
    version: z.number().int().positive(),
    job: z.enum(["port", "upgrade"]),
    owner: z.object({ name: z.string().min(1), may: z.array(z.enum(["approve-delta", "waive"])) }).strict(),
    source: z.object({ repo: z.string().min(1), commit: z.string().regex(COMMIT, "expected a 40-digit commit"), language: z.enum(LANGUAGES) }).strict(),
    target: z
      .object({ language: z.enum(LANGUAGES), toolchain: z.object({ name: z.string().min(1), min: z.string().min(1) }).strict() })
      .strict(),
    replaceSource: z.boolean(),
    policy,
    env: z
      .object({
        zones: z.array(z.string().min(1)).min(1),
        locales: z.array(z.string().min(1)).min(1),
        clock: z.string().min(1),
        seed: z.number().int().min(0),
      })
      .strict(),
    obligations: z.array(obligation),
    exclude: z.array(exclusion),
    deltas: z.array(delta),
    candidateExcludes: z.array(z.string().min(1)).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const seen = new Set<string>();
    c.obligations.forEach((o, i) => {
      if (seen.has(o.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["obligations", i, "id"], message: `duplicate Obligation ID ${o.id}` });
      seen.add(o.id);
    });
    c.exclude.forEach((e, i) =>
      (e.obligations ?? []).forEach((id, j) => {
        if (!seen.has(id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["exclude", i, "obligations", j], message: `unknown Obligation ${id}` });
      }),
    );
    c.deltas.forEach((d, i) =>
      d.obligations.forEach((id, j) => {
        if (!seen.has(id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["deltas", i, "obligations", j], message: `unknown Obligation ${id}` });
      }),
    );
  });

export type Contract = z.infer<typeof contractSchema>;
export type Obligation = Contract["obligations"][number];
export type Policy = Contract["policy"];
export type Exclusion = Contract["exclude"][number];

export interface ContractIssue {
  /** JSON pointer (RFC 6901) of the offending value; "" for the document. */
  pointer: string;
  message: string;
}

export class ContractError extends Error {
  readonly exitCode = 2;
  constructor(
    readonly file: string,
    readonly issues: readonly ContractIssue[],
  ) {
    super(`invalid Contract ${file}:\n${issues.map((i) => `  ${i.pointer || "/"}: ${i.message}`).join("\n")}`);
    this.name = "ContractError";
  }
}

export function jsonPointer(path: readonly (string | number)[]): string {
  return path.map((p) => `/${String(p).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
}

export type ContractParse = { ok: true; contract: Contract; digest: string } | { ok: false; issues: ContractIssue[] };

/** Validates a parsed JSON value as a Contract. */
export function parseContract(value: unknown): ContractParse {
  const r = contractSchema.safeParse(value);
  if (!r.success) {
    const issues = r.error.issues.flatMap((i) =>
      i.code === "unrecognized_keys"
        ? i.keys.map((k) => ({ pointer: jsonPointer([...i.path, k]), message: `unknown field ${JSON.stringify(k)}` }))
        : [{ pointer: jsonPointer(i.path), message: i.message }],
    );
    return { ok: false, issues };
  }
  return { ok: true, contract: r.data, digest: contractDigest(value) };
}

/** Contract_Digest: SHA-256 of the canonical JSON of the document as written. */
export function contractDigest(value: unknown): string {
  return canonicalDigest(value);
}

/** Policy digest: SHA-256 of the canonical JSON of the Contract's `policy` member. */
export function policyDigest(c: Contract): string {
  return canonicalDigest(c.policy);
}

/** Reads, parses and validates a Contract file; throws ContractError (exit 2) with JSON pointers. */
export function loadContract(path: string): { contract: Contract; digest: string; raw: unknown } {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new ContractError(path, [{ pointer: "", message: `cannot read: ${(e as Error).message}` }]);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (e) {
    throw new ContractError(path, [{ pointer: "", message: `not valid JSON: ${(e as Error).message}` }]);
  }
  const r = parseContract(raw);
  if (!r.ok) throw new ContractError(path, r.issues);
  return { contract: r.contract, digest: r.digest, raw };
}

/** The Language_Pair name the Contract implies, as `pairs` lists it. */
export function contractPair(c: Contract): string {
  return `${c.source.language}->${c.target.language}`;
}

export function requiredObligations(c: Contract): Obligation[] {
  return c.obligations.filter((o) => o.criticality === "required");
}

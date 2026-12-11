// Candidate_Digest and file digests (design 5.6; task 3.1; Requirement 6.1).
//
// List every file under the Candidate directory, drop paths matching the
// excludes, sort the relative paths (with "/" separators) by byte order, then
// hash `path\0sha256(file)\n` for each. Line endings are not normalized: a
// CRLF-only change gives a new digest, which is intended.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { sha256Hex } from "./canonical.js";

/** Default excludes: build output the toolchain writes next to the sources. */
export const DEFAULT_CANDIDATE_EXCLUDES: readonly string[] = ["bin/", "*.exe"];

/**
 * Exclude patterns: `dir/` drops a directory at any depth, `*.ext` drops a
 * file name suffix at any depth, any other pattern drops that exact relative path.
 */
export function isExcluded(rel: string, excludes: readonly string[]): boolean {
  const parts = rel.split("/");
  const name = parts[parts.length - 1];
  return excludes.some((p) => {
    if (p.endsWith("/")) return parts.slice(0, -1).includes(p.slice(0, -1));
    if (p.startsWith("*.")) return name.endsWith(p.slice(1));
    return rel === p;
  });
}

/** Relative paths of every file under `dir`, "/"-separated, sorted by UTF-8 byte order. */
export function listCandidateFiles(dir: string, excludes: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(dir, p).split(sep).join("/");
      if (e.isDirectory()) {
        if (!isExcluded(`${rel}/x`, excludes)) walk(p);
      } else if (e.isFile()) {
        if (!isExcluded(rel, excludes)) out.push(rel);
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8")));
}

export interface CandidateDigest {
  sha256: string;
  files: number;
}

export function candidateDigest(dir: string, excludes: readonly string[] = DEFAULT_CANDIDATE_EXCLUDES): CandidateDigest {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`Candidate directory does not exist: ${dir}`);
  const files = listCandidateFiles(dir, excludes);
  const h = createHash("sha256");
  for (const rel of files) h.update(`${rel}\0${sha256Hex(readFileSync(join(dir, ...rel.split("/"))))}\n`, "utf8");
  return { sha256: h.digest("hex"), files: files.length };
}

export function fileSha256(path: string): string {
  return sha256Hex(readFileSync(path));
}

/**
 * A path as REWA records it: relative to `root` with "/" separators when it is
 * inside `root`, else the literal text `<outside>/<basename>`. Never an
 * absolute home path (Requirement 6.8).
 */
export function displayPath(root: string, path: string): string {
  const rel = relative(root, path);
  if (rel === "") return ".";
  if (rel.startsWith("..") || isAbsolute(rel)) return `<outside>/${path.split(/[\\/]/).pop() ?? ""}`;
  return rel.split(sep).join("/");
}

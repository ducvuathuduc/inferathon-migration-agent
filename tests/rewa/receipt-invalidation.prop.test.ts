// Feature: rewa, Property 10 (task 3.5): any Candidate change invalidates the Receipt.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { candidateDigest } from "../../src/rewa/digest.js";

const POOL = ["a.txt", "b.json", "src/x.ts", "src/y.ts", "src/deep/z.go", "docs/readme.md", "lib/main.go", "lib/util.go"];

interface FileSpec {
  path: string;
  content: string;
}

const fileArb: fc.Arbitrary<FileSpec> = fc.record({
  path: fc.constantFrom(...POOL),
  content: fc.string().map((s) => `${s}\n`),
});
const filesArb = fc.uniqueArray(fileArb, { minLength: 1, maxLength: 5, selector: (f) => f.path });

const MUTATIONS = ["flip", "append", "crlf", "rename", "add", "delete"] as const;
type Mutation = (typeof MUTATIONS)[number];

function withDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "rewa-candidate-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeFiles(dir: string, files: readonly FileSpec[]): void {
  for (const f of files) {
    const p = join(dir, ...f.path.split("/"));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.content);
  }
}

function applyMutation(dir: string, files: readonly FileSpec[], kind: Mutation, pick: number, pos: number): void {
  const file = files[pick % files.length];
  const path = join(dir, ...file.path.split("/"));
  switch (kind) {
    case "flip": {
      const bytes = readFileSync(path);
      bytes[pos % bytes.length] ^= 0xff;
      writeFileSync(path, bytes);
      break;
    }
    case "append":
      appendFileSync(path, "X");
      break;
    case "crlf": {
      const text = readFileSync(path, "utf8");
      writeFileSync(path, text.replace(/\n/g, "\r\n"));
      break;
    }
    case "rename":
      renameSync(path, join(dir, `renamed-${pick}-${pos}.txt`));
      break;
    case "add":
      writeFileSync(join(dir, `added-${pick}-${pos}.txt`), "added\n");
      break;
    case "delete":
      unlinkSync(path);
      break;
  }
}

describe("Property 10: Any Candidate change invalidates the Receipt", () => {
  it("changes the digest for any change outside the excludes", () => {
    fc.assert(
      fc.property(
        filesArb,
        fc.constantFrom(...MUTATIONS),
        fc.nat(),
        fc.nat(),
        (files, kind, pick, pos) => {
          withDir((dir) => {
            writeFiles(dir, files);
            const before = candidateDigest(dir, []);
            applyMutation(dir, files, kind, pick, pos);
            const after = candidateDigest(dir, []);
            expect(after.sha256, `${kind} ${fileLabel(files, pick)}`).not.toBe(before.sha256);
          });
        },
      ),
      { numRuns: 200 },
    );
  });

  it("leaves the digest equal for a change inside an excluded path", () => {
    fc.assert(
      fc.property(filesArb, fc.string(), fc.constantFrom("bin/", "*.exe"), (files, content, pattern) => {
        withDir((dir) => {
          writeFiles(dir, files);
          const before = candidateDigest(dir, [pattern]);
          const rel = pattern === "bin/" ? "bin/x" : "a.exe";
          const p = join(dir, ...rel.split("/"));
          mkdirSync(dirname(p), { recursive: true });
          writeFileSync(p, `${content}\n`);
          expect(candidateDigest(dir, [pattern]).sha256).toBe(before.sha256);
          writeFileSync(p, `${content} changed\n`);
          expect(candidateDigest(dir, [pattern]).sha256).toBe(before.sha256);
        });
      }),
      { numRuns: 200 },
    );
  });

  it("does not depend on file creation order", () => {
    fc.assert(
      fc.property(filesArb, (files) => {
        withDir((a) =>
          withDir((b) => {
            writeFiles(a, files);
            writeFiles(b, [...files].reverse());
            const first = candidateDigest(a, []);
            const second = candidateDigest(b, []);
            expect(second.sha256).toBe(first.sha256);
            expect(first.files).toBe(files.length);
          }),
        );
      }),
      { numRuns: 150 },
    );
  });
});

function fileLabel(files: readonly FileSpec[], pick: number): string {
  return files[pick % files.length].path;
}

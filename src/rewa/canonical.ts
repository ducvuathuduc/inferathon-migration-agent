// Canonical JSON and digests (design 5.3, 5.6; Requirements 2.5, 6.1).
//
// Canonical form: object keys sorted by UTF-16 code unit order at every level,
// no insignificant whitespace, `JSON.stringify` for strings and numbers, UTF-8
// bytes. Strings are not normalized. `undefined` object members are dropped,
// as JSON.stringify drops them, so a value and its JSON round trip share one
// digest.

import { createHash } from "node:crypto";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The canonical JSON text of `value`. Throws on a non-finite number, a function or a cycle. */
export function canonicalJson(value: unknown): string {
  return write(value, new Set());
}

function write(value: unknown, seen: Set<object>): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`canonical JSON cannot hold ${value}`);
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "object": {
      if (seen.has(value)) throw new TypeError("canonical JSON cannot hold a cycle");
      seen.add(value);
      try {
        if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : write(v, seen))).join(",")}]`;
        const obj = value as Record<string, unknown>;
        const keys = Object.keys(obj)
          .filter((k) => obj[k] !== undefined)
          .sort();
        return `{${keys.map((k) => `${JSON.stringify(k)}:${write(obj[k], seen)}`).join(",")}}`;
      } finally {
        seen.delete(value);
      }
    }
    default:
      throw new TypeError(`canonical JSON cannot hold a ${typeof value}`);
  }
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** SHA-256 of the canonical JSON of `value`, as lowercase hex. */
export function canonicalDigest(value: unknown): string {
  return sha256Hex(Buffer.from(canonicalJson(value), "utf8"));
}

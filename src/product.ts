/**
 * Product names, defined once (Requirement 23.3).
 *
 * `LEGACY_PRODUCT` is the identity the published `twinport` package keeps;
 * `PRODUCT` stays equal to it for code paths that mean "the twinport CLI".
 * `CATALOG_PRODUCT` is the name shown in generated Skills, Subagents and
 * plugin packages: REWA, while every identifier stays `twinport`.
 *
 * Builders take a `Product` argument that defaults to the constant for their
 * surface, so a test can pass a test value and check that the confirmed name
 * does not appear in the output.
 *
 * Confirmed by the Owner on 08/12/2026 (Requirement 23 status block).
 */
export interface Product {
  /** Name shown to people: titles, headings, `--help`. */
  readonly displayName: string;
  /** Command name: `package.json` `bin` key and the usage line. */
  readonly cliName: string;
}

/**
 * The identity the published `twinport` package and its `twinport` /
 * `twinport-mcp` bins keep: existing users run these names, so their output
 * must not change.
 */
export const LEGACY_PRODUCT: Product = Object.freeze({
  displayName: "Twinport",
  cliName: "twinport",
});

/** Kept equal to `LEGACY_PRODUCT`: code that means "the twinport CLI" does not change. */
export const PRODUCT: Product = LEGACY_PRODUCT;

/** The product shown in generated Skills, Subagents and plugin packages. */
export const CATALOG_PRODUCT: Product = Object.freeze({ displayName: "REWA", cliName: "twinport" });

export const REWA: Product = Object.freeze({ displayName: "REWA", cliName: "rewa" });

# escape-html CommonJS package boundary

This development pilot installs three local `escape-html@1.0.3` tarballs into fresh consumer directories initialized with dependency-free private manifests. A CommonJS consumer uses `require('escape-html')` directly. The three packages come from the pinned upstream, the existing JavaScript-to-TypeScript port compiled as the package entry, and the same compiled port with a CommonJS compatibility wrapper. [Pinned upstream source](https://github.com/component/escape-html/tree/b42947eefa79efff01b3fe988c4c7e7b051ec8d8) · [Historical port and trace](../../docs/evidence/pairs/js-ts/escapeHtml/README.md).

The [case file](consumer.cjs) declares the inputs and exact expected results before scoring. It checks the installed name, version and entry path, the type returned by `require`, callbacks, number and object coercion, a Symbol exception, and strings with Unicode and HTML syntax. The pinned upstream supplies a positive control. The runner uses this independent case file in place of the upstream Mocha suite.

| Local package | Pack and install | Consumer cases | Consumer exit |
| --- | --- | ---: | ---: |
| Pinned upstream | Passed | 12/12 | 0 |
| Historical port compiled as `index.js` | Passed | 2/12 | 1 |
| CommonJS compatibility wrapper | Passed | 12/12 | 0 |

The historical port passed all 135 recorded function cases through `rewa check`. Its transpiled CommonJS entry exports an object with a named `escapeHtml` function. The upstream entry exports the function itself, so direct calls and callback use fail with the initial package even though installation and module resolution succeed. The repair puts the identical compiled code in `implementation.js`, includes that file in the package, and makes `index.js` export `require('./implementation.js').escapeHtml`. The runner checks that both installs contain the same implementation bytes.

The evidence covers the package’s one public CommonJS callable entry and the predeclared development cases. The REWA check covers the function trace. The install and consumer checks run through the separate pilot harness.

## Reproduce

Run from the repository root after `npm ci` and `npm run build`. Git and a locally installed Node and npm are required. Set `NPM_CLI` to your `npm-cli.js` path if the runner cannot locate it near the Node binary. You can pass an existing local checkout of the pinned source as the first argument.

```sh
git clone https://github.com/component/escape-html.git vendor/escape-html
git -C vendor/escape-html checkout --detach b42947eefa79efff01b3fe988c4c7e7b051ec8d8
node examples/package-boundary/run.mjs vendor/escape-html
```

The runner uses `npm pack` and `npm install` offline with lifecycle scripts disabled. It retains the tarballs, consumer installs, function check and summary under `runs/package-boundary-*`. The run took 61.021 seconds on Windows x64, including 49.433 seconds for `rewa check`, with zero model or paid API calls. The [recorded run](evidence.json) includes tool versions, phase timings, tarball digests and every case result.

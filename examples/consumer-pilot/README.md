# bytes.js upload policy pilot

This pilot checks a JavaScript-to-TypeScript migration of the public `parse` export from bytes.js 3.1.2. The `upload-policy.mjs` consumer has its own CLI process. It parses the upload size and limit, compares them and returns a JSON decision with an exit code. The runner swaps the dependency between the original library, the existing TypeScript port and a seeded control that changes the `KB` multiplier from 1024 to 1000. The consumer checks compare stdout, stderr and exit code and assert the expected behavior of the original on all eight inputs. The upstream pin is `9ddc13b6c66e0cb293616fba246e05db4b6cef4d`. [Upstream source at the pin](https://github.com/visionmedia/bytes.js/tree/9ddc13b6c66e0cb293616fba246e05db4b6cef4d) · [Existing parse port and trace provenance](../../docs/evidence/pairs/js-ts/parse/README.md).

| Check | Existing TypeScript port | Decimal-KB control |
| --- | --- | --- |
| Consumer CLI against bytes.js, 8 cases each | 8 matched | 5 matched, 3 differed |
| `rewa check`, 183 recorded function cases each | 183 passed, exit 0 | 170 passed, 13 differed, exit 1 |
| `rewa verify` on the passing receipt | Reran the function checks and accepted the receipt, exit 0 | — |

For `upload-policy 1KB 1000`, the original and the port reject the upload with exit 1 and report `uploadBytes: 1024`. The control accepts it with exit 0 and reports `uploadBytes: 1000`. For `upload-policy 1024 1KB`, the original and the port accept; the control rejects. At `upload-policy 1KB 1024`, the decision stays accepted and the reported upload size changes.

REWA's receipt covers `index.js#parse` under the [function contract](parse.contract.json). The process checks cover the pilot's upload policy workflow. The rest of bytes.js and other consumer workflows are outside the tested scope. The consumer was written for this pilot.

## Reproduce

Run from the repository root with Git and a Node version that can run the TypeScript candidate directly. This run used Node 22.23.5. Install the repository dependencies and build the CLI using `npm ci` and `npm run build`. Pass the path to an existing checkout of the pinned bytes.js commit, or put that checkout under `vendor/bytes.js` and omit the argument. These commands fetch the public source if you need it.

```sh
git clone https://github.com/visionmedia/bytes.js.git vendor/bytes.js
git -C vendor/bytes.js checkout --detach 9ddc13b6c66e0cb293616fba246e05db4b6cef4d
node examples/consumer-pilot/run.mjs vendor/bytes.js
```

The runner reads the existing TypeScript port directly, checks the commit and upstream file contents, and writes the temporary control, generated contract, REWA artifacts and summary into a fresh `runs/consumer-pilot-*` directory. The run took 140.254 seconds on Windows x64 with dependencies already installed and the upstream already checked out. It used zero model calls and zero paid API calls. The [recorded run](evidence.json) includes exact consumer responses, REWA exit codes, counts, versions and timings.

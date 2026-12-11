import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [upload, limit] = process.argv.slice(2);
const { parse } = await import(pathToFileURL(resolve(process.env.BYTES_MODULE)).href);
const uploadBytes = upload === undefined ? null : parse(upload);
const limitBytes = limit === undefined ? null : parse(limit);

if (![uploadBytes, limitBytes].every((value) => Number.isSafeInteger(value) && value >= 0)) {
  console.log(JSON.stringify({ decision: 'invalid-size' }));
  process.exitCode = 2;
} else {
  const allowed = uploadBytes <= limitBytes;
  console.log(JSON.stringify({ decision: allowed ? 'accepted' : 'rejected', uploadBytes, limitBytes }));
  process.exitCode = allowed ? 0 : 1;
}

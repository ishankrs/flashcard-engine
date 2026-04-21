// Copies the pdfjs-dist worker into public/ so it's always version-matched
// with the installed package, both locally and on Vercel.
import { copyFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const pdfjsDir = dirname(require.resolve("pdfjs-dist/package.json"));
// Pair the worker with the legacy build we import in lib/pdf.ts. Mixing the
// modern worker with the legacy main thread produces "defined is not a
// function" errors in some bundlers.
const src = join(pdfjsDir, "legacy", "build", "pdf.worker.min.mjs");
const dstDir = join(process.cwd(), "public");
const dst = join(dstDir, "pdf.worker.min.mjs");

if (!existsSync(src)) {
  console.error(`pdf worker not found at ${src}`);
  process.exit(1);
}
await mkdir(dstDir, { recursive: true });
await copyFile(src, dst);
console.log(`copied pdf worker → ${dst}`);

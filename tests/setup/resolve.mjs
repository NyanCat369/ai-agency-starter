// Node module resolve hook for tests: maps "@/x" to the project root (as in
// tsconfig.json "paths") and retries extensionless specifiers with .ts, .tsx
// and .js, which Next.js resolves but plain Node ESM does not.
import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const extensions = [".ts", ".tsx", ".js", "/index.ts", "/index.js"];

function isFile(url) {
  const path = fileURLToPath(url);
  return existsSync(path) && statSync(path).isFile();
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const base = new URL(specifier.slice(2), root).href;
    const match = [base, ...extensions.map((ext) => base + ext)].find(isFile);
    if (match) return nextResolve(match, context);
  }
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND" && err?.code !== "ERR_UNSUPPORTED_DIR_IMPORT") throw err;
    for (const ext of extensions) {
      try {
        return await nextResolve(specifier + ext, context);
      } catch {
        // try the next extension
      }
    }
    throw err;
  }
}

// Resolve hook: "@/x" → <project root>/x.ts (registered by alias-loader.mjs).
import { pathToFileURL, fileURLToPath } from "node:url";
import { dirname, resolve as resolvePath } from "node:path";
import { existsSync } from "node:fs";

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");

export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) {
    const local = specifier.slice(2);
    for (const ext of [".ts", ".tsx"]) {
      const p = resolvePath(ROOT, local + ext);
      if (existsSync(p)) return next(pathToFileURL(p).href, context);
    }
  }
  return next(specifier, context);
}

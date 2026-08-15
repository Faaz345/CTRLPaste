// Registers the @/-alias resolve hook so audit scripts can import
// "@/lib/world3d" (the real terrain source of truth) under
// node --experimental-strip-types.
// Usage: node --experimental-strip-types --import ./.claude/alias-loader.mjs .claude/projection-audit.mjs
import { register } from "node:module";

register(new URL("./alias-hooks.mjs", import.meta.url));

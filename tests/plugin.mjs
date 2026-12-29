import { readdirSync } from "node:fs";
import { join } from "node:path";

export const repo = join(import.meta.dirname, "..");
export const [name] = readdirSync(join(repo, "plugins")).filter((n) => !n.startsWith("."));
export const plugin = join(repo, "plugins", name);

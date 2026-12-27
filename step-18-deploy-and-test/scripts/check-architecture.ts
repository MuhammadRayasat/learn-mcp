import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.cwd());
const violations: string[] = [];

// Rule 1: src/index.ts must never import `pg` directly.
const indexPath = join(root, "src", "index.ts");
const indexContent = readFileSync(indexPath, "utf8");
if (/from\s+["']pg["']/.test(indexContent)) {
	violations.push("src/index.ts must not import 'pg' directly; use forTenant() from src/db.ts.");
}

// Rule 2: widgets/** must never import server-only modules.
const widgetsDir = join(root, "widgets");
for (const file of readdirSync(widgetsDir)) {
	if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
	const text = readFileSync(join(widgetsDir, file), "utf8");
	if (/from\s+["'](cloudflare:workers|pg|\.\.\/src\/db\.ts|\.\.\/src\/auth\.ts)["']/.test(text)) {
		violations.push(`widgets/${file} imports a server-only module.`);
	}
}

if (violations.length > 0) {
	console.error("Architecture boundary violations found:");
	for (const v of violations) console.error(`- ${v}`);
	process.exit(1);
}

console.log("Architecture checks passed (0 violations).");


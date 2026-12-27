import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build } from "vite-plus";
import { viteSingleFile } from "vite-plugin-singlefile";

const entries = [
	"orders-table.html",
	"sales-chart.html",
	"order-form.html",
	"task-status.html",
	"sales-dashboard.html",
	"inventory-dashboard.html",
];

async function main() {
	for (const entry of entries) {
		await build({
			root: resolve(process.cwd(), "widgets"),
			plugins: [react(), viteSingleFile()],
			build: {
				outDir: resolve(process.cwd(), "dist-widgets"),
				emptyOutDir: entry === entries[0],
				rollupOptions: {
					input: resolve(process.cwd(), "widgets", entry),
				},
			},
		});
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});


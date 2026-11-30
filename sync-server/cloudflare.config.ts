import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "audic-sync-server",
		compatibilityDate: "2025-04-01",
		entrypoint: "src/index.ts",
		env: {
			TRIAL_DAYS: bindings.text("7"),
			MONTHLY_DAYS: bindings.text("31"),
			PUBLIC_URL: bindings.text("https://audic-sync-server.dindzstudio.workers.dev"),
			DB: bindings.d1({
				name: "audic-sync-db",
				id: "bde79483-ef26-492d-9063-2908406bfbad",
			}),
		},
	},
});

import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
	testDir: "tests",
	// Bun's test runner claims *.test.ts and *.spec.ts, so specs use their own suffix.
	testMatch: "*.e2e.ts",
	globalSetup: "./stack.ts",
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	workers: process.env.CI ? 2 : undefined,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
	expect: { timeout: 10_000 },
	use: {
		headless: true,
		trace: "retain-on-failure",
	},
	projects: [
		{
			name: "desktop",
			use: {
				...devices["Desktop Chrome"],
				viewport: { width: 1440, height: 900 },
			},
		},
		{
			name: "phone",
			use: {
				...devices["Pixel 7"],
				viewport: { width: 390, height: 844 },
			},
		},
	],
});

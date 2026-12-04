/**
 * Receipts the empty list can load. Each file is served from /samples/ and
 * comes from evals/cases/<name>/image.<ext>, where <name> is the file's name
 * without its extension. Each case is synthetic or a public domain photo, so
 * none needs credit.
 */
export const SAMPLES = [
	{ file: "cloudbase_hosting.png", label: "Software subscription" },
	{ file: "hartley_hardware.png", label: "Hardware" },
	{ file: "pacific_fuel_stop.png", label: "Fuel" },
	{ file: "harbor_inn.png", label: "Lodging" },
	{ file: "omni_superstore.jpg", label: "Supplies" },
	{ file: "blue_door_cafe.png", label: "Cafe" },
	{ file: "lantern_noodle_house.png", label: "Restaurant" },
	{ file: "saltgrass_grill.png", label: "Restaurant" },
] as const satisfies readonly { file: string; label: string }[];

export const SAMPLES_PATH = "/samples/";

/** Fetches every sample as the File a photo picker would give. */
export function fetchSamples(): Promise<File[]> {
	return Promise.all(
		SAMPLES.map(async ({ file, label }) => {
			const res = await fetch(SAMPLES_PATH + file).catch(() => null);
			const type = res?.headers.get("content-type") ?? "";
			if (!res?.ok || !type.startsWith("image/"))
				throw new Error(
					`The ${label.toLowerCase()} sample could not be loaded.`,
				);
			return new File([await res.blob()], file, { type });
		}),
	);
}

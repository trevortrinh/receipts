import { expect, test } from "bun:test";
import { ITEM_KINDS } from "@receipts/schemas";
import { getPrompt, PROMPTS } from "../src/prompts";

test("v2 and v3 name every item kind and v1 stays kind-free", () => {
	for (const kind of ITEM_KINDS) {
		expect(getPrompt("v2").system).toContain(`- ${kind}:`);
		expect(getPrompt("v3").system).toContain(`- ${kind}:`);
	}
	expect(getPrompt("v1").system).not.toContain("kind");
	expect(Object.keys(PROMPTS)).toEqual(["v1", "v2", "v3"]);
});

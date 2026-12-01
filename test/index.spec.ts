import {
	env,
	createExecutionContext,
	SELF,
} from "cloudflare:test";
import { describe, it, expect } from "vitest";
import worker from "../src/index";

// For now, you'll need to do something like this to get a correctly-typed
// `Request` to pass to `worker.fetch()`.
const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

describe("Tag analytics worker", () => {
	it("describes the analytics service", async () => {
		const request = new IncomingRequest("http://example.com");
		const response = await worker.fetch(request, env, createExecutionContext());
		expect(await response.json()).toEqual({
			message:
				"Tag-based analytics worker: record members by tag and query approximate unique counts.",
		});
	});

	it("rejects tracking requests without valid tag and member values", async () => {
		const request = new IncomingRequest("http://example.com/track", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tag: "campaign" }),
		});
		const response = await worker.fetch(request, env, createExecutionContext());
		expect(response.status).toBe(400);
	});

	it("rejects count requests without a tag", async () => {
		const response = await SELF.fetch("https://example.com/count");
		expect(response.status).toBe(400);
	});
});

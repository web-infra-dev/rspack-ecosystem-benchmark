import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readInstructions, summarize } from "../lib/instructions/profile.js";

test("only counts Ir between the two build markers", async t => {
	const dir = await mkdtemp(join(tmpdir(), "profile-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const base = join(dir, "callgrind.123");
	await writeFile(base, "desc: Trigger: Program termination\nevents: Ir\ntotals: 11\n");
	await writeFile(base + ".1", "desc: Trigger: Client Request: startup\nevents: Ir\ntotals: 23\n");
	const build = "desc: Trigger: Client Request: build\nevents: Dr Ir\n";
	await writeFile(base + ".2", build + "totals: 7 38189275628\n");
	assert.equal(await readInstructions(dir), 38189275628);

	for (const totals of ["", "totals: 7", "totals: 7 0", "totals: 7 -1", "totals: 7 9007199254740992"]) {
		await writeFile(base + ".2", build + totals);
		await assert.rejects(readInstructions(dir), /invalid Callgrind Ir/);
	}
	await writeFile(base + ".2", "desc: Trigger: Client Request: startup\nevents: Ir\ntotals: 5\n");
	await assert.rejects(readInstructions(dir), /boundaries/);
	await writeFile(base + ".3", build + "totals: 8 12\n");
	await assert.rejects(readInstructions(dir), /one complete/);
});

test("uses the median and sample CV while preserving raw counts", () => {
	const result = summarize([1002, 998, 1000]);
	assert.equal(result.median, 1000);
	assert.equal(result.count, 3);
	assert.deepEqual(result.samples, [1002, 998, 1000]);
	assert.ok(Math.abs(result.cv - 0.002) < 1e-12);
});

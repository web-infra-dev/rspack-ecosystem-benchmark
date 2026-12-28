import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { calcStatistics } from "../scenarios/utils.js";

// One process, two named dumps and a final dump at exit. Reject partial or
// multi-pass profiles rather than accidentally counting startup or shutdown.
export async function readInstructions(dir) {
	const files = await readdir(dir);
	const base = files.find(name => /^callgrind\.\d+$/.test(name));
	if (!base || files.length !== 3 || !files.includes(base + ".1") || !files.includes(base + ".2")) {
		throw Error("Expected one complete Callgrind profile");
	}
	const startup = await readFile(join(dir, base + ".1"), "utf8");
	const build = await readFile(join(dir, base + ".2"), "utf8");
	if (
		!/^desc: Trigger: Client Request: startup$/m.test(startup) ||
		!/^desc: Trigger: Client Request: build$/m.test(build)
	) {
		throw Error("Unexpected Callgrind measurement boundaries");
	}
	const events = /^events: (.+)$/m.exec(build)?.[1].trim().split(/\s+/);
	const totals = /^totals: (.+)$/m.exec(build)?.[1].trim().split(/\s+/);
	const count = Number(totals?.[events?.indexOf("Ir")]);
	if (!Number.isSafeInteger(count) || count <= 0) throw Error("Missing or invalid Callgrind Ir count");
	return count;
}

export function summarize(samples) {
	const result = calcStatistics(samples.map(value => ({ instructions: value }))).instructions;
	// calcStatistics uses population variance. Use sample CV for the stability check.
	const cv = (result.stdDev / result.mean) * Math.sqrt(samples.length / (samples.length - 1));
	return { ...result, cv, samples };
}

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dailyPath } from "../lib/daily.js";

const [, , command, date, expectedSHA] = process.argv;
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toJSON()?.slice(0, 10) !== date) {
	throw Error("Expected a daily benchmark date (YYYY-MM-DD)");
}

const read = file => JSON.parse(readFileSync(file, "utf8"));
const sha = read(".data/build-info.json")[date]?.commitSHA;
if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha)) throw Error(`No Rspack commit recorded for ${date}`);
const git = (...args) => execFileSync("git", ["-C", ".data", ...args]);
const dir = dailyPath(date);
if (command === "plan") {
	git("sparse-checkout", "add", `/${dir}/`);
} else if (command !== "apply" || sha !== expectedSHA) {
	throw Error(`Rspack commit changed for ${date}, refusing to publish`);
}

const metric = "build instructions";
const missing = [];
for (const name of ["10000", "react-dashboard"]) {
	const file = name + "_production-mode.json";
	const path = join(dir, file);
	const result = read(join(".data", path));
	if (!(metric in result)) missing.push({ file, path, result });
}

if (command === "plan") {
	if (missing.length) console.log(sha);
} else {
	// Only copy the instruction metric. The native runs are for fixture preparation.
	for (const { file, result } of missing) {
		const measurement = read(join("output", file))[metric];
		const count = measurement?.median;
		if (!Number.isSafeInteger(count) || count <= 0 || measurement.samples?.[0] !== count) {
			throw Error(`Invalid instruction count in ${file}`);
		}
		result[metric] = measurement;
	}
	for (const { path, result } of missing) {
		writeFileSync(join(".data", path), JSON.stringify(result, null, 2));
		git("add", "--", path);
	}
}

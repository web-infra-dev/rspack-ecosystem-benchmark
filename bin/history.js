import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { binarySizes } from "../docs/binary.js";

function commitDir(sha) {
	if (/^[a-f0-9]{40}$/i.test(sha)) return join("commits", sha.slice(0, 2), sha.slice(2));
}

async function readJson(path) {
	try {
		return JSON.parse(await readFile(path, "utf8"));
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
	}
}

// Reuse published medians so a sparse daily upload only needs the new run
// and its matching CI results. Backfill missing dates on the first upload.
async function prepareHistory(dataDir, outputDir, groups, builds, today) {
	const cached = new Map();
	const paths = new Set();
	for (const [file, dates] of groups) {
		const history = await readJson(join(outputDir, file));
		const positions = new Map(history?.dates.map((date, i) => [date, i]));
		for (const date of dates) {
			const i = positions.get(date);
			if (i !== undefined && date !== today) {
				const row = Object.create(null);
				for (const [metric, values] of Object.entries(history.metrics)) row[metric] = values[i];
				cached.set(join(date, file), row);
				continue;
			}
			paths.add(date);
			const dir = commitDir(builds[date]?.commitSHA);
			if (file === "rspack-build.json" && dir) paths.add(dir);
		}
	}
	if (paths.size) execFileSync("git", ["sparse-checkout", "add", "--", ...paths], { cwd: dataDir });
	return cached;
}

export async function writeHistory(dataDir, outputDir, today) {
	const index = await readFile(join(dataDir, "index.txt"), "utf8");
	const builds = JSON.parse(await readFile(join(dataDir, "build-info.json"), "utf8"));
	const entries = index.split("\n").filter(Boolean).sort();
	const end = Date.parse(entries.at(-1).split("/")[0]);
	const start = new Date(end - 364 * 86400000).toISOString().slice(0, 10);
	const groups = new Map();
	for (const entry of entries) {
		const [date, file] = entry.split("/");
		if (date < start) continue;
		if (!groups.has(file)) groups.set(file, []);
		groups.get(file).push(date);
	}

	const cached = today ? await prepareHistory(dataDir, outputDir, groups, builds, today) : new Map();
	await mkdir(outputDir, { recursive: true });
	for (const [file, dates] of groups) {
		const metrics = Object.create(null);
		for (let i = 0; i < dates.length; i += 32) {
			const files = await Promise.all(
				dates.slice(i, i + 32).map(async date => {
					const path = join(date, file);
					if (cached.has(path)) return cached.get(path);
					const data = JSON.parse(await readFile(join(dataDir, path), "utf8"));
					if (file !== "rspack-build.json") return data;
					const dir = commitDir(builds[date]?.commitSHA);
					return binarySizes(data, true, name => dir && readJson(join(dataDir, dir, name + ".json")));
				})
			);
			files.forEach((data, j) => {
				for (const [metric, result] of Object.entries(data)) {
					const value = typeof result === "number" ? result : result?.median;
					if (!Number.isFinite(value)) continue;
					metrics[metric] ??= Array(dates.length).fill(null);
					metrics[metric][i + j] = value;
				}
			});
		}
		await writeFile(join(outputDir, file), JSON.stringify({ dates, metrics }));
	}
}

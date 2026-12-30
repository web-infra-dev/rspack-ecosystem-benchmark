import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { dailyDirectories } from "../lib/daily.js";
import { binarySizes } from "../docs/binary.js";

const [, , dataDir, rspackDir, option] = process.argv;
if (!dataDir || !rspackDir || (option && option !== "--rebuild")) {
	throw Error("Usage: node bin/dashboard.js <data checkout> <rspack checkout> [--rebuild]");
}

const root = resolve(dataDir);
const dashboard = join(root, "dashboard");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const write = (path, data) => writeFileSync(path, JSON.stringify(data) + "\n");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const commitPath = sha => `commits/${sha.slice(0, 2)}/${sha.slice(2)}`;
const stageSuffix = " cache reuse rate";
// Sampling metadata travels with the row but must not become a chart metric.
const cleanOutput = Symbol("cleanOutput");

// Tree IDs are available without downloading the blobs in a partial clone.
// Keep the date as the cache key so moving its directory preserves cached results.
const trees = new Map();
for (const line of git(root, "ls-tree", "-dr", "HEAD").trimEnd().split("\n")) {
	const [entry, path] = line.split("\t");
	if (path) trees.set(path, entry.split(" ")[2]);
}
const builds = read(join(root, "build-info.json"));
const dailyPaths = dailyDirectories(trees.keys());
const dates = [...dailyPaths.keys()].sort();
if (!dates.length) throw Error("No daily data found");
const daily = dates.map(date => {
	const sha = builds[date]?.commitSHA;
	return { date, sha: /^[a-f0-9]{40}$/i.test(sha) ? sha : undefined };
});
const commits = git(rspackDir, "log", "-500", "--format=%H %at %s · %an", "HEAD")
	.trimEnd()
	.split("\n")
	.reverse()
	.map(line => {
		const [sha, time, ...title] = line.split(" ");
		return { sha, date: new Date(Number(time) * 1000).toISOString().slice(0, 10), description: title.join(" ") };
	});

// A daily CI size can arrive after its benchmark. Invalidate that date when
// either the daily results or the corresponding commit directory changes.
const cacheFile = join(dashboard, "sources.json");
const metadataFile = join(dashboard, "metadata.json");
function cachedSources() {
	if (option === "--rebuild" || !existsSync(cacheFile) || !existsSync(metadataFile)) return {};
	// Missing detail files cannot supply the cached rows for unchanged runs.
	for (const [kind, { metrics }] of Object.entries(read(metadataFile))) {
		for (const name of Object.keys(metrics)) {
			if (!existsSync(join(dashboard, "details", kind, name + ".json"))) return {};
		}
	}
	return read(cacheFile);
}
const previous = cachedSources();
const sources = {};
const paths = new Set();
function track(key, inputs) {
	const dirs = inputs.filter(path => trees.has(path));
	sources[key] = dirs.map(path => trees.get(path)).join(":");
	if (sources[key] !== previous[key]) for (const dir of dirs) paths.add(dir);
}
for (const { date, sha } of daily) track(date, [dailyPaths.get(date), sha && commitPath(sha)]);
for (const { sha } of commits) track(sha, [commitPath(sha)]);
if (paths.size && git(root, "config", "--get", "--default", "false", "core.sparseCheckout").trim() === "true") {
	execFileSync("git", ["sparse-checkout", "add", "--stdin"], { cwd: root, input: [...paths].join("\n") + "\n" });
}

const defaults = new Map([["rspack-build", ["releaseSize", "size"]]]);
for (const [prefix, suffix] of [
	["10000", ""],
	["react-dashboard", ""],
	["threejs", "_10x"],
]) {
	const dev = prefix + "_development-mode" + suffix;
	const prod = prefix + "_production-mode" + suffix;
	defaults.set(dev, ["stats", "rss memory"]);
	defaults.set(dev + "_hmr", ["stats"]);
	defaults.set(prod, ["stats", "exec", "rss memory", "dist size"]);
	defaults.set(prod + "_source-map", ["stats", "rss memory"]);
	for (const mode of ["cold", "hot"]) {
		defaults.set(prod + "_persistent-" + mode, [
			"stats",
			"exec",
			"cache size",
			"rspack.cache.store cache",
			"cache reuse rate",
		]);
	}
}

function addCacheMetrics(rows) {
	for (const [name, row] of rows) {
		const match = /^(.*)_persistent-(hot|cold)$/.exec(name);
		if (!match) continue;
		const [, config, mode] = match;
		const base = rows.get(config);
		if (!base) continue;
		if (base.exec > 0 && row.exec > 0) {
			if (mode === "hot") row["hot cache speedup"] = base.exec / row.exec;
			else row["cold cache overhead"] = (row.exec / base.exec - 1) * 100;
		}
		if (base["rss memory"] > 0 && row["rss memory"] > 0) {
			row["rss memory overhead"] = (row["rss memory"] / base["rss memory"] - 1) * 100;
		}
	}
}

function medians(data) {
	const row = Object.create(null);
	if (data.hotCacheOutput === "clean") row[cleanOutput] = true;
	for (const [key, result] of Object.entries(data)) {
		const value = typeof result === "number" ? result : result?.median;
		if (Number.isFinite(value)) row[key] = value;
	}
	return row;
}

async function readRun(path, sha, isDaily) {
	const rows = new Map();
	for (const file of readdirSync(join(root, path))) {
		if (!/^[\w.-]+\.json$/.test(file) || file === "ci-binary.json") continue;
		rows.set(file.slice(0, -5), medians(read(join(root, path, file))));
	}
	addCacheMetrics(rows);
	if (rows.has("rspack-build") || !isDaily) {
		const sizes = await binarySizes(rows.get("rspack-build") || {}, isDaily, name => {
			if (!sha) return;
			const file = join(root, commitPath(sha), name + ".json");
			if (existsSync(file)) return read(file);
		});
		if (Object.keys(sizes).length) rows.set("rspack-build", sizes);
	}
	return rows;
}

function metricNames(keys, rows) {
	return [...new Set(keys.flatMap(key => Object.keys(rows.get(key))))].sort();
}

function columns(keys, rows, metrics) {
	return Object.fromEntries(metrics.map(metric => [metric, keys.map(key => rows.get(key)?.[metric] ?? null)]));
}

const history = join(root, "history");
mkdirSync(history, { recursive: true });
const staleHistory = new Set(readdirSync(history).filter(name => name.endsWith(".json")));
const start = new Date(Date.parse(dates.at(-1)) - 364 * 86400000).toISOString().slice(0, 10);
async function aggregate(kind, runs) {
	const isDaily = kind === "daily";
	const id = isDaily ? "date" : "sha";
	const axis = isDaily ? "dates" : "shas";
	const dir = join(dashboard, "details", kind);
	mkdirSync(dir, { recursive: true });
	const recent = isDaily ? runs.filter(run => run.date >= start) : runs;
	const byKey = new Map(runs.map(run => [run[id], run]));
	const keys = runs.map(run => run[id]);
	const recentKeys = recent.map(run => run[id]);
	const reusable = new Set();
	const changes = new Map();
	for (const run of runs) {
		const key = run[id];
		if (previous[key] === sources[key]) {
			reusable.add(key);
			continue;
		}
		const path = isDaily ? dailyPaths.get(key) : commitPath(key);
		if (!trees.has(path)) continue;
		for (const [name, row] of await readRun(path, run.sha, isDaily)) {
			if (!changes.has(name)) changes.set(name, new Map());
			changes.get(name).set(key, row);
		}
	}

	const cases = Object.create(null);
	const cacheStages = Object.create(null);
	const catalog = Object.create(null);
	const names = new Set([
		...changes.keys(),
		...readdirSync(dir)
			.filter(f => f.endsWith(".json"))
			.map(f => f.slice(0, -5)),
	]);
	for (const name of [...names].sort()) {
		const file = join(dir, name + ".json");
		const rows = changes.get(name) || new Map();
		if (reusable.size && existsSync(file)) {
			const cached = read(file);
			cached[axis].forEach((key, i) => {
				if (!reusable.has(key)) return;
				const row = Object.create(null);
				if (cached.cleanOutput?.[i]) row[cleanOutput] = true;
				for (const [metric, values] of Object.entries(cached.metrics)) {
					if (Number.isFinite(values[i])) row[metric] = values[i];
				}
				rows.set(key, row);
			});
		}
		const ids = keys.filter(key => rows.has(key));
		if (!ids.length) {
			unlinkSync(file);
			continue;
		}
		const metrics = metricNames(ids, rows);
		catalog[name] = metrics;
		const detail = { [axis]: ids, metrics: columns(ids, rows, metrics) };
		if (name.endsWith("_persistent-hot")) {
			// Compare consecutive samples for this job, even when some dates or commits skipped it.
			const clean = ids.map(key => Boolean(rows.get(key)[cleanOutput]));
			if (clean.includes(true)) detail.cleanOutput = clean;
			for (let i = 1; i < ids.length; i++) {
				if (clean[i] === clean[i - 1]) continue;
				const run = byKey.get(ids[i]);
				run.hotCacheChanges ??= {};
				run.hotCacheChanges[name] = clean[i] ? "clean" : "retained";
			}
		}
		write(file, detail);
		if (defaults.has(name)) {
			const selected = defaults.get(name).filter(metric => metrics.includes(metric));
			if (isDaily && metrics.includes("build instructions")) selected.push("build instructions");
			cases[name] = columns(recentKeys, rows, selected);
			const stages = metrics.filter(key => key.endsWith(stageSuffix)).map(key => key.slice(0, -stageSuffix.length));
			if (stages.length) cacheStages[name] = stages;
		}
		if (isDaily) {
			const dates = ids.filter(date => date >= start);
			if (dates.length) {
				staleHistory.delete(name + ".json");
				write(join(history, name + ".json"), {
					dates,
					metrics: columns(dates, rows, metricNames(dates, rows)),
				});
			}
		}
	}
	write(join(dashboard, kind + ".json"), { runs: recent, cases, cacheStages });
	console.log(`${kind}: ${runs.length} runs, ${reusable.size} reused, ${Object.keys(catalog).length} configurations`);
	return { runs, metrics: catalog };
}

const metadata = { daily: await aggregate("daily", daily), commits: await aggregate("commits", commits) };
for (const name of staleHistory) unlinkSync(join(history, name));
write(metadataFile, metadata);
write(cacheFile, sources);

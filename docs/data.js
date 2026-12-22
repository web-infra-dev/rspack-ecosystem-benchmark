import { binarySizes } from "./binary.js";

export const cases = [
	"10000_big_production-mode",
	"10000_big_production-mode_disable-minimize",
	"10000_development-mode",
	"10000_development-mode_hmr",
	"10000_development-mode_noop-loader",
	"10000_production-mode",
	"10000_production-mode_builtin-swc-loader",
	"10000_production-mode_persistent-cold",
	"10000_production-mode_persistent-hot",
	"10000_production-mode_source-map",
	"arco-pro_development-mode",
	"arco-pro_development-mode_hmr",
	"arco-pro_development-mode_hmr_intercept-plugin",
	"arco-pro_development-mode_intercept-plugin",
	"arco-pro_production-mode",
	"arco-pro_production-mode_generate-package-json-webpack-plugin",
	"arco-pro_production-mode_intercept-plugin",
	"arco-pro_production-mode_persistent-cold",
	"arco-pro_production-mode_persistent-hot",
	"arco-pro_production-mode_source-map",
	"arco-pro_production-mode_source-map_persistent-cold",
	"arco-pro_production-mode_source-map_persistent-hot",
	"arco-pro_production-mode_traverse-chunk-modules",
	"bundled-threejs_development-mode",
	"bundled-threejs_production-mode",
	"large-dyn-imports_development-mode",
	"large-dyn-imports_production-mode",
	"threejs_development-mode_10x",
	"threejs_development-mode_10x_hmr",
	"threejs_production-mode_10x",
	"threejs_production-mode_10x_persistent-cold",
	"threejs_production-mode_10x_persistent-hot",
	"threejs_production-mode_10x_source-map",
	"threejs_production-mode_builtin-swc-loader_10x",
];

export const metrics = [
	"stats",
	"Compilation.after process assets",
	"Compilation.after seal",
	"Compilation.chunk ids",
	"Compilation.code generation",
	"Compilation.create chunk assets",
	"Compilation.create chunks",
	"Compilation.create module assets",
	"Compilation.finish modules",
	"Compilation.hashing",
	"Compilation.hashing: hash chunks",
	"Compilation.hashing: hash runtime chunks",
	"Compilation.hashing: process full hash chunks",
	"Compilation.module code generation cache",
	"SwcJsMinimizerRspackPlugin.minimize persistent cache",
	"Compilation.module ids",
	"Compilation.optimize",
	"Compilation.optimize code generation",
	"Compilation.optimize dependencies",
	"Compilation.process assets",
	"Compilation.runtime requirements",
	"Compilation.runtime requirements.chunks",
	"Compilation.runtime requirements.entries",
	"Compilation.runtime requirements.modules",
	"Compiler.emitAssets",
	"Compiler.finish compilation",
	"Compiler.finish make hook",
	"Compiler.make",
	"Compiler.make hook",
	"Compiler.seal compilation",
	"EnsureChunkConditionsPlugin.ensure chunk conditions",
	"RemoveEmptyChunksPlugin.remove empty chunks",
	"SideEffectsFlagPlugin.do optimize connections",
	"SideEffectsFlagPlugin.find optimizable connections",
	"SideEffectsFlagPlugin.prepare connections",
	"SideEffectsFlagPlugin.update connections",
	"SourceMapDevToolPlugin.collect source maps",
	"SourceMapDevToolPlugin.emit source map assets",
	"SplitChunksPlugin.ensure max size fit",
	"SplitChunksPlugin.ensure min size fit",
	"SplitChunksPlugin.prepare module group map",
	"SplitChunksPlugin.process module group map",
	"array buffers memory",
	"buildChunkGraph.extend chunkGroup runtime",
	"buildChunkGraph.prepare entrypoints",
	"buildChunkGraph.process queue",
	"dist size",
	"exec",
	"external memory",
	"heap memory",
	"rss memory",
];

const root = "https://raw.githubusercontent.com/web-infra-dev/rspack-ecosystem-benchmark/data";
export const count = Math.min(
	500,
	Math.max(1, parseInt(new URLSearchParams(location.search).get("per_page"), 10) || 50)
);

export async function dailyRuns() {
	const [response, builds] = await Promise.all([
		fetch(root + "/index.txt"),
		fetch(root + "/build-info.json")
			.then(r => r.json())
			.catch(() => ({})),
	]);
	if (!response.ok) throw Error("Could not fetch the daily benchmark index.");
	const dates = new Map();
	for (const line of (await response.text()).split("\n")) {
		const match = line.match(/^(\d{4}-\d\d-\d\d)\/(.+)\.json$/);
		if (!match) continue;
		const [, date, name] = match;
		if (!dates.has(date)) dates.set(date, new Set());
		dates.get(date).add(name);
	}
	if (!dates.size) throw Error("No daily builds available.");
	return [...dates.keys()].sort().map(date => {
		const sha = builds[date]?.commitSHA;
		return { date, sha: /^[a-f0-9]{40}$/i.test(sha) ? sha : undefined, path: date, names: dates.get(date) };
	});
}

export async function commitRuns() {
	const token = localStorage.getItem("GITHUB_TOKEN");
	const perPage = Math.min(100, count);
	const pages = await Promise.all(
		Array.from({ length: Math.ceil(count / perPage) }, async (_, index) => {
			const response = await fetch(
				`https://api.github.com/repos/web-infra-dev/rspack/commits?per_page=${perPage}&page=${index + 1}`,
				{
					headers: token ? { Authorization: "Bearer " + token } : {},
				}
			);
			if (!response.ok) {
				const error = Error("Could not load GitHub commits (" + response.status + ").");
				error.auth = [401, 403, 429].includes(response.status);
				throw error;
			}
			return response.json();
		})
	);
	const commits = pages.flat().slice(0, count).reverse();
	if (!commits.length) throw Error("No commits available.");
	return commits.map(({ sha, commit }) => ({
		sha,
		date: commit.author.date.slice(0, 10),
		description: commit.message.split("\n")[0] + " · " + commit.author.name,
		path: `commits/${sha.slice(0, 2)}/${sha.slice(2)}`,
	}));
}

// A run file holds every metric. Share pending requests across charts and cap
// concurrent downloads, especially when browsing hundreds of commits.
const cache = new Map();
const queue = [];
let active = 0;
async function download(url) {
	if (active >= 12) await new Promise(resolve => queue.push(resolve));
	active++;
	try {
		const response = await fetch(url);
		if (response.status === 404 && url.startsWith(root + "/commits/")) return {};
		if (!response.ok) throw Error("Benchmark data request failed (" + response.status + ").");
		const data = await response.json();
		const values = {};
		for (const [metric, result] of Object.entries(data)) {
			const value = typeof result === "number" ? result : result?.median;
			if (Number.isFinite(value)) values[metric] = value;
		}
		return values;
	} finally {
		active--;
		queue.shift()?.();
	}
}

// The daily upload publishes column-oriented medians for the past year.
// Fall back to individual results for older ranges, or when the CDN has
// received a new index before its corresponding history files.
const histories = new Map();
async function fetchHistory(name) {
	const path = "history/" + name + ".json";
	const sources = [root + "/" + path];
	if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) sources.unshift("./" + path);
	for (const source of sources) {
		try {
			const response = await fetch(source);
			if (!response.ok) continue;
			const { dates, metrics } = await response.json();
			const rows = dates.map(() => ({}));
			for (const [metric, column] of Object.entries(metrics)) {
				column.forEach((value, i) => {
					if (Number.isFinite(value)) rows[i][metric] = value;
				});
			}
			return new Map(dates.map((date, i) => [date, rows[i]]));
		} catch {
			// A local preview may not have generated the history files yet.
		}
	}
	return new Map();
}

export async function runData(run, name) {
	if (run.names) {
		if (!run.names.has(name)) return {};
		if (!histories.has(name)) histories.set(name, fetchHistory(name));
		const record = (await histories.get(name)).get(run.date);
		if (record) return record;
	}
	const record = await readResult(run.path, name);
	if (name !== "rspack-build") return record;
	return binarySizes(record, !!run.names, file =>
		run.sha ? readResult("commits/" + run.sha.slice(0, 2) + "/" + run.sha.slice(2), file) : undefined
	);
}

function readResult(path, name) {
	const url = `${root}/${path}/${name}.json`;
	if (!cache.has(url))
		cache.set(
			url,
			download(url).catch(error => {
				cache.delete(url);
				throw error;
			})
		);
	return cache.get(url);
}

export function unit(metric) {
	if (/^(size|releaseSize)$| (size|memory)$/.test(metric)) return "MB";
	if (metric.endsWith(" cache") && !metric.startsWith("rspack.cache")) return "%";
	return "ms";
}

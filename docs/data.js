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

const root = "https://raw.githubusercontent.com/web-infra-dev/rspack-ecosystem-benchmark/data/dashboard";
export const count = Math.min(
	500,
	Math.max(1, parseInt(new URLSearchParams(location.search).get("per_page"), 10) || 50)
);

// Share in-flight requests between panels. A failed file can be retried explicitly.
const cache = new Map();
function aggregate(path, parse) {
	if (!cache.has(path)) {
		const request = fetch(root + "/" + path + ".json")
			.then(response => {
				if (!response.ok) throw Error("Could not load benchmark data (" + response.status + ").");
				return response.json();
			})
			.then(parse)
			.catch(error => {
				cache.delete(path);
				throw error;
			});
		cache.set(path, request);
	}
	return cache.get(path);
}

export async function metadata(kind) {
	const data = await aggregate("metadata", data => {
		for (const group of [data.daily, data.commits]) {
			if (!group?.runs?.length || !group.metrics) throw Error("Invalid benchmark metadata.");
		}
		return data;
	});
	return data[kind];
}

// Each file has its own axis. Keep missing dates and commits as gaps instead of
// shifting later values to the left when a configuration skipped a run.
function align(kind, keys) {
	const id = kind === "daily" ? "date" : "sha";
	const positions = new Map(keys.map((key, i) => [key, i]));
	return (runs, column) => runs.map(run => column?.[positions.get(run[id])] ?? null);
}

export function details(kind, name) {
	return aggregate("details/" + kind + "/" + encodeURIComponent(name), data => {
		const keys = kind === "daily" ? data.dates : data.shas;
		if (!Array.isArray(keys) || !data.metrics) throw Error("Invalid benchmark details.");
		const read = align(kind, keys);
		return {
			metrics: Object.keys(data.metrics),
			values: (runs, metric) => read(runs, data.metrics[metric]),
		};
	});
}

export function summary(kind) {
	return aggregate(kind, ({ runs, cases, cacheStages = {} }) => {
		if (!runs?.length || !cases || !Object.keys(cases).length) throw Error("No benchmark results available.");
		const byCommit = kind === "commits";
		const read = align(
			kind,
			runs.map(run => (byCommit ? run.sha : run.date))
		);
		return {
			byCommit,
			cacheStages,
			hasMetric: (name, metric) => Boolean(cases[name]?.[metric]),
			runs: byCommit ? runs.slice(-count) : runs,
			async values(selection, name, metric, { comparison, extra } = {}) {
				// Only Add benchmark can select configurations outside the summary.
				if (!comparison && !Object.hasOwn(cases, name)) return selection.map(() => null);
				const column = cases[name]?.[metric];
				if ((byCommit || selection[0].date >= runs[0].date) && (column || (!comparison && !extra))) {
					return read(selection, column);
				}
				const file = await details(kind, name);
				return file.values(selection, metric);
			},
		};
	});
}

export function unit(metric) {
	if (metric === "build instructions") return "instructions";
	if (metric === "hot cache speedup") return "×";
	if (metric.endsWith(" overhead")) return "%";
	if (/^(size|releaseSize)$| (size|memory)$/.test(metric)) return "MB";
	if (metric.endsWith(" rate") || (metric.endsWith(" cache") && !metric.startsWith("rspack.cache"))) return "%";
	return "ms";
}

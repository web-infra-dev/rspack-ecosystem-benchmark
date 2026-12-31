import { resolve, basename } from "path";
import { fileURLToPath } from "url";
import { readFile, readdir } from "fs/promises";
import { formatDiffTable } from "../lib/index.js";
import {
	fetchBuildInfo,
	fetchIndex,
	fetchBenchmarkResult,
	fetchCommitFiles,
	fetchCommitBenchmarkResult,
	fetchRspackBranchCommits,
} from "../lib/services.js";
import { ratio } from "./utils.js";

function getOverThresholdTags(diff) {
	return Object.entries(diff)
		.map(([tag, data]) => {
			if (!tag.endsWith(" memory") && !tag.endsWith(" size")) {
				// time type
				if (data.currentMean < 300) {
					return null;
				}
			}
			if (typeof data.baseMean !== "number") {
				return null;
			}
			if (tag.endsWith("memory")) {
				if (data.currentMean / data.baseMean < 1.3) {
					// The memory usage is unstable (with fluctuations of approximately 20%) during Hot Module Replacement (HMR), so it won't be counted for now.
					return null;
				}
			} else if (data.currentMean / data.baseMean < 1.05) {
				return null;
			}
			return tag;
		})
		.filter(item => !!item);
}

function compareData(base, current) {
	const diff = {};
	for (const key of new Set([...Object.keys(base), ...Object.keys(current)])) {
		const baseValue = base[key];
		const currentValue = current[key];

		if (currentValue === undefined) {
			continue;
		}

		diff[key] = {
			baseMean: baseValue?.mean ?? "-",
			baseConfidence: baseValue?.confidence ?? "-",
			currentMean: currentValue.mean,
			currentConfidence: currentValue.confidence,
		};
	}
	return diff;
}

async function getResultsByCommit(commitSHA, files) {
	return Promise.all(
		files.map(async file => ({
			name: basename(file, ".json"),
			result: await fetchCommitBenchmarkResult(commitSHA, file),
		}))
	);
}

// Walks back through the given branch's commits until one has benchmark data.
async function findLatestCommitWithData(repository, branch) {
	const commits = await fetchRspackBranchCommits(repository, branch);
	for (const sha of commits) {
		const files = await fetchCommitFiles(sha);
		if (files && files.length > 0) {
			return { sha, files };
		}
		console.log(`No benchmark data for commit ${sha.slice(0, 8)}, trying parent...`);
	}
	throw new Error(`No benchmark data found in the last ${commits.length} commits of ${repository}#${branch}`);
}

const isDate = ref => /^\d{4}-\d{2}-\d{2}$/.test(ref);

// get the result by date
// `current` will get ../output data
// `2023-08-08` will get the data from `2023-08-08` on the data branch
async function getResults(date, index, benchmarkDirectory) {
	if (date === "current") {
		const outputFiles = await readdir(benchmarkDirectory);
		return await Promise.all(
			outputFiles.map(async item => {
				return {
					name: basename(item, ".json"),
					result: JSON.parse(await readFile(resolve(benchmarkDirectory, item))),
				};
			})
		);
	}

	return Promise.all(
		index
			.find(i => i.date === date)
			.files.map(async file => ({
				name: basename(file, ".json"),
				result: await fetchBenchmarkResult(file),
			}))
	);
}

// Resolves a ref to { results, label, commitSHA }.
// Supports: "current" (default output dir), a local directory path, "YYYY-MM-DD" (date), or a branch name / commit hash.
async function resolveRef(ref, repository, index, buildInfo, benchmarkDirectory) {
	if (ref === "current") {
		return {
			results: await getResults("current", undefined, benchmarkDirectory),
			label: "current",
			commitSHA: undefined,
		};
	}
	if (ref.startsWith("./") || ref.startsWith("../") || ref.startsWith("/")) {
		const dir = resolve(ref);
		return {
			results: await getResults("current", undefined, dir),
			label: dir,
			commitSHA: undefined,
		};
	}
	if (isDate(ref)) {
		return {
			results: await getResults(ref, index, benchmarkDirectory),
			label: ref,
			commitSHA: buildInfo?.[ref]?.commitSHA,
		};
	}
	// branch name or commit hash — walk back until a commit with data is found
	const { sha, files } = await findLatestCommitWithData(repository, ref);
	// commit hash refs are already fully represented by the link in the table header
	const isCommitHash = /^[0-9a-f]{7,40}$/i.test(ref);
	return {
		results: await getResultsByCommit(sha, files),
		label: isCommitHash ? null : ref,
		commitSHA: sha,
	};
}

function getCompareMetrics(name, result) {
	if (name.includes("hmr")) {
		return ["stats", "rss memory"];
	}
	// Historical results may only have the done-hook snapshot. Compare like metrics only.
	return ["exec", result["peak rss memory"] ? "peak rss memory" : "rss memory"];
}

function sortDiff(diff) {
	const entries = Object.entries(diff);
	const sorted = [
		...entries.filter(([key]) => !key.includes("memory")),
		...entries.filter(([key]) => key.includes("memory")),
	];
	return Object.fromEntries(sorted);
}

function formatPersistentCacheHitRate(label, results) {
	const HIT_RATE_KEY = "SwcJsMinimizerRspackPlugin.minimize persistent cache";
	const cases = results.filter(
		({ name, result }) => name.includes("persistent-hot") && result[HIT_RATE_KEY] !== undefined
	);

	if (cases.length === 0) {
		return null;
	}

	const misses = cases.filter(({ result }) => result[HIT_RATE_KEY].min !== 100 || result[HIT_RATE_KEY].max !== 100);

	if (misses.length === 0) {
		return `${label} persistent cache hit rate: 👍`;
	}

	return [
		`${label} persistent cache hit rate:`,
		...misses
			.sort((a, b) => a.name.localeCompare(b.name))
			.map(({ name, result }) => `- ${name}: ${ratio(result[HIT_RATE_KEY].mean)}`),
	].join("\n");
}

export async function compare(base, current, benchmarkDirectory, repository = "web-infra-dev/rspack") {
	// index and buildInfo are only needed when resolving date-based refs
	const needsIndex = ref => ref === "latest" || isDate(ref);
	let index;
	let buildInfo;

	if (needsIndex(base) || needsIndex(current)) {
		[index, buildInfo] = await Promise.all([fetchIndex(), fetchBuildInfo()]);
		// resolve "latest" to the actual date string before passing to resolveRef
		const latestDate = index[index.length - 1].date;
		if (base === "latest") base = latestDate;
		if (current === "latest") current = latestDate;
	}

	const [baseResolved, currentResolved] = await Promise.all([
		resolveRef(base, repository, index, buildInfo, benchmarkDirectory),
		resolveRef(current, repository, index, buildInfo, benchmarkDirectory),
	]);

	const baseData = {};
	const currentData = {};
	const baselines = new Map(baseResolved.results.map(({ name, result }) => [name, result]));
	const reset = [];
	for (const { name, result } of currentResolved.results) {
		const previous = baselines.get(name);
		const changed = name.endsWith("_persistent-hot") && previous && previous.hotCacheOutput !== result.hotCacheOutput;
		if (changed) reset.push(name);
		for (const metric of getCompareMetrics(name, result)) {
			const tag = `${name} + ${metric}`;
			if (!changed) baseData[tag] = previous?.[metric];
			currentData[tag] = result[metric];
		}
	}

	const diff = compareData(baseData, currentData);
	const sortedDiff = sortDiff(diff);

	const formatedTable = formatDiffTable({
		diff: sortedDiff,
		baseDate: baseResolved.label,
		baseCommitSHA: baseResolved.commitSHA,
		currentDate: currentResolved.label,
		currentCommitSHA: currentResolved.commitSHA,
	});
	const overThresholdTags = getOverThresholdTags(sortedDiff);
	console.log(formatedTable);
	if (reset.length) {
		console.log(`\nHot cache dist cleanup changed. Starting a new baseline for ${reset.join(", ")}.`);
	}

	const hitRateSummaries = [
		formatPersistentCacheHitRate("Base", baseResolved.results),
		formatPersistentCacheHitRate("Current", currentResolved.results),
	].filter(Boolean);
	if (hitRateSummaries.length > 0) {
		console.log("");
		console.log(hitRateSummaries.join("\n\n"));
	}

	if (overThresholdTags.length > 0) {
		console.log("");
		console.log("Threshold exceeded: ", JSON.stringify(overThresholdTags));
	}
}

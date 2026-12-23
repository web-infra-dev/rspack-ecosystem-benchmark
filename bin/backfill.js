import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import config from "../bench.config.js";
import { dailyPath } from "../lib/daily.js";

const data = ".data";
const jobs = config.jobs.filter(name => name.startsWith("react-dashboard_"));
const read = path => readFileSync(join(data, path), "utf8");
const git = (...args) => execFileSync("git", args, { cwd: data, encoding: "utf8" }).trim();
const output = (key, value) => appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${JSON.stringify(value)}\n`);
const day = 86_400_000;

async function rspack(path) {
	const res = await fetch("https://api.github.com/repos/web-infra-dev/rspack/" + path, {
		headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
		signal: AbortSignal.timeout(15000),
	});
	if (!res.ok) throw Error(`GitHub returned ${res.status} for ${path}`);
	return res.json();
}

async function plan() {
	if (process.env.COMMIT_ID) throw Error("Cannot combine commit_id and backfill_end");
	const end = process.env.BACKFILL_END;
	const days = Number(process.env.BACKFILL_DAYS);
	const last = Date.parse(end);
	if (!Number.isInteger(days) || days < 1 || days > 90) throw Error("Expected 1–90 days");
	if (!Number.isFinite(last) || new Date(last).toISOString().slice(0, 10) !== end || last > Date.now()) {
		throw Error("Expected a non-future end date in YYYY-MM-DD format");
	}
	const builds = JSON.parse(read("build-info.json"));
	const dates = Array.from({ length: days }, (_, i) => new Date(last - i * day).toISOString().slice(0, 10));
	const files = new Set(git("ls-tree", "-r", "--name-only", "HEAD", "--", ...dates.map(dailyPath)).split("\n"));
	const runs = [];
	for (const date of dates) {
		const missing = jobs.filter(name => !files.has(`${dailyPath(date)}/${name}.json`));
		if (!missing.length) continue;
		let sha = builds[date]?.commitSHA;
		if (!sha) {
			const [commit] = await rspack(`commits?sha=main&until=${date}T23:59:59Z&per_page=1`);
			sha = commit?.sha;
		}
		if (!/^[a-f0-9]{40}$/.test(sha)) throw Error(`Missing or invalid Rspack SHA for ${date}`);
		console.log(date, sha, missing.length, builds[date]?.commitSHA ? "daily" : "end of day (UTC)");
		runs.push({ date, path: dailyPath(date), sha, jobs: missing });
	}
	console.log(`${runs.length} dates, ${runs.reduce((sum, run) => sum + run.jobs.length, 0)} benchmarks`);
	output("runs", runs);
}

// Only use release bindings from an upstream main push at the exact daily SHA.
// Expired or inaccessible artifacts fall back to a local release build.
async function findBinding() {
	const sha = process.env.RSPACK_SHA;
	try {
		const { workflow_runs } = await rspack(
			`actions/workflows/ecosystem-benchmark.yml/runs?event=push&branch=main&head_sha=${sha}`
		);
		const run = workflow_runs.find(run => run.head_sha === sha);
		if (!run) return;
		const { artifacts } = await rspack(`actions/runs/${run.id}/artifacts?name=bindings-x86_64-unknown-linux-gnu`);
		if (artifacts.some(artifact => !artifact.expired)) output("run", run.id);
	} catch (error) {
		console.warn("Building from source.", error.message);
	}
}

function publish() {
	const { date, sha, jobs: missing } = JSON.parse(process.env.BACKFILL_RUN);
	const dir = dailyPath(date);
	const builds = JSON.parse(read("build-info.json"));
	const build = (builds[date] ??= { commitSHA: sha, selection: "end-of-day-utc" });
	if (build.commitSHA !== sha) throw Error(`Daily SHA changed for ${date}`);
	const index = new Set(read("index.txt").split("\n").filter(Boolean));
	const added = [];
	for (const name of missing) {
		if (!jobs.includes(name)) throw Error(`Unexpected benchmark: ${name}`);
		const file = `${dir}/${name}.json`;
		if (existsSync(join(data, file))) continue;
		const source = join("output", name + ".json");
		const result = JSON.parse(readFileSync(source, "utf8"));
		for (const metric of ["stats", "exec", "rss memory", "dist size"]) {
			if (!Number.isFinite(result[metric]?.median) || result[metric].median <= 0)
				throw Error(`Invalid ${metric} in ${source}`);
		}
		added.push({ name, file, source });
	}
	if (!added.length) return;

	mkdirSync(join(data, dir), { recursive: true });
	for (const { file, source } of added) {
		copyFileSync(source, join(data, file));
		index.add(file);
	}
	(build.backfills ??= []).push({
		measuredAt: new Date().toISOString(),
		benchmarkSHA: process.env.GITHUB_SHA,
		run: `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
		jobs: added.map(item => item.name),
	});
	writeFileSync(join(data, "build-info.json"), JSON.stringify(builds, null, 2));
	writeFileSync(join(data, "index.txt"), [...index].join("\n") + "\n");
	git("add", "--", "build-info.json", "index.txt", ...added.map(item => item.file));
}

switch (process.argv[2]) {
	case "plan":
		await plan();
		break;
	case "binding":
		await findBinding();
		break;
	case "bench": {
		const { jobs: missing } = JSON.parse(process.env.BACKFILL_RUN);
		if (!missing.length || !missing.every(name => jobs.includes(name))) throw Error("Invalid backfill jobs");
		execFileSync(process.execPath, ["bin/cli.js", "bench", ...missing.flatMap(name => ["--job", name])], {
			stdio: "inherit",
		});
		break;
	}
	case "publish":
		publish();
		break;
	default:
		throw Error("Expected plan, binding, bench or publish");
}

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { ensureGenerated } from "../cases/react-dashboard/generate.mjs";
import { getScenario } from "../lib/scenarios/index.js";
import { clearCaches } from "../lib/scenarios/utils.js";
import Production from "../lib/addons/production-mode.js";
import Ten from "../lib/addons/10x/index.js";

const root = process.cwd();
const out = resolve(root, "output");
const cli = resolve(root, "node_modules/@rspack/cli/bin/rspack.js");
const { PMU, VG_BIN, LOCAL } = process.env;
const phase = process.argv[2];
const fixed = {
	RAYON_NUM_THREADS: "1",
	TOKIO_WORKER_THREADS: "1",
	RSPACK_BLOCKING_THREADS: "1",
	UV_THREADPOOL_SIZE: "1",
};
const start = Date.now();
const deadline = start + 20 * 60 * 1000;
const jobs = ["10000", "react-dashboard", "threejs"];
function hashOutput() {
	const hash = createHash("sha256");
	let bytes = 0;
	for (const f of readdirSync("dist", { recursive: true, withFileTypes: true })
		.filter(f => f.isFile())
		.map(f => resolve(f.parentPath, f.name))
		.sort()) {
		const b = readFileSync(f);
		hash.update(f.slice(process.cwd().length)).update("\0").update(String(b.length)).update("\0").update(b);
		bytes += b.length;
	}
	return { hash: hash.digest("hex"), bytes };
}
function profile() {
	const counts = {};
	for (const f of readdirSync(out).filter(f => f.startsWith("cg."))) {
		const path = resolve(out, f);
		const data = readFileSync(path, "utf8");
		const key = data.match(/^desc: Trigger: Client Request: (startup|compile)$/m)?.[1] || "shutdown";
		const events = data
			.match(/^events: (.+)$/m)?.[1]
			.trim()
			.split(/\s+/);
		const count = Number(
			data
				.match(/^totals: (.+)$/m)?.[1]
				.trim()
				.split(/\s+/)[events.indexOf("Ir")]
		);
		if (!(count > 0) || counts[key]) throw Error("invalid Ir: " + f + " " + key + " " + count);
		counts[key] = count;
		rmSync(path);
	}
	if (!(counts.compile && counts.startup && counts.shutdown)) throw Error(JSON.stringify(counts));
	counts.ir = counts.compile + counts.startup + counts.shutdown;
	return counts;
}
async function bench(name, callback) {
	if (name === "react-dashboard") ensureGenerated();
	const scenario = getScenario(name);
	const ctx = await scenario.setup();
	try {
		await new Production().afterSetup(ctx);
		if (name === "threejs") await new Ten().afterSetup(ctx);
		ctx.config += `
import {createRequire as probeRequire} from 'node:module';
const mark = probeRequire(import.meta.url)('../../output/mark.node');
config.plugins.push({apply(compiler){
  compiler.hooks.beforeRun.tap({name:'Probe',stage:-100000},()=>mark.begin());
  compiler.hooks.done.tap({name:'Probe',stage:-100000},()=>mark.end());
}});
`;
		writeFileSync("rspack.config.js", ctx.config);
		let ref;
		const run = async (mode, threads, extra, i) => {
			await clearCaches(ctx.caseDir);
			const args = [process.execPath, cli, ...ctx.rspackArgs];
			if (mode === "cg")
				args.unshift(
					VG_BIN,
					"--tool=callgrind",
					"--cache-sim=no",
					"--branch-sim=no",
					"--fair-sched=yes",
					"--callgrind-out-file=" + out + "/cg.%p"
				);
			if (!LOCAL) args.unshift(out + "/count", mode);
			if (mode === "cg")
				args.unshift("timeout", "-k", "5s", String(Math.min(570, Math.floor((deadline - Date.now()) / 1000) - 10)));
			const env = {
				...process.env,
				CI: "true",
				NODE_OPTIONS: "--max-old-space-size=8192",
				PROBE_EXTRA: String(extra),
				...(threads === "fixed" ? fixed : {}),
			};
			const tick = performance.now();
			const res = spawnSync(args[0], args.slice(1), {
				encoding: "utf8",
				env,
				timeout: mode === "cg" ? Math.min(600000, Math.max(1000, deadline - Date.now())) : 90000,
				maxBuffer: 16 * 1024 * 1024,
			});
			const elapsed = performance.now() - tick;
			const counts = res.stderr
				?.match(/^PROBE (.+)$/m)?.[1]
				.split(" ")
				.map(Number);
			const stats = Number(res.stdout?.match(/^#!# stats = ([\d.]+)/m)?.[1]);
			if (res.status !== 0 || !stats || (!LOCAL && !counts)) {
				console.error(res.error, res.status, res.signal, res.stdout?.slice(-1500), res.stderr?.slice(-2200));
				throw Error("build failed: " + name + " " + mode);
			}
			const [instructions, enabled, running, user, sys, rss] = counts || [];
			const row = {
				name,
				mode,
				threads,
				extra,
				i,
				elapsed,
				stats,
				instructions,
				enabled,
				running,
				user,
				sys,
				rss,
				...hashOutput(),
				...(mode === "cg" ? profile() : {}),
			};
			ref ??= row.hash;
			row.match = ref === row.hash;
			console.log("RESULT", JSON.stringify(row));
			appendFileSync(out + "/" + phase + ".jsonl", JSON.stringify(row) + "\n");
			return row;
		};
		await callback(run);
	} finally {
		await scenario.teardown(ctx);
	}
}
if (phase === "native") {
	for (const name of jobs)
		await bench(name, async run => {
			await run("native", "default", 0, -1);
			if (LOCAL) return;
			const variants = PMU ? ["native", "pmu", "fixed"] : ["native", "fixed"];
			for (let i = 0; i < (PMU ? 10 : 5); i++) {
				for (const v of i % 2 ? [...variants].reverse() : variants)
					await run(v === "native" || !PMU ? "native" : "pmu", v === "fixed" ? "fixed" : "default", 0, i);
			}
			if (PMU && name === "10000")
				for (const threads of ["default", "fixed"]) {
					for (let i = 0; i < 6; i++)
						for (const extra of i % 2 ? [100000000, 0] : [0, 100000000]) await run("pmu", threads, extra, i + 10);
				}
		});
} else if (phase === "callgrind") {
	if (!VG_BIN) throw Error("Valgrind unavailable");
	for (const [name, seq, estimate] of [
		["threejs", [0, 0, 0], 165],
		["10000", [0, 20000000, 20000000, 0], 95],
		["react-dashboard", [0], 330],
	]) {
		let reserve = estimate * 1000;
		if (Date.now() + reserve > deadline) {
			console.log("Deferred for time budget", name);
			continue;
		}
		await bench(name, async run => {
			await run("native", "default", 0, -1);
			for (const [i, extra] of seq.entries()) {
				if (Date.now() + reserve > deadline) {
					console.log("Deferred for time budget", name, i);
					break;
				}
				const row = await run("cg", "fixed", extra, i);
				if (!row.match || row.compile <= extra) throw Error("invalid sample");
				reserve = row.elapsed * 1.15 + 5000;
			}
		});
	}
}

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readInstructions, summarize } from "../lib/instructions/profile.js";
import { clearCaches } from "../lib/scenarios/utils.js";

const cliDir = resolve("node_modules/@rspack/cli");
const cli = join(cliDir, JSON.parse(await readFile(join(cliDir, "package.json"), "utf8")).bin.rspack);
const config = resolve("lib/instructions/rspack.config.js");

async function digest(dir) {
	const hash = createHash("sha256");
	const entries = await readdir(dir, { recursive: true, withFileTypes: true });
	const files = entries
		.filter(entry => entry.isFile())
		.map(entry => join(entry.parentPath, entry.name))
		.sort();
	if (!files.length) throw Error("No build output");
	for (const file of files) {
		const bytes = await readFile(file);
		hash.update(file).update("\0").update(String(bytes.length)).update("\0").update(bytes);
	}
	return hash.digest("hex");
}

async function collect(cwd) {
	const args = [cli, "build", "--mode", "production"];
	const env = { ...process.env, NODE_ENV: "production", NODE_OPTIONS: "--max-old-space-size=8192" };
	await clearCaches(cwd);
	execFileSync(process.execPath, args, { cwd, env, timeout: 60000, stdio: ["ignore", "ignore", "inherit"] });
	const expected = await digest(join(cwd, "dist"));
	const samples = [];
	for (let i = 0; i < 5; i++) {
		await clearCaches(cwd);
		const dir = await mkdtemp(join(tmpdir(), "callgrind-"));
		try {
			execFileSync(
				"valgrind",
				[
					"--tool=callgrind",
					"--cache-sim=no",
					"--branch-sim=no",
					"--fair-sched=yes",
					"--callgrind-out-file=" + join(dir, "callgrind.%p"),
					process.execPath,
					...args,
					"--config",
					config,
				],
				{
					cwd,
					timeout: 10 * 60 * 1000,
					stdio: ["ignore", "ignore", "inherit"],
					killSignal: "SIGKILL",
					env: {
						...env,
						RAYON_NUM_THREADS: "1",
						TOKIO_WORKER_THREADS: "1",
						RSPACK_BLOCKING_THREADS: "1",
						UV_THREADPOOL_SIZE: "1",
					},
				}
			);
			if ((await digest(join(cwd, "dist"))) !== expected) throw Error("Build output differs from native build");
			samples.push(await readInstructions(dir));
			console.log("Build instructions", samples);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
		if (samples.length === 3 || samples.length === 5) {
			const result = summarize(samples);
			console.log("Sample CV", result.cv);
			if (result.cv <= 0.002) return result;
		}
	}
	throw Error("Build instructions exceeded 0.2% sample CV");
}

// The native benchmark has already generated the fixtures and linked the CLI.
// Replace each JSON atomically so an interrupted profile cannot corrupt it.
for (const name of ["10000", "react-dashboard"]) {
	const file = resolve("output", name + "_production-mode.json");
	try {
		const result = JSON.parse(await readFile(file, "utf8"));
		console.log("Profiling", name);
		result["build instructions"] = await collect(resolve("cases", name));
		const temp = resolve(name + ".instructions.tmp");
		await writeFile(temp, JSON.stringify(result, null, 2));
		await rename(temp, file);
	} catch (error) {
		console.error("Failed to collect build instructions for", name, error);
		process.exitCode = 1;
	}
}

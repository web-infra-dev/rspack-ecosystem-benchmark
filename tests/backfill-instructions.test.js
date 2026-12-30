import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { summarize } from "../lib/instructions/profile.js";

const script = fileURLToPath(new URL("../bin/backfill-instructions.js", import.meta.url));
const date = "2026-12-30";
const sha = "a".repeat(40);
const first = "10000_production-mode.json";
const second = "react-dashboard_production-mode.json";
const metric = "build instructions";

function setup(t) {
	const cwd = mkdtempSync(join(tmpdir(), "backfill-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const data = join(cwd, ".data");
	const dir = join(data, "2026-12", date);
	const git = (...args) => execFileSync("git", args, { cwd: data, encoding: "utf8" });
	const run = (...args) =>
		execFileSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();
	const write = (file, result) => writeFileSync(file, JSON.stringify(result));
	mkdirSync(dir, { recursive: true });
	mkdirSync(join(cwd, "output"));
	write(join(data, "build-info.json"), { [date]: { commitSHA: sha } });
	write(join(dir, first), { stats: 1 });
	write(join(dir, second), { stats: 2 });
	git("init", "-q");
	git("add", ".");
	git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "-qm", "Daily results");
	git("sparse-checkout", "set", "--no-cone", "/build-info.json");
	return {
		git,
		run,
		read: file => JSON.parse(readFileSync(join(dir, file), "utf8")),
		archive: (file, result) => write(join(dir, file), result),
		measure: (file, count) => write(join(cwd, "output", file), { stats: 999, [metric]: summarize(count) }),
	};
}

test("backfill uses the daily SHA and preserves results published while collecting", t => {
	const { run, read, archive, measure, git } = setup(t);
	assert.equal(run("plan", date), sha);
	measure(first, 100);
	measure(second, 200);
	archive(second, { stats: 3, [metric]: summarize(300) });
	run("apply", date, sha);
	assert.deepEqual(read(first), { stats: 1, [metric]: summarize(100) });
	assert.deepEqual(read(second), { stats: 3, [metric]: summarize(300) });
	assert.equal(git("diff", "--cached", "--name-only").trim(), `2026-12/${date}/${first}`);
	assert.equal(run("plan", date), "");
});

test("rejects unknown dates, mismatched commits and invalid profiles before writing", t => {
	const { run, read, measure, git } = setup(t);
	assert.throws(() => run("plan", "2026-02-30"), /Expected a daily benchmark date/);
	assert.throws(() => run("plan", "2026-12-31"), /No Rspack commit/);
	assert.equal(run("plan", date), sha);
	measure(first, 100);
	measure(second, 0);
	assert.throws(() => run("apply", date, "b".repeat(40)), /commit changed/);
	assert.throws(() => run("apply", date, sha), /Invalid instruction count/);
	assert.deepEqual(read(first), { stats: 1 });
	assert.equal(git("status", "--porcelain"), "");
});

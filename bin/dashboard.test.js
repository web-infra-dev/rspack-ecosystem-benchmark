import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("backfill, incrementally refresh and rebuild a sparse data checkout", t => {
	const root = mkdtempSync(join(tmpdir(), "dashboard-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	function repo(name) {
		const cwd = join(root, name);
		mkdirSync(cwd);
		const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
		git("init", "-q");
		git("config", "user.name", "Test");
		git("config", "user.email", "test@example.com");
		git("config", "commit.gpgsign", "false");
		return git;
	}
	const git = repo("data");
	const rspack = repo("rspack");
	const data = join(root, "data");
	const read = path => JSON.parse(readFileSync(join(data, path + ".json"), "utf8"));
	const write = (path, value) => {
		mkdirSync(dirname(join(data, path)), { recursive: true });
		writeFileSync(join(data, path + ".json"), JSON.stringify(value));
	};
	const generate = (...args) => {
		git("sparse-checkout", "set", "--cone", "dashboard", "history");
		const script = fileURLToPath(new URL("./dashboard.js", import.meta.url));
		execFileSync(process.execPath, [script, data, join(root, "rspack"), ...args]);
		git("add", "dashboard", "history");
		return git("write-tree");
	};

	rspack("commit", "--allow-empty", "-qm", "first");
	const sha = rspack("rev-parse", "HEAD");
	const dir = "commits/" + sha.slice(0, 2) + "/" + sha.slice(2);
	rspack("commit", "--allow-empty", "-qm", "no results");
	const name = "10000_production-mode";
	write("build-info", { "2026-01-01": { commitSHA: sha } });
	write("2025-01-02/removed", { stats: 9 });
	write("2025-01-01/" + name, { stats: { median: 5 } });
	write("2025-01-02/" + name, { stats: { median: 0 }, custom: 8 });
	write("2026-01-01/rspack-build", { size: 100, releaseSize: 100 });
	git("add", ".");
	git("commit", "-qm", "daily results");

	const initial = generate();
	const daily = read("dashboard/daily");
	assert.deepEqual(daily.cases[name].stats, [0, null]);
	assert.deepEqual(daily.cases["rspack-build"].releaseSize, [null, 100]);
	assert.deepEqual(daily.cases["rspack-build"].size, [null, null]);
	assert.deepEqual(read("history/" + name).dates, ["2025-01-02"]);
	assert.deepEqual(read("dashboard/details/daily/" + name).metrics.custom, [null, 8]);
	assert.deepEqual(read("dashboard/metadata").daily.metrics[name], ["custom", "stats"]);
	assert.equal(generate(), initial);
	assert.ok(!existsSync(join(data, "2025-01-02")));
	git("commit", "-qm", "initial summaries");

	git("sparse-checkout", "add", "2025-01-02", dir);
	git("rm", "-q", "2025-01-02/removed.json");
	write(dir + "/ci-binary", { size: 120 });
	write("2025-01-02/" + name, { stats: { median: 7 } });
	git("add", ".");
	git("commit", "-qm", "late CI binary and rerun");
	const updated = generate();
	assert.ok(!existsSync(join(data, "2025-01-01")));
	assert.deepEqual(read("dashboard/daily").cases[name].stats, [7, null]);
	assert.deepEqual(read("dashboard/daily").cases["rspack-build"].size, [null, 120]);
	assert.deepEqual(read("history/rspack-build").metrics.size, [120]);
	assert.deepEqual(read("dashboard/commits").cases["rspack-build"].size, [120, null]);
	assert.deepEqual(read("dashboard/details/commits/rspack-build").shas, [sha]);
	assert.ok(!existsSync(join(data, "history/removed.json")));
	rmSync(join(data, "dashboard/details/daily/" + name + ".json"));
	assert.equal(generate(), updated);
	assert.equal(generate("--rebuild"), updated);
});

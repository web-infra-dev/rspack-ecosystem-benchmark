import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dailyDirectories, dailyPath } from "../lib/daily.js";

// Stage the move in the dashboard workflow's sparse checkout. Publish the files
// and their index together, using the workflow's normal push and retry loop.
const cwd = process.argv[2];
if (!cwd) throw Error("Usage: node bin/group-daily-results.js <data checkout>");
const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
const directories = dailyDirectories(git("ls-tree", "-dr", "--name-only", "HEAD").split("\n"));
const dates = [...directories.keys()].filter(date => directories.get(date) === date);
if (!dates.length) process.exit(0);

const months = [...new Set([...directories.keys()].map(date => dirname(dailyPath(date))))];
git("sparse-checkout", "add", "--", ...dates, ...months);
for (const date of dates) {
	const destination = join(cwd, dailyPath(date));
	mkdirSync(dirname(destination), { recursive: true });
	renameSync(join(cwd, date), destination);
}
git("add", "-A", "--", ...dates, ...months);

// Rebuild the index from tracked files so deleted results aren't carried over.
const files = git("ls-files", "--", ...months)
	.split("\n")
	.filter(file => file.endsWith(".json"));
writeFileSync(join(cwd, "index.txt"), files.join("\n") + "\n");
git("add", "--", "index.txt");
console.log(`Grouped ${dates.length} daily directories by month and indexed ${files.length} results.`);

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dailyPath } from "../lib/daily.js";

const { DAY, SHA } = process.env;
if (!/^2026-(11|12)-\d\d$/.test(DAY) || DAY < "2026-11-19" || DAY > "2026-12-20") throw Error("Invalid day");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const sha = read(".data/build-info.json")[DAY].commitSHA;
if (!/^[a-f0-9]{40}$/.test(sha)) throw Error("Invalid SHA");
const metric = "build instructions";
const files = ["10000", "react-dashboard"].map(name => {
	const file = name + "_production-mode.json";
	const path = dailyPath(DAY) + "/" + file;
	const exists = existsSync(".data/" + path);
	if (!exists && !(DAY === "2026-12-03" && name === "react-dashboard") && !(DAY === "2026-12-04" && name === "10000"))
		throw Error("Missing archive " + path);
	const old = exists ? read(".data/" + path) : {};
	if (exists && !(metric in old) && !(old.stats?.median > 0 && old["dist size"]?.median > 0))
		throw Error("Bad archive " + path);
	return { file, path, old, exists };
});

if (process.argv[2] === "plan") {
	if (files.every(({ old }) => metric in old)) process.exit(0);
	if (files.some(({ old }) => metric in old)) throw Error("Partial archive");
	mkdirSync("output", { recursive: true });
	for (const { file } of files) writeFileSync("output/" + file, "{}");
	console.log(sha);
} else if (process.argv[2] === "publish") {
	if (SHA !== sha) throw Error("Daily SHA changed");
	const changes = [];
	for (const { file, path, old, exists } of files) {
		const result = read("output/" + file)[metric];
		if (
			!Number.isSafeInteger(result.median) ||
			result.median < 1e9 ||
			result.count !== 1 ||
			result.samples?.length !== 1 ||
			result.samples[0] !== result.median
		)
			throw Error("Invalid result " + path);
		if (!(metric in old)) changes.push({ path, exists, result, old });
	}
	if (!changes.length) process.exit(0);
	const paths = [];
	const index = readFileSync(".data/index.txt", "utf8").split("\n");
	for (const { path, exists, result, old } of changes) {
		console.log(path, result.median);
		writeFileSync(".data/" + path, JSON.stringify({ ...old, [metric]: result }, null, 2));
		paths.push(path);
		if (!exists && !index.includes(path)) {
			const pos = index.findIndex(line => line > path || !line);
			index.splice(pos < 0 ? index.length : pos, 0, path);
		}
	}
	if (changes.some(c => !c.exists)) {
		writeFileSync(".data/index.txt", index.join("\n"));
		paths.push("index.txt");
	}
	execFileSync("git", ["-C", ".data", "add", "--", ...paths]);
} else throw Error("Unexpected command");

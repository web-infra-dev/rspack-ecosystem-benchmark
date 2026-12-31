import { writeSync } from "node:fs";

const WARMUP_BUILDS = 10;
const TOTAL_BUILDS = 20;

export function cacheRates(cacheInfo) {
	const totals = new Map();
	for (const [key, { hits, misses, reused }] of Object.entries(cacheInfo ?? {})) {
		if (![hits, misses, reused].every(Number.isFinite)) return {};
		const lookups = hits + misses;
		if (!lookups) continue;
		// Strip the compiler path (root|child|0|...) but keep nested cache names.
		const stage = key.replace(/^[^|]*\|(?:[^|]*\|\d+\|)*/, "");
		for (const name of ["cache", stage + " cache"]) {
			const counts = totals.get(name) ?? { hits: 0, reused: 0, lookups: 0 };
			counts.hits += hits;
			counts.reused += reused;
			counts.lookups += lookups;
			totals.set(name, counts);
		}
	}
	const rates = {};
	for (const [name, { hits, reused, lookups }] of totals) {
		rates[name + " hit rate"] = (hits / lookups) * 100;
		rates[name + " reuse rate"] = (reused / lookups) * 100;
	}
	return rates;
}

function checkIsLazyCompilation(options) {
	if (options.lazyCompilation) {
		return true;
	}
	return false;
}

export default class BuildPlugin {
	apply(compiler) {
		let counter = 0;
		let isWatching = false;
		let firstRun = true;

		const isLazyCompilation = checkIsLazyCompilation(compiler.options);
		compiler.hooks.watchRun.tap("BuildPlugin", () => {
			isWatching = true;
		});

		// Include CLI work after done. A process-wide peak cannot be reset between rebuilds.
		process.once("exit", () => {
			if (!isWatching) {
				// maxRSS is in KiB. Write synchronously because the process is exiting.
				writeSync(1, `\n#!# peak rss memory = ${process.resourceUsage().maxRSS * 1024}\n`);
			}
		});

		(compiler.hooks.afterDone || compiler.hooks.done).tap("BuildPlugin", () => {
			setTimeout(() => {
				if (counter === WARMUP_BUILDS) console.log("#!# start");
				if (isWatching && !isLazyCompilation && counter <= TOTAL_BUILDS) console.log("#!# next");
				if (isWatching && isLazyCompilation && firstRun) {
					console.log("#!# dev");
				}
				firstRun = false;
			}, 10);
		});
		compiler.hooks.done.tap("BuildPlugin", stats => {
			if (isWatching && !isLazyCompilation) {
				counter++;
				if (counter <= WARMUP_BUILDS) return;
				if (counter > TOTAL_BUILDS) {
					if (compiler.watching) {
						compiler.watching.close();
					} else {
						process.nextTick(() => process.exit(0));
					}
				}
			}

			if (isLazyCompilation && !firstRun) {
				// For lazy compilation, we need to exit the process after the last build
				process.nextTick(() => process.exit(0));
			}

			const { logging, time, cacheInfo } = stats.toJson({
				all: false,
				timings: true,
				cacheInfo: compiler.options.cache?.type === "persistent",
				logging: "verbose",
			});
			console.log(`#!# stats = ${time}`);
			const memoryUsage = process.memoryUsage();
			console.log(`#!# heap memory = ${memoryUsage.heapUsed}`);
			console.log(`#!# rss memory = ${memoryUsage.rss}`);
			console.log(`#!# external memory = ${memoryUsage.external}`);
			console.log(`#!# array buffers memory = ${memoryUsage.arrayBuffers}`);
			if (cacheInfo) {
				for (const [name, value] of Object.entries(cacheRates(cacheInfo))) {
					console.log(`#!# ${name} = ${value}`);
				}
			}
			for (const _name of Object.keys(logging)) {
				const { entries } = logging[_name];
				const name = _name.replace(/^rspack\./, "");
				for (const { type, args, message } of entries) {
					if (type === "time") {
						if (args) {
							const ms = args[1] * 1000 + args[2] / 1000000;
							console.log(`#!# ${name}.${args[0]} = ${ms}`);
						} else {
							const [, label, msStr] = /^(.+): ([\d.]+) ms$/.exec(message);
							console.log(`#!# ${name}.${label} = ${msStr}`);
						}
					} else if (type === "cache") {
						if (args) {
							const ratio = (args[1] / args[2]) * 100;
							console.log(`#!# ${name}.${args[0]} = ${ratio}`);
						} else {
							const [, label, ratio] = /^(.+): ([\d.]+)% \(([\d.\/]+)\/([\d.\/]+)\)$/.exec(message);
							console.log(`#!# ${name}.${label} = ${ratio}`);
						}
					}
				}
			}
		});
		const old = compiler.infrastructureLogger;
		compiler.infrastructureLogger = (_name, type, args) => {
			old(_name, type, args);
			const name = _name.replace(/^webpack\./, "");
			if (type !== "time") return;
			const ms = args[1] * 1000 + args[2] / 1000000;
			console.log(`#!# ${name}.${args[0].replace(/restore cache content \d.+$/, "restore cache content")} = ${ms}`);
		};
	}
}

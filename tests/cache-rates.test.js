import assert from "node:assert/strict";
import test from "node:test";
import { cacheRates } from "../lib/scenarios/build-plugin.js";
import { calcStatistics } from "../lib/scenarios/utils.js";

test("cache rates count lookups across namespaces and distinguish hits from reuse", () => {
	const rates = cacheRates({
		"|Compilation/modules": { hits: 7, misses: 2, reused: 6, stores: 3 },
		"|Compilation/codeGeneration": { hits: 1, misses: 0, reused: 1, stores: 0 },
	});
	assert.deepEqual(rates, { "cache hit rate": 80, "cache reuse rate": 70 });
});

test("no lookups yield no rates while cold misses yield zero", () => {
	assert.deepEqual(cacheRates(undefined), {});
	assert.deepEqual(cacheRates({ modules: { hits: 1, misses: 0 } }), {});
	assert.deepEqual(cacheRates({ metadata: { hits: 0, misses: 0, reused: 0, stores: 1 } }), {});
	const cold = cacheRates({ modules: { hits: 0, misses: 10, reused: 0, stores: 10 } });
	assert.deepEqual(cold, { "cache hit rate": 0, "cache reuse rate": 0 });
	assert.equal(calcStatistics([cold, cold])["cache hit rate"].median, 0);
});

test("missing counters do not dilute rates with zeroes", () => {
	const result = calcStatistics([{ stats: 200, "cache hit rate": 100, "cache reuse rate": 90 }, { stats: 180 }]);
	assert.equal(result.stats.median, 190);
	assert.ok(!("cache hit rate" in result));
	assert.ok(!("cache reuse rate" in result));
});

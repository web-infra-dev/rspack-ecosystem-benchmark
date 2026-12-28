import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Run from the case directory without changing the config used by native builds.
const { default: config } = await import(pathToFileURL(resolve("rspack.config.js")));
const marker = createRequire(import.meta.url)(process.env.CALLGRIND_MARKER);
config.plugins.push({
	apply(compiler) {
		const tap = { name: "BuildInstructions", stage: -100000 };
		compiler.hooks.beforeRun.tap(tap, () => marker.begin());
		compiler.hooks.done.tap(tap, () => marker.end());
	},
});
export default config;

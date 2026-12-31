import { defineConfig } from "@rsbuild/core";

const titles: Record<string, string> = {
	index: "By date",
	by_commits: "By commit",
	all_benchmarks: "All benchmarks",
};

export default defineConfig({
	source: {
		entry: {
			index: "./docs/index.js",
			by_commits: "./docs/by_commits.js",
			all_benchmarks: "./docs/all_benchmarks.js",
		},
		preEntry: "./docs/index.css",
	},
	html: {
		template: "./docs/index.html",
		title: ({ entryName }) => `${titles[entryName]} · Rspack Benchmarks`,
		favicon: "./docs/rspack.png",
	},
	output: {
		copy: [{ from: "./docs/open-sans-LICENSE.txt" }],
	},
	performance: {
		preload: { type: "all-assets", include: /\.woff2$/ },
	},
});

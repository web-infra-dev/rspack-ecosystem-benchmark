import { rspack } from "@rspack/core";
import ReactRefreshPlugin from "@rspack/plugin-react-refresh";

const production = process.env.NODE_ENV === "production";
const targetBrowser = "Chrome >= 93";

// Compile every route in watch mode. The benchmark addons control persistent caching.
const config = {
	target: ["web", `browserslist:${targetBrowser}`],
	entry: "./src/index.tsx",
	devtool: production ? false : "source-map",
	output: { publicPath: "/", clean: production },
	resolve: { extensions: ["...", ".tsx", ".ts", ".jsx"] },
	module: {
		defaultRules: ["...", { test: /\.css$/, type: "css/auto" }],
		parser: { "css/auto": { namedExports: false } },
		rules: [
			{
				test: /\.[jt]sx?$/,
				exclude: /node_modules/,
				loader: "builtin:swc-loader",
				options: {
					env: { targets: targetBrowser },
					jsc: {
						parser: { syntax: "typescript", tsx: true },
						transform: {
							react: { runtime: "automatic", development: !production, refresh: !production },
						},
					},
				},
			},
			{ test: /\.svg$/, type: "asset/resource" },
		],
	},
	plugins: [
		new rspack.HtmlRspackPlugin({ template: "./index-template.html", minify: false }),
		!production && new ReactRefreshPlugin(),
	].filter(Boolean),
};

export default config;

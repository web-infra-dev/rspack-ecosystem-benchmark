export default [
	{
		rebuildChangeFile: "./src/app/Shell.tsx",
		generateContent(originalContent, runTimes) {
			return `import "data:text/javascript,export default ${runTimes}";\n${originalContent}`;
		},
	},
];

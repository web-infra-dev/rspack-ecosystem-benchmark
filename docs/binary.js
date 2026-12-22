// Scheduled builds only build the release binding. The CLI also writes its
// size to "size" if the CI binding is absent. Only compare CI measurements
// from the exact same commit, never a neighboring build or a release fallback.
export async function binarySizes(record, daily, readCommit) {
	const releaseSize = record.releaseSize ?? (daily ? record.size : undefined);
	let size = record.size !== releaseSize ? record.size : undefined;
	if (!size) {
		size = (await readCommit("ci-binary"))?.size;
		if (!size && daily) {
			const build = await readCommit("rspack-build");
			if (build?.releaseSize && build.size !== build.releaseSize) size = build.size;
		}
	}
	const result = {};
	if (releaseSize > 0) result.releaseSize = releaseSize;
	if (size > 0) result.size = size;
	return result;
}

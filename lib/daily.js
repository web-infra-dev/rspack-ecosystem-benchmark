export function dailyPath(date) {
	return `${date.slice(0, 7)}/${date}`;
}

// Accept both layouts while older uploads are being moved into month directories.
export function dailyDirectories(paths) {
	const directories = new Map();
	for (const path of paths) {
		const date = path.split("/").at(-1);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (path !== date && path !== dailyPath(date))) continue;
		if (directories.has(date)) throw Error(`Duplicate benchmark directories for ${date}`);
		directories.set(date, path);
	}
	return directories;
}

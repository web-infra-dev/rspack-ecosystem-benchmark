import { commitLink, dateLabel, escapeText, icon } from "./ui.js";

export function measurement(value, unit) {
	if (!Number.isFinite(value)) return ["—", ""];
	if (unit === "MB") {
		if (value >= 1e6) value /= 1e6;
		else if (value >= 1000) {
			value /= 1000;
			unit = "KB";
		} else unit = "B";
	}
	if (unit === "instructions") {
		value /= 1e9;
		unit = "G instr";
	}
	if (unit === "ms" && value >= 10000) {
		value /= 1000;
		unit = "s";
	}
	const magnitude = Math.abs(value);
	const digits = magnitude > 100 ? 1 : magnitude < 1 ? 3 : 2;
	return [value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }), unit];
}

export function change(start, end) {
	if (!start || !Number.isFinite(end)) return;
	return ((end - start) / Math.abs(start)) * 100;
}

export function badge(
	{ values, unit, metric },
	first = values.findIndex(Number.isFinite),
	last = values.findLastIndex(Number.isFinite)
) {
	if (first === last) return "";
	const delta = change(values[first], values[last]);
	if (delta === undefined) return "";
	const higherIsBetter = unit === "×" || (unit === "%" && !metric?.endsWith(" overhead"));
	const good = higherIsBetter ? delta > 0 : delta < 0;
	return `<span class="badge ${delta === 0 ? "" : good ? "good" : "bad"}">${
		delta === 0 ? "" : icon(delta < 0 ? "down" : "external")
	}${Math.abs(delta).toFixed(2)}%</span>`;
}

// Keep the solid marker visible when hit and reuse rates coincide.
function ring(x, y, color) {
	return `<circle cx="${x}" cy="${y}" r="6" fill="none" stroke="${color}" stroke-width="2"/>`;
}

let gradientId = 0;
function line(points, { color, dashed }, floor, mini, endpoint = true) {
	const [start] = points,
		end = points.at(-1);
	const path = "M" + points.map(([x, y]) => x.toFixed(2) + " " + y.toFixed(2)).join(" L");
	if (dashed) {
		const marker = endpoint || points.length === 1 ? ring(end[0], end[1], color) : "";
		return `<path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="6 5"/>${marker}`;
	}
	const id = "fill-" + gradientId++;
	return `<g style="color:${color}"><linearGradient id="${id}" x2="0" y2="1">
 <stop stop-color="currentColor" stop-opacity="${
		mini ? 0.21 : 0.1
 }"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>
 <path fill="url(#${id})" d="${path} V${floor} H${start[0]} Z"/>
 <path d="${path}" fill="none" stroke="currentColor" stroke-width="${
		mini ? 1.5 : 1.85
	}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
 ${
		(mini || !endpoint) && points.length > 1
			? ""
			: `<circle cx="${end[0]}" cy="${end[1]}" r="7" opacity=".15"/><circle cx="${end[0]}" cy="${end[1]}" r="3.5"/>`
 }
 </g>`;
}

// Keep gaps when a particular metric is missing from several recorded runs.
function seriesPath(values, x, y, series, floor, mini, maxStep = 3) {
	const segments = [];
	let previous;
	values.forEach((v, i) => {
		if (!Number.isFinite(v)) return;
		if (previous === undefined || i - previous > maxStep || previous < series.starts?.[i]) segments.push([]);
		segments.at(-1).push([x(i), y(v)]);
		previous = i;
	});
	return segments.map((points, i) => line(points, series, floor, mini, i === segments.length - 1)).join("");
}

export function sparkline(series) {
	const { values } = series;
	const data = values.filter(Number.isFinite);
	if (data.length < 2) return "";
	const low = Math.min(...data),
		span = Math.max(...data) - low;
	const x = i => (i * 150) / (values.length - 1);
	const y = v => (span ? 47 - (42 * (v - low)) / span : 28);
	return `<svg aria-hidden="true" class="spark" viewBox="0 0 150 64" preserveAspectRatio="none">${seriesPath(
		values,
		x,
		y,
		series,
		64,
		true
	)}</svg>`;
}

function ticks(values, limit) {
	const min = Math.min(...values),
		max = Math.max(...values);
	const gap = (max - min || Math.abs(min) * 0.02 || 1) / limit;
	const base = 10 ** Math.floor(Math.log10(gap));
	const step = [1, 2, 2.5, 5, 10].find(n => n * base >= gap) * base;
	const first = Math.floor(min / step),
		last = Math.ceil(max / step);
	const pad = first === last ? 1 : 0;
	return Array.from({ length: last - first + 1 + 2 * pad }, (_, i) => (first + i - pad) * step);
}

const observer = new ResizeObserver(entries => entries.forEach(({ target }) => target.draw()));
export function clearCharts(container) {
	for (const plot of container.querySelectorAll(".plot")) observer.unobserve(plot);
	container.replaceChildren();
}

// Every series shares the same run indices, including commits with no result.
export function plot(container, runs, series, { relative = false, small = false, byCommit = false } = {}) {
	const changes = new Map();
	const rows = series.map(item => {
		let start = 0,
			base;
		const starts = [];
		const points = item.values.map((value, i) => {
			const policy = runs[i].hotCacheChanges?.[item.name];
			if (policy) {
				changes.set(i, policy === "clean" ? "Hot cache · clear dist" : "Hot cache · keep dist");
				start = i;
				base = undefined;
			}
			starts.push(start);
			if (Number.isFinite(value)) base ??= value;
			return relative ? change(base, value) : value;
		});
		return { ...item, points, starts };
	});
	const values = rows.flatMap(row => row.points.filter(Number.isFinite));
	if (!values.length) {
		container.insertAdjacentHTML(
			"beforeend",
			`<p class="empty">${relative ? "Relative change needs a non-zero baseline." : "No results in this range."}</p>`
		);
		return;
	}
	const unit = relative ? "%" : rows[0].unit;
	const maximum = Math.max(...values);
	let divisor = 1,
		suffix = unit;
	if (unit === "MB") {
		divisor = maximum >= 1e6 ? 1e6 : maximum >= 1e3 ? 1000 : 1;
		suffix = divisor === 1e6 ? "MB" : divisor === 1000 ? "KB" : "B";
	} else if (unit === "instructions") {
		divisor = 1e9;
		suffix = "G instr";
	} else if (unit === "ms" && maximum >= 10000) {
		divisor = 1000;
		suffix = "s";
	}
	const flatRate =
		!relative &&
		rows.every(row => /(?:^| )cache (hit|reuse) rate$/.test(row.metric)) &&
		Math.min(...values) === maximum;
	const scale = ticks(flatRate ? [0, 100] : values, small ? 3 : 6);
	const precision = Math.max(0, 1 - Math.floor(Math.log10((scale[1] - scale[0]) / divisor)));
	const labels = scale.map(value => Number((value / divisor).toFixed(precision)) + " " + suffix);
	const el = document.createElement("div");
	el.className = "plot";
	el.tabIndex = 0;
	el.setAttribute("aria-label", "Use arrow keys to inspect results and Enter to open a commit");
	el.innerHTML = '<svg aria-hidden="true"></svg><div class="tooltip" role="status" hidden></div>';
	container.append(el);
	const svg = el.querySelector("svg"),
		tip = el.lastElementChild;
	let left, width, x, y, cursor, index;
	function draw() {
		if (!el.clientWidth) return;
		left = Math.max(small ? 0 : 7, ...labels.map(label => label.length)) * (small ? 6 : 7) + 13;
		width = el.clientWidth - left - (small ? 8 : 18);
		const floor = el.clientHeight - (small ? 10 : 36);
		const top = changes.size && !small ? 31 : 12;
		x = i => left + width * (runs.length === 1 ? 0.5 : i / (runs.length - 1));
		y = v => floor - ((floor - top) * (v - scale[0])) / (scale.at(-1) - scale[0]);
		const columns = Math.min(runs.length, Math.max(2, Math.round((el.clientWidth - 80) / (byCommit ? 98 : 90))));
		const annual = !byCommit && Date.parse(runs.at(-1).date) - Date.parse(runs[0].date) >= 180 * 86400000;
		const grid = labels
			.map(
				(text, i) => `<line x1="${left}" x2="${left + width}" y1="${y(scale[i])}" y2="${y(scale[i])}" class="gridline"/>
 <text x="${left - 12}" y="${y(scale[i]) + 4}" text-anchor="end">${text}</text>`
			)
			.join("");
		const dates = Array.from({ length: columns }, (_, i) => {
			const pos = Math.round(((runs.length - 1) * i) / Math.max(1, columns - 1));
			const date = runs[pos].date;
			const text = byCommit
				? runs[pos].sha.slice(0, 7)
				: annual
				? dateLabel(date).split(" ")[0] + " " + date.slice(0, 4)
				: dateLabel(date);
			return `<text x="${x(pos)}" y="${floor + 28}" text-anchor="${
				pos === runs.length - 1 ? "end" : pos === 0 ? "start" : "middle"
			}">${text}</text>`;
		}).join("");
		const boundaries = Array.from(changes, ([i, label]) => {
			const px = x(i);
			const anchor = i < runs.length / 2 ? "start" : "end";
			const caption = small ? "" : `<text x="${px}" y="14" text-anchor="${anchor}">${label}</text>`;
			return `<g class="baseline">${caption}<line x1="${px}" x2="${px}" y1="${
				top - 6
			}" y2="${floor}" stroke="var(--apricot)" stroke-dasharray="4 3"/></g>`;
		}).join("");
		svg.innerHTML =
			grid +
			(small ? "" : dates) +
			boundaries +
			rows
				.map(row => {
					// Missing instruction samples must stay visible as gaps.
					const maxStep = row.unit === "instructions" ? 1 : !byCommit && row.metric === "size" ? Infinity : 3;
					return seriesPath(row.points, x, y, row, floor, small, maxStep);
				})
				.join("") +
			'<g class="cursor"></g>';
		cursor = svg.lastElementChild;
		hide();
	}
	function hide() {
		index = undefined;
		tip.hidden = true;
		cursor?.replaceChildren();
	}
	function inspect(i) {
		if (!cursor) draw();
		if (!cursor || i === index) return;
		index = i;
		const run = runs[i];
		const markers = [];
		const results = rows
			.map(row => {
				const v = row.points[i],
					raw = row.values[i];
				const delta = relative ? v : change(row.values.slice(row.starts[i], i).findLast(Number.isFinite), raw);
				if (Number.isFinite(v))
					markers.push(
						row.dashed
							? ring(x(i), y(v), row.color)
							: `<circle cx="${x(i)}" cy="${y(v)}" r="4.5" fill="${row.color}" stroke="#15171b" stroke-width="2"/>`
					);
				return `<div class="result" style="--color:${row.color}"><span class="dot"></span>${escapeText(row.label)}
 <strong>${measurement(raw, row.unit).join(" ")}${
					delta === undefined ? "" : ` (${delta > 0 ? "+" : ""}${delta.toFixed(2)}%)`
				}</strong></div>`;
			})
			.join("");
		cursor.innerHTML =
			`<path stroke="#89918a" stroke-dasharray="4 4" d="M${x(i)} 8 V${el.clientHeight - (small ? 9 : 35)}"/>` +
			markers.join("");
		tip.innerHTML = `<b>${dateLabel(run.date, true)}</b> ${
			run.sha ? `<a href="${commitLink(run.sha)}" target="_blank" rel="noopener">${run.sha.slice(0, 7)} ↗</a>` : ""
		}${changes.has(i) ? `<p>${changes.get(i)} · new baseline</p>` : ""}${results}
 ${run.description ? `<p>${escapeText(run.description)}</p>` : ""}<small>Change vs ${
			relative ? (changes.size ? "first matching" : "first") : "previous"
		} result${run.sha ? " · Click to open commit" : ""}</small>`;
		tip.hidden = false;
		tip.style.left =
			Math.max(
				0,
				Math.min(
					el.clientWidth - tip.offsetWidth,
					x(i) + tip.offsetWidth + 18 > el.clientWidth ? x(i) - tip.offsetWidth - 14 : x(i) + 14
				)
			) + "px";
		el.style.cursor = run.sha ? "pointer" : "crosshair";
	}
	function inspectPointer(e) {
		if (e.target.closest("a")) return;
		if (!cursor) draw();
		if (!cursor) return;
		inspect(
			Math.max(
				0,
				Math.min(
					runs.length - 1,
					Math.round(((e.clientX - el.getBoundingClientRect().left - left) / width) * (runs.length - 1))
				)
			)
		);
	}
	el.onpointermove = inspectPointer;
	el.onpointerdown = inspectPointer;
	el.onpointerleave = e => {
		if (e.pointerType !== "touch") hide();
	};
	el.onblur = hide;
	el.onclick = e => {
		if (e.pointerType === "touch" || e.target.closest("a")) return;
		const sha = runs[index]?.sha;
		if (sha) window.open(commitLink(sha), "_blank", "noopener");
	};
	el.onkeydown = e => {
		if (e.key === "Escape") hide();
		if (e.key === "Enter") el.click();
		if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
			e.preventDefault();
			inspect(
				index === undefined
					? runs.length - 1
					: Math.max(0, Math.min(runs.length - 1, index + (e.key === "ArrowLeft" ? -1 : 1)))
			);
		}
	};
	el.draw = draw;
	observer.observe(el);
}

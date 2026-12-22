import { cases, metrics, unit, runData } from "./data.js";
import { $, icon, colors, latest, modal, dateLabel, escapeText, commitControl } from "./ui.js";
import { measurement, badge, sparkline, clearCharts, plot } from "./chart.js";

const day = 86400000;
const metricNames = new Map([
	["stats", "Build time"],
	["exec", "Execution time"],
	["dist size", "Dist size"],
	["rss memory", "RSS memory"],
	["heap memory", "Heap memory"],
	["external memory", "External memory"],
	["array buffers memory", "Array buffers"],
]);
const configurations = [
	["react-10k", "React 10K", "10000", ""],
	["arco-pro", "Arco Pro", "arco-pro", ""],
	["threejs", "Three.js ×10", "threejs", "_10x"],
];

function rangeControl(allRuns, update) {
	const first = allRuns[0].date,
		last = allRuns.at(-1).date;
	const actions = $(".actions");
	actions.innerHTML = `<div id="range" role="group" aria-label="Date range">
 ${[7, 30, 90, 180, 365].map(n => `<button data-days="${n}" aria-label="Last ${n} days">${n}D</button>`).join("")}
 <button id="custom" aria-controls="dates" aria-expanded="false" title="Custom dates">${icon(
		"calendar"
 )}Custom</button></div>`;
	$(".intro").insertAdjacentHTML(
		"afterend",
		`<form id="dates" hidden>
 <label>From<input type="date" required min="${first}" max="${last}"></label>
 <label>To<input type="date" required min="${first}" max="${last}"></label>
 <button class="primary">Apply</button><div role="alert"></div></form>`
	);
	const form = $("#dates"),
		custom = $("#custom"),
		[start, end] = form.querySelectorAll("input");
	const buttons = actions.querySelectorAll("button");

	function showDates(open) {
		form.hidden = !open;
		custom.setAttribute("aria-expanded", open);
	}
	function apply(from, to, button) {
		for (const btn of buttons) btn.setAttribute("aria-pressed", btn === button);
		form.querySelector("[role=alert]").textContent = "";
		start.value = from;
		end.value = to;
		showDates(button === custom);
		// Filter by calendar date, then give each recorded run one slot on every chart.
		update(allRuns.filter(run => run.date >= from && run.date <= to));
	}
	for (const btn of actions.querySelectorAll("[data-days]")) {
		btn.onclick = () => {
			const from = new Date(Date.parse(last) - (Number(btn.dataset.days) - 1) * day).toISOString().slice(0, 10);
			apply(from < first ? first : from, last, btn);
		};
	}
	custom.onclick = () => {
		showDates(form.hidden);
		if (!form.hidden) start.focus();
	};
	form.onsubmit = e => {
		e.preventDefault();
		const days = (Date.parse(end.value) - Date.parse(start.value)) / day + 1;
		if (days < 1 || days > 365 || !allRuns.some(run => run.date >= start.value && run.date <= end.value)) {
			form.querySelector("[role=alert]").textContent = "Select 1–365 days with at least one build.";
			return;
		}
		apply(start.value, end.value, custom);
	};
	actions.querySelector('[data-days="180"]').click();
}

function item(name, label, color, metric = "stats") {
	return { name, label, color, metric, unit: unit(metric) };
}

function panel(group) {
	const { id, title, kind } = group;
	const label = kind ? title + " " + kind : title;
	const symbol = group.icon || "trend";
	const picker = group.metric
		? `<label class="metric-select"><select aria-label="${label} metric"></select>${icon("chevron")}</label>`
		: "";
	return `<section class="panel" id="${id}"><div class="row">
 <h2>${icon(symbol)}${title}${kind ? `<span class="kind">${kind}</span>` : ""}</h2>
 <div class="tools">${picker}<button class="expand" title="Expand chart" aria-label="Expand ${label}">${icon(
		"expand"
	)}</button></div></div>
 <div class="legend"></div><div class="charts"></div></section>`;
}

function updatePicker(group) {
	const picker = group.el.querySelector("select");
	if (!picker) return;
	if (group.output) {
		picker.replaceChildren(new Option("Dist size", "dist size"), new Option("HMR dist size", "hmr"));
		picker.value = group.output;
		picker.title = picker.selectedOptions[0].text;
		return;
	}
	const available = new Set();
	for (const series of group.items) {
		for (const file of series.files) {
			if (file) for (const key of Object.keys(file)) available.add(key);
		}
	}
	const names = new Set([...metricNames.keys(), ...Array.from(available).sort(), group.metric]);
	const options = [...names].filter(name => {
		if (name === group.metric) return true;
		if (available.size && !available.has(name)) return false;
		if (group.kind === "HMR") return name !== "dist size";
		if (group.kind === "Memory") return name.endsWith(" memory");
		return unit(name) !== "MB";
	});
	picker.replaceChildren(
		...options.map(name => {
			const label = group.kind === "HMR" && name === "stats" ? "Rebuild time" : metricNames.get(name);
			return new Option(label || name, name);
		})
	);
	picker.value = group.metric;
	picker.title = picker.selectedOptions[0].text;
}

function card(group, i, runs, byCommit, loading) {
	const production = group.items[1];
	const values = production.files.map(file => file?.stats);
	const result = values.findLast(Number.isFinite);
	const [value, suffix] = measurement(result, "ms");
	const first = runs[values.findIndex(Number.isFinite)];
	const crossesYear = first && first.date.slice(0, 4) !== runs.at(-1).date.slice(0, 4);
	const comparison =
		first && values.filter(Number.isFinite).length > 1
			? "vs " + (byCommit ? first.sha.slice(0, 7) : dateLabel(first.date, crossesYear))
			: "";
	const trend = { values, color: colors[i], unit: "ms" };
	return `<a class="card" href="#${group.id}" style="--color:${trend.color}">
 <div class="row"><h3><span class="dot"></span>${group.title} <span class="variant">Production</span></h3>${icon(
		"jump"
	)}</div>
 <div class="value">${value} <span>${suffix}</span></div>
 <div class="change">${first ? badge(trend) + " " + comparison : loading ? "Loading…" : "No results"}</div>
 ${sparkline(trend)}</a>`;
}

export function dashboard(allRuns, byCommit) {
	const casesToShow = configurations.map(([id, title, prefix, suffix]) => {
		const dev = prefix + "_development-mode" + suffix;
		const prod = prefix + "_production-mode" + suffix;
		const production = () => item(prod, "Production", colors[1]);
		const buildsWithSourceMap = () => [
			item(dev, "Development", colors[0]),
			production(),
			item(prod + "_source-map", "Prod + Source Map", colors[2]),
		];
		const hmr = () => item(dev + "_hmr", "Development · HMR", colors[0]);
		return [
			{ id, title, kind: "Build", metric: "stats", items: buildsWithSourceMap() },
			{ id: id + "-hmr", title, kind: "HMR", icon: "bolt", metric: "stats", items: [hmr()] },
			{
				id: id + "-size",
				title,
				kind: "Output size",
				icon: "package",
				metric: "dist size",
				output: "dist size",
				items: [production(), hmr()],
			},
			{ id: id + "-memory", title, kind: "Memory", icon: "memory", metric: "rss memory", items: buildsWithSourceMap() },
		];
	});
	const binaries = [
		{
			id: "release-size",
			title: "Release size",
			icon: "package",
			items: [item("rspack-build", "Release size", colors[3], "releaseSize")],
		},
		{ id: "ci-size", title: "CI size", icon: "package", items: [item("rspack-build", "CI size", colors[1], "size")] },
	];
	const comparison = { id: "comparison", title: "Custom comparison", items: [] };
	const groups = [...casesToShow.flat(), ...binaries, comparison];
	let runs,
		relative = false,
		version = 0,
		loading = false;

	$("#content").innerHTML = `<div id="cards"></div>
 <div class="row trends"><h2>Performance trends</h2>
 <div class="tools"><div class="switch" role="group" aria-label="Chart scale"><button aria-pressed="true">Absolute</button><button aria-pressed="false" title="Change from each series’ first result">Relative</button></div>
 <button class="primary" id="add">${icon("plus")}Add benchmark</button></div></div>
 <div id="errors" role="status"></div>
 ${panel(comparison)}
 <div id="performance">${casesToShow
		.map(
			(charts, i) =>
				`<div class="case-grid" role="group" aria-label="${charts[0].title}" style="--icon-color:${colors[i]}">${charts
					.map(panel)
					.join("")}</div>`
		)
		.join("")}</div>
 <div class="row trends"><h2>Binary size</h2></div>
 <div class="chart-pair" id="binary">${binaries.map(panel).join("")}</div>`;

	function renderLegend(group, legend, items) {
		if (binaries.includes(group)) {
			const [series] = items;
			const [value, suffix] = measurement(series.values.findLast(Number.isFinite), series.unit, true);
			legend.innerHTML = `<span class="latest-value" style="--color:${
				series.color
			}"><i class="dot"></i>${value} ${suffix}</span>${badge(series)}`;
			return;
		}
		const custom = group === comparison;

		legend.innerHTML = items
			.map(
				s => `<span class="key-item">
 <button class="plain toggle" aria-pressed="${!s.hidden}" style="--color:${s.color}">${escapeText(s.label)}</button>
 ${
		custom
			? `<button class="plain edit" title="Edit or remove benchmark" aria-label="Edit ${escapeText(s.label)}">${icon(
					"edit"
			  )}</button>`
			: ""
 }</span>`
			)
			.join("");
		legend.querySelectorAll(".toggle").forEach(
			(button, i) =>
				(button.onclick = () => {
					items[i].hidden = !items[i].hidden;
					draw(group);
					legend.querySelectorAll(".toggle")[i].focus({ preventScroll: true });
				})
		);
		legend.querySelectorAll(".edit").forEach((button, i) => (button.onclick = () => edit(items[i])));
	}
	function draw(group) {
		const { el } = group;
		const items = group.output
			? group.items.filter(s => s.name.endsWith("_hmr") === (group.output === "hmr"))
			: group.items;
		el.hidden = !items.length;
		const legend = el.querySelector(".legend"),
			charts = el.querySelector(".charts");
		clearCharts(charts);
		if (!items.length) return;
		for (const s of items) {
			s.metric = group.metric || s.metric;
			s.unit = unit(s.metric);
			s.values = s.files.map(file => file?.[s.metric]);
		}
		renderLegend(group, legend, items);
		const visible = items.filter(s => !s.hidden);
		if (!visible.length) {
			charts.innerHTML = '<p class="empty">Select a series to show its trend.</p>';
			return;
		}
		if (loading && !visible.some(s => s.values.some(Number.isFinite))) {
			charts.innerHTML = '<p class="empty">Loading results…</p>';
			return;
		}
		// Only compare different units on a common scale when normalized.
		const sets = relative
			? [visible]
			: [...new Set(visible.map(s => s.unit))].map(unit => visible.filter(s => s.unit === unit));
		for (const set of sets) plot(charts, runs, set, { byCommit, relative });
	}

	for (const group of groups) {
		const el = $("#" + group.id);
		group.el = el;
		const picker = el.querySelector("select");
		if (picker)
			picker.onchange = () => {
				if (group.output) group.output = picker.value;
				else group.metric = picker.value;
				picker.title = picker.selectedOptions[0].text;
				draw(group);
			};
		const btn = el.querySelector(".expand");
		btn.onclick = () => {
			const expanded = el.classList.toggle("expanded");
			document.body.classList.toggle("locked", expanded);
			btn.innerHTML = icon(expanded ? "close" : "expand");
			btn.title = expanded ? "Close" : "Expand chart";
			btn.setAttribute("aria-label", [btn.title, group.title, group.kind].filter(Boolean).join(" "));
		};
	}
	document.addEventListener("keydown", e => {
		if (e.key === "Escape" && !$("dialog[open]")) $(".expanded .expand")?.click();
	});
	document.querySelectorAll(".switch button").forEach(
		(button, i) =>
			(button.onclick = () => {
				relative = Boolean(i);
				for (const option of button.parentElement.children) option.setAttribute("aria-pressed", option === button);
				groups.forEach(draw);
			})
	);

	function render() {
		$("#cards").innerHTML = casesToShow.map(([build], i) => card(build, i, runs, byCommit, loading)).join("");
		if (byCommit) {
			const last = runs.findLast((run, i) =>
				casesToShow.some(([build]) => build.items.some(s => Number.isFinite(s.files[i]?.stats)))
			);
			latest(last || runs.at(-1), true, last ? "Latest result" : "Latest commit");
		} else latest(runs.at(-1), false, runs.at(-1) === allRuns.at(-1) ? "Latest run" : "Last run in range");
		for (const group of groups) {
			if (!loading || !group.el.querySelector("option")) updatePicker(group);
			draw(group);
		}
	}
	function edit(current) {
		const series = comparison.items;
		const available = byCommit
			? cases
			: [...new Set(runs.flatMap(run => [...run.names]))].filter(name => name !== "rspack-build").sort();
		const dialog = modal(
			current ? "Edit benchmark" : "Add benchmark",
			`<form>
 <label>Benchmark<select id="case"></select></label><label>Metric<select id="metric"></select></label>
 <div class="row">${current ? '<button type="button" class="remove">Remove</button>' : ""}
 <button class="primary">${current ? "Save changes" : "Add benchmark"}</button></div></form>`
		);
		const select = dialog.querySelector("#case"),
			metric = dialog.querySelector("#metric"),
			submit = dialog.querySelector(".primary");
		const validate = () => {
			submit.disabled = series.some(s => s !== current && s.name === select.value && s.metric === metric.value);
		};
		const names = current && !available.includes(current.name) ? [current.name, ...available] : available;
		for (const name of names) select.add(new Option(name, name));
		select.value =
			current?.name ||
			names.find(n => n === "arco-pro_development-mode" && !series.some(s => s.name === n)) ||
			names.find(n => !series.some(s => s.name === n)) ||
			names[0];
		async function populate() {
			const name = select.value;
			const list = new Set(metrics);
			function fill(selected) {
				metric.replaceChildren(...[...list].map(m => new Option(m, m)));
				metric.value = selected;
				validate();
			}
			if (current) list.add(current.metric);
			fill(current?.metric || "stats");
			const samples = byCommit ? runs.slice(-12) : runs.filter(run => run.names.has(name)).slice(-2);
			const files = await Promise.all(samples.map(run => runData(run, name).catch(() => ({}))));
			if (name !== select.value || !dialog.open) return;
			const found = new Set(files.flatMap(file => Object.keys(file)));
			if (found.size) {
				list.clear();
				list.add("stats");
				for (const key of [...found].sort()) list.add(key);
				if (current?.name === name) list.add(current.metric);
				list.add(metric.value);
			}
			fill(metric.value);
		}
		select.onchange = populate;
		metric.onchange = validate;
		populate();
		if (current)
			dialog.querySelector(".remove").onclick = () => {
				series.splice(series.indexOf(current), 1);
				dialog.close();
				if (!series.length && comparison.el.classList.contains("expanded"))
					comparison.el.querySelector(".expand").click();
				draw(comparison);
			};
		dialog.querySelector("form").onsubmit = e => {
			e.preventDefault();
			const color =
				current?.color || colors.find(c => !series.some(s => s.color === c)) || `hsl(${series.length * 137} 50% 70%)`;
			const next = item(select.value, select.value + " · " + metric.value, color, metric.value);
			if (current) series.splice(series.indexOf(current), 1, next);
			else series.push(next);
			dialog.close();
			load(runs);
			comparison.el.scrollIntoView({ block: "nearest" });
		};
	}
	$("#add").onclick = () => edit();
	async function load(selection) {
		const request = ++version;
		const started = performance.now();
		loading = true;
		// Share run data across panels while keeping metric and series selection local.
		const sources = new Map();
		for (const group of groups) {
			for (const s of group.items) {
				if (!sources.has(s.name))
					sources.set(s.name, selection === runs && s.files ? s.files : Array(selection.length).fill(null));
				s.files = sources.get(s.name);
			}
		}
		const items = [...sources];
		runs = selection;
		const status = $("#errors");
		status.replaceChildren();
		render();
		let failed = false;
		// Work newest-first in short batches so changing ranges promptly stops
		// obsolete requests. Changing the metric only reads the loaded files.
		const indices = selection.map((_, i) => i).reverse();
		for (let offset = 0; offset < indices.length; offset += 10) {
			await Promise.all(
				indices.slice(offset, offset + 10).flatMap(i =>
					items.map(async ([name, files]) => {
						if (files[i]) return;
						try {
							const file = await runData(selection[i], name);
							if (request === version) files[i] = file;
						} catch {
							failed = true;
						}
					})
				)
			);
			if (request !== version) return;
			if (offset + 10 < indices.length && performance.now() - started > 120) {
				status.textContent = "Loading results · " + (offset + 10) + " / " + indices.length;
				if (offset === 0 || offset % 50 === 0) render();
			}
		}
		loading = false;
		status.replaceChildren();
		if (failed) {
			status.innerHTML = "Some results could not be loaded. <button>Retry</button>";
			status.querySelector("button").onclick = () => load(runs);
		}
		render();
	}
	if (byCommit) {
		commitControl();
		load(allRuns);
	} else rangeControl(allRuns, load);
}

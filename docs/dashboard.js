import { metadata, metrics, unit } from "./data.js";
import { $, icon, colors, latest, modal, dateLabel, escapeText, commitControl } from "./ui.js";
import { measurement, badge, sparkline, clearCharts, plot } from "./chart.js";

const day = 86400000;

function visibleItems(group) {
	if (group.output) return group.items.filter(s => s.name.endsWith("_hmr") === (group.output === "hmr"));
	if (!group.cacheRates) return group.items;
	const rates = group.cacheRates.get(group.metric);
	if (rates) return rates.items;
	const mode = cacheModes[group.metric];
	if (mode === "all") return group.items;
	return group.items.filter(s => s.mode && (mode === "both" || mode === s.mode));
}

const metricNames = new Map([
	["stats", "Build time"],
	["build instructions", "Build instructions"],
	["exec", "Execution time"],
	["hot cache speedup", "Hot cache speedup"],
	["cold cache overhead", "Cold cache overhead"],
	["cache size", "Cache size"],
	["rspack.cache.store cache", "Store time"],
	["rspack.cache.open cache database", "Open time"],
	["rspack.cache.validate cache database", "Validation time"],
	["rspack.cache.check build dependencies", "Check dependencies"],
	["rspack.cache.resolve build dependencies", "Resolve dependencies"],
	["rspack.cache.snapshot build dependencies", "Snapshot dependencies"],
	["rspack.cache/loader.open cache database", "Open loader cache"],
	["rss memory overhead", "RSS overhead"],
	["dist size", "Dist size"],
	["rss memory", "RSS memory"],
	["peak rss memory", "Peak RSS memory"],
	["heap memory", "Heap memory"],
	["external memory", "External memory"],
	["array buffers memory", "Array buffers"],
]);
const configurations = [
	["react-dashboard", "React Dashboard", "react-dashboard", ""],
	["react-10k", "React 10K", "10000", ""],
	["threejs", "Three.js ×10", "threejs", "_10x"],
];

async function rangeControl(allRuns, update) {
	let dailyRuns = allRuns;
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
	const buttons = [...actions.querySelectorAll("button")];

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

		const url = new URL(location.href);
		if (button === custom) {
			url.searchParams.delete("days");
			url.searchParams.set("from", from);
			url.searchParams.set("to", to);
		} else {
			url.searchParams.delete("from");
			url.searchParams.delete("to");
			url.searchParams.set("days", button.dataset.days);
		}
		history.replaceState(history.state, "", url);

		// Filter by calendar date, then give each recorded run one slot on every chart.
		update(dailyRuns.filter(run => run.date >= from && run.date <= to));
	}
	for (const btn of actions.querySelectorAll("[data-days]")) {
		btn.onclick = () => {
			const from = new Date(Date.parse(last) - (Number(btn.dataset.days) - 1) * day).toISOString().slice(0, 10);
			apply(from < first ? first : from, last, btn);
		};
	}
	async function loadHistory() {
		try {
			const { runs } = await metadata("daily");
			dailyRuns = [...runs.filter(run => run.date < first), ...allRuns];
			form.querySelector("[role=alert]").textContent = "";
			start.min = end.min = dailyRuns[0].date;
			return true;
		} catch {
			form.querySelector("[role=alert]").textContent = "Older dates unavailable. Reopen Custom to retry.";
			return false;
		}
	}
	custom.onclick = () => {
		showDates(form.hidden);
		if (form.hidden) return;
		start.focus();
		loadHistory();
	};
	function applyCustom() {
		const days = (end.valueAsNumber - start.valueAsNumber) / day + 1;
		if (!form.checkValidity() || days < 1 || days > 365) return false;
		if (!dailyRuns.some(run => run.date >= start.value && run.date <= end.value)) return false;
		apply(start.value, end.value, custom);
		return true;
	}
	form.onsubmit = e => {
		e.preventDefault();
		if (!applyCustom()) {
			form.querySelector("[role=alert]").textContent = "Select 1–365 days with at least one build.";
		}
	};

	const params = new URLSearchParams(location.search);
	start.value = params.get("from") || "";
	end.value = params.get("to") || "";
	if (start.value && end.value) {
		const olderDates = loadHistory();
		if (start.value < first) {
			const loaded = await olderDates;
			// A preset selected while metadata was loading takes precedence.
			if (actions.querySelector('[aria-pressed="true"]')) return;
			if (!loaded) throw Error("Could not load older dates.");
		}
		if (applyCustom()) return;
	}
	const preset = buttons.find(btn => btn.dataset.days === params.get("days"));
	(preset || actions.querySelector('[data-days="30"]')).click();
}

function item(name, label, color, metric = "stats") {
	return { name, label, color, metric, unit: unit(metric) };
}

const cacheMetricGroups = {
	Performance: {
		exec: "all",
		stats: "all",
		"hot cache speedup": "hot",
		"cold cache overhead": "cold",
	},
	Cost: {
		"cache size": "both",
		"rspack.cache.store cache": "both",
		"rspack.cache.open cache database": "both",
		"rspack.cache.validate cache database": "hot",
		"rspack.cache.check build dependencies": "hot",
		"rspack.cache.resolve build dependencies": "cold",
		"rspack.cache.snapshot build dependencies": "cold",
		"rspack.cache/loader.open cache database": "both",
		"rss memory": "all",
		"rss memory overhead": "both",
	},
};
const cacheModes = Object.assign({}, ...Object.values(cacheMetricGroups));
const cacheStageNames = new Map([
	["Compiler/metadata", "Compiler metadata"],
	["Compilation/modules", "Module build"],
	["Compilation/codeGeneration", "Code generation"],
	["LoaderRunner", "Loader"],
	["Resolver", "Resolver"],
	["Resolver|normal", "Module resolver"],
	["Resolver|loader", "Loader resolver"],
	["rspack.SwcJsMinimizerRspackPlugin", "JS minification"],
	["rspack.SourceMapDevToolPlugin", "Source map"],
	["rspack.LazyCompilationPlugin", "Lazy compilation"],
]);

function cachePanel(data, id, title, prod, wide) {
	const cold = prod + "_persistent-cold";
	const hot = prod + "_persistent-hot";
	if (![cold, hot].some(name => data.hasMetric(name, "exec") || data.hasMetric(name, "stats"))) return;
	const cacheRates = new Map();
	for (const stage of ["", ...(data.cacheStages[hot] || [])]) {
		const prefix = stage ? stage + " cache" : "cache";
		cacheRates.set(prefix, {
			label: stage ? cacheStageNames.get(stage) || stage : "Overall",
			items: [
				item(hot, "Hot · Hit rate", colors[0], prefix + " hit rate"),
				{ ...item(hot, "Hot · Reuse rate", colors[1], prefix + " reuse rate"), dashed: true },
			],
		});
	}
	return {
		id: id + "-persistent-cache",
		title,
		kind: "Persistent cache",
		className: wide ? "cache-panel wide" : "cache-panel",
		items: [
			item(prod, "No cache", colors[1]),
			{ ...item(cold, "Cold cache", colors[2]), mode: "cold" },
			{ ...item(hot, "Hot cache", colors[0]), mode: "hot" },
		],
		metric: "exec",
		cacheRates,
	};
}

function panel(group) {
	const { id, title, kind } = group;
	const label = kind ? title + " " + kind : title;
	const symbol = group.icon || "trend";
	const picker = group.metric
		? `<label class="metric-select"><select aria-label="${label} metric"></select>${icon("chevron")}</label>`
		: "";
	return `<section class="panel${group.className ? " " + group.className : ""}" id="${id}"><div class="row">
 <h2>${icon(symbol)}${title}${kind ? `<span class="kind">${kind}</span>` : ""}</h2>
 <div class="tools">${picker}<button class="expand" title="Expand chart" aria-label="Expand ${label}">${icon(
		"expand"
	)}</button></div></div>
 <div class="legend"></div><div class="charts"></div></section>`;
}

function optionGroup(label, options) {
	const section = document.createElement("optgroup");
	section.label = label;
	section.append(...options);
	return section;
}

function updatePicker(group, catalog) {
	const picker = group.el.querySelector("select");
	if (!picker) return;
	const option = name => {
		const label = group.kind === "HMR" && name === "stats" ? "Rebuild time" : metricNames.get(name);
		return new Option(label || name, name);
	};
	if (group.output) {
		picker.replaceChildren(new Option("Dist size", "dist size"), new Option("HMR dist size", "hmr"));
	} else if (group.cacheRates) {
		const groups = Object.entries(cacheMetricGroups).map(([label, modes]) =>
			optionGroup(label, Object.keys(modes).map(option))
		);
		const rates = Array.from(group.cacheRates, ([key, { label }]) => new Option(label, key));
		picker.replaceChildren(...groups, optionGroup("Effectiveness", rates));
	} else {
		picker.replaceChildren(...availableMetrics(group, catalog).map(option));
	}
	picker.value = group.output || group.metric;
	picker.title = picker.selectedOptions[0].text;
}

function availableMetrics(group, catalog) {
	const available = new Set(catalog ? group.items.flatMap(s => catalog[s.name] || []) : metrics);
	const names = new Set([...metricNames.keys(), ...Array.from(available).sort(), group.metric]);
	return [...names].filter(name => {
		if (name === group.metric) return true;
		if (name === "build instructions" || name === "cache hit rate" || name === "cache reuse rate") return false;
		if (available.size && !available.has(name)) return false;
		if (group.kind === "HMR") return name !== "dist size";
		if (group.kind === "Memory") return name.endsWith(" memory");
		return unit(name) !== "MB";
	});
}

function card(group, i, runs, byCommit) {
	const values = group.items[1].stats;
	const start = values.findIndex(Number.isFinite);
	const end = values.findLastIndex(Number.isFinite);
	const [value, suffix] = measurement(values[end], "ms");
	const first = runs[start];
	const crossesYear = first && first.date.slice(0, 4) !== runs.at(-1).date.slice(0, 4);
	const comparison =
		start !== end ? "vs " + (byCommit ? first.sha.slice(0, 7) : dateLabel(first.date, crossesYear)) : "";
	const trend = { values, color: colors[i], unit: "ms" };
	return `<a class="card" href="#${group.id}" style="--color:${trend.color}">
 <div class="row"><h3><span class="dot"></span>${group.title} <span class="variant">Production</span></h3>${icon(
		"jump"
	)}</div>
 <div class="value">${value} <span>${suffix}</span></div>
 <div class="change">${first ? badge(trend, start, end) + " " + comparison : "No results"}</div>
 ${sparkline(trend)}</a>`;
}

export function dashboard(data) {
	const { runs: allRuns, byCommit } = data;
	const kind = byCommit ? "commits" : "daily";
	const casesToShow = configurations.map(([id, title, prefix, suffix]) => {
		const dev = prefix + "_development-mode" + suffix;
		const prod = prefix + "_production-mode" + suffix;
		const production = metric => item(prod, "Production", colors[1], metric);
		const buildsWithSourceMap = () => [
			item(dev, "Development", colors[0]),
			production(),
			item(prod + "_source-map", "Prod + Source Map", colors[2]),
		];
		const hmr = () => item(dev + "_hmr", "Development · HMR", colors[0]);
		const charts = [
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
		const hasInstructions = !byCommit && data.hasMetric(prod, "build instructions");
		if (hasInstructions) {
			charts.push({
				id: id + "-instructions",
				title,
				kind: metricNames.get("build instructions"),
				items: [production("build instructions")],
			});
		}
		const cache = cachePanel(data, id, title, prod, !hasInstructions);
		if (cache) charts.push(cache);
		return charts;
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
	let runs = allRuns,
		relative = false,
		loading = false,
		version = 0,
		catalog;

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
		if (group !== comparison && !group.metric) {
			const [series] = items;
			const label = series.label === group.title ? "" : escapeText(series.label) + " ";
			const [value, suffix] = measurement(series.values.findLast(Number.isFinite), series.unit);
			legend.innerHTML = `<span class="latest-value" style="--color:${
				series.color
			}"><i class="dot"></i>${label}${value} ${suffix}</span>${badge(series)}`;
			return;
		}
		const custom = group === comparison;

		legend.innerHTML = items
			.map(
				s => `<span class="key-item">
 <button class="plain toggle${s.dashed ? " dashed" : ""}" aria-pressed="${!s.hidden}" style="--color:${
					s.color
				}">${escapeText(s.label)}</button>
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
		if (loading) return;
		const { el } = group;
		const items = visibleItems(group);
		el.hidden = !items.length;
		const legend = el.querySelector(".legend"),
			charts = el.querySelector(".charts");
		clearCharts(charts);
		if (!items.length) return;
		renderLegend(group, legend, items);
		const visible = items.filter(s => !s.hidden);
		if (!visible.length) {
			charts.innerHTML = '<p class="empty">Select a series to show its trend.</p>';
			return;
		}
		// Only compare different units on a common scale when normalized.
		const sets = relative
			? [visible]
			: [...new Set(visible.map(s => s.unit))].map(unit => visible.filter(s => s.unit === unit));
		for (const set of sets) plot(charts, runs, set, { byCommit, relative });
	}

	// Keep the full catalog off the initial request path.
	async function loadCatalog() {
		const { metrics } = await metadata(kind);
		if (!catalog) {
			catalog = metrics;
			for (const group of groups) updatePicker(group, catalog);
		}
		return catalog;
	}

	for (const group of groups) {
		const el = $("#" + group.id);
		group.el = el;
		group.defaultMetric = group.metric;
		const picker = el.querySelector("select");
		if (picker) {
			updatePicker(group);
			if (!group.output && !group.cacheRates) {
				picker.onfocus = async () => {
					if (catalog) return;
					try {
						await loadCatalog();
					} catch {
						// The built-in metric list remains usable if the catalog is unavailable.
					}
				};
			}
			picker.onchange = () => {
				if (group.output) group.output = picker.value;
				else group.metric = picker.value;
				if (group.cacheRates) {
					const items = visibleItems(group);
					if (items.every(s => s.hidden)) {
						for (const series of items) series.hidden = false;
					}
				}
				picker.title = picker.selectedOptions[0].text;
				load(runs);
			};
		}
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
		$("#cards").innerHTML = casesToShow.map(([build], i) => card(build, i, runs, byCommit)).join("");
		if (byCommit) {
			const last = runs.findLast((run, i) =>
				casesToShow.some(([build]) => build.items.some(s => Number.isFinite(s.stats[i])))
			);
			latest(last || runs.at(-1), true, last ? "Latest result" : "Latest commit");
		} else latest(runs.at(-1), false, runs.at(-1).date === allRuns.at(-1).date ? "Latest run" : "Last run in range");
		groups.forEach(draw);
	}
	async function edit(current) {
		const series = comparison.items;
		const status = $("#errors");
		status.textContent = "Loading benchmarks…";
		let options;
		try {
			options = await loadCatalog();
		} catch {
			status.innerHTML = "Could not load benchmarks. <button>Retry</button>";
			status.querySelector("button").onclick = () => edit(current);
			return;
		}
		status.replaceChildren();
		const names = Object.keys(options).filter(name => name !== "rspack-build");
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
		for (const name of names) select.add(new Option(name, name));
		select.value =
			current?.name ||
			names.find(n => n === "react-dashboard_development-mode" && !series.some(s => s.name === n)) ||
			names.find(n => !series.some(s => s.name === n)) ||
			names[0];
		function populate() {
			const list = new Set(["stats", ...options[select.value]]);
			const selected = metric.value || current?.metric;
			metric.replaceChildren(...[...list].map(m => new Option(m === "build instructions" ? metricNames.get(m) : m, m)));
			metric.value = list.has(selected) ? selected : "stats";
			validate();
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
				load(runs);
			};
		dialog.querySelector("form").onsubmit = e => {
			e.preventDefault();
			const color =
				current?.color || colors.find(c => !series.some(s => s.color === c)) || `hsl(${series.length * 137} 50% 70%)`;
			const next = item(select.value, select.value + " · " + metric.value, color, metric.value);
			if (current) series.splice(series.indexOf(current), 1, next);
			else series.push(next);
			dialog.close();
			load(runs).then(() => comparison.el.scrollIntoView({ block: "nearest" }));
		};
	}
	$("#add").onclick = () => edit();
	async function load(selection) {
		const request = ++version;
		loading = true;
		runs = selection;
		const status = $("#errors");
		status.textContent = "Loading results…";
		let failed = false;
		async function values(name, metric, options) {
			try {
				return await data.values(selection, name, metric, options);
			} catch {
				failed = true;
				return Array(selection.length).fill(null);
			}
		}

		async function loadSeries(group, series) {
			const metric = group.cacheRates?.has(group.metric) ? series.metric : group.metric || series.metric;
			const column = values(series.name, metric, {
				comparison: group === comparison,
				extra: group.metric !== group.defaultMetric || group.output === "hmr" || group.kind === "Persistent cache",
			});
			// The summary cards always show build time, even after changing the chart metric.
			const stats = group.kind === "Build" && metric !== "stats" ? values(series.name, "stats") : column;
			const [result, buildTimes] = await Promise.all([column, stats]);
			if (request !== version) return;
			series.metric = metric;
			series.unit = unit(metric);
			series.values = result;
			if (group.kind === "Build") series.stats = buildTimes;
		}
		await Promise.all(groups.flatMap(group => visibleItems(group).map(series => loadSeries(group, series))));
		if (request !== version) return;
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
	} else return rangeControl(allRuns, load);
}

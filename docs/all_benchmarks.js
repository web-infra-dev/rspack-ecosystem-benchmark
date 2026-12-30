import { count, details, metadata, unit } from "./data.js";
import { $, icon, colors, latest, escapeText, commitControl, shell, showError } from "./ui.js";
import { measurement, badge, plot, clearCharts } from "./chart.js";

shell("all");
commitControl();

function browse({ runs: commits, metrics }) {
	const runs = commits.slice(-count);
	latest(runs.at(-1), true);
	const groups = new Set(["rspack-build", "10000_development-mode", ...Object.keys(metrics)]);
	const palette = { ms: colors[0], MB: colors[3], "%": colors[2], "×": colors[1] };
	$("#content").innerHTML = `
 <div class="filters">
 <select aria-label="Filter benchmarks"><option value="">All benchmark groups</option></select>
 <label>${icon("search")}<input type="search" aria-label="Search metrics" placeholder="Search metrics"/></label>
 <div class="key">${Object.entries({ ms: "Time", MB: "Size / memory", "%": "Ratio", "×": "Speedup" })
		.map(([k, v]) => `<span style="--color:${palette[k]}"><i class="dot"></i>${v}</span>`)
		.join("")}</div>
 </div>
 <div id="groups"></div><p id="no-results" class="empty" hidden>No results for these commits.</p>`;
	const select = $(".filters select"),
		search = $(".filters input");
	const viewer = new IntersectionObserver(
		entries => {
			for (const { target, isIntersecting } of entries) {
				if (!isIntersecting) continue;
				viewer.unobserve(target);
				load(target);
			}
		},
		{ rootMargin: "400px" }
	);
	const charts = new IntersectionObserver(
		entries => {
			for (const { target, isIntersecting } of entries) {
				if (isIntersecting) plot(target, runs, [target.series], { small: true, byCommit: true });
				else clearCharts(target);
			}
		},
		{ rootMargin: "200px" }
	);

	function filter(section) {
		const query = search.value.trim().toLowerCase();
		let count = 0;
		for (const cell of section.querySelectorAll("article")) {
			cell.hidden = !cell.dataset.metric.toLowerCase().includes(query);
			if (!cell.hidden) count++;
		}
		section.querySelector("small").textContent = count + (count === 1 ? " metric" : " metrics");
		section.querySelector(".empty").hidden = count > 0;
	}
	async function load(section) {
		const name = section.dataset.name;
		try {
			const file = await details("commits", name);
			const columns = new Map();
			for (const metric of file.metrics) {
				const values = file.values(runs, metric);
				if (values.some(Number.isFinite)) columns.set(metric, values);
			}
			const grid = section.querySelector(".grid");
			if (!columns.size) {
				section.dataset.empty = "true";
				section.hidden = section.id !== select.value;
				if (!$("#groups section:not([hidden])")) $("#no-results").hidden = false;
			}
			section.querySelector(".empty").textContent = columns.size
				? "No matching metrics."
				: "No results for these commits.";
			const ordered =
				name === "rspack-build" ? ["releaseSize", "size"].filter(key => columns.has(key)) : columns.keys();
			for (const metric of ordered) {
				const values = columns.get(metric);
				const axis = unit(metric),
					color = palette[axis];
				const label = metric === "size" ? "CI size" : metric === "releaseSize" ? "Release size" : metric;
				const series = { name, values, unit: axis, color, label, metric };
				const cell = document.createElement("article");
				cell.dataset.metric = label;
				cell.className = "card";
				const last = values.findLastIndex(Number.isFinite);
				const start = runs.findLastIndex((run, i) => i <= last && run.hotCacheChanges?.[name]);
				const first = values.findIndex((value, i) => i >= start && Number.isFinite(value));
				cell.title = runs[last].sha.slice(0, 7) + " vs " + runs[first].sha.slice(0, 7);
				cell.style.setProperty("--color", color);
				cell.innerHTML = `<h3><i class="dot"></i>${escapeText(label)}</h3><div class="stat">${measurement(
					values[last],
					axis
				).join(" ")} ${badge({ ...series, values: values.slice(first) })}</div><div class="mini"></div>`;
				grid.append(cell);
				const chart = cell.querySelector(".mini");
				chart.series = series;
				charts.observe(chart);
			}
			filter(section);
		} catch {
			section.querySelector("small").textContent = "";
			section.querySelector(".empty").innerHTML = "Could not fetch results. <button>Retry</button>";
			section.querySelector("button").onclick = () => load(section);
		} finally {
			section.removeAttribute("aria-busy");
		}
	}
	for (const name of groups) {
		if (!metrics[name]) continue;
		const section = document.createElement("section");
		section.id = "group-" + (name === "rspack-build" ? "binary-size" : name.replace(/[^a-z0-9]+/gi, "-"));
		const label = name === "rspack-build" ? "Binary size" : name;
		section.dataset.name = name;
		section.setAttribute("aria-busy", "true");
		section.innerHTML = `<h2>${escapeText(
			label
		)} <small>Loading…</small></h2><div class="grid"></div><p class="empty"></p>`;
		$("#groups").append(section);
		select.add(new Option(label, section.id));
		viewer.observe(section);
	}
	function filterGroups() {
		const target = document.getElementById(location.hash.slice(1));
		select.value = target?.dataset.name ? target.id : "";
		for (const section of document.querySelectorAll("#groups section")) {
			section.hidden = select.value ? section.id !== select.value : !!section.dataset.empty;
		}
		$("#no-results").hidden = !!$("#groups section:not([hidden])");
		window.scrollTo(0, 0);
	}
	select.onchange = () => {
		history.pushState(null, "", location.pathname + location.search + (select.value ? "#" + select.value : ""));
		filterGroups();
	};
	window.addEventListener("hashchange", filterGroups);
	filterGroups();
	search.oninput = () => {
		for (const section of document.querySelectorAll("#groups section")) {
			if (section.querySelector("article")) filter(section);
		}
	};
}

metadata("commits").then(browse).catch(showError);

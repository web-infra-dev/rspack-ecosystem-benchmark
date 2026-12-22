import { count } from "./data.js";

const paths = {
	calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18",
	commit: "M2 12h5m10 0h5M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0",
	grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
	plus: "M12 4v16M4 12h16",
	chevron: "m6 9 6 6 6-6",
	jump: "M5 12h14m-6-6 6 6-6 6",
	close: "M6 6l12 12M6 18 18 6",
	external: "M5 19 19 5M6 5h13v13",
	expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
	memory: "M3 5h18v12H3zM6 9v4m4-4v4m4-4v4m4-4v4M6 17v3m4-3v3m4-3v3m4-3v3",
	bolt: "M13 2 4 14h7l-1 8 10-13h-8l1-7Z",
	trend: "M2 12h5l3-9 4 18 3-9h5",
	package: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5",
	down: "M5 5l14 14M6 19h13V6",
	edit: "m15 5 4 4M3 21l5-1L21 7q1-1 0-2l-2-2q-1-1-2 0L4 16z",
	search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6",
};
export function icon(name) {
	return `<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
export const $ = selector => document.querySelector(selector);
export const escapeText = text =>
	String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export const colors = ["sage", "blue", "lavender", "apricot", "rose", "teal", "sand"].map(name => `var(--${name})`);
export const dateLabel = (date, year = false) =>
	new Date(date + "T00:00:00Z").toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		year: year ? "numeric" : undefined,
		timeZone: "UTC",
	});
export const commitLink = sha => "https://github.com/web-infra-dev/rspack/commit/" + sha;

export function shell(page) {
	const pages = [
		["date", "calendar", "index", "By date"],
		["commit", "commit", "by_commits", "By commit"],
		["all", "grid", "all_benchmarks", "All benchmarks"],
	];
	document.body.innerHTML = `
 <header><div class="wrap">
 <a class="brand" href="./"><img width="38" height="38" alt="" src="./rspack.png"/>Rspack <span>Benchmarks</span></a>
 <nav>${pages
		.map(
			([id, symbol, path, text]) =>
				`<a href="./${path}.html${id !== "date" && location.search ? "?per_page=" + count : ""}" ${
					page === id ? 'aria-current="page"' : ""
				}>${icon(symbol)}${text}</a>`
		)
		.join("")}</nav>
 <a class="github" aria-label="GitHub repository" href="https://github.com/web-infra-dev/rspack-ecosystem-benchmark" target="_blank" rel="noopener">
 <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.37.5 0 5.87 0 12.5c0 5.3 3.44 9.8 8.2 11.39.6.11.82-.26.82-.58v-2.24c-3.34.73-4.04-1.41-4.04-1.41-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.21.09 1.84 1.24 1.84 1.24 1.07 1.84 2.8 1.31 3.49 1 .11-.78.42-1.31.76-1.61-2.66-.31-5.46-1.34-5.46-5.94 0-1.31.47-2.39 1.24-3.23-.13-.3-.54-1.52.11-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.92 1.23 3.23 0 4.61-2.8 5.63-5.47 5.93.43.37.82 1.1.82 2.23v3.29c0 .32.22.7.83.58A12 12 0 0 0 24 12.5C24 5.87 18.63.5 12 .5Z"/></svg><span>GitHub</span>${icon(
		"external"
 )}</a>
 </div></header>
 <div class="terrain" aria-hidden="true"></div>
 <main class="wrap">
 <div class="intro"><div><h1>${
		page === "all" ? "All benchmarks" : page === "commit" ? "Commit performance" : "Performance overview"
 }</h1>
 <div id="latest" role="status">Loading ${page === "date" ? "daily builds" : "commits"}…</div></div>
 <div class="actions"></div></div>
 <div id="content"></div>
 </main>`;
	// A ribbon of contour lines behind the page heading.
	$(
		".terrain"
	).innerHTML = `<svg viewBox="0 0 1000 260" fill="none" stroke="currentColor" stroke-width="0.85">${Array.from(
		{ length: 39 },
		(_, i) =>
			`<path d="M0 ${133 + i * 2} C210 ${180 - i * 4} 275 ${-65 + i * 6} 490 ${83 + i * 2.8} S785 ${174 - i * 6} 1040 ${
				-70 + i * 6
			}"/>`
	).join("")}</svg>`;
}

export function latest(run, byCommit, label) {
	$("#latest").innerHTML = `<span class="status-dot"></span>${
		label || (byCommit ? "Latest commit" : "Latest run")
	}<span>${dateLabel(run.date, true)}</span>
 ${
		run.sha
			? `<a href="${commitLink(run.sha)}" target="_blank" rel="noopener">${icon("commit")}${run.sha.slice(0, 7)}${icon(
					"external"
			  )}</a>`
			: ""
 }`;
}

export function modal(title, contents) {
	const dialog = document.createElement("dialog");
	dialog.setAttribute("aria-label", title);
	dialog.innerHTML = `<div class="row"><h2>${title}</h2><button class="plain" aria-label="Close">${icon(
		"close"
	)}</button></div>${contents}`;
	document.body.append(dialog);
	dialog.querySelector("button").onclick = () => dialog.close();
	dialog.addEventListener("click", e => {
		if (e.target === dialog) {
			const rect = dialog.getBoundingClientRect();
			if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
				dialog.close();
		}
	});
	dialog.onclose = () => dialog.remove();
	dialog.showModal();
	return dialog;
}

export function commitControl() {
	$(".actions").insertAdjacentHTML(
		"beforeend",
		`<button id="count">${icon("commit")}${count} commit${count === 1 ? "" : "s"}${icon("chevron")}</button>`
	);
	$("#count").onclick = () => {
		modal(
			"Commit range",
			`<form><label>Number of recent commits<input type="number" min="1" max="500" required name="per_page" value="${count}"/></label><button class="primary">Apply</button></form>`
		);
	};
}

export function showError(error) {
	$("#latest").textContent = error.message;
	$("#content").innerHTML = "<button>Retry</button>";
	$("#content button").onclick = () => location.reload();
	if (!error.auth) return;
	const dialog = modal(
		"GitHub API access",
		`<form>
 <p>Try again later or use a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">read-only GitHub token</a> for public commits. The token is stored in this browser.</p>
 <label>Personal access token<input type="password" required autocomplete="off"/></label>
 <button class="primary">Retry with token</button></form>`
	);
	dialog.querySelector("form").onsubmit = e => {
		e.preventDefault();
		localStorage.setItem("GITHUB_TOKEN", dialog.querySelector("input").value.trim());
		location.reload();
	};
}

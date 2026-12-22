import { dailyRuns } from "./data.js";
import { dashboard } from "./dashboard.js";
import { shell, showError } from "./ui.js";

shell("date");
dailyRuns()
	.then(runs => dashboard(runs, false))
	.catch(showError);

import { commitRuns } from "./data.js";
import { dashboard } from "./dashboard.js";
import { shell, showError } from "./ui.js";

shell("commit");
commitRuns()
	.then(runs => dashboard(runs, true))
	.catch(showError);

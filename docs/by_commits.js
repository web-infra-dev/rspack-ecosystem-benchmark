import { summary } from "./data.js";
import { dashboard } from "./dashboard.js";
import { shell, showError } from "./ui.js";

shell("commit");
summary("commits").then(dashboard).catch(showError);

import { summary } from "./data.js";
import { dashboard } from "./dashboard.js";
import { shell, showError } from "./ui.js";

shell("date");
summary("daily").then(dashboard).catch(showError);

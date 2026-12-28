import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
const { DAY, SHA, GITHUB_OUTPUT } = process.env;
if (!/^2026-12-2[1-7]$/.test(DAY)) throw Error("Invalid day");
const read = path => JSON.parse(readFileSync(path,"utf8"));
const sha = read(".data/build-info.json")[DAY].commitSHA;
if (!/^[a-f0-9]{40}$/.test(sha)) throw Error("Invalid SHA");
const metric = "build instructions";
const files = ["10000", "react-dashboard"].map(name => {
  const file = name + "_production-mode.json";
  const path = "2026-12/" + DAY + "/" + file;
  const old = read(".data/" + path);
  if (!(old.stats?.median > 0 && old["dist size"]?.median > 0)) throw Error("Bad archive: " + path);
  return {file, path, old};
});
if (process.argv[2] === "plan") {
  console.log(DAY, sha, "Original release size", read(".data/2026-12/"+DAY+"/rspack-build.json").releaseSize);
  if (files.every(({old})=>metric in old)) process.exit(0);
  if (files.some(({old})=>metric in old)) throw Error("Partial archive");
  mkdirSync("output",{recursive:true});
  for (const {file} of files) writeFileSync("output/"+file, "{}");
  appendFileSync(GITHUB_OUTPUT, "sha="+sha+"\n");
} else if (process.argv[2] === "publish") {
  if (SHA !== sha) throw Error("Daily SHA changed");
  for (const {file,path,old} of files) {
    const result = read("output/"+file)[metric];
    if (!Number.isSafeInteger(result.median) || result.median < 1e9 || result.count !== 1 ||
        result.samples?.length !== 1 || result.samples[0] !== result.median) throw Error("Invalid result: "+path);
    if (metric in old) continue;
    console.log(path, result.median);
    writeFileSync(".data/"+path, JSON.stringify({...old, [metric]: result},null,2));
    execFileSync("git",["-C",".data","add","--",path]);
  }
} else throw Error("Unexpected command");

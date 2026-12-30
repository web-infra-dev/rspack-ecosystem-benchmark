# Rspack Benchmark

This repository is used to monitor Rspack performance.

## Usage

You can use the scripts in the `bin` directory to prepare and run benchmark. All interactions are of the form

```
node bin/cli.js [command] [args]
```

If no command is specified, then `build`, `bench` and `compare` commands will all be ran by default.

### Commands

#### build

```
node bin/cli.js build [--ref <ref>]
```

Clone and build [Rspack](https://github.com/web-infra-dev/rspack) in the folder which defined by the environment variable of `RSPACK_DIR` or `<project_root>/.rspack`. You can set Git ref with the parameter, e.g.:

```bash
node bin/cli.js build # use the main branch to build
node bin/cli.js build --ref main # use the main branch to build
node bin/cli.js build --ref pull/1000/head # use the pull request with index 1000 to build
```

#### bench

```
node bin/cli.js bench [--job <benchmark-names> ...]
```

Run benchmark with Rspack and write the output to `output` folder. You can configure the environment variable of `RSPACK_DIR` to set the Rspack project path, and it will use the Rspack from the `.rspack` folder by default. eg.

```bash
node bin/cli.js bench # run all benchmarks
node bin/cli.js bench --job 10000_development-mode --job 10000_production-mode # run benchmarks named 10000_development-mode and 10000_production-mode
RSPACK_DIR=<your-rspack-path> node bin/cli.js bench --job 10000_development-mode_hmr # set the rspack command path, and run 10000_development-mode_hmr
```

#### compare

```
node bin/cli.js compare [--base <baseDate>] [--current <currentDate>]
```

Compare and print the difference between `<baseDate>` and `<currentDate>`. The parameter has three types, `"current"` will use the data from `output` folder. `"latest"` will use the latest data from `data` branch. A date string like `YYYY-MM-DD` will use the data of that day from `data` branch. eg.

```bash
node bin/cli.js compare --base current --current latest # use output data as base, and latest data as current
node bin/cli.js compare --base latest --current 2023-08-17 # use latest data as base, and the data of 2023-08-17 as current
```

## Glossary

#### Benchmark Name

Benchmark name is a string containing the case name and the addon names. A benchmark name is separated by "\_", the first part is the case name, amd the other parts are the addon names.

#### Case

The benchmark case is the Rspack project in `cases` folder. It must contain `rspack.config.js` and `hmr.js`, the first one is the default config for Rspack, the next one is used to tell benchmark how to change file when hmr.

- `10000` is a project with 10000 modules
- `react-dashboard` is a snapshot of [React Dashboard](https://github.com/rstackjs/build-tools-performance/tree/b1e197416d660a85f1e5a5f5531b8c643384f65a/cases/react-dashboard) with 60 lazy routes, CSS Modules, and over 24,000 generated modules. The CLI generates the sources before warmup. Development builds compile all routes, and the HMR benchmark edits `src/app/Shell.tsx`.
- `threejs` is a copy of three js
- `bundled-threejs` imports the `three` package directly to benchmark large bundled-library builds

#### Addon

The addon is used to change Rspack configuration and benchmark parameters. All addons are registered in `lib/addons`.

- `development-mode` is used to set the development mode
- `production-mode` is used to set the production mode
- `10x` is used to make the project module 10 times larger
- `hmr` is used to change the phase of collected metrics to hmr instead of build

#### Metric

The metrics collected through benchmarking includes `stats`, `exec`, `dist size`, etc.

#### Tag

The tag is `benchmarkName` + `metric`, it is used to display information on website and comparison results.

## How benchmark works

Rspack benchmark consists of the following steps.

```mermaid
flowchart LR
    A("Setup") --> B("Generate")
    B --> C("Warmup")
    C --> D("Run")
    D --> E("Statistic")
    E --> F("Teardown")
```

- `Setup` is used to prepare the benchmark case environment and global context.
- `Generate` will generate the benchmark case.
- `Warmup` will attempt to run the benchmark case.
- `Run` will run the benchmark case multiple times and collect metric data.
- `Statistic` will calculate the final result through multiple benchmarks.
- `Teardown` is used to clean up.

The main process is controlled by `scenario`, and its structure is:

```typescript
interface Context {
    caseDir: string
    originalFiles: Record<string, string>
    // final rspack.config.js string
    config: string
    // hmr config
    hmrConfig: Array<{
        rebuildChangeFile: string
        generateContent(originalContent, runTimes): string
    }>
    rspackArgs: string[]
    // how many times should run
    runTimes: number
    // timeout milliseconds
    timeout: number
    runData: Array<{
        stats: number
        exec: number
        ...
    }>
    result: Record<"stats" | "heap memory" | "rss memory"
     | "external memory" | "array buffers memory" | "exec"
     | "dist size", {
        min: number,
        max: number,
        mean: number,
        median: number,
        variance: number,
        stdDev: number,
        confidence: number,
        low: number,
        high: number,
        count: number,
        base: number
     }>
}

interface Scenario {
    async setup(): Context
    async generate(ctx: Context): void
    async warmup(ctx: Context): void
    async run(ctx: Context): void
    async statistic(ctx: Context): void
    async teardown(ctx: Context): void
}
```

The addons can change context in most steps, and its structure is:

```typescript
interface Addon {
	beforeSetup(): void;
	afterSetup(ctx: Context): void;

	beforeGenerate(ctx: Context): void;
	afterGenerate(ctx: Context): void;

	beforeStatistic(ctx: Context): void;
	afterStatistic(ctx: Context): void;

	beforeTeardown(ctx: Context): void;
	afterTeardown(ctx: Context): void;
}
```

## How to add a benchmark case

1. move your project into the `cases` folder
2. move the project dependencies to global package.json
3. add `rspack.config.js` to make the project runnable by Rspack
4. add `hmr.js` to make the project support hmr changes
5. try run `RSPACK_DIR=<your-rspack-path> node bin/cli.js bench <your case>_<your addons>` to test

## How to create a addon

1. create your addons in `lib/addons` with kebab case like "a-b-c.js"
2. export default a class that extends `lib/addons/common` and implement the hooks you want to listen
3. try run `RSPACK_DIR=<your-rspack-path> node bin/cli.js bench <case>_<your addons>` to test
4. if you want to run some benchmark name by default, you can add it to `jobs` field in `./bench.config.js`.

## Build instructions

Daily runs collect **Build instructions** for `10000_production-mode` and `react-dashboard_production-mode`. When running **Scheduled Bench** manually, leave `commit_id` empty to collect instructions and publish daily results. Specifying a commit skips instruction collection. The date dashboard pairs **Build instructions** (billions of instructions, G instr) with **Persistent cache** after **Memory** for each case.

The **Persistent cache** chart compares regular production builds with persistent caching disabled, a cold cache cleared before each run, and a hot cache reused after warmup with unchanged inputs. **Build time** uses Rspack’s stats. Switch to **Execution time** for the full CLI run, including startup and cache writes before exit.

For cold and hot builds, the picker also offers **Cache hit rate** and **Cache reuse rate**. A hit means the lookup found a value. Reuse means the caller accepted it after validation. Each build sums Rspack’s `cacheInfo` counters across namespaces and divides hits or reuses by total lookups (`hits + misses`). The chart shows the median percentage across runs. Builds without cache counters or lookups have no rate.

Callgrind counts user-space machine instructions (`Ir`) across threads in the Node process from the start of `beforeRun` to the start of `done`. This includes loaders, plugins, Rspack’s Rust code and asset emission. The measurement excludes CLI startup and final stats reporting. Valgrind serializes threads, so the collector limits the Rayon, Tokio, blocking and libuv pools to one worker each. The ordinary timing and memory runs keep their original settings.

The collector runs Callgrind once per case each day and checks the output against a native production build. A failed build, an output mismatch or an invalid profile leaves a gap for that case. The raw result stores the single count in `samples` and uses it as the daily median.

To fill gaps in an existing daily result, run [Backfill Build instructions](https://github.com/web-infra-dev/rspack-ecosystem-benchmark/actions/workflows/backfill_instructions.yml) on `main` and enter the Beijing date as `YYYY-MM-DD`. The workflow builds the Rspack commit recorded for that date and runs only the two production cases. It adds missing instruction counts, preserves all other metrics and refreshes the dashboard. If both counts already exist, it skips the build.

To collect the metric locally, build Rspack first. The collector runs on Linux x64 and requires Node.js 22 with headers, GCC, curl and dpkg-deb. The first command prepares the fixtures, package links and native results. The second uses a temporary, checksum-verified Valgrind 3.24.0 installation and updates the two local result files.

```sh
node bin/cli.js bench --job 10000_production-mode --job react-dashboard_production-mode
bash bin/instructions.sh
```

## Dashboard data

Daily results on the `data` branch are grouped by month, for example `2026-08/2026-08-01/10000_production-mode.json`. The Dashboard data workflow moves any remaining top-level date directories and updates `index.txt` in the same commit. The CLI reads the paths from the index, so `compare` still accepts `YYYY-MM-DD` and `latest`. Commit results stay under `commits/`.

The Dashboard data workflow publishes summaries to the `data` branch after Scheduled Bench completes and every 30 minutes to pick up late CI results. Changes to the generator on `main` trigger a full rebuild. You can also run the workflow manually and select `rebuild` to regenerate everything from raw results.

- `dashboard/daily.json` and `dashboard/commits.json` contain the default charts for the last 365 calendar days ending on the latest benchmark date and the latest 500 Rspack commits, respectively. Each metric array follows the order of `runs`, with `null` for missing values.
- `dashboard/metadata.json` lists runs and available metrics. Files under `dashboard/details/{daily,commits}/` contain all metrics for one configuration, indexed by date or SHA. Daily details include older dates.
- `dashboard/sources.json` tracks Git tree IDs for incremental updates. The workflow also maintains `history/` for older dashboard versions.

The date and commit pages each load one summary for the default charts. Custom ranges and additional metrics can load metadata and per-configuration details on demand. The dashboard never fetches individual benchmark runs.

To generate a local preview, use a fresh data checkout and a Rspack checkout on `main` with at least 500 commits.

```sh
git clone --depth=1 --filter=blob:none --sparse --branch data https://github.com/web-infra-dev/rspack-ecosystem-benchmark.git .data
git -C .data sparse-checkout set dashboard history
node bin/dashboard.js .data ../rspack --rebuild
```

Omit `--rebuild` to reuse published summaries.

## License

MIT licensed.

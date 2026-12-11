import process from "node:process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import chalk from "chalk";
import { globSync } from "glob";
import { markdownTable } from "markdown-table";
import { createLogUpdate } from "log-update";
import { execa } from "execa";
import stringWidth from "string-width";
import { filesize } from "filesize";
import terminalSize from "terminal-size";
import { SemVer } from "semver";

import { getGlobalMocArgs, getRootDir, readConfig } from "../mops.js";
import { parallel } from "../parallel.js";
import { absToRel } from "./test/utils.js";
import { getMocVersion } from "../helpers/get-moc-version.js";
import { getPocketIcUrl } from "../helpers/pocket-ic-startup.js";
import { toolchain } from "./toolchain/index.js";
import {
  checkOptimizeConfig,
  formatOptimizePipeline,
  optimizeWasm,
} from "../helpers/optimize-wasm.js";
import { sourcesArgs } from "./sources.js";
import { isNestedCheckout, MOTOKO_GLOB_CONFIG } from "../constants.js";

import { Benchmark, Benchmarks } from "../declarations/main/main.did.js";
import { BenchResult, _SERVICE } from "../declarations/bench/bench.did.js";
import { BenchReplica } from "./bench-replica.js";
import { cliError, cliExit } from "../error.js";
import { describeExecFailure } from "../helpers/exec-failure.js";

type BenchOptions = {
  replicaVersion: string;
  compiler: "moc";
  compilerVersion: string;
  gc: "copying" | "compacting" | "generational" | "incremental";
  forceGc: boolean;
  query: boolean;
  legacyPersistence: boolean;
  /** `true` saves to `.bench/`, a string to that directory. */
  save: boolean | string;
  /** `true` compares with `.bench/`, a string with that directory. */
  compare: boolean | string;
  verbose: boolean;
  silent: boolean;
  profile: "Debug" | "Release";
  /** `false` skips the `[optimize]` wasm-opt pass (`--no-optimize`). */
  optimize: boolean;
  extraArgs: string[];
};

export async function bench(
  filter = "",
  optionsArg: Partial<BenchOptions> = {},
): Promise<Benchmarks> {
  let config = readConfig();

  let defaultOptions: BenchOptions = {
    // Attached mode records no version: the URL would leak environment
    // details into saved baselines and published benchmark metadata, and the
    // remote server's version is unknown to mops.
    replicaVersion: getPocketIcUrl()
      ? ""
      : (config.toolchain?.["pocket-ic"] ?? ""),
    compiler: "moc",
    compilerVersion: getMocVersion(),
    gc: "incremental",
    // A forced incremental GC starts a cycle after every message, so the next cell would run mid-cycle.
    // Legacy GCs finish within the message.
    forceGc: isLegacyGc(optionsArg.gc ?? "incremental"),
    query: false,
    legacyPersistence: false,
    save: false,
    compare: false,
    verbose: false,
    silent: false,
    profile: "Release",
    optimize: true,
    extraArgs: [],
  };

  let options: BenchOptions = { ...defaultOptions, ...optionsArg };

  // moc 2 removed legacy persistence and every GC but the incremental one,
  // so fail here rather than on moc's `unknown option '--legacy-persistence'`.
  if (mocAtLeast(options, "2.0.0")) {
    let flag = options.legacyPersistence
      ? "--legacy-persistence"
      : isLegacyGc(options.gc)
        ? `--gc ${options.gc}`
        : "";
    if (flag) {
      cliError(
        `${flag} needs legacy persistence, which moc ${options.compilerVersion} no longer has: moc 2 always uses enhanced orthogonal persistence and the incremental GC.\n` +
          `Drop ${flag}, or run ${chalk.green("mops toolchain use moc 1.16.1")} to benchmark under legacy persistence.`,
      );
    }
  }

  if (options.optimize !== false) {
    checkOptimizeConfig(config);
  }

  if (process.env.CI) {
    console.log("# Benchmark Results\n\n");
  }

  if (options.verbose) {
    let optimize = formatOptimizePipeline(config, {
      optimize: options.optimize,
    });
    let legacyGc = isLegacyGc(options.gc);
    let effectiveLegacyPersistence = options.legacyPersistence || legacyGc;
    console.log(chalk.gray("Benchmark pipeline:"));
    console.log(chalk.gray(`  compiler:  moc ${options.compilerVersion}`));
    console.log(chalk.gray(`  replica:   pocket-ic ${options.replicaVersion}`));
    console.log(
      chalk.gray(
        `  gc:        ${options.gc}${options.forceGc ? " (forced)" : ""}`,
      ),
    );
    console.log(
      chalk.gray(`  context:   ${options.query ? "query" : "update"}`),
    );
    console.log(
      chalk.gray(
        `  persistence: ${effectiveLegacyPersistence ? "legacy" : "enhanced"}`,
      ),
    );
    if (legacyGc && !options.legacyPersistence) {
      console.log(
        chalk.gray(
          `  (gc '${options.gc}' only exists under legacy persistence; enabling --legacy-persistence)`,
        ),
      );
    }
    console.log(chalk.gray(`  profile:   ${options.profile}`));
    console.log(chalk.gray(`  optimize:  ${optimize}`));
  }

  let replica = new BenchReplica(options.verbose);

  let rootDir = getRootDir();
  let findFiles = (globStr: string) =>
    globSync(path.join(rootDir, globStr), MOTOKO_GLOB_CONFIG).filter(
      (file) => !isNestedCheckout(file, rootDir),
    );
  let allGlob = "**/bench?(mark)/**/*.bench.mo";
  let allFiles = findFiles(allGlob);
  let files = filter
    ? (exactMatches(allFiles, filter, rootDir) ??
      findFiles(`**/bench?(mark)/**/*${filter}*.mo`))
    : allFiles;
  if (!files.length) {
    if (filter) {
      options.silent ||
        console.log(`No benchmark files found for filter '${filter}'`);
      return [];
    }
    if (!options.silent) {
      console.log("No *.bench.mo files found");
      console.log(
        "Put your benchmark code in 'bench' directory in *.bench.mo files",
      );
    }
    return [];
  }

  files.sort();
  // Keyed against every bench file, so a filter doesn't move a file's saved results.
  let peers = filter ? [...files, ...allFiles] : files;
  let keyedFiles = [...benchKeys(files, peers, rootDir)];

  let benchDir = `${getRootDir()}/.mops/.bench/`;
  fs.rmSync(benchDir, { recursive: true, force: true });
  fs.mkdirSync(benchDir, { recursive: true });

  if (!options.silent && !process.env.CI) {
    console.log("Benchmark files:");
    for (let file of files) {
      console.log(chalk.gray(`• ${absToRel(file)}`));
    }
    if (!process.env.CI) {
      console.log("");
      console.log("=".repeat(50));
      console.log("");
    }
  }

  await replica.start({ silent: options.silent });

  try {
    let globalMocArgs = getGlobalMocArgs(config);

    if (!process.env.CI && !options.silent) {
      console.log("Deploying canisters...");
    }

    await parallel(os.cpus().length, keyedFiles, async ([file, key]) => {
      await deployBenchFile(file, key, options, replica, globalMocArgs);
    });

    let benchResults: Benchmarks = [];
    let comparison: Comparison = {
      changes: [],
      mismatches: new Set(),
      compared: 0,
    };

    await parallel(1, keyedFiles, async ([file, key]) => {
      if (!options.silent && !process.env.CI) {
        console.log("\n" + "-".repeat(50));
        console.log(`\nRunning ${chalk.gray(absToRel(file))}...`);
        console.log("");
      }
      let benchResult = await runBenchFile(
        file,
        key,
        options,
        replica,
        comparison,
      );
      benchResults.push(benchResult);
    });

    if (options.compare && !options.silent) {
      printComparison(comparison);
    }

    if (!process.env.CI && !options.silent) {
      console.log("Stopping replica...");
    }

    return benchResults;
  } finally {
    await replica.stop();
    fs.rmSync(benchDir, { recursive: true, force: true });
  }
}

// The metrics `mops bench` prints a table for, with the factor to bytes for sizes.
const TABLE_METRICS: [keyof BenchResult, string, bigint][] = [
  ["instructions", "Instructions", 1n],
  ["rts_heap_size", "Heap", 1n],
  ["rts_logical_stable_memory_size", "Stable Memory", 65536n],
  ["rts_reclaimed", "Garbage Collection", 1n],
];

function computeDiff(
  results: Map<string, BenchResult>,
  prevResults: Map<string, BenchResult> | undefined,
  rows: string[],
  cols: string[],
  metric: keyof BenchResult,
): number {
  let diff = 0;
  let count = 0;

  for (let [_rowIndex, row] of rows.entries()) {
    for (let [_colIndex, col] of cols.entries()) {
      let res = results.get(`${row}:${col}`);
      if (res && prevResults) {
        let prevRes = prevResults.get(`${row}:${col}`);
        if (prevRes) {
          let denom = Number(prevRes[metric]);
          let numerator = Number(res[metric]) - denom;
          let percent = 0;
          if (denom !== 0) {
            percent = (numerator / denom) * 100;
          }
          if (!Number.isFinite(percent)) {
            percent = 0;
          }
          diff += percent;
          count++;
        }
      }
    }
  }

  return count > 0 ? diff / count : 0;
}

function computeDiffAll(
  currentResults: Map<string, BenchResult>,
  prevResults: Map<string, BenchResult> | undefined,
  rows: string[],
  cols: string[],
): number {
  let diff = 0;

  for (let [metric] of TABLE_METRICS) {
    diff += computeDiff(currentResults, prevResults, rows, cols, metric);
  }

  return diff;
}

// A cell started mid-cycle pays for the incremental GC's write and allocation barriers.
// The GC check at the end of a message costs the same while the GC is paused, so two equal readings in a row mean no cycle is running.
async function waitForGcPause(actor: _SERVICE) {
  let maxMessages = 1000;
  let prev = await actor.collectorInstructions();
  for (let i = 0; i < maxMessages; i++) {
    let cur = await actor.collectorInstructions();
    if (cur === prev) {
      return;
    }
    prev = cur;
  }
  cliError(
    `The incremental GC did not pause within ${maxMessages} messages before a benchmark cell.`,
  );
}

// Collectors that only exist under legacy persistence. moc 0.15+ fixes the GC to
// incremental under enhanced orthogonal persistence and rejects these there.
function isLegacyGc(gc: BenchOptions["gc"]): boolean {
  return gc === "copying" || gc === "compacting" || gc === "generational";
}

function mocAtLeast(options: BenchOptions, version: string): boolean {
  return (
    !!options.compilerVersion &&
    new SemVer(options.compilerVersion).compare(version) >= 0
  );
}

function getMocArgs(options: BenchOptions): string[] {
  const args: string[] = [];

  const mocAtLeast015 = mocAtLeast(options, "0.15.0");

  // Legacy collectors require legacy persistence; moc < 0.15 is already legacy
  // and has no --legacy-persistence flag.
  const useLegacyPersistence =
    options.legacyPersistence || isLegacyGc(options.gc);

  if (useLegacyPersistence && mocAtLeast015) {
    args.push("--legacy-persistence");
  }

  if (options.forceGc) {
    args.push("--force-gc");
  }

  // Under EOP the GC is fixed; only pass a collector flag where it's selectable.
  if (options.gc && (useLegacyPersistence || !mocAtLeast015)) {
    args.push(`--${options.gc}-gc`);
  }

  if (options.profile === "Debug") {
    args.push("--debug");
  } else if (options.profile === "Release") {
    args.push("--release");
  }

  return args;
}

// Names each bench file's temp dir, canister, timing labels and saved results:
// the file name, or its path from the root when one of `peers` shares the name.
// Case-insensitive, since on macOS `A.bench` and `a.bench` are one directory.
function benchKeys(
  files: string[],
  peers: string[],
  rootDir: string,
): Map<string, string> {
  let name = (file: string) => path.parse(file).name;
  let keys = new Map<string, string>();
  let fileByKey = new Map<string, string>();
  for (let file of files) {
    let shared = peers.some(
      (f) => f !== file && name(f).toLowerCase() === name(file).toLowerCase(),
    );
    let key = shared
      ? path
          .relative(rootDir, file)
          .replace(/\.mo$/i, "")
          .split(path.sep)
          .join("__")
      : name(file);
    let other = fileByKey.get(key.toLowerCase());
    if (other) {
      cliError(
        `${absToRel(other)} and ${absToRel(file)} would both save their results to .bench/${key}.json. Rename one of them.`,
      );
    }
    fileByKey.set(key.toLowerCase(), file);
    keys.set(file, key);
  }
  return keys;
}

// A filter naming a bench file, by name or by path, selects only that file,
// not every file whose name contains it.
function exactMatches(
  files: string[],
  filter: string,
  rootDir: string,
): string[] | undefined {
  let name = filter
    .split(path.sep)
    .join("/")
    .replace(/^\.\//, "")
    .replace(/(\.bench)?\.mo$/i, "");
  let abs = path.resolve(filter);
  let exact = files.filter((file) => {
    if (file === abs) {
      return true;
    }
    let rel = path
      .relative(rootDir, file)
      .split(path.sep)
      .join("/")
      .replace(/\.bench\.mo$/i, "");
    return rel === name || rel.endsWith(`/${name}`);
  });
  return exact.length ? exact : undefined;
}

function resultsDir(dir: boolean | string, rootDir: string): string {
  return typeof dir === "string"
    ? path.resolve(dir)
    : path.join(rootDir, ".bench");
}

type Comparison = {
  changes: {
    file: string;
    metric: string;
    row: string;
    col: string;
    before: number;
    after: number;
  }[];
  // Saved results from another compiler, replica or GC are not comparable.
  mismatches: Set<string>;
  // Bench files that had saved results to compare with.
  compared: number;
};

function formatNumber(n: bigint | number): string {
  return n.toLocaleString("en-US").replaceAll(",", "_");
}

function colorizePercent(percent: number, wrapInParens = false): string {
  let sign = percent > 0 ? "+" : "";
  let percentText = percent == 0 ? "0%" : sign + percent.toFixed(2) + "%";
  let color: keyof typeof chalk =
    percent == 0 ? "gray" : percent > 0 ? "red" : "green";
  let parens = wrapInParens ? ["(", ")"] : ["", ""];
  if (process.env.CI) {
    return `$${parens[0]}{\\color{${color}}${percentText.replaceAll("%", "\\\\%")}}${parens[1]}$`;
  } else {
    return `${parens[0]}${chalk[color](percentText)}${parens[1]}`;
  }
}

// Every changed cell of every file, with exact values, so a reader doesn't
// have to scan each table for the percentages.
function printComparison({ changes, mismatches, compared }: Comparison) {
  if (!compared) {
    return;
  }
  console.log("");
  for (let mismatch of mismatches) {
    console.log(chalk.yellow(mismatch));
  }
  if (!changes.length) {
    console.log("No changes from the saved results.");
    return;
  }
  console.log(
    process.env.CI
      ? "**Changes from the saved results**\n"
      : chalk.blue("Changes from the saved results") + "\n",
  );
  let rows = changes.map((c) => [
    c.file,
    c.metric,
    c.row,
    c.col,
    formatNumber(c.before),
    formatNumber(c.after),
    c.before === 0
      ? "new"
      : colorizePercent(((c.after - c.before) / c.before) * 100),
  ]);
  console.log(
    markdownTable(
      [
        ["File", "Metric", "Row", "Column", "Before", "After", "Change"],
        ...rows,
      ],
      { align: ["l", "l", "l", "l", "r", "r", "r"], stringLength: stringWidth },
    ),
  );
}

function settingsMismatch(
  saved: Record<string, unknown>,
  options: BenchOptions,
): string | undefined {
  let settings: [string, unknown, string][] = [
    ["moc", saved.moc, options.compilerVersion],
    ["pocket-ic", saved.replicaVersion, options.replicaVersion],
    ["gc", saved.gc, options.gc],
  ];
  let differ = settings.filter(
    ([, before, now]) => before && now && before !== now,
  );
  if (!differ.length) {
    return undefined;
  }
  let list = (i: 1 | 2) =>
    differ.map((setting) => `${setting[0]} ${setting[i]}`).join(", ");
  return `The saved results were measured with ${list(1)}, but this run uses ${list(2)}, so the numbers are not comparable.`;
}

async function deployBenchFile(
  file: string,
  key: string,
  options: BenchOptions,
  replica: BenchReplica,
  globalMocArgs: string[],
): Promise<void> {
  let rootDir = getRootDir();
  let tempDir = path.join(rootDir, ".mops/.bench/", key);

  // prepare temp files
  fs.mkdirSync(tempDir, { recursive: true });

  let benchCanisterData = fs.readFileSync(
    new URL("./bench/bench-canister.mo", import.meta.url),
    "utf8",
  );
  benchCanisterData = benchCanisterData.replace(
    "./user-bench",
    path.relative(tempDir, file).replace(/.mo$/g, ""),
  );
  // moc 1 requires `persistent`; moc 2 makes it the default and warns (M0217)
  // on the keyword, which `-Werror` in `[moc] args` turns into an error.
  if (mocAtLeast(options, "2.0.0")) {
    benchCanisterData = benchCanisterData.replace(
      "persistent actor class",
      "actor class",
    );
  }
  fs.writeFileSync(path.join(tempDir, "canister.mo"), benchCanisterData);

  // build canister
  let mocPath = await toolchain.bin("moc");
  let mocArgsList = getMocArgs(options);
  let buildArgs = [
    "-c",
    "--idl",
    "canister.mo",
    ...(await sourcesArgs({ cwd: tempDir })).flat(),
    ...globalMocArgs,
    ...mocArgsList,
    ...options.extraArgs,
  ];
  if (options.verbose) {
    console.log(chalk.gray(`[${key}] ${mocPath} ${buildArgs.join(" ")}`));
    console.time(`build ${key}`);
  }
  let result = await execa(mocPath, buildArgs, {
    cwd: tempDir,
    // `inherit` so the compiler output (warnings/errors) is streamed under --verbose
    stdio: options.verbose ? "inherit" : ["pipe", "ignore", "pipe"],
    reject: false,
  });
  if (result.exitCode !== 0) {
    if (!options.verbose && result.stderr) {
      console.error(chalk.red(result.stderr));
    }
    cliExit(
      result.exitCode ?? 1,
      `Failed to compile ${absToRel(file)} (${describeExecFailure(result)})`,
    );
  }
  options.verbose && console.timeEnd(`build ${key}`);

  // deploy canister
  let wasm = path.join(tempDir, "canister.wasm");
  await optimizeWasm(wasm, readConfig(), {
    verbose: options.verbose,
    optimize: options.optimize,
  });
  options.verbose && console.time(`deploy ${key}`);
  await replica.deploy(key, wasm, tempDir);
  options.verbose && console.timeEnd(`deploy ${key}`);

  // init bench
  options.verbose && console.time(`init ${key}`);
  let actor = (await replica.getActor(key)) as _SERVICE;
  await actor.init();
  options.verbose && console.timeEnd(`init ${key}`);
}

async function runBenchFile(
  file: string,
  key: string,
  options: BenchOptions,
  replica: BenchReplica,
  comparison: Comparison,
): Promise<Benchmark> {
  let rootDir = getRootDir();

  let actor = (await replica.getActor(key)) as _SERVICE;
  let schema = await actor.getSchema();

  // load previous results
  let prevResults: Map<string, BenchResult> | undefined;
  let resultsJsonFile = path.join(
    resultsDir(options.save, rootDir),
    `${key}.json`,
  );
  if (options.compare) {
    let prevResultsFile = path.join(
      resultsDir(options.compare, rootDir),
      `${key}.json`,
    );
    if (fs.existsSync(prevResultsFile)) {
      let prevResultsJson = JSON.parse(
        fs.readFileSync(prevResultsFile).toString(),
      );
      prevResults = new Map(prevResultsJson.results);
      comparison.compared++;
      let mismatch = settingsMismatch(prevResultsJson, options);
      if (mismatch) {
        comparison.mismatches.add(mismatch);
      }
    } else {
      console.log(
        chalk.yellow(`No previous results found "${prevResultsFile}"`),
      );
    }
  }

  let results = new Map<string, BenchResult>();

  let instructionsCells: bigint[][] = Array.from(
    { length: schema.rows.length },
    () => [],
  );
  let heapCells: bigint[][] = Array.from(
    { length: schema.rows.length },
    () => [],
  );
  let logicalStableMemoryCells: bigint[][] = Array.from(
    { length: schema.rows.length },
    () => [],
  );
  let reclaimedCells: bigint[][] = Array.from(
    { length: schema.rows.length },
    () => [],
  );

  let formatSize = (n: bigint | number): string => {
    return filesize(n, { standard: "iec", round: 2 });
  };

  let getTable = (prop: keyof BenchResult): string => {
    let resArr = [["", ...schema.cols]];
    let allZero = true;

    for (let [_rowIndex, row] of schema.rows.entries()) {
      let curRow = [row];

      for (let [_colIndex, col] of schema.cols.entries()) {
        let res = results.get(`${row}:${col}`);
        if (res) {
          if (res[prop] != 0n) {
            allZero = false;
          }

          // compare with previous results
          let diff = "";
          if (options.compare && prevResults) {
            let prevRes = prevResults.get(`${row}:${col}`);
            if (prevRes) {
              let percent =
                ((Number(res[prop]) - Number(prevRes[prop])) /
                  Number(prevRes[prop])) *
                100;
              if (Object.is(percent, NaN)) {
                percent = 0;
              }
              diff = " " + colorizePercent(percent, true);
            } else {
              diff = chalk.yellow(" (no previous results)");
            }
          }

          // add to table
          let value = "";
          if (prop == "rts_logical_stable_memory_size") {
            value = formatSize(res[prop] * 65536n);
          } else if (prop === "rts_heap_size" || prop == "rts_reclaimed") {
            value = formatSize(res[prop]);
          } else {
            value = formatNumber(res[prop]);
          }
          curRow.push(value + diff);
        } else {
          curRow.push("");
        }
      }
      resArr.push(curRow);
    }

    // don't show the Stable Memory and Garbage Collection tables if all values
    // are 0 (the incremental GC never collects during a measured cell)
    if (
      allZero &&
      (prop == "rts_logical_stable_memory_size" || prop == "rts_reclaimed")
    ) {
      return "";
    }

    return markdownTable(resArr, {
      align: ["l", ..."r".repeat(schema.cols.length)],
      stringLength: stringWidth,
    });
  };

  let logUpdate = createLogUpdate(process.stdout, { showCursor: true });

  let getOutput = () => {
    if (process.env.CI) {
      return [
        "\n<details>",
        `\n<summary>${absToRel(file)} ${colorizePercent(computeDiffAll(results, prevResults, schema.rows, schema.cols), true).replace("\\\\%", "\\%")}</summary>`,
        `\n${process.env.CI ? `### ${schema.name}` : chalk.bold(schema.name)}`,
        `${schema.description ? "\n" + (process.env.CI ? `_${schema.description}_` : chalk.gray(schema.description)) : ""}`,
        `\n\nInstructions: ${colorizePercent(computeDiff(results, prevResults, schema.rows, schema.cols, "instructions"), false)}`,
        `Heap: ${colorizePercent(computeDiff(results, prevResults, schema.rows, schema.cols, "rts_heap_size"), false)}`,
        `Stable Memory: ${colorizePercent(computeDiff(results, prevResults, schema.rows, schema.cols, "rts_logical_stable_memory_size"), false)}`,
        `Garbage Collection: ${colorizePercent(computeDiff(results, prevResults, schema.rows, schema.cols, "rts_reclaimed"), false)}`,
        `\n\n**Instructions**\n\n${getTable("instructions")}`,
        `\n\n**Heap**\n\n${getTable("rts_heap_size")}`,
        `${getTable("rts_reclaimed") ? `\n\n**Garbage Collection**\n\n${getTable("rts_reclaimed")}` : ""}`,
        `${getTable("rts_logical_stable_memory_size") ? `\n\n**Stable Memory**\n\n${getTable("rts_logical_stable_memory_size")}` : ""}`,
        "\n</details>",
      ].join("\n");
    } else {
      return `
				\n${chalk.bold(schema.name)}
				${schema.description ? "\n" + chalk.gray(schema.description) : ""}
				\n\n${chalk.blue("Instructions")}\n\n${getTable("instructions")}
				\n\n${chalk.blue("Heap")}\n\n${getTable("rts_heap_size")}
				${getTable("rts_reclaimed") ? `\n\n${chalk.blue("Garbage Collection")}\n\n${getTable("rts_reclaimed")}` : ""}
				${getTable("rts_logical_stable_memory_size") ? `\n\n${chalk.blue("Stable Memory")}\n\n${getTable("rts_logical_stable_memory_size")}` : ""}
			`;
    }
  };

  let canUpdateLog =
    !process.env.CI &&
    !options.silent &&
    terminalSize().rows > getOutput().split("\n").length;

  let log = () => {
    if (options.silent) {
      return;
    }
    let output = getOutput();
    if (process.env.CI || terminalSize().rows <= output.split("\n").length) {
      console.log(output);
    } else {
      logUpdate(output);
    }
  };

  if (canUpdateLog) {
    log();
  }

  // run all cells. `--query` measures in query context (how `query` methods
  // actually run on the IC: no GC), at the cost of not supporting benches whose
  // runner performs async calls. Otherwise use the update path.
  for (let [rowIndex, row] of schema.rows.entries()) {
    for (let [colIndex, col] of schema.cols.entries()) {
      if (!options.forceGc) {
        await waitForGcPause(actor);
      }
      let res = options.query
        ? await actor.runCellQuery(BigInt(rowIndex), BigInt(colIndex))
        : await actor.runCellUpdateAwait(BigInt(rowIndex), BigInt(colIndex));
      results.set(`${row}:${col}`, res);

      let prevRes = prevResults?.get(`${row}:${col}`);
      if (prevRes) {
        for (let [metric, name, scale] of TABLE_METRICS) {
          // Results saved by an older mops can lack a metric.
          if (prevRes[metric] == null) {
            continue;
          }
          // Saved results hold numbers, not bigints.
          let before = Number(BigInt(prevRes[metric]) * scale);
          let after = Number(res[metric] * scale);
          if (before !== after) {
            comparison.changes.push({
              file: absToRel(file),
              metric: name,
              row,
              col,
              before,
              after,
            });
          }
        }
      }

      // @ts-ignore
      instructionsCells[rowIndex][colIndex] = res.instructions;
      // @ts-ignore
      heapCells[rowIndex][colIndex] = res.rts_heap_size;
      // @ts-ignore
      logicalStableMemoryCells[rowIndex][colIndex] =
        res.rts_logical_stable_memory_size;
      // @ts-ignore
      reclaimedCells[rowIndex][colIndex] = res.rts_reclaimed;

      if (canUpdateLog) {
        log();
      }
    }
  }

  if (canUpdateLog) {
    logUpdate.done();
  } else {
    log();
  }

  // save results
  if (options.save) {
    console.log(`Saving results to ${chalk.gray(absToRel(resultsJsonFile))}`);
    let json: Record<any, any> = {
      version: 1,
      moc: options.compilerVersion,
      replica: "pocket-ic",
      replicaVersion: options.replicaVersion,
      gc: options.gc,
      forceGc: options.forceGc,
      results: Array.from(results.entries()),
    };
    fs.mkdirSync(path.dirname(resultsJsonFile), { recursive: true });
    fs.writeFileSync(
      resultsJsonFile,
      JSON.stringify(
        json,
        (_, val) => {
          if (typeof val === "bigint") {
            return Number(val);
          } else {
            return val;
          }
        },
        2,
      ),
    );
  }

  // for backend
  return {
    name: schema.name,
    description: schema.description,
    file: absToRel(file),
    gc: options.gc,
    forceGC: options.forceGc,
    replica: "pocket-ic",
    replicaVersion: options.replicaVersion,
    compiler: options.compiler,
    compilerVersion: options.compilerVersion,
    rows: schema.rows,
    cols: schema.cols,
    metrics: [
      ["instructions", instructionsCells],
      ["rts_heap_size", heapCells],
      ["rts_logical_stable_memory_size", logicalStableMemoryCells],
      ["rts_reclaimed", reclaimedCells],
    ],
  };
}

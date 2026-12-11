import process from "node:process";
import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { PassThrough } from "node:stream";

import chalk from "chalk";
import { globSync } from "glob";
import chokidar from "chokidar";
import debounce from "debounce";
import { ActorMethod } from "@icp-sdk/core/agent";

import { sourcesArgs } from "../sources.js";
import { getGlobalMocArgs, getRootDir, readConfig } from "../../mops.js";
import { parallel } from "../../parallel.js";

import { MMF1 } from "./mmf1.js";
import {
  absToRel,
  pipeMMF,
  pipeStderrToMMF,
  pipeStdoutToMMF,
} from "./utils.js";
import { Reporter } from "./reporters/reporter.js";
import { VerboseReporter } from "./reporters/verbose-reporter.js";
import { FilesReporter } from "./reporters/files-reporter.js";
import { CompactReporter } from "./reporters/compact-reporter.js";
import { SilentReporter } from "./reporters/silent-reporter.js";
import { toolchain } from "../toolchain/index.js";
import { Replica } from "../replica.js";
import { TestMode } from "../../types.js";
import {
  isIgnoredDir,
  isNestedCheckout,
  MOTOKO_GLOB_CONFIG,
} from "../../constants.js";
import { cliErrorFrom, cliExit } from "../../error.js";

type ReporterName = "verbose" | "files" | "compact" | "silent";

type TestOptions = {
  watch: boolean;
  reporter: ReporterName;
  mode: TestMode;
  verbose: boolean;
  extraArgs: string[];
};

let replica = new Replica();
let replicaStartPromise: Promise<void> | undefined;

async function startReplicaOnce(replica: Replica) {
  if (!replicaStartPromise) {
    // A start failure must settle this promise — every replica test file (and
    // the watch SIGINT handler) awaits it — and surface as a clean error, not
    // an unhandled rejection.
    replicaStartPromise = replica.start({ silent: true }).catch((err) => {
      cliErrorFrom(err, "Failed to start the pocket-ic replica");
    });
  }
  return replicaStartPromise;
}

export async function test(filter = "", options: Partial<TestOptions> = {}) {
  let rootDir = getRootDir();

  replica.verbose = !!options.verbose;

  let extraArgs = options.extraArgs ?? [];

  if (options.watch) {
    replica.ttl = 60 * 15; // 15 minutes

    let sigint = false;
    // Signal handler: a throw cannot propagate from here, so exiting
    // directly is the only option.
    process.on("SIGINT", () => {
      if (sigint) {
        console.log("Force exit");
        // eslint-disable-next-line no-restricted-properties
        process.exit(0);
      }
      sigint = true;

      if (replicaStartPromise) {
        console.log("Stopping replica...");
        // Wait for a settled start so the attached instance exists to be
        // deleted — but bounded, so a stalled start cannot hold the exit.
        let stopped = Promise.allSettled([replicaStartPromise]).then(() =>
          replica.stop(true),
        );
        let deadline = new Promise<void>((resolve) => {
          setTimeout(resolve, 10_000).unref();
        });
        void Promise.race([stopped, deadline]).then(() => {
          // eslint-disable-next-line no-restricted-properties
          process.exit(0);
        });
      } else {
        // eslint-disable-next-line no-restricted-properties
        process.exit(0);
      }
    });

    // todo: run only changed for *.test.mo?
    // todo: run all for *.mo?

    let curRun = Promise.resolve(true);
    let controller = new AbortController();

    let run = debounce(async () => {
      controller.abort();
      await curRun;

      console.clear();
      process.stdout.write("\x1Bc");

      controller = new AbortController();
      curRun = runAll(
        options.reporter,
        filter,
        options.mode,
        true,
        controller.signal,
        extraArgs,
      );
      await curRun;

      console.log("-".repeat(50));
      console.log("Waiting for file changes...");
      console.log(chalk.gray(`Press ${chalk.gray("Ctrl+C")} to exit.`));
    }, 200);

    let watcher = chokidar.watch(
      [path.join(rootDir, "**/*.mo"), path.join(rootDir, "mops.toml")],
      {
        // A predicate replaces glob-based ignoring, so it has to carry both
        // rules: the build/dependency dirs and the checkout boundary (a linked
        // worktree's `.git` is a file, which no ignore glob can prune at).
        ignored: (filePath: string) =>
          isIgnoredDir(filePath, rootDir) ||
          isNestedCheckout(filePath, rootDir),
        ignoreInitial: true,
      },
    );

    watcher.on("all", () => {
      run();
    });
    run();
  } else {
    let passed = await runAll(
      options.reporter,
      filter,
      options.mode,
      false,
      undefined,
      extraArgs,
    );
    if (!passed) {
      cliExit(maxMocExit >= 2 ? 2 : 1);
    }
  }
}

let mocPath = "";
let wasmtimePath = "";

let maxMocExit = 0;
const trackMocExit = (code: number | null) => {
  if (code && code >= 2) {
    maxMocExit = Math.max(maxMocExit, code);
  }
};

async function runAll(
  reporterName: ReporterName | undefined,
  filter = "",
  mode: TestMode = "interpreter",
  watch = false,
  signal?: AbortSignal,
  extraArgs: string[] = [],
): Promise<boolean> {
  let done = await testWithReporter(
    reporterName,
    filter,
    mode,
    watch,
    signal,
    extraArgs,
  );
  return done;
}

export async function testWithReporter(
  reporterName: ReporterName | Reporter | undefined,
  filter = "",
  defaultMode: TestMode = "interpreter",
  watch = false,
  signal?: AbortSignal,
  extraArgs: string[] = [],
): Promise<boolean> {
  maxMocExit = 0;
  let rootDir = getRootDir();
  let files: string[] = [];
  // Anchored to the project root, not cwd: a cwd-relative result would resolve
  // against the wrong base in `isNestedCheckout` when run from a subdirectory.
  let libFiles = globSync(
    path.join(rootDir, "**/test?(s)/lib.mo"),
    MOTOKO_GLOB_CONFIG,
  ).filter((file) => !isNestedCheckout(file, rootDir));
  if (libFiles[0]) {
    files = [libFiles[0]];
  } else {
    let globStr = filter
      ? `**/test?(s)/**/*${filter}*.mo`
      : "**/test?(s)/**/*.test.mo";
    files = globSync(path.join(rootDir, globStr), MOTOKO_GLOB_CONFIG).filter(
      (file) => !isNestedCheckout(file, rootDir),
    );
  }
  if (!files.length) {
    if (filter) {
      console.log(`No test files found for filter '${filter}'`);
      return false;
    }
    console.log("No test files found");
    console.log("Put your tests in 'test' directory in *.test.mo files");
    return false;
  }

  let reporter: Reporter;

  if (!reporterName || typeof reporterName === "string") {
    if (!reporterName) {
      reporterName = "verbose";
    }

    if (reporterName == "compact") {
      reporter = new CompactReporter();
    } else if (reporterName == "files") {
      reporter = new FilesReporter();
    } else if (reporterName == "silent") {
      reporter = new SilentReporter();
    } else {
      reporter = new VerboseReporter();
    }
  } else {
    reporter = reporterName;
  }

  reporter.addFiles(files);

  let config = readConfig();
  let sourcesArr = (await sourcesArgs()).flat();
  let globalMocArgs = getGlobalMocArgs(config);

  if (!mocPath) {
    mocPath = await toolchain.bin("moc");
  }

  let testTempDir = path.join(getRootDir(), ".mops/.test/");

  fs.rmSync(testTempDir, { recursive: true, force: true });
  fs.mkdirSync(testTempDir, { recursive: true });

  let filesWithMode = files.map((file) => {
    let lines = fs.readFileSync(file, "utf8").split("\n");
    let mode = defaultMode;
    if (lines.includes("// @testmode wasi")) {
      mode = "wasi";
    } else if (
      lines.includes("// @testmode replica") ||
      lines.find((line) => line.match(/^(persistent )?actor( class)?/))
    ) {
      mode = "replica";
    }
    return { file, mode };
  });

  let hasWasiTests = filesWithMode.some(({ mode }) => mode === "wasi");
  let hasReplicaTests = filesWithMode.some(({ mode }) => mode === "replica");

  // prepare wasmtime path
  if (hasWasiTests && !wasmtimePath) {
    // ensure wasmtime is installed or specified in config
    if (config.toolchain?.wasmtime) {
      wasmtimePath = await toolchain.bin("wasmtime");
    }
    // fallback wasmtime to global binary if not specified in config (legacy)
    else {
      wasmtimePath = "wasmtime";
      console.log(
        chalk.yellow("Warning:"),
        'Wasmtime is not specified in config. Using global binary "wasmtime". This will be removed in the future.',
      );
      console.log(
        `Run ${chalk.green("mops toolchain use wasmtime")} or add ${chalk.green('wasmtime = "<version>"')} in mops.toml to avoid breaking changes with future versions of mops.`,
      );
    }
  }

  let runTestFile = async ({
    file,
    mode,
  }: {
    file: string;
    mode: TestMode;
  }) => {
    if (signal?.aborted) {
      return;
    }

    // print logs immediately for replica tests because we run them one-by-one
    let mmf = new MMF1(mode === "replica" ? "print" : "store", absToRel(file));

    // same-named tests in different folders must not share a wasm file
    let wasmFile = path.join(
      testTempDir,
      `${absToRel(file).replace(/\.mo$/, "").replace(/[\\/]/g, "__")}.wasm`,
    );

    let promise = new Promise<void>((resolve) => {
      let mocArgs = [
        "--hide-warnings",
        "--error-detail=2",
        ...sourcesArr,
        ...globalMocArgs,
        ...extraArgs,
        file,
      ].filter((x) => x);

      // interpret
      if (mode === "interpreter") {
        let proc = spawn(mocPath, ["-r", ...mocArgs], {
          signal,
        });
        proc.addListener("error", (error: any) => {
          if (error?.code === "ABORT_ERR") {
            return;
          }
          throw error;
        });
        pipeMMF(proc, mmf, trackMocExit).then(resolve);
      }
      // build and run wasm
      else if (mode === "wasi") {
        // build
        let buildProc = spawn(
          mocPath,
          [`-o=${wasmFile}`, "-wasi-system-api", ...mocArgs],
          { signal },
        );
        buildProc.addListener("error", (error: any) => {
          if (error?.code === "ABORT_ERR") {
            return;
          }
          throw error;
        });
        pipeMMF(buildProc, mmf, trackMocExit)
          .then(async () => {
            if (mmf.failed > 0) {
              return;
            }
            // run
            let wasmtimeArgs = [];
            if (
              config.toolchain?.wasmtime &&
              config.toolchain?.wasmtime >= "14.0.0"
            ) {
              wasmtimeArgs = [
                "-C",
                "cache=n",
                "-W",
                "bulk-memory",
                "-W",
                "multi-memory",
                "-W",
                "memory64",
                "-W",
                "max-wasm-stack=4000000",
                "-W",
                "nan-canonicalization=y",
                wasmFile,
              ];
            } else {
              console.error(
                chalk.red(
                  "Minimum wasmtime version is 14.0.0. Please update wasmtime to the latest version",
                ),
              );
              // This promise chain only propagates resolution (`.then(resolve)`),
              // so a throw here would be an unhandled rejection, not an exit.
              // eslint-disable-next-line no-restricted-properties
              process.exit(1);
            }

            let proc = spawn(wasmtimePath, wasmtimeArgs, { signal });
            proc.addListener("error", (error: any) => {
              if (error?.code === "ABORT_ERR") {
                return;
              }
              throw error;
            });

            await pipeMMF(proc, mmf);
          })
          .finally(() => {
            fs.rmSync(wasmFile, { force: true });
          })
          .then(resolve);
      }
      // build and execute in replica
      else if (mode === "replica") {
        // build
        let buildProc = spawn(mocPath, [`-o=${wasmFile}`, ...mocArgs], {
          signal,
        });
        buildProc.addListener("error", (error: any) => {
          if (error?.code === "ABORT_ERR") {
            return;
          }
          throw error;
        });

        pipeMMF(buildProc, mmf, trackMocExit)
          .then(async () => {
            if (mmf.failed > 0) {
              return;
            }

            await startReplicaOnce(replica);

            if (signal?.aborted) {
              return;
            }

            let canisterName = path.parse(file).name;
            let idlFactory = ({ IDL }: any) => {
              return IDL.Service({ runTests: IDL.Func([], [], []) });
            };
            interface _SERVICE {
              runTests: ActorMethod<[], undefined>;
            }

            let canister = await replica.deploy(
              canisterName,
              wasmFile,
              idlFactory,
              undefined,
              signal,
            );

            if (signal?.aborted || !canister) {
              return;
            }

            pipeStdoutToMMF(canister.stream, mmf);

            let actor = (await replica.getActor(canisterName)) as _SERVICE;

            try {
              if (globalThis.mopsReplicaTestRunning) {
                await new Promise<void>((resolve) => {
                  let timerId = setInterval(
                    () => {
                      if (!globalThis.mopsReplicaTestRunning) {
                        resolve();
                        clearInterval(timerId);
                      }
                    },
                    (Math.random() * 1000) | 0,
                  );
                });
              }

              if (signal?.aborted) {
                return;
              }

              globalThis.mopsReplicaTestRunning = true;
              await actor.runTests();
              globalThis.mopsReplicaTestRunning = false;

              mmf.pass();
            } catch (e: any) {
              let stderrStream = new PassThrough();
              pipeStderrToMMF(stderrStream, mmf, path.dirname(file));
              stderrStream.write(e.message);
            }
          })
          .finally(async () => {
            globalThis.mopsReplicaTestRunning = false;
            fs.rmSync(wasmFile, { force: true });
          })
          .then(resolve);
      }
    });

    if (signal?.aborted) {
      return;
    }

    reporter.addRun(file, mmf, promise, mode);

    await promise;
  };

  await parallel(
    os.cpus().length,
    filesWithMode.filter(({ mode }) => mode !== "replica"),
    runTestFile,
  );
  try {
    await parallel(
      1,
      filesWithMode.filter(({ mode }) => mode === "replica"),
      runTestFile,
    );
  } finally {
    if (hasReplicaTests && !watch) {
      await replica.stop();
      fs.rmSync(testTempDir, { recursive: true, force: true });
    }
  }

  if (signal?.aborted) {
    return false;
  }

  return reporter.done();
}

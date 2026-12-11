import { Argument, Command, InvalidArgumentError, Option } from "commander";
import chalk from "chalk";
import events from "node:events";
import process from "node:process";

import { resolve } from "node:path";
import { cliError, handleCliError } from "./error.js";
import { cacheSize, cleanCache, show } from "./cache.js";
import { installMopsHelp } from "./help.js";
import { add } from "./commands/add.js";
import { bench } from "./commands/bench.js";
import { build } from "./commands/build.js";
import { bump } from "./commands/bump.js";
import { check } from "./commands/check.js";
import { checkCandid } from "./commands/check-candid.js";
import { checkStable } from "./commands/check-stable.js";
import { deployed, deployedInit } from "./commands/deployed.js";
import { docsCoverage } from "./commands/docs-coverage.js";
import { docs } from "./commands/docs.js";
import { format, switchToMoFmtHint } from "./commands/format.js";
import { formatVerified } from "./commands/format-verify.js";
import { generateCandid } from "./commands/generate.js";
import { info } from "./commands/info.js";
import { init } from "./commands/init.js";
import { lint } from "./commands/lint.js";
import { installAll } from "./commands/install/install-all.js";
import {
  addMaintainer,
  printMaintainers,
  removeMaintainer,
} from "./commands/maintainer.js";
import { outdated } from "./commands/outdated.js";
import { addOwner, printOwners, removeOwner } from "./commands/owner.js";
import { publish } from "./commands/publish.js";
import { remove } from "./commands/remove.js";
import { search } from "./commands/search.js";
import * as self from "./commands/self.js";
import { sources } from "./commands/sources.js";
import { sync } from "./commands/sync.js";
import { template, TEMPLATES } from "./commands/template.js";
import { test } from "./commands/test/test.js";
import { toolchain } from "./commands/toolchain/index.js";
import { update } from "./commands/update.js";
import {
  getPrincipal,
  getUserProp,
  importPem,
  setUserProp,
} from "./commands/user.js";
import { migrateNew, migrateFreeze } from "./commands/migrate.js";
import { watch } from "./commands/watch/watch.js";
import {
  apiVersion,
  checkApiCompatibility,
  checkConfigFile,
  getGlobalMocArgs,
  readConfig,
  version,
} from "./mops.js";
import { setConflictPolicy } from "./resolve-packages.js";
import { verifyIntegrity } from "./integrity.js";
import { Tool } from "./types.js";
import { TOOLCHAINS } from "./commands/toolchain/toolchain-utils.js";
import { getPocketIcUrl } from "./helpers/pocket-ic-startup.js";

declare global {
  // eslint-disable-next-line no-var
  var mopsReplicaTestRunning: boolean;
}

events.setMaxListeners(20);

// Change working directory for `npm run mops`
let cwd = process.env["MOPS_CWD"];
if (cwd) {
  process.chdir(resolve(cwd));
}

let program = new Command();

const lockedOption = () =>
  new Option(
    "--locked",
    "Require an up-to-date mops.lock and never write it; fails if the lock is missing, stale, or disagrees with mops.toml or the registry (use in CI)",
  );

const moreInfoOption = () => new Option("--verbose", "Show more information");

// Commands that print the underlying tool invocation say what the flag shows.
const verboseConsoleOption = () =>
  new Option("--verbose", "Verbose console output");

const verboseOutputOption = () => new Option("--verbose", "Verbose output");

function parseExtraArgs(variadicArgs?: string[]): {
  extraArgs: string[];
  args: string[];
} {
  const rawArgs = process.argv.slice(2);
  const dashDashIndex = rawArgs.indexOf("--");
  const extraArgs =
    dashDashIndex !== -1 ? rawArgs.slice(dashDashIndex + 1) : [];
  const args = variadicArgs
    ? extraArgs.length > 0
      ? variadicArgs.slice(0, variadicArgs.length - extraArgs.length)
      : variadicArgs
    : [];
  return { extraArgs, args };
}

// Implicit install for build/check/test/bench/generate. Fails on any install
// error: a download that fails its integrity check must not let the command
// carry on against a half-populated `.mops/`. installAll already reported the
// error, so the CliError carries no message.
async function installAllOrExit(options: { locked?: boolean }): Promise<void> {
  let ok = await installAll({
    silent: true,
    lock: options.locked ? "locked" : "maintain",
  });
  if (!ok) {
    cliError();
  }
}

// Validates `--concurrency`; MOPS_CONCURRENCY is parsed in
// install-concurrency.ts because the env var must work without the flag.
function parseConcurrency(value: string): number {
  let parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new InvalidArgumentError("expected an integer >= 1");
  }
  return parsed;
}

// Shared `--help` section describing the enhanced migration `check-limit`
// trimming and its override flag, so the limit behaviour is discoverable
// from `--help`. `withFix` appends the `--fix` hint for commands that support it.
// `withPendingWarning` adds the stable-check pending-migration warning (check / check-stable only).
function enhancedMigrationHelp(
  options: {
    withFix?: boolean;
    withPendingWarning?: boolean;
  } = {},
): string {
  const example = options.withFix ? " (e.g. to --fix older migrations)" : "";
  let text =
    "\nEnhanced migration ([canisters.<name>.migrations]):\n" +
    "  The canister is checked against its migration chain. [migrations].check-limit\n" +
    "  trims it to the last N migrations (older ones are skipped). Pass --no-check-limit\n" +
    `  to use the full chain${example}.`;
  if (options.withPendingWarning) {
    text +=
      "\n  When check-limit is set, the stable check reports if more migrations are pending\n" +
      "  (relative to the deployed .most baseline) than the limit allows — as an error if\n" +
      "  compat failed, otherwise a warning.";
  }
  return text;
}

program.name("mops");

// Environment validation happens once here, so a malformed MOPS_POCKET_IC_URL
// fails every command with the same clean error instead of surfacing as a raw
// stack from whichever code path happens to read it first.
program.hook("preAction", () => {
  try {
    getPocketIcUrl();
  } catch (err) {
    cliError(err instanceof Error ? err.message : String(err));
  }
});

// --version. The short and long flag render comma-separated only when commander
// parses the pair itself, so they are registered separately.
program.version(
  `CLI ${version()}\nAPI ${apiVersion}`,
  "-v, --version",
  "Show the version",
);

program.helpCommand("help [command]", "Show help for a command");

// init
program
  .command("init")
  .description("Create a new project or package here")
  .option("-y, --yes", "Accept all defaults")
  .action(async (options) => {
    await init(options);
  });

// add
program
  .command("add")
  .addArgument(new Argument("<pkg>", "package to install (forms listed below)"))
  .description("Install a package and save it to mops.toml")
  .option(
    "--dev",
    "Add to [dev-dependencies] section (moves an existing dependency)",
  )
  .addOption(moreInfoOption())
  .addHelpText(
    "after",
    `
Accepted <pkg> forms:
  core                          latest version from the mops registry
  core@1.0.0                    specific version
  org/repo[#branch|tag|sha]     GitHub repository
  https://github.com/org/repo   GitHub repository url
  ./pkg                         local package directory
`,
  )
  .action(async (pkg, options) => {
    checkConfigFile();
    // Moving between sections is interactive-only: `mops sync` decides the
    // section itself when it calls add().
    await add(pkg, { ...options, moveSections: true });
  });

// remove
program
  .command("remove")
  .alias("rm")
  .addArgument(
    new Argument("<pkg>", "package to remove, as written in mops.toml"),
  )
  .description("Remove a package from mops.toml")
  .option("--dev", "Only remove from [dev-dependencies]")
  .addOption(moreInfoOption())
  .option("--dry-run", "Do not actually remove anything")
  .action(async (pkg, options) => {
    checkConfigFile();
    // Searching both sections is interactive-only: `mops sync` removes a
    // dual-declared package with one call per section.
    await remove(pkg, { ...options, anySection: true });
  });

// install
program
  .command("install")
  .alias("i")
  .description("Install every dependency from mops.toml")
  .option("--no-toolchain", "Do not install toolchain")
  .addOption(moreInfoOption())
  .addOption(
    new Option(
      "--concurrency <n>",
      "Max simultaneous registry requests (default: derived from the CPU count and open-file limit, 4–16; env var MOPS_CONCURRENCY works on every command)",
    ).argParser(parseConcurrency),
  )
  .addOption(lockedOption())
  .action(async (options) => {
    checkConfigFile();

    // Fired here, awaited below: the check costs a registry round trip the
    // install would otherwise serialize behind, and the two share no state.
    // Settled into a thunk so a rejection during the install cannot surface
    // as an unhandled rejection; awaiting the thunk rethrows it where the
    // serial code used to throw. `mops publish` keeps its check serial — it
    // writes immutable registry state.
    let compatibility = checkApiCompatibility().then(
      (compatible) => () => compatible,
      (err) => () => {
        throw err;
      },
    );

    let ok = await installAll({
      ...options,
      lock: options.locked ? "locked" : "maintain",
    });

    // Bail before the conflicts check: it re-resolves, which reads dependency
    // manifests that a failed install may never have written.
    if (!ok) {
      cliError();
    }

    // An incompatible CLI now completes the install before this error
    // surfaces — accepted, since build/test/sources never check at all.
    let compatible = (await compatibility)();
    if (!compatible) {
      return;
    }

    if (options.toolchain) {
      await toolchain.installAll(options);
    }

    // No explicit conflict check: installAll resolves, and resolution reports
    // conflicts on its own now instead of waiting for a caller to opt in.
  });

// verify
program
  .command("verify")
  .description("Audit installed dependencies against mops.lock")
  .addHelpText(
    "after",
    "\nRe-hashes every file under .mops/ and confirms the lock still matches\nmops.toml and the registry.",
  )
  .action(async () => {
    checkConfigFile();
    let result = await verifyIntegrity();
    if (result.errors.length) {
      cliError(["Integrity check failed", ...result.errors].join("\n"));
    }
    console.log(
      chalk.green("Integrity verified ") +
        `${result.packages} package(s), ${result.files} file(s)`,
    );
  });

// publish
program
  .command("publish")
  .description("Publish the package to the mops registry")
  .option("--no-docs", "Do not generate docs")
  .option("--no-test", "Do not run tests")
  .option("--no-bench", "Do not run benchmarks")
  .option(
    "--dry-run",
    "Run local publish steps without contacting the registry or uploading",
  )
  .addOption(moreInfoOption())
  .action(async (options) => {
    checkConfigFile();
    // dry-run is local-only — skip registry API compatibility check
    if (options.dryRun) {
      await publish(options);
      return;
    }
    // Deliberately serial (unlike `mops install`): publishing writes
    // immutable registry state, so the version gate must hold it back.
    let compatible = await checkApiCompatibility();
    if (compatible) {
      await publish(options);
    }
  });

// sources
program
  .command("sources")
  .description("Print compiler --package flags for resolved dependencies")
  .addHelpText(
    "after",
    "\nOutput is machine-parsed: one `--package <name> <dir>` line per dependency,\nand nothing else on stdout.",
  )
  .option("--no-install", "Do not install dependencies before running sources")
  .addOption(
    new Option(
      "--conflicts <action>",
      "What to do with cross-major dependency version conflicts (reported on stderr)",
    )
      .choices(["ignore", "warning", "error"])
      .default("warning"),
  )
  .action(async (options) => {
    checkConfigFile();
    // Before installAll: that resolves too, and --conflicts governs the whole
    // command, not just the final resolve that produces the sources.
    setConflictPolicy(options.conflicts);
    if (options.install) {
      // `mops sources` stdout is machine-parsed, so it must not write the lock
      // or print integrity output — hence `lock: "skip"`. It has no `--locked`:
      // enforce the lock with a preceding `mops install --locked` step instead
      // of failing in the middle of whatever build invoked it.
      await installAll({ silent: true, lock: "skip", threads: 6 });
    }
    let sourcesArr = await sources(options);
    console.log(sourcesArr.join("\n"));
  });

// moc-args
program
  .command("moc-args")
  .description("Print global moc flags from the [moc] config section")
  .action(async () => {
    checkConfigFile();
    let config = readConfig();
    let args = getGlobalMocArgs(config);
    if (args.length) {
      console.log(args.join("\n"));
    }
  });

// search
program
  .command("search")
  .addArgument(
    new Argument(
      "<text>",
      "text to match against package names, descriptions and keywords; `owner:` and `keyword:` restrict the match to that field",
    ),
  )
  .description("Search the registry for packages")
  .action(async (text) => {
    await search(text);
  });

// info
program
  .command("info")
  .addArgument(new Argument("<pkg>", "package name, as written in mops.toml"))
  .description("Show registry details for a package")
  .option("--versions", "List all published versions, one per line")
  .action(async (pkg: string, options) => {
    await info(pkg, options);
  });

// cache
const cacheCommand = new Command("cache").description(
  "Inspect and clean the package cache",
);

cacheCommand
  .command("size")
  .description("Print the global cache size")
  .action(async () => {
    let size = await cacheSize();
    console.log("Cache size is " + size);
  });

cacheCommand
  .command("show")
  .description("Print the global cache directory path")
  .action(() => {
    console.log(show());
  });

cacheCommand
  .command("clean")
  .description("Delete cached packages, local and global")
  .addOption(
    new Option(
      "--global",
      "Delete only the global cache, keep the project's .mops directory",
    ),
  )
  .addHelpText(
    "after",
    "\nOutside a project, only the global cache is cleaned either way.",
  )
  .action(async (options) => {
    await cleanCache(options);
    console.log("Cache cleaned");
  });

program.addCommand(cacheCommand);

// build
program
  .command("build")
  .addArgument(
    new Argument(
      "[canisters...]",
      "canister names to build (default: every canister in mops.toml)",
    ),
  )
  .description("Build canisters")
  .addOption(verboseConsoleOption())
  .addOption(new Option("--output, -o <output>", "Output directory"))
  .addOption(
    new Option(
      "--check-wasm",
      "Analyze the built Wasm for likely IC0505 complexity risks (also enabled by [build].check-wasm)",
    ),
  )
  .addOption(
    new Option(
      "--no-check-wasm",
      "Skip Wasm complexity analysis even when [build].check-wasm is enabled",
    ),
  )
  .addOption(
    new Option(
      "--check-deploy",
      "Install the built Wasm on PocketIC to detect deployment failures (also enabled by [build].check-deploy)",
    ),
  )
  .addOption(
    new Option(
      "--no-check-deploy",
      "Skip PocketIC deployment validation even when [build].check-deploy is enabled",
    ),
  )
  .addOption(
    new Option(
      "--no-optimize",
      "Skip the [optimize] wasm-opt post-pass even when it is configured in mops.toml",
    ),
  )
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to moc, e.g.:\n  $ mops build -- -Werror",
  )
  .addHelpText(
    "after",
    "\nEnhanced migration ([canisters.<name>.migrations]):\n" +
      "  The canister is built against its full migration chain (every migration is\n" +
      "  compiled into the wasm). If mops check passes but mops build fails while\n" +
      "  [migrations].check-limit is set, re-run with mops check --no-check-limit to\n" +
      "  surface the issue (check trims the chain; build compiles all of it).",
  )
  .addOption(lockedOption())
  .action(async (canisters, options) => {
    checkConfigFile();
    const { extraArgs, args } = parseExtraArgs(canisters);
    await installAllOrExit(options);
    await build(args.length ? args : undefined, {
      ...options,
      outputDir: options.output,
      extraArgs,
    });
  });

// check
program
  .command("check")
  .description("Check canisters or files for errors")
  .addArgument(
    new Argument(
      "[args...]",
      "canister names or file paths (default: every canister in mops.toml)",
    ),
  )
  .addHelpText(
    "after",
    "\nAlso checks stable compatibility for canisters with [check-stable]\nconfigured, and lints when lintoko is pinned in [toolchain] (--no-lint skips).",
  )
  .addOption(verboseConsoleOption())
  .addOption(
    new Option(
      "--fix",
      "Apply autofixes to all files, including transitively imported ones",
    ),
  )
  .addOption(
    new Option(
      "--no-lint",
      "Skip linting even when lintoko is pinned in [toolchain]",
    ),
  )
  .addOption(
    new Option(
      "--no-check-limit",
      "Use the full migration chain, ignoring [migrations].check-limit; also suppresses the pending-migration warning",
    ),
  )
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to moc, e.g.:\n  $ mops check -- -Werror",
  )
  .addHelpText(
    "after",
    enhancedMigrationHelp({ withFix: true, withPendingWarning: true }),
  )
  .addOption(lockedOption())
  .action(async (args, options) => {
    checkConfigFile();
    const { extraArgs, args: argList } = parseExtraArgs(args);
    await installAllOrExit(options);
    await check(argList, {
      ...options,
      extraArgs,
    });
  });

// check-candid
program
  .command("check-candid")
  .description("Check Candid interface compatibility")
  .addArgument(new Argument("<new-candid>", "path to the newer .did file"))
  .addArgument(new Argument("<original-candid>", "path to the published .did"))
  .addOption(lockedOption())
  .action(async (newCandid, originalCandid, options) => {
    checkConfigFile();
    await installAllOrExit(options);
    await checkCandid(newCandid, originalCandid);
  });

// check-stable
program
  .command("check-stable")
  .description("Check stable variable compatibility")
  .addArgument(
    new Argument(
      "[args...]",
      "canister names, or a baseline .most path followed by an optional canister name (default: every canister with [check-stable] configured)",
    ),
  )
  .addOption(verboseConsoleOption())
  .addOption(
    new Option(
      "--no-check-limit",
      "Use the full migration chain, ignoring [migrations].check-limit; also suppresses the pending-migration warning",
    ),
  )
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to moc, e.g.:\n  $ mops check-stable -- -Werror",
  )
  .addHelpText("after", enhancedMigrationHelp({ withPendingWarning: true }))
  .addOption(lockedOption())
  .action(async (args, options) => {
    checkConfigFile();
    const { extraArgs, args: argList } = parseExtraArgs(args);
    await installAllOrExit(options);
    await checkStable(argList, {
      ...options,
      extraArgs,
    });
  });

// deployed
const deployedCommand = new Command("deployed")
  .description("Promote built stable-types files for deployment")
  .argument(
    "[canisters...]",
    "canister names to promote (default: every canister in mops.toml)",
  )
  .addHelpText(
    "after",
    "\nPost-deploy hook: copies .most files from the build directory into the\ndeployed directory, so `mops check-stable` compares against the version you\njust deployed.",
  )
  .addOption(
    new Option(
      "--build-dir <dir>",
      "Directory to read built .most files from (default: [build].outputDir or .mops/.build)",
    ),
  )
  .addOption(
    new Option(
      "--dir <dir>",
      "Destination directory (default: [deployed].dir or deployed)",
    ),
  )
  .action(async (canisters: string[], options) => {
    checkConfigFile();
    await deployed(canisters.length ? canisters : undefined, options);
  });

deployedCommand
  .command("init")
  .addArgument(
    new Argument(
      "[canisters...]",
      "canister names to bootstrap (default: every canister in mops.toml)",
    ),
  )
  .description(
    "Pre-first-deploy bootstrap: create an empty-actor .most baseline in the deployed directory and wire [canisters.<name>.check-stable].path to it. Idempotent",
  )
  .addOption(
    new Option(
      "--dir <dir>",
      "Destination directory (default: [deployed].dir or deployed)",
    ),
  )
  .action(async (canisters: string[], options) => {
    checkConfigFile();
    await deployedInit(canisters.length ? canisters : undefined, options);
  });

program.addCommand(deployedCommand);

// test
program
  .command("test")
  .addArgument(
    new Argument(
      "[filter...]",
      "test names to run (default: every test in test/)",
    ),
  )
  .description("Run tests")
  .addOption(
    new Option("-r, --reporter <reporter>", "Test reporter")
      .choices(["verbose", "compact", "files", "silent"])
      .default("verbose"),
  )
  .addOption(
    new Option("--mode <mode>", "Test mode")
      .choices(["interpreter", "wasi", "replica"])
      .default("interpreter"),
  )
  .option("-w, --watch", "Enable watch mode")
  .addOption(verboseOutputOption())
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to moc, e.g.:\n  $ mops test -- -Werror",
  )
  .addOption(lockedOption())
  .action(async (filterArr, options) => {
    checkConfigFile();
    const { extraArgs, args } = parseExtraArgs(filterArr);
    const filter = args[0] ?? "";
    await installAllOrExit(options);
    await test(filter, { ...options, extraArgs });
  });

// bench
program
  .command("bench")
  .addArgument(
    new Argument(
      "[filter...]",
      "benchmarks to run: a file's name or path selects that file, other text every file whose name contains it (default: every benchmark in bench/)",
    ),
  )
  .description("Run benchmarks")
  .addOption(
    new Option(
      "--gc <gc>",
      "Garbage collector. Under enhanced orthogonal persistence (the default) the GC is fixed to `incremental`; selecting `copying`, `compacting`, or `generational` implies `--legacy-persistence` (moc 1.x only)",
    )
      .choices(["copying", "compacting", "generational", "incremental"])
      .default("incremental"),
  )
  .addOption(
    new Option("--save", "Save benchmark results to .bench/<filename>.json"),
  )
  .addOption(
    new Option(
      "--save-dir <dir>",
      "Save benchmark results to <dir>/<filename>.json instead",
    ),
  )
  .addOption(
    new Option(
      "--compare",
      "Compare results with .bench/<filename>.json and list every changed cell",
    ),
  )
  .addOption(
    new Option(
      "--compare-dir <dir>",
      "Compare results with <dir>/<filename>.json instead",
    ),
  )
  // .addOption(new Option('--force-gc', 'Force GC'))
  .addOption(
    new Option(
      "--query",
      "Measure each cell in a query call instead of an update call",
    ),
  )
  .addOption(
    new Option(
      "--legacy-persistence",
      "Compile benchmark canisters under legacy persistence instead of enhanced orthogonal persistence (the default). moc 1.x only",
    ),
  )
  .addOption(
    new Option(
      "--verbose",
      "Print the benchmark pipeline (compiler, replica, GC, context, persistence, profile, optimization) and stream compiler and replica output",
    ),
  )
  .addOption(
    new Option(
      "--no-optimize",
      "Skip the [optimize] wasm-opt post-pass even when it is configured in mops.toml",
    ),
  )
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to moc, e.g.:\n  $ mops bench -- -Werror",
  )
  .addOption(lockedOption())
  .action(async (filterArr, options) => {
    checkConfigFile();
    const { extraArgs, args } = parseExtraArgs(filterArr);
    const filter = args[0] ?? "";
    await installAllOrExit(options);
    let { saveDir, compareDir, ...benchOptions } = options;
    await bench(filter, {
      ...benchOptions,
      save: saveDir ?? options.save,
      compare: compareDir ?? options.compare,
      extraArgs,
    });
  });

// template
program
  .command("template")
  .description("Add a starter file from a built-in template")
  .addArgument(
    new Argument(
      "[name]",
      "template to apply (default: interactive picker; choices below)",
    ).choices(TEMPLATES.map((t) => t.name)),
  )
  .option(
    "--copyright-owner <owner>",
    "Copyright holder to substitute into a license template",
  )
  .action(async (name, options) => {
    checkConfigFile();
    await template(name, options);
  });

// mops user *
const USER_PROPS = ["name", "site", "email", "github", "twitter"];
const userCommand = new Command("user").description(
  "Manage the registry identity stored on this machine",
);

// user get-principal
userCommand
  .command("get-principal")
  .description("Print your principal")
  .action(async () => {
    await getPrincipal();
  });

// user import
userCommand
  .command("import")
  .addArgument(new Argument("<data>", ".pem file contents (not a path)"))
  .description("Import .pem file data to use as identity")
  .addOption(
    new Option("--no-encrypt", "Do not ask for a password to encrypt identity"),
  )
  .action(async (data, options) => {
    if (await importPem(data, options)) {
      await getPrincipal();
    }
  });

// user set <prop> <value>
userCommand
  .command("set")
  .addArgument(
    new Argument("<prop>", "profile field to write").choices(USER_PROPS),
  )
  .addArgument(new Argument("<value>", "new value for the field"))
  .description("Set a field on the registry profile")
  .action(async (prop, value) => {
    await setUserProp(prop, value);
  });

// user get <prop>
userCommand
  .command("get")
  .addArgument(
    new Argument("<prop>", "profile field to read").choices(USER_PROPS),
  )
  .description("Print a field from the registry profile")
  .action(async (prop) => {
    await getUserProp(prop);
  });

program.addCommand(userCommand);

// mops owner *
const ownerCommand = new Command("owner").description(
  "Manage who owns a published package",
);

// mops owner list
ownerCommand
  .command("list")
  .description("List package owners")
  .action(async () => {
    await printOwners();
  });

// mops owner add
ownerCommand
  .command("add")
  .addArgument(new Argument("<principal>", "principal to add as owner"))
  .description("Add package owner")
  .addOption(new Option("--yes", "Do not ask for confirmation"))
  .action(async (data, options) => {
    await addOwner(data, options.yes);
  });

// mops owner remove
ownerCommand
  .command("remove")
  .addArgument(new Argument("<principal>", "principal to remove as owner"))
  .description("Remove package owner")
  .addOption(new Option("--yes", "Do not ask for confirmation"))
  .action(async (data, options) => {
    await removeOwner(data, options.yes);
  });

program.addCommand(ownerCommand);

// mops maintainer *
const maintainerCommand = new Command("maintainer").description(
  "Manage who can publish a package",
);

// mops maintainer list
maintainerCommand
  .command("list")
  .description("List package maintainers")
  .action(async () => {
    await printMaintainers();
  });

// mops maintainer add
maintainerCommand
  .command("add")
  .addArgument(new Argument("<principal>", "principal to add as maintainer"))
  .description("Add package maintainer")
  .addOption(new Option("--yes", "Do not ask for confirmation"))
  .action(async (data, options) => {
    await addMaintainer(data, options.yes);
  });

// mops maintainer remove
maintainerCommand
  .command("remove")
  .addArgument(new Argument("<principal>", "principal to remove as maintainer"))
  .description("Remove package maintainer")
  .addOption(new Option("--yes", "Do not ask for confirmation"))
  .action(async (data, options) => {
    await removeMaintainer(data, options.yes);
  });

program.addCommand(maintainerCommand);

// bump
program
  .command("bump")
  .addArgument(
    new Argument(
      "[part]",
      "version component to increment (default: interactive picker)",
    ).choices(["major", "minor", "patch"]),
  )
  .description("Bump current package version")
  .action(async (part) => {
    await bump(part);
  });

// sync
program
  .command("sync")
  .description("Make mops.toml match the imports used in code")
  .option(
    "--dry-run",
    "Print what would be added and removed without changing mops.toml, the local cache or mops.lock",
  )
  .action(async (options) => {
    await sync(options);
  });

// outdated
program
  .command("outdated")
  .description("Print outdated dependencies in mops.toml")
  .addArgument(
    new Argument("[pkg]", "check a single package instead of all dependencies"),
  )
  .addOption(
    new Option(
      "--major",
      "Allow updates that cross the caret bound (major versions, or for 0.x.y packages, minor versions)",
    ).conflicts("patch"),
  )
  .addOption(
    new Option(
      "--patch",
      "Restrict updates to patch versions only (e.g. 1.2.3 -> 1.2.4, never 1.2.3 -> 1.3.0)",
    ),
  )
  .addHelpText(
    "after",
    "\nOnly reports versions within the caret bound: it does not cross major\nversions, or pre-1.0 minor versions. Pass --major to widen that.\n" +
      "\nGitHub dependencies are checked against their branch head (one GitHub API call each).\n" +
      "\nExit codes:\n" +
      "  0  everything is up to date\n" +
      "  1  updates are available\n" +
      "  2  the check failed (no mops.toml, unknown [pkg], registry or GitHub lookup error)",
  )
  .action(async (pkg, options) => {
    await outdated(pkg, options);
  });

// update
program
  .command("update")
  .description("Update dependencies to the newest allowed versions")
  .addArgument(
    new Argument(
      "[pkg]",
      "update a single package instead of all dependencies",
    ),
  )
  .addOption(
    new Option(
      "--major",
      "Allow updates that cross the caret bound (major versions, or for 0.x.y packages, minor versions)",
    ).conflicts("patch"),
  )
  .addOption(
    new Option(
      "--patch",
      "Restrict updates to patch versions only (e.g. 1.2.3 -> 1.2.4, never 1.2.3 -> 1.3.0)",
    ),
  )
  .addOption(moreInfoOption())
  .addHelpText(
    "after",
    "\nOnly versions within the caret bound are considered: it does not cross major\nversions, or pre-1.0 minor versions. Pass --major to widen that.\n" +
      "\nRewrites the new versions into mops.toml, and keeps mops.lock in sync.\n" +
      "GitHub dependencies are re-pinned to their branch head (one GitHub API call each).\n" +
      "\nExit codes:\n" +
      "  0  mops.toml is up to date\n" +
      "  2  the update could not be run or completed (no mops.toml, unknown [pkg],\n" +
      "     or a dependency failed to update)",
  )
  .action(async (pkg, options) => {
    await update(pkg, options);
  });

// toolchain
const toolchainCommand = new Command("toolchain")
  .description("Install and inspect the tools mops builds with")
  .addHelpText(
    "after",
    `\nManages: ${TOOLCHAINS.map((s) => `"${s}"`).join(", ")}.`,
  );

toolchainCommand
  .command("use")
  .description("Install specified tool version and update mops.toml")
  .addArgument(new Argument("<tool>", "tool to install").choices(TOOLCHAINS))
  .addArgument(
    new Argument(
      "[version]",
      "version to install (defaults to interactive picker)",
    ),
  )
  .option(
    "--prerelease",
    "Include prereleases in the picker, and let `latest` resolve to one",
  )
  .action(async (tool, version, options) => {
    checkConfigFile();
    await toolchain.use(tool, version, { prerelease: options.prerelease });
  });

toolchainCommand
  .command("update")
  .description(
    "Update specified tool or all tools to the newest compatible version and update mops.toml",
  )
  .addArgument(
    new Argument(
      "[tool]",
      "tool to update (defaults to all configured tools)",
    ).choices(TOOLCHAINS),
  )
  .option(
    "--major",
    "Allow updates that cross the caret bound (major versions, or for 0.x.y tools, minor versions)",
  )
  .action(async (tool: Tool | undefined, options: { major?: boolean }) => {
    checkConfigFile();
    await toolchain.update(tool, options);
  });

toolchainCommand
  .command("info")
  .description("Show release information about a toolchain tool")
  .addArgument(
    new Argument("<tool>", "tool to show releases for").choices(TOOLCHAINS),
  )
  .option(
    "--versions",
    "List release versions, one per line (highest version first; first GitHub page by default)",
  )
  .option(
    "--all",
    "With --versions, fetch every release page instead of the first page only",
  )
  .option("--prerelease", "Include prereleases instead of stable releases only")
  .action(async (tool: Tool, options) => {
    await toolchain.info(tool, options);
  });

toolchainCommand
  .command("bin")
  .description("Get path to the tool binary")
  .addArgument(
    new Argument("<tool>", "tool to get the binary for").choices(TOOLCHAINS),
  )
  .action(async (tool) => {
    let bin = await toolchain.bin(tool);
    console.log(bin);
  });

program.addCommand(toolchainCommand);

// migrate
const migrateCommand = new Command("migrate").description(
  "Manage enhanced migration chains for stable state",
);

migrateCommand
  .command("new")
  .addArgument(new Argument("<name>", "migration name; also the file name"))
  .addArgument(
    new Argument(
      "[canister]",
      "canister to add the migration for (default: the only canister)",
    ),
  )
  .description("Create a new migration file in the next-migration directory")
  .action(async (name, canister) => {
    checkConfigFile();
    await migrateNew(name, canister);
  });

migrateCommand
  .command("freeze")
  .addArgument(
    new Argument(
      "[canister]",
      "canister to freeze for (default: the only canister)",
    ),
  )
  .description("Move the next migration into the frozen chain")
  .action(async (canister) => {
    checkConfigFile();
    await migrateFreeze(canister);
  });

program.addCommand(migrateCommand);

// generate
const generateCommand = new Command("generate").description(
  "Generate source-derived artifacts (Candid, ...)",
);

generateCommand
  .command("candid")
  .description("Generate the curated .did file from current Motoko source")
  .addArgument(
    new Argument(
      "[canisters...]",
      "canister names to generate for (default: every canister in mops.toml)",
    ),
  )
  .addHelpText(
    "after",
    "\nOverwrites [canisters.<name>].candid when it is set; otherwise writes\n<name>.did next to `main` and sets the field.",
  )
  .addOption(
    new Option(
      "--output, -o <output>",
      "Write the generated .did to <output> (single-canister only; does not touch mops.toml)",
    ),
  )
  .addOption(verboseConsoleOption())
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to moc, e.g.:\n  $ mops generate candid -- -Werror",
  )
  .addOption(lockedOption())
  .action(async (canisters, options) => {
    checkConfigFile();
    const { extraArgs, args } = parseExtraArgs(canisters);
    await installAllOrExit(options);
    await generateCandid(args.length ? args : undefined, {
      ...options,
      extraArgs,
    });
  });

program.addCommand(generateCommand);

// self
const selfCommand = new Command("self").description(
  "Update or remove the mops CLI itself",
);

selfCommand
  .command("update")
  .description("Update mops CLI to the latest version")
  .option(
    "--major",
    "Allow updating across major versions without confirmation (major releases contain breaking changes)",
  )
  .action(async (options: { major?: boolean }) => {
    await self.update(options);
  });

selfCommand
  .command("uninstall")
  .description("Uninstall mops CLI")
  .action(async () => {
    await self.uninstall();
  });

program.addCommand(selfCommand);

// watch
program
  .command("watch")
  .description("Watch *.mo files and rerun checks on change")
  .option("-e, --error", "Check *.mo files for syntax errors (always on)")
  .option("-w, --warning", "Check *.mo files for warnings (on by default)")
  .option("-f, --format", "Format Motoko code (on by default)")
  .option("-t, --test", "Run tests (opt-in)")
  .addHelpText(
    "after",
    "\nWith no flags, runs the default set: errors, warnings and formatting.\n" +
      "Passing any flag runs only the selected tasks (error checking is always on).\n" +
      "Tests never run unless requested:\n" +
      "  $ mops watch -t     # errors + tests\n" +
      "  $ mops watch -tw    # errors + tests + warnings",
  )
  .action(async (options) => {
    checkConfigFile();
    await watch(options);
  });

// format
program
  .command("format")
  .alias("fmt")
  .addArgument(
    new Argument(
      "[filter...]",
      "format only .mo files whose path contains this text",
    ),
  )
  .description("Format Motoko code")
  .addOption(
    new Option("--check", "Check code formatting (do not change source files)"),
  )
  .addOption(
    new Option(
      "--verify",
      "Run `mops check` after formatting and revert the formatting if it fails",
    ).conflicts("check"),
  )
  .addHelpText(
    "after",
    `\nRuns mo-fmt when it is pinned in [toolchain]. Without the pin, falls back to the bundled Prettier plugin, which is deprecated.\n${switchToMoFmtHint()}`,
  )
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to mo-fmt, e.g.:\n  $ mops format -- --syntax moc2",
  )
  .action(async (filterArr, options) => {
    checkConfigFile();
    // Variadic filter only to absorb the `--` passthrough operands (Commander
    // counts them against the declared arity); a single filter is supported.
    let { extraArgs, args } = parseExtraArgs(filterArr);
    if (args.length > 1) {
      cliError(`mops format takes one filter, got: ${args.join(", ")}`);
    }
    let filter = args[0] ?? "";
    let { ok } = options.verify
      ? await formatVerified(filter, extraArgs)
      : await format(filter, { ...options, extraArgs });
    if (!ok) {
      cliError();
    }
  });

// lint
program
  .command("lint")
  .addArgument(
    new Argument(
      "[filter...]",
      "lint only .mo files whose path contains this filter (default: all)",
    ),
  )
  .description("Lint Motoko code")
  .addOption(verboseOutputOption())
  .addOption(new Option("--fix", "Apply fixes"))
  .addOption(
    new Option(
      "-r, --rules <directory...>",
      "Directories containing rules (can be used multiple times)",
    ),
  )
  .addOption(
    new Option(
      "--no-check-limit",
      "Lint the full migration chain, ignoring [migrations].check-limit",
    ),
  )
  .addHelpText(
    "after",
    "\nArguments after -- are forwarded directly to lintoko, e.g.:\n  $ mops lint -- --severity warning",
  )
  .addHelpText("after", enhancedMigrationHelp({ withFix: true }))
  .action(async (filterArr, options) => {
    checkConfigFile();
    // Variadic filter only to absorb the `--` passthrough operands (Commander
    // counts them against the declared arity); a single filter is supported.
    const { extraArgs, args } = parseExtraArgs(filterArr);
    await lint(args[0], {
      ...options,
      extraArgs,
      noCheckLimit: options.checkLimit === false,
    });
  });

// docs
const docsCommand = new Command("docs").description(
  "Generate docs and report documentation coverage",
);

docsCommand
  .command("generate")
  .description("Generate documentation for Motoko code")
  .addOption(new Option("--source <source>", "Source directory").default("src"))
  .addOption(
    new Option("--output, -o <output>", "Output directory").default("docs"),
  )
  .addOption(
    new Option("--format <format>", "Output format")
      .default("md")
      .choices(["md", "adoc", "html"]),
  )
  .action(async (options) => {
    checkConfigFile();
    await docs(options);
  });

docsCommand
  .command("coverage")
  .description("Documentation coverage report")
  .addOption(
    new Option(
      "-s, --source <source>",
      "Source directory (with .mo files)",
    ).default("src"),
  )
  .addOption(
    new Option("-r, --reporter <reporter>", "Coverage reporter")
      .choices(["files", "compact", "missing", "verbose"])
      .default("files"),
  )
  .addOption(
    new Option(
      "-t, --threshold <threshold>",
      "Coverage threshold (0-100). If total coverage is below threshold, exit with error code 1",
    ).default(70),
  )
  .action(async (options) => {
    checkConfigFile();
    await docsCoverage(options);
  });
program.addCommand(docsCommand);

// Safety net for CliErrors raised where no await can catch them — debounced
// watch runs, resolve-only promise chains — routed to the single handler
// instead of Node's unhandled-rejection crash banner.
process.on("unhandledRejection", handleCliError);

// Last, so the walk reaches every command registered above.
installMopsHelp(program);

program.parseAsync().catch(handleCliError);

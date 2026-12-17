import process from "node:process";
import path from "node:path";
import fs from "node:fs";
import { Identity } from "@icp-sdk/core/agent";
import chalk from "chalk";
import prompts from "prompts";
import { decodeFile } from "./pem.js";
import { CliError, cliError } from "./error.js";
import { Config, Dependency } from "./types.js";
import { mainActor } from "./api/actors.js";
import { getPackageId } from "./helpers/get-package-id.js";
import { FILE_PATH_REGEX } from "./constants.js";
import { getWasmBindings } from "./wasm.js";

// (!) make changes in pair with backend
export let apiVersion = "1.3";

export let globalConfigDir = "";
export let globalCacheDir = "";

// OS specific dirs
if (process.platform == "win32") {
  globalConfigDir = path.join(process.env.LOCALAPPDATA || "", "mops/config");
  globalCacheDir = path.join(process.env.LOCALAPPDATA || "", "mops/cache");
} else if (process.platform == "darwin") {
  globalConfigDir = path.join(
    process.env.HOME || "",
    "Library/Application Support/mops",
  );
  globalCacheDir = path.join(process.env.HOME || "", "Library/Caches/mops");
} else {
  globalConfigDir = path.join(process.env.HOME || "", ".config/mops");
  globalCacheDir = path.join(process.env.HOME || "", ".cache/mops");
}
// XDG overrides
if (process.env.XDG_CONFIG_HOME) {
  globalConfigDir = path.join(process.env.XDG_CONFIG_HOME, "mops");
}
if (process.env.XDG_CACHE_HOME) {
  globalCacheDir = path.join(process.env.XDG_CACHE_HOME, "mops");
}

export let getIdentity = async (): Promise<Identity | undefined> => {
  let identityPem = path.resolve(globalConfigDir, "identity.pem");
  let identityPemEncrypted = path.resolve(
    globalConfigDir,
    "identity.pem.encrypted",
  );
  if (fs.existsSync(identityPemEncrypted)) {
    let res = await prompts({
      type: "invisible",
      name: "value",
      message: "Enter password:",
    });
    try {
      return decodeFile(identityPemEncrypted, res.value);
    } catch (e) {
      cliError("Error: Invalid password");
    }
  }
  if (fs.existsSync(identityPem)) {
    return decodeFile(identityPem);
  }
  return undefined;
};

export function getClosestConfigFile(dir = process.cwd()): string {
  if (!path.basename(dir)) {
    return "";
  }
  let configFile = path.join(dir, "mops.toml");
  if (fs.existsSync(configFile)) {
    return configFile;
  }
  return getClosestConfigFile(path.resolve(dir, ".."));
}

export function getRootDir() {
  let configFile = getClosestConfigFile();
  if (!configFile) {
    return "";
  }
  return path.dirname(configFile);
}

/**
 * Resolve a path from mops.toml config (relative to project root)
 * into a path relative to the current working directory.
 */
export function resolveConfigPath(configPath: string): string {
  return path.relative(process.cwd(), path.resolve(getRootDir(), configPath));
}

// `mops outdated`/`mops update` pass their documented "check failed" code 2.
export function checkConfigFile(exitCode = 1): void {
  let configFile = getClosestConfigFile();
  if (!configFile) {
    throw new CliError(
      `Error: Config file 'mops.toml' not found. Please run ${chalk.green("mops init")} first`,
      exitCode,
    );
  }
}

export function progressBar(step: number, total: number) {
  let done = Math.round((step / total) * 10);
  return `[${":".repeat(done)}${" ".repeat(Math.max(0, 10 - done))}]`;
}

export function parseGithubURL(href: string) {
  const url = new URL(href);
  let branchAndSha = url.hash?.substring(1).split("@");
  let branch = branchAndSha[0] || "master";
  let commitHash = branchAndSha[1] || "";
  let [org, gitName] = url.pathname.split("/").filter((path) => !!path);
  org = org || "";
  gitName = gitName || "";

  if (gitName?.endsWith(".git")) {
    gitName = gitName.substring(0, gitName.length - 4);
  }
  return { org, gitName, branch, commitHash };
}

// Anonymous api.github.com requests share 60/h per IP, and a CI runner can be handed an IP whose budget is already spent.
export function githubToken(): string | undefined {
  return process.env.GITHUB_TOKEN || undefined;
}

export function githubApiHeaders(): Record<string, string> {
  let token = githubToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getGithubCommit(repo: string, ref: string): Promise<any> {
  let headers = githubApiHeaders();
  let res = await fetch(`https://api.github.com/repos/${repo}/commits/${ref}`, {
    headers,
  });
  let json: any = await res.json();

  // try on main branch
  if (json.message && ref === "master") {
    res = await fetch(`https://api.github.com/repos/${repo}/commits/main`, {
      headers,
    });
    json = await res.json();
  }

  if (!res.ok || !json.sha) {
    // a stale token fails where an anonymous request would not
    let hint =
      res.status === 401 && githubToken() ? " (check GITHUB_TOKEN)" : "";
    throw new Error(
      `Failed to fetch commit for ${repo}#${ref}: ${json.message || `HTTP ${res.status}`}${hint}`,
    );
  }

  return json;
}

export function getDependencyType(version: string) {
  if (!version || typeof version !== "string") {
    throw Error(`Invalid dependency value "${version}"`);
  }
  if (version.startsWith("https://github.com/")) {
    return "github";
  } else if (version.match(FILE_PATH_REGEX)) {
    return "local";
  } else {
    return "mops";
  }
}

export function parseDepValue(name: string, value: string): Dependency {
  let depType = getDependencyType(value);
  if (depType === "github") {
    return { name, repo: value, version: "" };
  } else if (depType === "local") {
    return { name, repo: "", path: value, version: "" };
  } else {
    return { name, repo: "", version: value };
  }
}

// Resolution reads each dependency's mops.toml several times; JSON.parse is
// much cheaper than parsing TOML again.
let parsedToml = new Map<string, string>();

export function readConfig(configFile = getClosestConfigFile()): Config {
  let text = fs.readFileSync(configFile).toString();
  let json = parsedToml.get(text);
  if (json === undefined) {
    json = getWasmBindings().parse_toml(text);
    parsedToml.set(text, json);
  }
  let toml = JSON.parse(json);

  let processDeps = (deps: any) => {
    Object.entries(deps).forEach(([name, data]) => {
      if (!data || typeof data !== "string") {
        throw Error(`Invalid dependency value ${name} = "${data}"`);
      }
      deps[name] = parseDepValue(name, data);
    });
  };

  processDeps(toml.dependencies || {});
  processDeps(toml["dev-dependencies"] || {});

  let config: Config = { ...toml };

  Object.entries(config.requirements || {}).forEach(([name, value]) => {
    if (name === "moc" || name === "lintoko") {
      config.requirements = config.requirements || {};
      config.requirements[name] = value;
    }
  });

  return config;
}

export function getGlobalMocArgs(config: Config): string[] {
  if (!config.moc?.args) {
    return [];
  }
  if (typeof config.moc.args === "string") {
    cliError(
      `[moc] config 'args' should be an array of strings in mops.toml config file`,
    );
  }
  return config.moc.args;
}

export function writeConfig(
  config: Config,
  configFile = getClosestConfigFile(),
) {
  let resConfig: any = JSON.parse(JSON.stringify(config));

  let deps = resConfig.dependencies || {};
  Object.entries(config.dependencies || {}).forEach(
    ([name, { repo, path, version }]) => {
      deps[name] = repo || path || version;
    },
  );

  let devDeps = resConfig["dev-dependencies"] || {};
  Object.entries(config["dev-dependencies"] || {}).forEach(
    ([name, { repo, path, version }]) => {
      devDeps[name] = repo || path || version;
    },
  );

  let original = fs.existsSync(configFile)
    ? fs.readFileSync(configFile).toString()
    : "";
  fs.writeFileSync(
    configFile,
    getWasmBindings().write_toml(original, JSON.stringify(resConfig)),
  );
}

export function formatDir(name: string, version: string) {
  return path.join(getRootDir(), ".mops", getPackageId(name, version));
}

export function formatGithubDir(name: string, repo: string) {
  const { branch, commitHash } = parseGithubURL(repo);
  return path.join(
    getRootDir(),
    ".mops/_github",
    `${name}#${branch.replaceAll("/", "___")}` +
      (commitHash ? `@${commitHash}` : ""),
  );
}

// warn on minor mismatch
// err on major mismatch
export async function checkApiCompatibility() {
  let actor = await mainActor();
  let backendApiVer = await actor.getApiVersion();
  if (backendApiVer.split(".")[0] !== apiVersion.split(".")[0]) {
    console.log(
      chalk.red("ERR: ") +
        `CLI incompatible with backend. CLI v${apiVersion}, Backend v${backendApiVer}`,
    );
    console.log(
      "Run " + chalk.greenBright("mops self update") + " to upgrade cli.",
    );
    return false;
  } else if (backendApiVer.split(".")[1] !== apiVersion.split(".")[1]) {
    console.log("-".repeat(50));
    console.log(
      chalk.yellow("WARN: ") +
        `CLI probably incompatible with backend. CLI v${apiVersion}, Backend v${backendApiVer}`,
    );
    console.log(
      "Recommended to run " +
        chalk.greenBright("mops self update") +
        " to upgrade cli.",
    );
    console.log("-".repeat(50));
  }
  return true;
}

export function version() {
  let packageJson = JSON.parse(
    fs.readFileSync(new URL("./package.json", import.meta.url)).toString(),
  );
  return packageJson.version;
}

# Mops CLI Changelog

## Next

## 3.9.0
- Commands that edit `mops.toml`, such as `mops add`, `mops remove`, `mops update` and `mops toolchain use`, keep its comments and formatting. They change only the keys they edit; before, they rewrote the whole file, which deleted every comment and reformatted arrays (#926).
- `mops.toml` is now read with the same TOML parser that edits it, Rust's `toml_edit`, built into the CLI's Wasm module, so the two can't disagree on what a valid file is. `smol-toml` is removed. A `mops.toml` that a command creates writes arrays as `["a"]` instead of `[ "a" ]`.
- **Behaviour change**: a `mops bench` filter that names a benchmark file runs only that file. `mops bench sort` runs `bench/sort.bench.mo` but no longer `bench/sortBig.bench.mo`. The name can include directories or the `.bench.mo` suffix, such as `mops bench bench/sort.bench.mo`. A filter that names no file still runs every file whose name contains it.
- `mops bench --save-dir <dir>` and `mops bench --compare-dir <dir>` save to and compare with a directory other than `.bench/`, so a baseline measured in another checkout can be reused across branches.
- `mops bench --compare` lists every cell that changed from the saved results after the tables, with exact values, and warns when the saved results were measured with another `moc` version, PocketIC version, or GC.
- `mops bench`, `mops test` and `mops build --check-deploy` no longer hang when the PocketIC server they started stops responding. Stopping a server that ignores SIGTERM waited for it to exit with no timeout, so the command never exited and never printed the error that stopped it, such as a timed-out call. The server now gets 5 seconds to exit before it is killed, and the instance teardown gets 5 seconds too. The same wait also hung on a server that crashed while starting.

## 3.8.2
- `mops test` no longer fails at random when two test files share a name in different folders, such as `test/Map.test.mo` and `test/pure/Map.test.mo`. Both compiled to the same wasm file, so a test running in parallel could load the other's wasm while it was being written, or after it was deleted. Each test now gets its own wasm file.

## 3.8.1
- `tar` is updated from 7.5.22 to 8.0.3, which fixes 10 advisories, most of them high severity: a crafted archive could place files or links outside the extraction directory, smuggle entries through PAX headers, or crash or hang extraction. No 7.x release fixes them. `mops` uses `tar` to unpack the toolchains it downloads, such as `moc` and `wasmtime`, and to pack the docs that `mops publish` uploads; both work as before.
- `glob` is updated to 14.0.7 and `minimatch` to 11.0.9, which fix GHSA-qxr8-q827-836c (`ignore` patterns without the brace-expansion limit), GHSA-cf2h-pxjq-68xw (quadratic compile time for long wildcard patterns), and GHSA-hqmv-qgp3-jx75 (a pattern cache that can exhaust memory). `mops` finds the same files as before.

## 3.8.0
- **Behaviour change**: `mops toolchain update` stays within the caret range of each pin, as `mops update` does for packages: the same major version, or the same minor version for `0.x.y`. A project pinned to `moc` 1.16.1 now gets the newest 1.x release instead of jumping to 2.x. When a newer release is out of range, the command names it. To cross the bound, pass the new `--major` flag. A pin that is not a semantic version, such as `wasm-opt` `133`, changes only with `--major`. A pin to a local file is always skipped, as `mops update` skips path dependencies; before, `update` replaced it with the latest release.
- **Behaviour change**: `mops toolchain use <tool> latest`, `mops toolchain update --major` and the `latest` line of `mops toolchain info` resolve to the stable release with the highest version, as Cargo does. A tag with a semver prerelease suffix, such as `2.3.0-rc.1`, counts as a prerelease even when GitHub does not flag it. They took the most recently published release, so a bugfix on an older line, such as `moc` 1.16.2 published after 2.0, became `latest`. The interactive `mops toolchain use <tool>` picker also lists releases highest version first, so it no longer preselects that bugfix.
- `wasm-opt` release lists, such as `mops toolchain info wasm-opt --versions` and the picker, show only Binaryen's `version_N` releases, highest first. They also listed the repo's old `1.38.x` tags, which `mops` cannot install, and put `99` above `131`.

## 3.7.1
- Rebuilding a release now gives the same `cli.tgz` every time, so its published SHA256 can be verified. `wasm-bindgen` is updated to 0.2.130: 0.2.106 ordered the type section of the CLI's wasm differently from run to run.
- `glob` is updated to 14.0.4 and `minimatch` to 11.0.5, which fix GHSA-g3hv-75wg-m249 (denial of service through a pattern that expands into very many parts) and GHSA-3g3m-2fjr-6pw4 (an aborted async glob that keeps reading directories), both medium severity. `mops` finds the same files as before.
- The unused `jsdom` dependency is removed, along with `undici`, which it pulled in. Neither was in the CLI bundle, so `npm i -g ic-mops` no longer installs code that `mops` never loads, with its 8 open `undici` advisories.
- The CLI bundle is now built from the same `package-lock.json` that CI tests. It was built from a `bun.lock` that had not changed since August, so its dependency versions differed from the ones CI ran, for example `pretty-ms` and `p-map`.

## 3.7.0
- **Deprecation**: the Prettier plugin bundled in `mops format` is deprecated, since its repository is being archived. `mops format` without `mo-fmt` pinned in `[toolchain]` still formats with it, but prints a warning on every run, and `mops watch --format` shows the warning under its format status. To switch, run `mops toolchain use mo-fmt 0.5.0`, move Motoko options from `.prettierrc` to `mo-fmt.toml`, and commit one reformat. The [migration guide](https://docs.mops.one/cli/mops-format#switch-from-prettier) maps each `.prettierrc` option. `mo-fmt` has no Windows build, so on Windows the warning says to run `mops` under WSL instead. The plugin will be removed in a future major version.
- The `mo-fmt` version that `mops format` suggests pinning is now 0.5.0.

## 3.6.0
- `mops build` keeps the Wasm `name` section that `moc` emits, so a trap on the IC shows Motoko function names in its backtrace instead of bare function indices (#901). Adding the Candid metadata re-encoded the whole module and dropped the section, and `[optimize] keep-names` and `ic-wasm --keep-name-section` ran too late to bring it back. `moc` already embeds `candid:service` and `candid:args`, so `mops build` no longer rewrites `moc`'s output. Only `[optimize]`, when set, still changes the Wasm.
- **Behaviour change**: `mops build` no longer embeds a `.did` file as `candid:service` metadata: neither a canister's `candid` file nor, without one, the generated `.did`. The Wasm carries the interface `moc` embeds, which has no init signature such as `(start : nat) ->`, so this changes `candid:service` for every actor class; the init argument types are in `candid:args`. `candid` still fails the build on a breaking interface change. `moc` has no input for a canister's own interface, so the swap patched its output after the fact, and a hand-edited file could hide methods the canister still has. Migration: tooling that read init types or a hand-edited interface out of `candid:service` should read `candid:args`, or the `.did` file itself.
- `mops build` no longer overwrites the `candid:args` metadata with `initArg`. By IC convention `candid:args` holds the init argument types, such as `(nat)`, which `moc` writes; `initArg` is a value, such as `(42)`, so tools that read the section got a value where they expected types. `initArg` is now used only by `--check-deploy`.
- A failed Candid compatibility check in `mops build` and `mops check-candid` prints why, for example the method that the new interface is missing, or the syntax error in the `.did` file.
- **Behaviour change**: `mops build` and `mops deployed` resolve the default `.mops/.build` output directory from the project root, as they already did for `[build].outputDir`. Run from a subdirectory, `mops build` wrote to `<subdirectory>/.mops/.build`.
- **Behaviour change**: `mops build` and `mops generate candid` reject `--enhanced-migration` in `[moc].args` or `[build].args` for a canister with `[migrations]`, as `mops check` does. The check ran only for canisters that set their own `args`, so the flag reached `moc` twice.
- **Behaviour change**: on `moc` 1.15 or later, `mops build` fails when a canister with enhanced migrations sets `[canisters.<name>.check-stable].path` to a file that does not exist, as `mops check` and `mops check-stable` already did. The build skipped the `--stable-baseline` check without a word. Before the first deploy, run `mops deployed init <canister>` to create an empty-actor baseline.
- `mops check` and `mops check-stable` decide whether to pass `--stable-baseline` from the same flags as `mops build`, including `[moc].args` and `--` flags. With `--enhanced-migration` in `[moc].args`, only `mops build` ran the baseline check.
- `mops build --check-deploy` without a `pocket-ic` pin fails before it compiles anything, instead of after every canister is built. When a canister sets no `initArg` and the default `()` does not fit its init arguments, the error says to set `initArg`, instead of reporting an invalid `initArg`.
- The `MOPS-WASM-COMPLEXITY` warning no longer suggests running `mops build --check-deploy` when the build already runs it.
- `mops build` no longer leaves a `.<canister>.buildlock` file in the output directory for each canister.
- `mops build` and `mops generate candid` reject `-o` (or `-o=<file>`) in `[moc].args`, `[build].args`, `[canisters.<name>].args` or `--` flags before compiling. `-o` was passed on to `moc`, with a warning only for a separate `-o` outside `[moc].args`, and `moc` then wrote its output where `mops` never looked: `mops build` reported success with the previous build's files, or failed on a first build.
- `mops build` deletes a canister's earlier `.wasm` before compiling it, and fails if `moc` writes no Wasm, so a rebuild that compiles nothing can't pass off the old Wasm as new.

## 3.5.1
- `mops bench` instruction counts no longer depend on the order of the cells. An incremental GC cycle can span several messages, and a cell that started while one was in progress paid for the GC's write and allocation barriers: 20-40% more instructions for code that writes many pointers, such as sorting a generic array, in about every other cell. `mops bench` now compiles without `--force-gc`, which started a new cycle after every message, and sends empty messages before each cell until no cycle is in progress. The legacy GCs of `moc` 1.x are still compiled with `--force-gc`.
- `mops bench` runs benchmark files that share a name, such as `bench/a/sort.bench.mo` and `bench/b/sort.bench.mo`, each in its own canister. Both were deployed under the file name, so the second deploy replaced the first and both files reported the second one's results. The two also compiled into the same temporary directory at the same time, which could deploy a half-written wasm. Such files now save to `.bench/` under their path from the project root, for example `.bench/bench__a__sort.bench.json`, so they no longer overwrite each other's results. A file whose name is unique keeps `.bench/<filename>.json`.
- `smol-toml` is updated to 1.9.1, which closes GHSA-r4xh-jqrq-34v2 (medium severity): parsing took time quadratic in the number of lines, so a large TOML document could stall the parser. `mops` parses `mops.toml` on nearly every command, including each installed dependency's own. 1.9 also rejects a few forms of invalid TOML that 1.7 accepted, such as a local date or time with a UTC offset.
- `undici`, a dependency of `jsdom`, is updated to 7.30.0, which closes 10 advisories, 2 of them high severity.

## 3.5.0
- `mops bench` shows in the Heap table exactly what a cell allocates. It used to add about 35 KiB of measurement overhead to every cell. The Garbage Collection table, which is now always 0, is no longer printed. With a legacy GC on `moc` 1.x, such as `--gc copying`, Heap likewise shows everything a cell allocates, no longer split into what it retained (Heap) and its garbage (Garbage Collection). Instruction counts no longer include the lookup of the cell function, about 36 instructions per cell.
- `mops publish` compiles benchmarks with the same `moc` flags as `mops bench`. It hard-coded the copying GC after the `[moc] args` from `mops.toml`, overriding a GC chosen there, and failed on `moc` 2.0.0.
- `mops bench` compiles its benchmark canister without the `persistent` keyword on `moc` 2.0.0 and later. moc 2 makes actors persistent by default and warns about the redundant keyword (M0217), so `-Werror` in `[moc] args` failed every benchmark. moc 1.x still gets `persistent`, which it requires.
- `mops bench --gc copying`, `--gc compacting`, `--gc generational` and `--legacy-persistence` fail with an explanation on `moc` 2.0.0 and later, which has no legacy persistence and only the incremental GC. They used to fail inside `moc` with `unknown option '--legacy-persistence'`.
- `mops bench` prints `moc`'s diagnostics and `Failed to compile bench/<file>.bench.mo` when a benchmark does not compile, instead of a stack trace. `moc` 2 turns several warnings into errors, such as a non-exhaustive `switch` (M0145), so benchmarks that compiled on `moc` 1 can fail this way.
- `mops toolchain use moc` reports that `moc` 2.0.0 and later have no Intel-Mac build, instead of failing the download with `ERROR 404`.
- The GitHub workflow that `mops init` and `mops template github-workflow:mops-test` add installs mops 3 instead of mops 1. mops 1 passes `moc` flags that `moc` 2 removed, so the workflow failed in a project that pins `moc` 2.
- Set `GITHUB_TOKEN` to authenticate the GitHub API requests mops makes: resolving a GitHub dependency's branch or tag to a commit (`mops add org/repo`, `mops outdated`, `mops update`, and `mops install` when nothing names the commit), looking up `mops toolchain` releases, and reading release notes in `mops publish`. GitHub allows 60 unauthenticated requests an hour per IP address, and a shared CI runner can start a job with that budget spent, which can make `mops add org/repo` fail with `API rate limit exceeded`. In GitHub Actions, pass `GITHUB_TOKEN: ${{ github.token }}`. The token goes only to `api.github.com`, and a token GitHub rejects fails the lookup instead of falling back to an anonymous request.
- `mops check <files...>` checks all the files in a single `moc` run on `moc` 2.0.0 and later, instead of one run per file. moc 2 checks each file on its own, so a library several of the files import is type-checked once and its warnings are printed once, and an error in one file no longer stops the files after it from being checked. `mops check --fix` collects its fixes from one run the same way. When several files are checked together, a failure reads `✗ Check failed for 3 files`, since moc's diagnostics already name the files at fault. Older `moc` versions concatenate several files into one program, so they keep one run per file.

## 3.4.2
- `mops format` and `mops lint` skip files the project's `.gitignore` excludes, such as generated sources. Both pass the files they select to the tool by name, and `mo-fmt` honours `.gitignore` only when it walks a directory, so a generated file was formatted and counted in `mops format --check` (motoko-core reported 104 files for 103 tracked ones). Every `.gitignore` from the repository root down to the file counts, as in git, but the global excludes file and `.git/info/exclude` do not, so every machine selects the same files. A project outside a repository, or in a directory its repository ignores, reads only its own. The format step of `mops watch`, `mops format --verify`, the filter, `[lint.extra]` globs and the lint step of `mops check` follow. `mops test` and `mops sync` deliberately still read git-ignored files, since a generated test is meant to run and its imports to be installed, and files passed by name, as in `mops check src/Main.mo`, are always linted.

## 3.4.1
- `mops test` no longer passes `-ref-system-api` to `moc -r` in interpreter mode. moc 2.0 removes the flag (deprecated as a no-op in 1.x), so the interpreter runner failed with `moc: unknown option '-ref-system-api'` under a moc 2.0 pin. The flag never changed what `moc -r` did, so older pins behave the same.
- `mops bench` works in projects that promote the dot-notation lint to an error with `-E=M0236` in `[moc] args`. The canister it generates around each benchmark called `Region.grow` and `Nat64.toNat` in module style and failed to compile, so such projects had to pass `mops bench -- -W=M0236`. It now calls the underlying primitives, which compiles under the lint with every `core` version, including 1.x, which has no dot notation.

## 3.4.0
- `mops format -- <flags>` forwards the flags to `mo-fmt`, as `mops lint --` does for lintoko. They override `mo-fmt.toml` key by key, so `mops format -- --syntax moc2` tries the moc 2.0 rewrite without a config file. `mo-fmt` 0.2.0 accepts `--syntax` and `--indent-width`. The flags need `mo-fmt` pinned: the Prettier plugin takes none, so they are refused without it. After a failed `--check`, the suggested `mops format` command keeps them. They combine with `--verify`, which reverts a `moc2` rewrite the pinned `moc` rejects: the rewrite only compiles on moc 2.0.
- `pocket-ic` is downloaded as the native arm64 build on Apple silicon and arm64 Linux, for every release that ships one (9.0.2 and later). It was always fetched as x86_64, which on a Mac only ran under Rosetta and on arm64 Linux did not run at all. A cached `pocket-ic` built for another CPU, such as the x86_64 build on an arm64 machine, is replaced with the right one on next use. A pin that is not a release version, such as `latest`, is now reported as an error instead of a download failure.
- Every `[toolchain]` tool now picks its download for the host the same way, and refuses a host none of them has a build for instead of fetching one that cannot run. On Windows, `lintoko`, `wasmtime` and `pocket-ic` used to download the Linux build; they now fail with `<tool> has no Windows build. Please use WSL.`, as `moc` and `wasm-opt` already did. 32-bit ARM, which was handed the aarch64 build, fails with `<tool> has no arm build.`
- `mops format --verify` runs `mops check` after formatting and reverts the formatting if the check fails, so a formatter bug cannot leave the project broken. Only reformatted files are touched, a file edited during the check is left alone, and the check is skipped when nothing was reformatted. A package without canisters checks the formatted files instead. It works with both `mo-fmt` and the Prettier plugin, and does not run the check before formatting: run it on a project that already passes `mops check`.
- New `[toolchain]` tool: `mo-fmt`, the standalone Motoko formatter from [caffeinelabs/tree-sitter-motoko](https://github.com/caffeinelabs/tree-sitter-motoko). Pin it with `mops toolchain use mo-fmt 0.2.0`, and `mops format` (and the format step of `mops watch`) runs it on the same file selection instead of the bundled `prettier-plugin-motoko` — no fallback, and `.prettierrc` is not read; configure it with `mo-fmt.toml` in the project root. Without the pin, `mops format` is unchanged. `mops toolchain use`, `update` and `info` list only the repo's `mo-fmt-v*` releases, not the grammar's `v*` ones that GitHub marks "Latest". macOS and Linux only.
- Make the CLI explorable from `--help` alone. Every command and command group now describes what it is for, every argument says what it takes and prints the usage block after a usage error, and `mops --help` groups the commands by task instead of one flat list. `cache` becomes a real command group (`size`/`show`/`clean`), so `mops cache` lists its subcommands rather than erroring, and `mops template <name>` and its `--copyright-owner` flag now work, where previously only the interactive picker did. Breaking: `mops cache --global clean` is now `mops cache clean --global`.

## 3.3.0
- `mops toolchain use <tool>` no longer offers prereleases in its version picker. The picker listed raw GitHub releases, so draft and prerelease tags appeared alongside real ones — internal branch builds like `1.15.1-dedup-stable-types-3` and `2.0.0-beta.0` for `moc`. Prereleases are now excluded by default, matching what `mops toolchain update` and `mops toolchain use <tool> latest` already resolved to. Opt back in with `mops toolchain use <tool> --prerelease`, which also lets `latest` resolve to a prerelease.
- `mops toolchain info <tool>` gains `--prerelease` to include prereleases in the version history and in the `latest` line. Without it both are stable-only, as before.
- `wasmtime`'s floating `dev` tag is no longer listed anywhere — picker, `latest`, or `--versions`. GitHub does not flag it as a prerelease, but it is not a version, so it is excluded by name.
- `mops toolchain use` and `mops toolchain info` read releases through the paginated fetcher instead of a single unpaged request, which GitHub caps at 1000 releases. No behaviour change for the tools shipped today.
- `mops test`, `mops bench`, `mops format`, `mops lint`, `mops sync` and `mops watch` no longer pick up sources from a git worktree or submodule nested inside the project. The ignore list only pruned the *contents* of `.git`, never the checkout beside it — and a linked worktree has `.git` as a file, which no ignore glob can prune — so a `worktree/` directory in the project made `mops test` run the copy's tests (and `mops lint`/`mops format`/`mops sync` treat its sources as the project's). Any directory below the project root that is its own checkout is now skipped, whether `.git` is a file or a directory.
- `mops test`/`lint`/`format`/`sync`/`bench` now ignore `build/` and `bundle/`, and `mops watch` joins them and the rest in ignoring `.dfx/` and `dist/`. Those three directories were previously ignored on the watch command's own path only, so build output left behind by other tooling was skipped when watching but treated as project sources by every other command.

## 3.2.3
- A `mops.lock` missing a transitive dependency is now treated as stale instead of accepted as fresh. A lock-driven install takes the lock's `deps` as the complete list and resolves nothing, so a transitive package dropped from it — a botched merge, a hand edit that took its `hashes` entry along — passed every freshness check, was never installed, and the build failed on the import. The lock's own `graph` section records what each locked package declares (and a local `path` dependency's `mops.toml` is on disk), so `deps` is now checked for closure under those edges, offline. Plain `mops install` re-resolves and repairs the lock; `--locked` fails with `mops.lock does not lock every transitive dependency` naming the package and the missing dependency; `mops verify` reports it; `mops sources` re-resolves instead of handing `moc` the truncated package list. Locks written by a CLI that predates `graph` carry no edges to check, so they are unaffected.
- `mops self update` no longer prints `Success` when the update did not take effect. It trusted the package manager's exit code, but `npm add -g` installs into npm's own global prefix — when another `mops` install (bun, Volta, a second Node) shadows that prefix on PATH, the shell kept running the old version after a "successful" update. It now checks the version the `mops` on PATH reports and fails when it still reports the old one, naming the stale binary and where the package manager installs (`npm prefix -g`). When the update lands earlier on PATH than the copy that was running (two nvm Node versions, say), it succeeds and names the leftover copy, with a `hash -r` hint for a shell that still reports the old version. A project-local `ic-mops` (`node_modules/.bin/mops`, as under `npx mops self update`) was never reachable by the global install either; it is now refused up front with `npm i -D ic-mops@<version>` as the fix.
- `mops self update` and `cli.mops.one/install.sh` work on npm 12, which refuses remote tarballs by default (`EALLOWREMOTE`, `allow-remote=none`). Both now pass `--allow-remote=root`, which admits only the top-level tarball; npm 10 and 11 accept the flag as well.

## 3.2.2
- `smol-toml` is updated to 1.7.1, which closes GHSA-7w5x-hrqm-74c2 (high severity): a malformed TOML document could hang the parser. `mops` parses `mops.toml` on nearly every command, and reads each installed dependency's own `mops.toml` during resolution, so the fix also covers manifests that did not come from you.

## 3.2.1
- Concurrent `mops` processes no longer race on a toolchain download. Two `mops build <canister>` runs started together on a cold cache — how icp-cli builds a multi-canister project — used to download and extract `moc` into the same directory at once, which intermittently killed one build (`Build failed for canister x (exit code: undefined)`) or aborted an extraction (`zlib: unexpected end of file`). A version is now extracted into a staging directory and renamed into place under a per-version lock at `<cache>/<tool>/<version>.lock`; the waiting process prints `Waiting for another mops process to install moc <version>...` on stderr and then uses the finished install. Applies to every `[toolchain]` tool. The project-local `.mops/_tmp` scratch directory is gone — archives are extracted from memory. Fixes #818.
- `mops build`, `mops check`, `mops generate` and `mops check-stable` now say why `moc` failed when it produced no exit code — `killed with SIGKILL: Forced termination`, or the spawn error — instead of `exit code: undefined`.

## 3.2.0
- `mops build` now passes the deployed baseline (`--stable-baseline`) to `moc` when `[canisters.<name>.check-stable].path` is configured. `moc` validates the migration directory against the migration history in the baseline, so an applied migration that was edited, deleted, or backdated since deploy fails the build with `M0268` (by default; demote with `-W=M0268`, silence with `-A=M0268`) instead of emitting a wasm that could wipe data on upgrade. This is the built-in backstop for `mops check` when `check-limit` trims a divergent migration out of the folded check.
- `mops check` and `mops check-stable` re-enable the `--stable-baseline` fast path on `moc` 1.15.0+, which fixes the trimmed-baseline bug (`M0267`) that kept the fold disabled since 3.1.0. Upgrades check in one `moc --check` again and the moc 1.12.0+ diagnostics return. On 1.15.0+, `moc` also validates the migration directory against the migration history in the baseline and treats a deleted, edited, or backdated migration as an `M0268` error (by default; demote with `-W=M0268`, silence with `-A=M0268`) — pin at least 1.15.0 before relying on the fold.
- `mops self update` now shows why an update failed. The install ran under npm's `--silent`, which suppresses npm's own error output, so any failure — a permission error on the global prefix, an `engines` mismatch, a cached bad tarball — surfaced as a bare `Failed to update.` with nothing to act on. It now runs with `--loglevel=error`.

## 3.1.0
- Temporarily disabled `--stable-baseline` in `mops check` and `mops check-stable` due to a `moc` bug. Upgrade compatibility is still checked, but the moc 1.12.0+ diagnostics are off until moc ships a fix.
- Node.js >= 22 is now required (`engines` bump from >= 20). Node 20 reached end of life on 2026-04-30, and nothing in the project tested against it — CI runs on 22, 24 and 26, and release builds run on Node 24 — so `>= 20` was a support claim with nothing behind it. Node 22 is in LTS maintenance until April 2027. The prerequisite lists in the README, the CLI README, the quick-start guide and `cli/DEVELOPMENT.md` are updated to match.

## 3.0.0

### Migrating from 2.x

Everything that requires action, in one list. Details in the themed sections below.

- **Pin a compiler**: `mops toolchain use moc <version>`, commit `mops.toml`. Every command that compiles now requires the pin — there is no dfx fallback.
- **If you deploy with dfx**: delete the `export DFX_MOC_PATH=moc-wrapper` line from your shell config (`dfx build` fails outright while it points at the removed binary), then read [dfx support is removed](#dfx-support-is-removed) — your dfx builds no longer use the pinned compiler.
- **Drop `--replica dfx` / `--replica pocket-ic`** from `mops test` / `mops bench` — the flag is gone, PocketIC is always used. Re-record benchmark baselines with `mops bench --save`.
- **Pin `pocket-ic` if you run replica tests, benches, or `--check-deploy`**: `mops toolchain use pocket-ic 15.0.0`. There is no silent default.
- **`[toolchain] pocket-ic` below `9.0.0`**: run `mops toolchain use pocket-ic 15.0.0`.
- **If you use `[optimize]`**: pin Binaryen with `mops toolchain use wasm-opt <version>` and commit it. Builds no longer pin one for you, and a `wasm-opt` failure now fails the build.
- **`check-stable` baselines**: point `[canisters.<name>.check-stable].path` at a `.most` file — a `.mo` source is rejected. `mops build` writes one per canister.
- **CI pipelines**: replace `--lock check` and the `CI` env-var behavior with an explicit `--locked` flag; it is accepted by `mops install` and every command that installs implicitly.
- **Replace `mops set-network <net>`** with the `MOPS_NETWORK` environment variable.
- **`mops watch`**: drop `-g` / `-d` (removed); no flags now means error + warning + format, `--test` is opt-in.
- **Scripts parsing `mops info <pkg> --versions`**: take the first line for the latest version, not the last.
- **Node.js >= 20** is required.
- **Commit `mops.lock`** — libraries too; remove it from `.gitignore` if the old advice put it there.
- **Publishing**: delete the `dfx = "..."` line from `[package]` if you still have one.
- **Vessel users**: `mops init` no longer migrates `vessel.dhall` — copy dependencies into `mops.toml` by hand.
- **CI gates on `mops outdated`**: it now exits `1` when updates are available (it always exited `0` before), and `2` when the check itself fails.
- **Programmatic users of the `ic-mops` package**: `downloadFile` and `downloadPackageFiles` return `Uint8Array` instead of `Array<number>`.

### dfx support is removed

- The `dfx` and `dfx-pocket-ic` replicas are gone, and with them the `--replica` flag on `mops test` and `mops bench` (deprecated since 2.14). PocketIC is always used.
- The dfx-bundled `moc` fallback is gone. `mops build`, `check`, `check-stable`, `test`, `bench`, `docs`, `generate`, `sync` and `mops watch` resolve the compiler only from `[toolchain] moc` and error naming the fix when it is unset. `mops toolchain bin --fallback` is removed (the flag, not the command).
- `mops toolchain init` and `mops toolchain reset` are gone, along with the `moc-wrapper` binary. Their job was exporting `DFX_MOC_PATH=moc-wrapper` so `dfx build` compiled with the pinned `moc`. **If you deploy with dfx, this is the entry to read**: `mops sources` still works as a `dfx.json` packtool, so dfx keeps resolving your mops dependencies — but `dfx build` now uses its own bundled compiler while `mops check` / `build` / `test` use your pinned one, and a program that passes `mops check` can build differently, or not at all, under dfx. In GitHub Actions the same applies silently: `mops install` / `mops sources` no longer write `DFX_MOC_PATH` into `$GITHUB_ENV`, so such a workflow stays green while compiling with a different `moc`. The supported path is [`icp`](https://js.icp.build/), whose Motoko recipe builds by invoking `mops build`, so the pin propagates. If you stay on dfx, set `DFX_MOC_PATH` yourself and keep it in step with `[toolchain] moc`.
- `mops watch --deploy` and `mops watch --generate` are removed, not replaced: mops is not a deployment tool, and `dfx generate` emits JS/TS bindings mops has never produced. Flag bundles fail loudly — `mops watch -tgd` errors with `unknown option '-gd'`; use `mops watch -t`. To deploy or regenerate declarations on change, run `icp deploy` / `icp-bindgen` (or the dfx equivalents) in a second terminal.
- `mops init` no longer contacts the registry for a dfx-versioned "default package set" (a fresh `mops.toml` has no `[dependencies]` — `mops add core` yourself) and no longer writes `defaults.build.packtool` into a `dfx.json` it finds. It touches nothing outside your project's own files.
- `mops bench` no longer reads `profile` from `dfx.json`; benchmark canisters are always compiled `--release`. Projects with `"profile": "Debug"` were silently benchmarking debug builds.
- **Benchmark baselines drift**: PocketIC and the dfx replica report different instruction and heap counts, so the first `mops bench --compare` after upgrading shows a large diff wherever a dfx replica was implicitly in use. Change of measuring instrument, not a regression — re-record with `mops bench --save`.
- The `dfx` field in `[package]` is rejected at publish with an error naming the field (documentation-deprecated since 2.7, but no runtime warning ever shipped). Delete the line.
- `mops sources` is unchanged, byte-for-byte, including its stdout. It prints `--package` flags and has no opinion about who consumes them.

### PocketIC and toolchain

- **Breaking**: replica tests, `mops bench`, `--check-deploy`, and `mops toolchain bin pocket-ic` require an explicit `[toolchain] pocket-ic` pin. An unpinned project errors naming `mops toolchain use pocket-ic 15.0.0` — that version is a hint, not a runtime fallback, so it can move without changing anyone's replica. Attaching to an already-running server via `MOPS_POCKET_IC_URL` (added in 2.24.0) still works without a pin.
- **Breaking**: the legacy `pic-ic` PocketIC client is gone, and with it `[toolchain] pocket-ic` pins below `9.0.0` (deprecated in 2.20). Migration: `mops toolchain use pocket-ic 15.0.0`. There is no upper bound — mops keeps no list of blessed `pocket-ic` versions, same as for `moc`, `wasmtime` and `lintoko`.
- `@icp-sdk/core` upgraded from `4.0.2` to `5.4.0` (#652). Only affects `MOPS_NETWORK=local` / `MOPS_REGISTRY_HOST`: update calls now use the IC HTTP API `v3` endpoint, so the replica you point mops at must serve it — `icp` and recent `dfx` do. Nothing changes for the default `ic` network or `staging`. `dist/vendor/pic.mjs` no longer inlines a second copy and shrinks from 1.15 MB to 600 KB.
- Removed legacy `mocv` detection: `mops docs` no longer resolves `mo-doc` from a mocv-managed `DFX_MOC_PATH`. Use `mops toolchain use moc <version>`.
- **Breaking**: `[optimize]` requires a `[toolchain] wasm-opt` pin. Build commands now fail before compiling and name the fix (`mops toolchain use wasm-opt <version>`). Previously a project with `[optimize]` and no pin had its `mops.toml` **rewritten by the next `mops build` or `mops bench`**, with the version chosen by a "latest release" lookup — so the same commit built different artifacts either side of a Binaryen release. This closes the last runtime "latest" lookup on the build path.
- **Breaking**: a `wasm-opt` failure fails the build instead of warning and keeping the unoptimized module, which left nothing downstream — anything that hashes, certifies or deploys the artifact — able to tell. `--no-optimize` still skips the pass deliberately, and `--verbose` still prints full `wasm-opt` output.

### Checks and builds

- **Breaking: the `check-stable` baseline must be a `.most` file.** `[canisters.<name>.check-stable].path` and the `mops check-stable <baseline>` argument no longer accept a `.mo` source, in `mops check` and `mops check-stable` alike; a `.mo` path is rejected up front. A `.mo` baseline described whatever that source said at the time of the run rather than what the canister actually holds, so it drifted silently and the check passed against the wrong state. Migration: point `path` at a `.most` — `mops build` already writes one per canister, and how it gets committed depends on who runs the deploy; see [`mops deployed`](https://docs.mops.one/cli/mops-deployed).
- On moc 1.12.0+, `mops check` and `mops check-stable` check upgrade compatibility faster and report it better for canisters with `[migrations]`: compatibility errors now point at your source (`src/main.mo:3.1-11.2`) instead of `(unknown location)`, and a field the initial actor requires that no migration produces now fails as an `M0267` error rather than only warning (`M0254`) — a forgotten migration that previously slipped through as a warning will now fail the check. Older moc pins and canisters without `[migrations]` are unaffected.

### Lockfile and integrity

- **Breaking**: `--locked` replaces `--lock <check|update|ignore>`, which is removed from `mops add`, `remove`, `install`, `sync` and `update` (#516). Two modes, one flag: plain commands are the dev flow, `--locked` is the CI flow.
  - `--lock check` → `--locked`. Strictly stronger: it also refuses to write the lockfile, so a CI run can never mutate it. Fails when `mops.lock` is missing, unparseable, not the current format version, does not pin what `mops.toml` declares, or records a file hash the registry disagrees with. Accepted by `mops install` **and** every implicitly-installing command (`build`, `check`, `check-candid`, `check-stable`, `test`, `bench`, `generate candid`), so a pipeline can run `mops test --locked` with no install step. `mops sources` deliberately has no `--locked` (machine-parsed mid-build) — put `mops install --locked` earlier in the pipeline.
  - `--lock update` → plain `mops install`, now **self-healing**: a missing, unparseable, legacy-format or `mops.toml`-inconsistent lockfile is regenerated instead of erroring, as is one carrying absolute local `path` entries from a pre-2.19.2 CLI.
  - `--lock ignore` → no successor; the lockfile is always maintained (cargo model).
  - Note when moving off `--lock check`: `--locked` requires the current format (v3), while `--lock check` accepted v1/v2. A committed v1/v2 lock fails `--locked` with a message saying to run `mops install` once and commit the upgrade.
  - `3.0.0-beta.4` and `3.0.0-beta.5` accepted `--lock <mode>` as a hidden, value-ignoring shim so v2 call sites would keep parsing during the rollout. It is gone; `--lock` is an unknown option again.
- **Breaking**: the `CI` environment variable no longer switches `mops install` to check mode (deprecated in 2.18). Pass `--locked` explicitly. (#516)
- **Breaking**: integrity is verified **at download time** instead of by re-hashing `.mops/` on every install (#517). Files are hashed as they arrive and compared against the registry before the package is committed to the cache, so a corrupted download never reaches your project.
  - **Guarantee change**: editing a file under `.mops/` no longer fails your next install/build/test — installs are not a tamper gate for files already on disk. If a pipeline relied on that, run `mops verify`, which re-hashes every file the lockfile records and checks the lock against `mops.toml` and the registry. It also audits packages cached by an earlier CLI, which were never download-verified; `mops cache clean` forces a verified re-download. Neither `--locked` nor `mops verify` re-walks the graph, so a transitive change reached through a local `path` dependency is not detected.
  - The removed re-hash was paid on every install, proportional to the whole tree (~136 ms for an 842-file tree on a warm SSD, worse on cold caches or networked filesystems).
- **Breaking**: `mops build`, `check`, `check-candid`, `check-stable`, `test`, `bench` and `generate candid` no longer silently ignore `mops.lock` when installing implicitly — they follow the same lock flow as `mops install`, and a download that fails its integrity check aborts them with exit code 1 (previously they carried on against a partially-populated `.mops/`).
- `mops install` also self-heals what it previously ignored: a structurally-wrong lock (missing/non-object `deps` or `hashes`) is regenerated instead of throwing a `TypeError`; a `deps` entry that disagrees with `mops.toml` (previously installed as-is — the wrong version, silently) and a `hashes` section inconsistent with `deps` are both detected offline and repaired.
- Known limitation, by design: hand-edited file _hash values_ in `mops.lock` are not repaired by `mops install` — detecting them costs a ~1.2 s registry call that would outweigh the re-hash this release removes. They are consumed only by `--locked` and `mops verify` (never by the build), and both report the mismatch with the recovery that works: restore `mops.lock` from version control, or delete and reinstall.
- **Breaking (guidance)**: commit `mops.lock`, for libraries as well as applications. A library's lock has no effect on consumers (they resolve their own graph) and makes the library's own CI reproducible. The old gitignore advice is gone from the `mops.lock created.` message and the docs.
- Fixes for incomplete global-cache state: a cache entry counts as cached only if it is complete (empty leftover directories from interrupted runs are deleted and re-downloaded instead of being treated as hits), packages missing from the global cache are re-downloaded when syncing `.mops`, and the advisory `moc`/`lintoko` requirements check falls back to the global cache instead of crashing on a manifest missing from `.mops/`.
- `mops.lock` is now written with all keys sorted — dependencies, packages, per-file hashes, graph entries and GitHub entries — so unrelated installs no longer produce diff churn or spurious merge conflicts. The lockfile format is unchanged: an existing lockfile with unsorted keys stays valid, still passes `mops install --locked`, and is reordered only the next time something legitimately updates it.
- **`mops.lock` is now a trust anchor on the install path.** When the lockfile already covers a package being downloaded, its bytes are verified against the hashes recorded there — a local, committed record — so no registry call is needed at all. A clean clone with a committed lock and a cold cache therefore makes **no** consensus call, where previously it made one per package (~1.2–2.5 s each, each blocking the next). This is the model cargo uses with `Cargo.lock`.
- When the lockfile cannot answer — no lock, a stale one, a package new to the lock, or a version that lost a conflict — the registry's consensus reply is used, as before, and always before the bytes are staged into the cache. Verification is therefore always against either a committed local record or a subnet-agreed one, at the moment of admission, regardless of which command is installing.
- Registry file hashes are fetched at most once per process, so a package downloaded during an install costs nothing further when the lockfile is written.
- A hash mismatch now names its source. If the expectation came from `mops.lock`, the message says so and points at restoring or regenerating the lockfile, rather than suggesting a retry that cannot succeed.
- **GitHub dependencies are now covered by the lockfile.** `mops.lock` records the resolved commit and a content hash for every `repo = "..."` dependency, and an install verifies the fetched archive against them before it enters the cache. A ref carrying no commit — a bare `#main`, or a tag — is resolved once and pinned and then fetched by commit, so a moved tag or a force-push can no longer silently change what you build. `mops verify` audits them on disk too. Migration: for a project with GitHub dependencies, a lockfile written by an older CLI counts as stale — `mops install` regenerates it, and `--locked` fails until the result is committed. They are often transitive, so this can apply to a project whose own `mops.toml` declares none.
- **Behaviour change**: plain `mops install` now fails when it has to _download_ a package whose hashes disagree with the committed lockfile. It remains true that files already on disk under `.mops/` are not re-hashed by an install — `mops verify` is still the command that audits those.

### Dependency resolution

- Version comparison uses a real semver comparator instead of `parseInt` on dot-split parts. Semantics are unchanged — bare `1.2.3` is still exact, conflicts still resolve to the root version or the highest — but GitHub refs now compare correctly: prereleases no longer tie with their release or with each other (`rc.2` vs `rc.10` was a coin flip), `0.16` no longer equals `0.16.1`, and `#release-v1.2.0` no longer parses as `0.2.0`. Registry versions are validated `x.y.z` at publish, so nothing changes for them.
- **Breaking**: cross-major dependency conflicts are reported by default on every resolving command (`mops install`, `build`, `test`, `sources`, …), on stderr so `mops sources` stdout stays machine-parseable. It is a warning — resolution still succeeds. The report names every dependent, which version won, and that pinning in your root `mops.toml` is how you choose otherwise. Minor/patch skew stays silent, and only registry dependencies take part. Since a valid `mops.lock` skips the graph walk, the report appears on the run that produces or updates the lock. (`mops watch` cannot surface it yet: its redraw clears the terminal.)
- `mops sources --conflicts ignore` silences the report for the whole command — pass it where your build tool invokes `mops sources` after you have reviewed a conflict and decided to keep it. `--conflicts error` still exits non-zero. Other commands have no opt-out.

### Install engine

- **Parallel package installs.** Packages download through a bounded pool instead of one at a time, and branches of the graph requesting the same package share one download. A cold install of 8 root packages plus transitives measured 19.7 s → 13.2 s. New `mops install --concurrency <n>` and `MOPS_CONCURRENCY` cap simultaneous registry requests; the default derives from the CPU count and the file-descriptor soft limit (2 × cores, clamped to 4–16), so a many-core machine with a low `ulimit -n` cannot exhaust its own descriptors. The undocumented heuristic that capped download threads whenever `GITHUB_ENV` was set is removed — it detected a brand, not a constraint.
- **Installs self-heal on transient network failures.** A `fetch failed`, `ECONNRESET` or `EMFILE` retries up to twice with the request concurrency halved, so an environment that cannot sustain the default parallelism degrades to a slower install instead of a broken one. Packages that already downloaded come from the cache; only the failures are re-fetched. Registry answers such as "Package not found" are never retried.
- **Roughly 1.5 s of fixed cost removed from every install**, independent of how many packages a project has: registry file-hash lookups are batched into one request that starts before the downloads so the consensus round overlaps them, dependency resolution runs once per command instead of three to five times, the API compatibility check runs alongside the install rather than before it, install telemetry no longer waits for a certified reply, and the agent no longer synchronises time against a ledger canister it never otherwise talks to.
- **`mops update` is single-pass.** Outdated dependencies download in parallel through the same pool `mops install` uses, `mops.toml` is rewritten once after the installs instead of once per package, and the registry is notified in one batched call. Failure handling is unchanged: a dependency that fails to update is reported, keeps its old `mops.toml` entry and exits `2` without blocking the others. Each applied update prints `Updated <pkg> <old> -> <new>`.
- `mops outdated` and `mops update` no longer make a registry call when a project has no registry dependencies to check.
- **Breaking for programmatic consumers of the `ic-mops` package**: `downloadFile` and `downloadPackageFiles` return `Uint8Array` instead of `Array<number>`.

### Defaults and CLI strictness

- **Breaking**: unknown flags before `--` are rejected with an error instead of silently swallowed as arguments (a mistyped `mops check --nope` used to be treated as an ordinary argument). Applies to `build`, `check`, `check-stable`, `test`, `bench`, `generate candid` and `lint`. The `-- <tool flags>` passthrough is unaffected: `mops check -- -Werror`, `mops lint -- --severity warning` keep working.
- **Breaking**: `mops watch` without flags runs the safe informative set — error check, warning check, formatting — instead of "almost everything"; `--test` is opt-in. Passing any flag still selects only the named tasks.
- **Breaking**: `mops test` defaults to the `verbose` reporter for any number of files. Pass `--reporter files` for the old multi-file output.
- **Breaking**: `mops info <pkg> --versions` lists newest-first, matching `mops toolchain info --versions`. Scripts that took the last line (`| tail -1`) should take the first (`| head -1`).
- `mops check` gets `--no-lint` to skip the automatic lint step for one run when `lintoko` is pinned. Projects without a pin are unaffected.
- Fix `mops lint -- <lintoko flags>` failing with `too many arguments` (Commander 13 regression). `mops lint <filter> -- <lintoko flags>` works too.
- `mops update --help` and its doc page now state that the command rewrites `mops.toml` — it is `cargo upgrade` semantics, not `cargo update` — and list its exit codes.

### Errors and exit codes

- **Error messages now go to stderr.** Failures used to be printed with `console.log`, so `mops <cmd> > out.txt` swallowed them; every error now reaches the terminal even when stdout is redirected or machine-parsed. Exit codes are unchanged. Cleanup that used to be skipped on failure — build and `--fix` lock release, temp dirs — now runs reliably.
- `mops update` now exits `2` when re-pinning a GitHub dependency fails, and carries on to the remaining dependencies. A failed branch lookup previously exited `0` — an incomplete update looked like success — and a failed download killed the whole update with exit `1`.
- Commands run outside a mops project now exit `1` after printing the missing-`mops.toml` error. `mops bump`, `mops sync`, `mops owner *` and `mops maintainer *` used to print it and exit `0`. A registry lookup error in `mops add` — including the `add` calls `mops sync` makes — also exits `1` now instead of `0`.
- `mops update` now exits `2` for an unknown package or a missing `mops.toml`, matching `mops outdated`. It previously exited `0` after printing `Package "<name>" is not installed!`, so a typo in a scripted update looked like success.

### Removals

- **Breaking**: `mops set-network` and `mops get-network` are removed. Use the `MOPS_NETWORK` environment variable — `MOPS_NETWORK=local mops install` (or `staging`); unset means `ic`. The removed commands stored the choice in a file inside the installed CLI directory: frequently not writable (CI, Docker, root-owned globals), shared across every project on the machine, and wiped by the next `npm i -g ic-mops`. `MOPS_NETWORK` has been the documented mechanism since 2.5.1. `mops get-network` has no replacement — read `$MOPS_NETWORK`.
- Remove vessel/dhall support (deprecated since 2.14). `mops init` no longer migrates `vessel.dhall` — copy dependencies into `mops.toml` and delete `vessel.dhall` / `package-set.dhall`. GitHub dependencies (`repo = "..."`) are unaffected, but transitives they declare via vessel files are no longer resolved — add what you need to your own `mops.toml`. `.vessel` directories are no longer excluded from `mops test`/`watch` scans, and the `dhall-to-json-cli` dependency is gone.

### Runtime

- **Breaking**: Node.js >= 20 is required (`engines` bump from >= 18); installs on Node 18 fail with an engines error. (#288)

### Fixed

- **A local `path` dependency's own `mops.toml` no longer goes unnoticed.** Adding or bumping a dependency inside a local package left `mops.lock` judged fresh, so `mops install` exited 0, installed nothing, and never passed the new dependency to the compiler — the package then failed to build against a dependency mops had reported as installed. `mops.lock` now records a hash of the `[dependencies]` of every path dependency it reaches, transitively, so editing any of them makes the lockfile stale.
- **Changing `MOPS_ENV` no longer leaves `mops.lock` pinned to the previous environment.** `{MOPS_ENV}` paths are stored expanded in the lockfile, but the freshness check compared the unexpanded string, so a full `mops install` under a new environment exited 0 and kept building against the old environment's directories. `mops install` now re-resolves, `mops sources` reports the current environment, and `mops install --locked` fails rather than silently using the wrong paths. Note that a committed lockfile now only satisfies `--locked` for the `MOPS_ENV` it was generated under.
- **Breaking**: only the winning versions and their own dependencies are installed — the closure of the winners, as cargo and pnpm do it. Previously a package declared _only_ by a version that lost a conflict was still downloaded and passed to `moc` as `--package`. A project that was compiling against such a package without declaring it now fails with an unresolved import — add the dependency to `mops.toml`. Dependency edges for losing versions stay in the lockfile, so regenerating a lock does not need those versions back on disk.
- **`mops outdated` is now usable as a CI gate.** It exited `0` whether or not anything was outdated. It now exits `1` when updates are available and `2` when the check itself could not be completed (no `mops.toml`, unknown package, registry or GitHub lookup error), so a partial report can never be mistaken for a clean bill of health. `1` for "found something" matches `npm outdated` and `pnpm outdated`.
- **`mops outdated` and `mops update` no longer disagree.** `outdated` skipped GitHub dependencies while `mops update` updates them, so it could print "All dependencies are up to date!" for a project where `mops update` would rewrite a GitHub pin. GitHub dependencies whose branch has moved past the pinned commit are now reported, using the same rule `mops update` applies.
- **`mops update` no longer declares a package twice when it is declared in both sections.** Given `core` in `[dependencies]` and `"core@1"` in `[dev-dependencies]`, the update was written under the `[dependencies]` key but into `[dev-dependencies]`, leaving the intended entry stale and the package declared twice. The key and the section now come from the single declaration that matched.
- **A pinned alias no longer claims versions outside its own segment.** `"map@1"` matched `10.x` and `"map@8"` matched `80.x` — a version prefix was compared without a segment boundary — so `mops update` and `mops outdated` could report an update against the wrong declared version and write it under the wrong key.
- `mops add <pkg> --dev` now **moves** an existing `[dependencies]` entry into `[dev-dependencies]` instead of declaring the package twice; a plain `mops add <pkg>` moves it back.
- `mops remove <pkg>` now finds the package in whichever section declares it, so removing a dev-only dependency no longer requires `--dev`. When both sections declare it, both entries go; `--dev` still removes only the dev entry.
- `mops add org/repo` is accepted as a GitHub shorthand instead of crashing with an unhandled `ERR_INVALID_URL`. An argument that is neither a package name, a GitHub repo nor a local path now fails with a message naming the accepted forms, and a failed repo lookup prints an error rather than a stack trace.
- `mops add <pkg>@<version>` no longer collapses an existing pinned alias such as `"map@8.1.0" = "8.1.0"` into the bare package key. Replacing a declared version is now reported, along with the pinned alias to add if both versions should be kept.
- `mops add` and `mops remove` now name the affected section in their output.
- **`mops sync` no longer destroys a pinned alias dependency.** Given `map = "9.0.1"` and `"map@8.1.0" = "8.1.0"`, sync compared imports (`map@8.1.0`) against alias-stripped manifest keys (`map`), so it reported the alias as both missing and unused — adding it overwrote `map` with `8.1.0`, and a single run could remove the dependency entirely. Aliases are now matched verbatim and added under their own key.
- `mops sync` adds packages imported only from `test`, `tests`, `bench` or `benchmark` directories to `[dev-dependencies]` rather than `[dependencies]`. Already-declared packages are never moved between sections.
- `mops sync` removes an unused package from **both** sections when it is declared in both; previously it was only removed from `[dependencies]`, leaving a dangling entry that the next run reported again.
- `mops sync` is roughly twice as fast — it runs `moc --print-deps` once per file instead of twice.
- `mops remove --dry-run` is now side-effect free. It no longer deletes local cache directories or rewrites a stale `mops.lock`, and it prints `Would remove package …` instead of reporting the removal as done.
- **`mops cache clean` works on Windows and on non-`ic` networks.** Its safety guard compared a `path.join` result against a forward-slash suffix, so it failed with "Invalid cache directory" on every Windows run and for every network-scoped cache directory. The replacement is separator-agnostic and strictly narrower: it also requires the directory to be inside the global cache root, rejecting a traversing `MOPS_NETWORK`.
- `mops cache clean` no longer deletes `./.mops` when run outside a project, where an empty root directory made it target the current working directory.
- `mops update` and `mops outdated` now share one rule for deciding when a `repo = "..."` dependency is out of date, so the two commands cannot disagree about it.
- `mops install` no longer crashes with a raw `RangeError: Maximum call stack size exceeded` when two local `path` dependencies require each other, or when one requires itself. The install walk now skips a local package it has already visited in the same run, naming neither a cycle nor an error — the packages install normally.
- Fixed `mops remove <pkg>` crashing with `Invalid dependency value ""` when the dependency is a local path dep.
- `mops remove` now echoes the dependency value it removed for GitHub and local path deps, instead of an empty version.

### Added

- `mops outdated [pkg]` accepts a package name, matching `mops update [pkg]`.
- `mops update --verbose`, matching `mops add`, `mops remove` and `mops install`.
- `mops sync --dry-run` prints what would be added and removed without touching `mops.toml`, the local cache or `mops.lock`.
- `mops cache clean --global` cleans only the global cache and keeps the project's `.mops` directory.
- `mops.lock` gains an optional `localDepsHash` field, written only for projects that declare a local `path` dependency. Those projects have their lockfile regenerated once on the next `mops install`, and `mops install --locked` fails until the regenerated lockfile is committed. Projects without path dependencies are unaffected — the field is omitted entirely and existing lockfiles stay valid.

## 2.24.0
- Add `MOPS_POCKET_IC_URL` to attach to an already-running PocketIC server instead of spawning `[toolchain] pocket-ic`. Applies to `mops build --check-deploy`, `mops test --mode replica`, `mops bench`, `mops watch`, and the tests and benchmarks `mops publish` runs. Mops still creates a PocketIC instance for the run and deletes that instance on exit (including SIGINT, bounded so a wedged server cannot hold the process hostage); it never starts or stops the remote server. A `[toolchain] pocket-ic` pin is ignored with a warning, and the binary is not downloaded. An unreachable server fails fast with an error naming the variable, and a malformed value fails every `mops` command with a clean error instead of a stack trace. Two attached-mode limitations are printed/documented: canister log output is not streamed (so `mops test --mode replica` shows no test names or `Debug.print` output), and `mops bench` records no `replicaVersion` (the remote server's version is unknown, and recording the URL would leak environment details into saved baselines and published benchmark metadata). `--replica dfx` is unchanged.
- Fixed `mops check-stable` applying 2.23.0's stricter moc 1.12.0+ upgrade check to `.mo` baselines. 2.23.0 said the change was limited to canisters with `[migrations]` and a committed `.most` baseline, but a `.mo` baseline got it too once mops had compiled it to a scratch `.most` — so an upgrade a forgotten migration left incomplete flipped from a warning (`M0254`) to a failing `M0267`, and a previously green `mops check` / `mops check-stable` started failing. `.mo` baselines are back on the three-step path, as documented. Committed `.most` baselines are unaffected.

## 2.23.0
- All deprecation warnings, error hints, and doc examples that suggested `mops toolchain use pocket-ic 12.0.0` now suggest `15.0.0`, the current PocketIC release.
- On moc 1.12.0+, `mops check` and `mops check-stable` check upgrade compatibility faster and report it better for canisters with `[migrations]` and a committed `.most` baseline: compatibility errors now point at your source (`src/main.mo:3.1-11.2`) instead of `(unknown location)`, and a field the initial actor requires that no migration produces now fails as an `M0267` error rather than only warning (`M0254`) — a forgotten migration that previously slipped through as a warning will now fail the check. Older moc pins, canisters without `[migrations]`, and `.mo` baselines are unaffected.

## 2.22.0
- Updating the lock after a dependency change no longer refetches file hashes for the whole graph from the registry: hashes of packages already in the lock are carried over (published versions are immutable), and only packages new to the lock are queried. `mops remove` now updates the lock without any registry queries. Explicit `mops install --lock update` still refreshes every hash from the registry, so it remains the recovery command for a lock with corrupt hashes.
- `mops.lock` is now written atomically (staged temp file + rename), so a concurrent `mops install` can no longer read a half-written lock and crash with `Unexpected end of JSON input`.
- `mops.lock` now records the declared dependencies of every registry package version in the graph (`graph` section), including versions that lost a conflict. Regenerating a stale lock (`mops add`/`remove`/`update`/`sync`, or after editing `mops.toml`) resolves from these recorded edges instead of reading — and, since the fix below, downloading — manifests of packages that were never installed. Works offline and adds no network calls. Locks written by older CLIs have no `graph` and keep the previous behavior; older CLIs ignore the new field.
- Fix crashes with a raw `ENOENT: no such file or directory ... mops.toml` on incomplete cache state:
  - `mops add`, `update`, `sync` and `remove` after a lock-driven install used to crash while regenerating the lock. Installing from `mops.lock` deliberately skips versions that lost a dependency conflict, but the re-walk of the dependency graph still read every declared version's manifest from the global cache. Manifests missing from the cache are now downloaded on demand; if the download fails, the command reports which package could not be fetched instead of crashing.
  - A global cache entry now counts as cached only if it is complete: registry packages must contain `mops.toml`, GitHub packages must be non-empty. Leftover empty directories from interrupted runs (or a bad shared cache volume) are deleted and re-downloaded instead of being treated as cache hits.
  - Packages missing from the global cache are re-downloaded when syncing `.mops`, instead of failing the copy.
  - Toolchain requirements checks (`moc`/`lintoko` minimum versions) no longer crash when a package manifest is missing from `.mops`; they fall back to the global cache copy or skip that package, since these checks are advisory.
  - Uncached GitHub dependencies encountered while resolving the dependency graph are now fetched, so their transitive dependencies are no longer silently dropped from resolution.

## 2.21.0
- Security: GitHub dependencies (`repo = "..."`) are now extracted with a purpose-built unzipper instead of the `decompress` package, which has two unfixed advisories ([GHSA-mp2f-45pm-3cg9](https://github.com/advisories/GHSA-mp2f-45pm-3cg9), [GHSA-h39j-r5qq-r9mm](https://github.com/advisories/GHSA-h39j-r5qq-r9mm)) allowing a malicious archive to write files outside the install directory. Entries that would escape the target directory now fail the whole extraction, and symlinks are written as plain files instead of being created. `npm audit` on the CLI is clean again. One behavior change: a GitHub dependency whose repo contains symlinks gets those as regular files holding the link target.
- `mops self update` no longer crosses major versions on its own, since a new major contains breaking changes. It prints the release-notes link and asks for confirmation in a terminal; in non-interactive environments it skips the update with a notice and exits successfully, so scripted updates keep working and stay on their major. Pass `--major` to update across majors. Updates within the same major are unchanged.
- Add opt-in static Wasm analysis with `mops build --check-wasm` and `[build].check-wasm = true`, independently controlled from PocketIC deployment checks. It analyzes the final Wasm and reports stable, actionable `MOPS-WASM-COMPLEXITY` diagnostics, including the three largest per-function contributors. Complexity from 750,000 emits an early warning and from 900,000 a critical warning. Use `--no-check-wasm` to skip configured analysis for one build. The estimate never fails the build; PocketIC remains authoritative for IC0505 and IC0539 validation.
- Add `mops build --check-deploy` and `[build].check-deploy = true` to install built Wasm files on fresh PocketIC canisters and fail on deployment or initialization errors. Use `--no-check-deploy` to skip configured validation for one build. PocketIC 9.0.0 or newer, or a local PocketIC binary path, is required. Per-canister `wasmMemoryLimit` settings are applied during deployment checks, and every command that resolves canisters rejects non-positive or non-integer limits. PocketIC errors are reported as provided by the client. Installation failures are collected across canisters before the command fails. Before installation, Mops asks `moc --stable-compatible` whether each generated `.most` is reachable from a temporary empty-actor baseline. Incompatible canisters are reported as `MOPS-CHECK-DEPLOY-SKIPPED` with the compiler diagnostic; eligible siblings are still checked. The PocketIC client is loaded only when deployment checking is enabled.
- Mark `dist/bin/mops.js` as executable in the published package, so the `mops` binary works with package managers that preserve file modes from the tarball.
- Fix `moc-wrapper` caching a failed compiler lookup. In a project with no `[toolchain] moc` and no `dfx` on `PATH`, it wrote an empty `.mops/moc-<host>-<hash>` file and then ran the empty string, so every later invocation failed with `--version: command not found` instead of naming the problem. It now leaves no cache entry when the lookup fails and reports `could not resolve moc`, pointing at `mops toolchain use moc <version>`. Projects that pin `[toolchain] moc`, and anyone with dfx installed, are unaffected.

## 2.20.0

- Fix `mops bench` (and `mops sync`, `mops watch`) ignoring `[toolchain] moc` and always resolving the compiler via `DFX_MOC_PATH` / `dfx cache show`, unlike `mops build`/`test`/`check`/`check-stable`/`generate`/`docs`. A pinned `[toolchain] moc` is now the compiler these commands invoke, regardless of `DFX_MOC_PATH`.
- `.tar.xz` toolchain archives (`lintoko`, `wasmtime`) are now unpacked with `tar` plus a standalone xz decompressor instead of `decompress` and its `decomp-tarxz` plugin. Extraction output is unchanged — same files, same permissions — but `decompress` is unmaintained, with two open critical advisories and no fixed version, so the toolchain download path no longer depends on it. Failures during unpacking now surface as errors instead of being swallowed and reported later as a missing-directory copy error, and the temporary download directory is always cleaned up. `decomp-tarxz` is no longer a runtime dependency of the published CLI.
- `mops publish --dry-run` runs the same local publish steps as a real publish (packaging checks, docs, changelog, tests, benchmarks) and prints the final file list, without contacting the registry or uploading. Honors `--no-docs` / `--no-test` / `--no-bench`. Does not run canister config validation or prove registry acceptance.
- Fix `mops publish` exiting 0 on keyword-length and invalid `package.files` path errors (now exit 1, same as other preflight failures).
- The PocketIC client used by `mops test --mode replica`, `mops bench`, and `mops watch` for `pocket-ic` `9.0.0` and newer is now upstream `@dfinity/pic` (`0.23.0`) instead of the `pic-js-mops` fork. The two patches mops needed — passing an explicit binary path and a server `--ttl` — landed upstream, so the fork no longer has a reason to exist and mops tracks PocketIC releases directly. No behavior change: the same toolchain-managed binary is started with the same `--ttl`. `@dfinity/pic` is a devDependency pre-bundled into the published CLI, because its postinstall downloads a ~94 MB pocket-ic binary and fails without network, and mops manages that binary itself via `[toolchain] pocket-ic`. That bundle carries pic's own `@icp-sdk/core` (`5.x`), so mops itself stays on `4.0.2`: `5.x` drops the IC HTTP API `v2` endpoints, which are the only ones the `dfx` and `dfx-pocket-ic` replicas serve, and projects with no `pocket-ic` pin still use those.
- `npm i -g ic-mops` downloads 1.4 MiB instead of 5.0 MiB. The published tarball used to ship the whole `cli/` directory, which meant two copies of the CLI: the `dist/` tree that the `mops` binary actually runs, and the 2.3 MiB bun single-file bundle that only `curl -fsSL cli.mops.one/install.sh | sh` uses. It also carried the TypeScript sources, the test suite and a second copy of `templates/`, `declarations/` and the Wasm helper that `dist/` already contains. Now only `dist/`, `bin/moc-wrapper.sh` and the changelog are published. Nothing changes for `cli.mops.one/install.sh`, which downloads the bundle from the releases canister, or for `mops self update`, which uses the same source.
- Deprecated `[toolchain] pocket-ic` pins below `9.0.0`. They still work — the legacy `pic-ic` client is unchanged and still handles them — but now print a warning, and support will be removed in mops v3. Run `mops toolchain use pocket-ic 12.0.0` to move to a supported version.

## 2.19.2

- Fix local path dependencies being written into `mops.lock` as absolute filesystem paths, which made committed lockfiles non-portable across machines. Local deps are now stored root-relative (e.g. `./packages/shared`, `../lib`). Regenerate an existing absolute lock with `mops install --lock update` (a plain `mops install` will not rewrite it). After regenerating, all environments need a CLI that includes this fix — older CLIs treat relative lock paths as cwd-relative and break from subdirectories.

## 2.19.1

- `mops user import` accepts identities in PKCS#8 format (`-----BEGIN PRIVATE KEY-----`, e.g. exported by icp-cli) in addition to the dfx-style SEC1 format, and validates the pem data at import time

## 2.19.0

- `[optimize]` runs Binaryen `wasm-opt` after `mops build` / `mops bench` (opt-in). Empty `[optimize]` defaults to `-O3 -g`. Pin via `[toolchain] wasm-opt` (Binaryen version, e.g. `131`); auto-pins latest if missing. Soft-fails to unoptimized Wasm on error.
- `mops build` and `mops bench` accept `--no-optimize` to skip the `[optimize]` `wasm-opt` post-pass for a single run without editing `mops.toml` (no-op when `[optimize]` is not set).

## 2.18.0

- `mops toolchain info <tool> --versions` lists stable GitHub release versions for a toolchain tool (moc, lintoko, wasmtime, pocket-ic), one per line, newest first. Defaults to the first releases page; pass `--all` for the full history (cache warming).
- `mops toolchain info <tool>` shows latest stable release, pinned version, and recent version history (first page only).
- Fix `mops install` under `CI=1` aborting on a stale `mops.lock` with no recovery path (AGE-291). The deps-hash mismatch error now suggests `mops install --lock update`. `mops add` / `remove` / `update` / `sync` always default to updating the lockfile even when `CI` is set (they never supported `--lock check`). Using `CI` to auto-select `--lock check` on `mops install` is deprecated and warns; pass `--lock check` explicitly. Removal tracked in `NEXT-MAJOR.md` (GH #516).

## 2.17.0

- `mops test` no longer passes `-S preview2=n` to wasmtime. The flag was deprecated in wasmtime 46 (printing a warning to stderr that was misread as a test failure) and became a hard error in wasmtime 47.0.0 (2026-07-20). moc emits WASI-preview1 modules, which wasmtime runs correctly without the flag.
- Fix `mops bench` accepting a `[moc] args` entry with an embedded space (e.g. `["-E=M0154 --legacy-persistence"]`) when it should reject it. `mops bench` now invokes `moc` with a proper argument array (same as `mops test`), so a mis-formatted entry produces the same error: `moc: invalid warning code: M0154 --legacy-persistence`.
- `mops test` and `mops bench` now support `-- <moc flags>` to pass extra flags directly to the Motoko compiler for that invocation (e.g. `mops test -- -Werror`), consistent with `mops build`, `mops check`, `mops check-stable`, `mops generate`, and `mops migrate`.

## 2.16.1

- Fix `mops bench` crashing on moc 0.15+ with the default `--gc copying`: `--copying-gc` is rejected under enhanced orthogonal persistence, which became the default persistence mode in 2.16.0. The default GC is now `incremental` (moc's default and the only collector available under EOP). Selecting a legacy collector (`copying`, `compacting`, `generational`) now implies `--legacy-persistence`, since moc only accepts them there.
- `mops build`, `mops check`, `mops generate`, and `mops check-stable` now tunnel `moc`'s exit code instead of always exiting `1`. moc exits `2` on a compiler crash (uncaught internal error) versus `1` for normal user errors (type/compile errors, stable-compat mismatch, bad args), so CI and scripts can now distinguish "file a Motoko bug" from "fix your code" via `$?`. `mops test` likewise exits `2` when a `moc` process crashes during a test run, instead of reporting it as an ordinary test failure.

## 2.16.0

- `mops bench` now compiles benchmark canisters under **enhanced orthogonal persistence** (moc's default) instead of forcing `--legacy-persistence` — measuring the persistence mode real canisters run. Pass `--legacy-persistence` to opt back into legacy persistence.
- `mops bench --query` measures each cell in a **query** call instead of an update call. Queries run no GC on the IC, so the instruction counts exclude GC work an update would incur — for benchmarking `query`/read-only workloads realistically. Only for synchronous benchmark runners (no inter-canister `await`).
- `[requirements].lintoko` declares a minimum lintoko version for package consumers. `mops install` (and `mops add`, `mops toolchain use`) warn when the project's lintoko is below a dependency's requirement, same as `moc` (#597).

## 2.15.2

- `mops check-stable` (and the stable check inside `mops check`) reports when `[canisters.<name>.migrations].check-limit` is set but more migrations are pending than the limit allows. If the compatibility check failed, the check-limit diagnostic replaces the misleading `moc` error; if it passed anyway, a warning is shown. Compares the deployed `.most` baseline against the local chain; use `--no-check-limit` to suppress.

## 2.15.1

- `mops check --fix` no longer aborts when a fixable file is read-only (e.g. a frozen migration chain file deliberately `chmod`'d to remove write access). The autofixer now skips such files with a warning and continues fixing the rest, instead of crashing the whole run on `EACCES`/`EPERM`.

- Load the PocketIC client lazily, only when a command actually starts a replica. Commands like `mops check`, `mops build`, and `mops install` no longer pay to load it (and its `@icp-sdk/core` dependency) at startup. This also unblocks running the CLI via `tsx` in local dev, where `pic-js-mops` (shipped as ESM without `"type": "module"`) fails to resolve as a static import.

- `mops bench --verbose` is now actually verbose. It prints the benchmark pipeline up front — compiler version, replica + version, GC, profile, and whether the wasm is optimized (`dfx` post-optimizes with `optimize: "cycles"` via ic-wasm on deploy; `pocket-ic` runs the raw `moc` output) — logs the full `moc` build command, and streams the compiler and `dfx` output instead of capturing and discarding it. Notably this surfaces dfx's `WARNING: Failed to optimize the Wasm module`, which dfx prints (and then silently deploys the unoptimized module) when `optimize: "cycles"` fails — e.g. on multi-value modules that the bundled ic-wasm can't process. Previously all of this was hidden even with `--verbose`.

## 2.15.0

- Fix `mops check --fix` corrupting source on lines containing multi-byte UTF-8 characters (e.g. `Char.toNat32('京')` dropping its trailing `)`). The autofixer was feeding moc's UTF-8 byte columns into LSP's UTF-16 position API, mis-applying every edit past the first non-ASCII byte on the line. When moc emits `byte_start`/`byte_end` (1.10.0 and newer) the fixer now applies edits byte-accurately; older moc still falls back to the line+column path (unchanged behavior, still ASCII-only).

- Revert "Speed up `mops check <files...>`" (2.14.1). Passing all files to a single `moc --check` invocation accumulates scope across them: checking `A.mo B.mo` makes `A.mo`'s definitions visible while type-checking `B.mo`, so a file that only compiles because a sibling brings something into scope is wrongly reported as passing. `mops check` again checks each file in its own `moc` invocation so every file is validated in isolation.

- Add `--no-check-limit` to `mops check`, `mops check-stable`, and `mops lint` to process the full migration chain for a single run, ignoring the configured `[canisters.<name>.migrations].check-limit`. Handy for `mops check --fix --no-check-limit` to autofix issues in older migrations that the limit normally skips

- `--help` now lists every option and the `-- <tool flags>` passthrough for each command: `mops build`, `mops check`, `mops check-stable`, and `mops generate candid` document `-- <moc flags>` (e.g. `mops check -- -Werror`), `mops lint` documents `-- <lintoko flags>`, and the `--verbose` flag of `mops add`/`mops install`/`mops publish` now has a description instead of showing blank

- Add `mops deployed` (post-deploy hook) and `mops deployed init` (one-time bootstrap). After a successful deploy, `mops deployed [canisters...]` promotes the built `<build-dir>/<name>.most` into `<deployed-dir>/<name>.most` so `mops check-stable` always compares against the just-deployed version. `mops deployed init` creates an empty-actor `.most` baseline and wires `[canisters.<name>.check-stable].path` to it. Configurable via `[deployed].dir` (default `deployed`) and overridable with `--dir`; the build output dir it reads from defaults to `[build].outputDir` (`.mops/.build`) and is overridable with `--build-dir`.

- Add `mops generate candid [canisters...]` to (re)generate the curated `.did` file from current Motoko source. With `[canisters.<name>].candid` set, overwrites that file in place; otherwise writes `<name>.did` next to `main` and sets the field in `mops.toml`. `--output, -o <path>` writes to an arbitrary path (single-canister only) without modifying `mops.toml`. `moc` is invoked with the same packages, `[moc].args`, `[build].args`, per-canister `args`, and migration flags as `mops build`, so the generated interface always satisfies `mops build`'s subtype check.

## 2.14.1

- Speed up `mops check <files...>` (e.g. `mops check src/**/*.mo`) on packages with many files. Previously each file was checked in its own `moc` invocation, so every shared transitive import was re-parsed and re-type-checked once per file. All files are now passed to a single `moc --check` call, which loads and type-checks each import only once — on motoko-core (53 files) this drops a full check from ~27s to ~1.6s. The per-file `✓` confirmations now print only when the whole check passes.

## 2.14.0

- Fix `mops check --fix` crashing with `TypeError: Cannot read properties of undefined (reading 'split')` when `moc` produces no output (e.g. it fails to spawn or is killed by the OOM killer in a memory-constrained container). The autofix pass now treats missing `moc` output as "no fixes to apply" and lets the regular check report the real failure, instead of aborting the whole command with an unhandled exception.

- Fix `mops check --fix` and `mops lint --fix` corrupting source files when two `mops` processes run concurrently in the same project (e.g. two coding agents on the same checkout). Concurrent runs could apply stale `moc` byte offsets to a sibling's already-mutated file, leaving source like `let nat = identity` (with the type-arg and call dropped) or `list.sortInPlace(` with an unclosed paren. `--fix` invocations now acquire a project-root advisory lock at `.mops/fix.lock` and serialize, cargo-style ("Waiting for another `mops --fix` run to finish..."). Read-only `mops check` and `mops lint` are unchanged.

- Deprecate the `dfx` replica in `mops bench`, `mops test --mode replica`, and `mops watch`. Behavior is unchanged — `--replica dfx`, the implicit `dfx` fallback when no `[toolchain.pocket-ic]` is set, and the dfx-bundled PocketIC fallback all still work — but each now prints a warning. Run `mops toolchain use pocket-ic <version>` to silence it. The `dfx` paths will be removed and the default flipped to PocketIC in mops v3 — `dfx` is being deprecated upstream and PocketIC is a better fit for benchmarks and replica tests (deterministic, in-process, no background daemon).

- `mops toolchain --help` now lists the tools mops manages (`moc`, `wasmtime`, `pocket-ic`, `lintoko`) in the top-level description instead of only mentioning them under `bin`, and `mops toolchain use` / `update` / `bin` print the available tools (via the auto-generated help) when invoked with a missing or invalid `<tool>` argument.

- Add `--patch` to `mops update` and `mops outdated` to restrict updates to patch versions only (e.g. `1.2.3 -> 1.2.4`, never `1.2.3 -> 1.3.0`). Mutually exclusive with `--major`. For pre-1.0 packages this matches the default — caret already restricts `0.x.y` to patch updates. Useful for risk-averse upgrades on packages that have hit 1.0+.

- Improve the per-file integrity-check error after `mops install --lock update`. Previously the message told users to run `mops install --lock update` — the exact command that just failed. After a regenerated lockfile, the only way a per-file hash can still mismatch is a local edit under `.mops/`, so the message now says that and suggests restoring from the global cache (delete the `.mops/<pkg>` directory and run `mops install`) or using a `repo`/`path` entry in `mops.toml` to keep custom changes.

- Deprecate the `vessel.dhall` auto-migration in `mops init`. Behavior is unchanged for now — interactive `mops init` still reads `vessel.dhall` and copies its dependencies into `mops.toml` — but a warning is printed (also under `--yes`, which still skips the migration itself), and the migration will be removed in mops v3. Before then, copy your dependencies into `mops.toml` manually and delete `vessel.dhall` / `package-set.dhall`.

- Fix `mops install` race conditions when multiple processes install into the same project (e.g. an editor watcher, fixture installers like vscode-motoko's, or CI matrix jobs sharing a global cache). Concurrent runs could observe a half-populated global cache or local `.mops/<pkg>` directory and copy zero-byte / truncated files, surfacing later as missing completions, hover data, or type-check errors. Cache writes (mops registry, GitHub installs, and project-local `.mops/`) now stage into a sibling `.staging-*` dir and atomically rename onto the canonical path. Stale staging dirs from interrupted runs are swept on the next install. The shared `.mops/_tmp/` zip download dir used by GitHub installs is also per-invocation now. If you have zero-byte files left over in your cache from a pre-fix crash, run `mops cache clean` once after upgrading.

- Replace `@iarna/toml` with `smol-toml` for parsing and writing `mops.toml` (faster, actively maintained, spec-compliant TOML parser). Config reformat behavior on `add`/`remove`/`bump`/`toolchain` is unchanged — both libraries round-trip through a plain object.

## 2.13.2

- Fix race conditions when two `mops` processes run on the same project (e.g. an editor watcher and `caffeine check --fix`, or back-to-back invocations). `mops check-stable` used a shared `.mops/.check-stable/` scratch dir and `mops check`/`build`/`check-stable` used a shared `<parent>/.migrations-<canister>/` staging dir; concurrent runs would clobber each other and surface as misleading errors like `.mops/.check-stable/new.most: No such file or directory` or `EEXIST: file already exists, symlink ...`. Both directories are now per-invocation (created via `mkdtemp` and removed when the command finishes).
- Deprecate `skipIfMissing` in `[canisters.<name>.check-stable]`. Behavior is unchanged for now, but `mops check`/`check-stable` print a warning when it is set. For initial deployments, commit a `.most` file at the configured `path` containing an empty actor (`// Version: 1.0.0\nactor { };`) instead — the stable check then runs against an empty baseline.
- Drop the "you may need a migration" hint after a failed stable compatibility check in `mops check`/`check-stable`. The hint guessed at whether the user needed a new migration or a fix to an existing one, and `moc`'s underlying compatibility error already links to the migration docs.
- The missing-chain-directory error from `mops check`/`build`/`check-stable` now points at adding a `.mo` file to the `chain` directory instead of running the experimental `mops migrate new <Name>` command.

## 2.13.1

- `mops lint` now honors `[canisters.<name>.migrations].check-limit`, skipping trimmed chain migrations so projects with large migration histories lint as fast as they type-check. Pass an explicit filter (`mops lint <name>`) to opt back in for a one-off lint of a trimmed file.

## 2.13.0

- Fix `mops update` and `mops outdated` jumping across major versions (or pre-1.0 minor versions) — they are now caret-bound by default, matching `cargo update`. For example, `core = "2.0.0"` now updates within `2.x.y` instead of jumping to a future `3.0.0`. Use `--major` to opt into cross-major updates.

## 2.12.3

- Fix `mops install --lock update` silently no-op'ing on a corrupt lockfile (#515)
- `mops publish` no longer rejects unknown `mops.toml` sections, `package.*` keys, or `requirements.*` entries — these typo guards were the only place in the CLI that complained about unknown keys, drifted from the docs/types, and blocked publish on harmless local-only config like `[moc]`, `[canisters]`, `[build]`, and `[lint]` (#512)

## 2.12.2

- Fix `mops install` (and any `--lock check` flow) failing with "Mismatched number of resolved packages" when a project's resolved dependencies include multiple aliases (e.g. `base`, `base@0`, `base@0.16`) that pin to the same `name@version`

## 2.12.1

- `mops check`/`build`/`check-stable` skip migration staging when only the pending `next` migration is needed, so `moc` diagnostics reference the real `next-migration/<file>` path.

## 2.12.0

- Migration staging directory moved from `.mops/.migrations/<canister>/` to `<parent-of-chain>/.migrations-<canister>/`, so migration files can import shared modules from sibling folders (e.g. a `types/` folder next to `migrations/`) — relative imports now resolve to the same target whether moc reads the original chain dir or the staged one. The staged dir self-stamps a `.gitignore` so it doesn't pollute `git status`; `mops init` now also adds `.migrations-*/` to the project `.gitignore`
- `[canisters.<name>.migrations]` now requires `chain` and `next` to share the same parent directory (any layout where the parents differed is rejected with a clear error). The default layout `chain = "migrations"` + `next = "next-migration"` already satisfies this. For per-canister setups, use sibling subdirectories, e.g. `chain = "src/backend/migrations"` + `next = "src/backend/next-migration"`

## 2.11.0

- Add `mops migrate new <Name>` and `mops migrate freeze` commands for managing enhanced migration chains
- Add `[canisters.<name>.migrations]` config section with `chain`, `next`, `check-limit`, and `build-limit` fields
- `mops check`, `mops build`, and `mops check-stable` now auto-inject `--enhanced-migration` when `[migrations]` is configured
- `mops check` and `mops check-stable` emit a hint to create a migration when a stable compatibility check fails and `[migrations]` is configured
- Migration chain trimming: only the last N migrations are passed to `moc` based on `check-limit`/`build-limit` settings

## 2.10.0

- `mops check` and `mops check-stable` now apply per-canister `[canisters.<name>].args` (previously only `mops build` applied them)
- `mops check` now accepts canister names as arguments (e.g. `mops check backend`) to check a specific canister
- `mops check-stable` now works without arguments, checking all canisters with `[check-stable]` configured
- `mops check-stable` now accepts canister names as arguments (e.g. `mops check-stable backend`)

## 2.9.0

- Add `mops info <pkg>` command to show detailed package metadata from the registry
- Add `[lint.extra]` config for applying additional lint rules to specific files via glob patterns

## 2.8.1

- Fix `mops check-stable` failing when `[moc] args` contains flags with relative paths (e.g. `--actor-idl=system-idl`)

## 2.8.0

- `mops build` now generates a `.most` (Motoko stable types) file alongside `.wasm` and `.did` for each canister; the `.most` file can be passed directly to `mops check-stable` to verify upgrade compatibility
- `mops.lock` is now created automatically the first time dependencies are installed — no need to run `mops i --lock update` once to opt in. Triggered by `mops install`, `mops add`, `mops remove`, `mops update`, `mops sync`, and `mops init` (when it installs dependencies). Applications should commit `mops.lock`; library authors should add it to `.gitignore`.

## 2.7.0

- `mops publish` no longer requires a `repository` field — it is now optional metadata (used by the registry UI for source links)
- `mops publish` now hard-errors on GitHub `[dependencies]` instead of prompting; the backend has rejected them for some time and the prompt was misleading
- `mops publish` now fails fast with a clear error when unsupported fields (`dfx`, `moc`, `homepage`, `documentation`, `donation`) are set in `mops.toml`
- Fix `mops publish` reporting incorrect max length for `license` field (was 30, now matches backend limit of 40)

## 2.6.0

- Packages can ship lintoko rules for consumers in a `rules/` directory (distinct from `lint/`/`lints/` which check the package itself); `rules/*.toml` files are included automatically when running `mops publish`
- Add `[lint] extends` in `mops.toml` to pull in `rules/` from installed dependencies: `extends = ["pkg"]` for named packages or `extends = true` for all
- Add `[lint] rules` in `mops.toml` to override the default `lint/`/`lints/` rule directories with custom paths
- `mops check` now runs `mops lint` after a successful type-check when `lintoko` is pinned in `[toolchain]`; lint is scoped to explicitly passed files when given, otherwise covers all `.mo` files; `--fix` propagates to both steps
- Raise package file limit from 300 to 1000; `mops publish` now fails fast with a clear error if the limit is exceeded
- Fix `mops docs coverage` crashing with out-of-memory on packages with many source files (replaced JSDOM with a lightweight adoc parser)

## 2.5.1

- Fix `mops test` and `mops watch` breaking when dependency paths contain spaces
- Fix `mops sync` incorrectly reporting version-pinned dependencies as missing/unused
- Fix `mops update --lock ignore` not respecting the lock option during intermediate installs
- Fix `mops update` crashing with unhandled error when GitHub API is unavailable
- Fix `mops add` writing dependency to config even when GitHub download fails
- Fix GitHub dependency install crashing the entire process instead of reporting the error
- Fix version comparison treating short version strings (e.g. `1.0`) as equal to longer ones (e.g. `1.0.5`)
- Fix `mops remove` not cleaning up transitive dependencies of GitHub packages
- Fix corrupted `mops.lock` file causing an unhandled crash instead of a helpful error message
- Fix `mops sources` resolving package config from wrong directory in some contexts
- Harden lock file integrity check against package ID prefix collisions
- `mops build` now reports invalid canister names instead of silently ignoring them
- Document `baseDir`, `readme`, and `dfx` fields in `[package]` config

## 2.5.0

- Add support for `MOPS_REGISTRY_HOST` and `MOPS_REGISTRY_CANISTER_ID` environment variables for custom registry endpoints
- Fix `mops build` crashing with `__wbindgen_malloc` error in bundled CLI distribution
- Fix `parallel()` swallowing errors from concurrent tasks (e.g. `mops publish` uploads), which could hang or leave failures unreported

## 2.4.0

- Support `[build].outputDir` config in `mops.toml` for custom build output directory
- Fix `mops build --output` CLI option being silently ignored
- Warn when canister `args` contain flags managed by `mops build` (e.g. `-o`, `-c`, `--idl`)
- Support pocket-ic versions beyond 9.x.x (fixes #410)

## 2.3.2

- Fix `mops check`, `mops build`, and `mops check-stable` failing to find canister entrypoints when run from a subdirectory

## 2.3.1

- Fix `mops build` and `mops check-candid` failing with "Wasm bindings have not been set" when installed via `npm i -g ic-mops`

## 2.3.0

- Add `mops check-stable` command for stable variable compatibility checking
- `mops check` now falls back to canister entrypoints from `mops.toml` when no files are specified
- `mops check` automatically runs stable compatibility when `[canisters.<name>.check-stable]` is configured
- `mops check --fix` now behaves like fix + `mops check` — reports changed files, then type-checks and runs stable compatibility if configured
- `skipIfMissing` in `[canisters.<name>.check-stable]` silently skips when the file doesn't exist
- Add docs for `mops lint`, `mops moc-args`, `[canisters]`, `[build]`, and `[lint]` config sections
- Add docs canister deployment step to release process

## 2.2.1

- Fix `mops toolchain` when toolchain version is a local file path with subdirectories.
- Update Motoko formatter (`prettier-plugin-motoko`).

## 2.2.0

- Add `[moc]` config section for global `moc` compiler flags (applied to `check`, `build`, `test`, `bench`, `watch`)
- Add `mops moc-args` command to print global `moc` flags from `[moc]` config section
- Fix `mops check --fix` crash on overlapping diagnostic edits (e.g., nested function calls)

## 2.1.0

- Add `mops check --fix` subcommand (for Motoko files) with autofix logic
- Add `mops check` subcommand for type-checking Motoko files
- Warn for `dfx` projects instead of requiring `mops toolchain init`
- Allow specifying toolchain file paths in `mops.toml`
- Add `mops lint` subcommand and `lintoko` toolchain management
- Improve bench-canister Bench type to be less restrictive (by @timohanke)

## 2.0.1

- Patch vulnerability in `tar` dependency

# 2.0.0

- `mops publish` add support for subheadings in changelog (by @f0i)
- `mops toolchain` now downloads `moc.js` in addition to `moc` binary
- New `mops build` subcommand (alternative to `dfx build`)
- `core` package used in place of `base` for benchmarks

## 1.12.0

- Add pinned dependencies support to `mops update` and `mops outdated` commands
- Add support for pocket-ic v9
- Migrate from `@dfinity/*` packages to `@icp-sdk/core` package
- `mops test` now runs replica tests sequentially

## 1.11.1

- Fix `Cannot find module 'simple-cbor'` error

## 1.11.0

- Fix `mops bench` to work with moc >= 0.15.0
- `mops test` now detects persistent actor to run in replica mode
- `mops watch` now includes all \*.mo files
- Update `@dfinity` packages to v3
- Create agent with `shouldSyncTime` flag
- Show user-friendly error message for invalid identity password

## 1.10.0

- Enable `memory64` for `wasi` testing (by @ggreif)
- Add support for arm64 `moc` binaries (for `moc` >= 0.14.6)
- Deploy benchmarks with `optimize: "cycles"` dfx setting
- Show warning when publishing packages with GitHub dependencies

## 1.9.0

- Add `mops docs generate` command for generating package documentation ([docs](https://docs.mops.one/cli/mops-docs-generate))
- Add `mops docs coverage` command for analyzing documentation coverage ([docs](https://docs.mops.one/cli/mops-docs-coverage))

## 1.8.1

- Exclude `node_modules` from publish command file patterns

## 1.8.0

- Add `mops format` command for formatting Motoko source files with Prettier and Motoko plugin ([docs](https://docs.mops.one/cli/mops-format))
- Add `--format` flag to `mops watch` command to enable automatic formatting during watch mode ([docs](https://docs.mops.one/cli/mops-watch#--format))

## 1.7.2

- Fix replica termination in `mops test` command

## 1.7.1

- Fix `mops install` for local dependencies

## 1.7.0

- Add support for `actor class` detection to run replica tests in `mops test` command

## 1.6.1

- Fix `mops i` alias for `mops install` command (was broken in 1.3.0)

## 1.6.0

- Add support for `.bash_profile` and `.zprofile` files to `mops toolchain init` command

## 1.5.1

- Collapsible output of `mops bench` in a CI environment
- Fix regression in `mops bench` without `dfx.json` file (by @rvanasa)

## 1.5.0

- Compile benchmarks with `--release` flag by default
- Respect `profile` field in `dfx.json` for benchmarks

## 1.4.0

- Update `mops bench` command output:
  - Print only final results if benchmarks run in a CI environment or there is no vertical space to progressively print the results
  - Hide "Stable Memory" table if it has no data
  - Hide verbose output when running in a CI environment ("Starting replica...", "Running simple.bench.mo...", etc.)
  - Add LaTeX colors to the diffs when running in a CI environment with `--compare` flag
- CLI now fails if excess arguments are passed to it

## 1.3.0

- Show error on `mops install <pkg>` command. Use `mops add <pkg>` instead.
- Added support for pocket-ic replica that comes with dfx in `mops bench` command. To activate it, remove `pocket-ic` from `mops.toml` and run `mops bench --replica pocket-ic`. Requires dfx 0.24.1 or higher.
- `mops init` now pre-fills package name with current directory name in kebab-case
- Updated non-major npm dependencies

## 1.2.0

- Removed `mops transfer-ownership` command
- Added `mops owner` command to manage package owners ([docs](https://docs.mops.one/cli/mops-owner))
- Added `mops maintainer` command to manage package maintainers ([docs](https://docs.mops.one/cli/mops-maintainer))
- Added experimental support for pocket-ic replica that comes with dfx in `mops test` command ([docs](https://docs.mops.one/cli/mops-test#--replica))
- Added flag `--verbose` to `mops test` command to show replica logs
- Fixed bug where `mops watch` would fail if dfx.json did not exist
- Fixed bug with local dependencies without `mops.toml` file

## 1.1.2

- Fixed `{MOPS_ENV}` substitution in local package path

## 1.1.1

- `moc-wrapper` now adds hostname to the moc path cache(`.mops/moc-*` filename) to avoid errors when running in Dev Containers
- `mops watch` now deploys canisters with the `--yes` flag to skip data loss confirmation

## 1.1.0

- New `mops watch` command to check for syntax errors, show warnings, run tests, generate declarations and deploy canisters ([docs](https://docs.mops.one/cli/mops-watch))
- New flag `--no-toolchain` in `mops install` command to skip toolchain installation
- New lock file format v3 ([docs](https://docs.mops.one/mops.lock))
- Faster `mops install` from lock file when lock file is up-to-date and there are no cached packages
- Fixed replica test hanging in watch mode bug
- Fixed mops failing when dfx is not installed
- Fixed `mops test` Github Action template

## 1.0.1

- Fixed `mops user *` commands

## 1.0.0

- `mops cache clean` now cleans local cache too (`.mops` folder)
- Conflicting dependencies are now reported on `mops add/install/sources`
- New `--conflicts <action>` option in `mops sources` command ([docs](https://docs.mops.one/cli/mops-sources#--conflicts))
- New "Stable Memory" and "Garbage Collection" metrics are now reported in the `mops bench` command
- `mops test` command now supports `replica` mode for running actor tests ([docs](https://docs.mops.one/cli/mops-test#--mode))
- New `--replica` option in `mops test` command
- Updated npm dependencies
- Fixed bug with GitHub dependency with branch name containing `/`

**Breaking changes**:

- Default replica in `mops bench` and `mops test` commands now is `pocket-ic` if `pocket-ic` is specified in `mops.toml` in `[toolchain]` section and `dfx` otherwise
- The only supported version of `pocket-ic` is `4.0.0`
- Dropped support for `wasmtime` version `< 14.0.0`
- Default reporter in `mops test` command is now `files` if test file count is > 1 and `verbose` otherwise.
- Renamed `mops import-identity` command to `mops user import`
- Renamed `mops whoami` command to `mops user get-principal`
- Removed the ability to install a specific package with `mops install <pkg>` command. Use `mops add <pkg>` instead.
- Removed legacy folders migration code. If you are using Mops CLI `<= 0.21.0`, you need first to run `npm i -g ic-mops@0.45.3` to migrate your legacy folders. After that, you can run `mops self update` to update your Mops CLI to the latest version.
- Removed `--verbose` flag from `mops sources` command

## 0.45.3

- Fixed bug with missing `tar` package

## 0.45.2

- Updated npm dependencies

## 0.45.0

- Updated npm dependencies
- Added `--no-install` flag to `mops sources` command
- Added `--verbose` flag to `mops publish` command
- Added support for [dependency version pinning](https://docs.mops.one/dependency-version-pinning)
- Suppress hashing tool detecting error in `moc-wrapper.sh` on Linux
- Fixed `moc-wrapper` error when no `.mops` folder exists
- Fixed cache folder delete on github install error

## 0.44.1

- Fixed fallback to dfx moc if there is no mops.toml

## 0.44.0

- Optimized `moc` toolchain resolving (~30% faster builds)

## 0.43.0

- Add `mops cache show` command
- Fix github legacy deps install

## 0.42.1

- Fix package requirements check from subdirectories
- Fix local and global cache inconsistency

## 0.42.0

- Package requirements support ([docs](https://docs.mops.one/mops.toml#requirements))
- Refactor `mops install` command
- Reduce install threads to 12 (was 16)
- Reduce install threads to 6 when install called from `mops sources`
- Install dependencies directly to global cache, copy to local cache only final resolved dependencies

## 0.41.1

- Fix bin path for npm

## 0.41.0

- Add `mops self update` command to update the CLI to the latest version
- Add `mops self uninstall` command to uninstall the CLI

## 0.40.0

- Publish package benchmarks

import { describe, expect, jest, test } from "@jest/globals";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "path";
import { cli, useTempFixtures } from "./helpers";

// Each cell's Heap from a results file `mops bench --save` wrote.
function savedHeap(cwd: string, key: string): Record<string, number> {
  const saved = JSON.parse(
    readFileSync(path.join(cwd, ".bench", `${key}.json`), "utf8"),
  );
  return Object.fromEntries(
    saved.results.map(([cell, res]: [string, { rts_heap_size: number }]) => [
      cell,
      res.rts_heap_size,
    ]),
  );
}

// Pin moc 1.16.1 (≥ 0.15) to exercise the EOP path — this repo's own mops.toml
// uses moc 0.14.14, so the default bench run is never EOP-tested here.
describe("bench", () => {
  jest.setTimeout(180_000);
  const makeTempFixture = useTempFixtures(
    path.join(import.meta.dirname, "bench"),
  );
  const makeAnyTempFixture = useTempFixtures(import.meta.dirname);

  test("runs under EOP with the default gc", async () => {
    const cwd = path.join(import.meta.dirname, "bench");
    try {
      const result = await cli(["bench"], { cwd });
      expect(result.stderr).not.toContain("--copying-gc is not supported");
      expect(result.stderr).not.toContain("Invalid compiler flag combination");
      expect(result.exitCode).toBe(0);
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
    }
  });

  test("rejects moc args with embedded spaces (single array entry with space)", async () => {
    const cwd = path.join(import.meta.dirname, "bench/moc-args-invalid");
    try {
      const result = await cli(["bench"], { cwd });
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toMatch(/invalid warning code/);
      // moc's diagnostics, then one line naming the file: no stack trace
      expect(result.stderr).toMatch(
        "Failed to compile bench/simple.bench.mo (exit code: ",
      );
      expect(result.stderr).not.toMatch(/^\s+at /m);
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
    }
  });

  // The generated canister wrapper is compiled with the project's `[moc] args`,
  // so it must not trip lints a project may promote to errors.
  test("compiles the bench canister with lints as errors in [moc] args", async () => {
    const cwd = path.join(import.meta.dirname, "bench/moc-args-lint");
    try {
      const result = await cli(["bench"], { cwd });
      expect(result.stderr).not.toMatch(/M0223|M0236|M0237/);
      expect(result.exitCode).toBe(0);
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
    }
  });

  // moc 1 requires `persistent` on the generated canister, and moc 2 warns
  // about it (M0217), so mops drops the keyword on moc 2.
  test("compiles the bench canister with -Werror on moc 2", async () => {
    const cwd = await makeTempFixture("moc-args-lint");
    writeFileSync(
      path.join(cwd, "mops.toml"),
      `[dependencies]
core = "2.0.0"

[toolchain]
moc = "2.0.0"
pocket-ic = "12.0.0"

[moc]
args = ["-Werror", "-E=M0223,M0236,M0237"]
`,
    );
    const result = await cli(["bench"], { cwd });
    expect(result.stderr).not.toMatch(/M0217|M0223|M0236|M0237/);
    expect(result.exitCode).toBe(0);
  });

  test("refuses legacy persistence on moc 2", async () => {
    const cwd = path.join(import.meta.dirname, "bench-allocation");
    try {
      for (const args of [["--gc", "copying"], ["--legacy-persistence"]]) {
        const result = await cli(["bench", ...args], { cwd });
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toMatch(
          `${args.join(" ")} needs legacy persistence, which moc 2.0.0 no longer has`,
        );
        expect(result.stderr).not.toMatch("unknown option");
      }
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
    }
  });

  test("an invalid MOPS_POCKET_IC_URL fails fast with a clean error", async () => {
    // Validated once per invocation (cli.ts preAction), for every command:
    // a malformed value is broken environment config, and failing loudly
    // beats behavior that depends on which code path reads the URL first.
    const cwd = path.join(import.meta.dirname, "build/success");
    const result = await cli(["bench"], {
      cwd,
      env: { MOPS_POCKET_IC_URL: "not-a-url" },
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch("not a valid URL");
    expect(result.stderr).not.toMatch("at process");
  });

  // The `bench` fixture pins `[toolchain] moc = "1.16.1"`. Point DFX_MOC_PATH at a
  // nonexistent binary: if bench resolved the compiler through DFX_MOC_PATH (the bug),
  // the build would fail trying to exec it. It must use the toolchain-managed pin instead.
  test("uses pinned [toolchain] moc, ignoring DFX_MOC_PATH", async () => {
    const cwd = path.join(import.meta.dirname, "bench");
    try {
      const result = await cli(["bench", "--verbose"], {
        cwd,
        env: { DFX_MOC_PATH: "/nonexistent/decoy-moc" },
      });
      expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
        exitCode: 0,
        stderr: expect.any(String),
      });
      expect(result.stdout).not.toContain("decoy-moc");
      expect(result.stdout).toContain(path.join("moc", "1.16.1", "moc"));
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
    }
  });

  test("identical cells cost the same instructions, whatever ran before", async () => {
    const cwd = path.join(import.meta.dirname, "bench-gc-barrier");
    try {
      const result = await cli(["bench", "--save"], { cwd });
      expect(result.exitCode).toBe(0);
      const saved = JSON.parse(
        readFileSync(path.join(cwd, ".bench/barrier.bench.json"), "utf8"),
      );
      expect(saved.forceGc).toBe(false);
      const fills = saved.results
        .filter(([cell]: [string]) => cell.endsWith(":fill"))
        .map(([, res]: [string, { instructions: number }]) => res.instructions);
      expect(fills).toHaveLength(4);
      expect(new Set(fills).size).toBe(1);
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
      rmSync(path.join(cwd, ".bench"), { recursive: true, force: true });
    }
  });

  test("reports exactly the cell's allocation, without harness overhead", async () => {
    const cwd = path.join(import.meta.dirname, "bench-allocation");
    try {
      const result = await cli(["bench", "--save"], { cwd });
      expect(result.exitCode).toBe(0);
      // nothing is collected during a cell, so the all-zero table is not
      // printed (the "Garbage Collection: 0%" summary line in CI output stays)
      expect(result.stdout).not.toMatch(/Garbage Collection\**\s*\n\s*\n\s*\|/);
      // A 1000-element `[var Nat]` is a 24-byte header plus 8 bytes per slot.
      expect(savedHeap(cwd, "allocation.bench")).toEqual({
        "noop:a": 0,
        "noop:b": 0,
        "array:a": 8024,
        "array:b": 8024,
      });
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
      rmSync(path.join(cwd, ".bench"), { recursive: true, force: true });
    }
  });

  // Each of two same-named files must run in its own canister and save its own results.
  test("keeps apart bench files that share a name", async () => {
    const cwd = path.join(import.meta.dirname, "bench-same-name");
    try {
      const result = await cli(["bench", "--save", "--verbose"], { cwd });
      expect(result.exitCode).toBe(0);
      expect(result.stderr).not.toMatch("already exists");
      expect(savedHeap(cwd, "bench__a__alloc.bench")).toEqual({
        "array:a": 8024,
      });
      expect(savedHeap(cwd, "bench__b__alloc.bench")).toEqual({
        "array:b": 16024,
      });

      // A filter that picks only one of them still finds its saved results.
      const filtered = await cli(["bench", "a/alloc", "--compare"], { cwd });
      expect(filtered.exitCode).toBe(0);
      expect(filtered.stdout).toMatch("Alloc A");
      expect(filtered.stdout).not.toMatch("Alloc B");
      expect(filtered.stdout).not.toMatch("No previous results");
    } finally {
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
      rmSync(path.join(cwd, ".bench"), { recursive: true, force: true });
    }
  });

  // #935: comparing a branch with a baseline saved elsewhere, one file at a time.
  test("--save-dir and --compare-dir take a directory, and a file's name selects only that file", async () => {
    const cwd = await makeAnyTempFixture("bench-allocation");
    const bench = path.join(cwd, "bench");
    writeFileSync(
      path.join(bench, "allocationBig.bench.mo"),
      readFileSync(path.join(bench, "allocation.bench.mo"), "utf8"),
    );
    const base = path.join(cwd, "base");

    const saved = await cli(["bench", "allocation", "--save-dir", base], {
      cwd,
    });
    expect(saved.exitCode).toBe(0);
    expect(saved.stdout).toMatch("bench/allocation.bench.mo");
    expect(saved.stdout).not.toMatch("allocationBig");
    expect(existsSync(path.join(cwd, ".bench"))).toBe(false);

    const file = path.join(base, "allocation.bench.json");
    const json = JSON.parse(readFileSync(file, "utf8"));
    json.moc = "1.0.0";
    json.results = json.results.map(
      ([cell, res]: [string, Record<string, number>]) => [
        cell,
        cell === "array:a" ? { ...res, rts_heap_size: 4000 } : res,
      ],
    );
    writeFileSync(file, JSON.stringify(json));

    const compared = await cli(["bench", "allocation", "--compare-dir", base], {
      cwd,
    });
    expect(compared.exitCode).toBe(0);
    expect(compared.stdout).toMatch(
      "The saved results were measured with moc 1.0.0, but this run uses moc 2.0.0",
    );
    expect(compared.stdout).toMatch(
      /\| bench\/allocation\.bench\.mo \| Heap\s+\| array \| a\s+\|\s+4_000 \|\s+8_024 \|/,
    );
    expect(compared.stdout).not.toMatch(/\| (noop|array) \| b /);
  });

  test("refuses two bench files whose results would share a file", async () => {
    const cwd = path.join(import.meta.dirname, "bench-same-name");
    const clash = path.join(cwd, "bench/bench__a__alloc.bench.mo");
    try {
      writeFileSync(clash, "");
      const result = await cli(["bench"], { cwd });
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toMatch(
        "bench/a/alloc.bench.mo and bench/bench__a__alloc.bench.mo would both save their results to .bench/bench__a__alloc.bench.json",
      );
    } finally {
      rmSync(clash, { force: true });
      rmSync(path.join(cwd, ".mops"), { recursive: true, force: true });
    }
  });
});

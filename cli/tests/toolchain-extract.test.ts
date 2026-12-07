import { afterAll, beforeAll, describe, expect, test } from "@jest/globals";
import fs from "node:fs";
import http from "node:http";
import { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import { downloadAndExtract } from "../commands/toolchain/toolchain-utils";

// The toolchain tests reuse cached binaries, so they never extract a fresh
// archive. Serve small fixtures locally to cover each format.
const fixtures = path.join(import.meta.dirname, "toolchain-extract");

let server: http.Server;
let baseUrl: string;
let tmp: string;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mops-extract-"));
  server = http.createServer((req, res) => {
    let file = path.join(fixtures, path.basename(req.url ?? ""));
    if (!fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200).end(fs.readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmp, { recursive: true, force: true });
});

let expectTool = (dir: string) => {
  let tool = path.join(dir, "bin/tool");
  expect(fs.readFileSync(tool, "utf8")).toBe("#!/bin/sh\necho tool\n");
  // The archive mode is 755; check only the owner bits, which a umask such as
  // 027 or 077 leaves alone.
  expect(fs.statSync(tool).mode & 0o700).toBe(0o700);
  expect(fs.readlinkSync(path.join(dir, "bin/link"))).toBe("../lib/data.txt");
  expect(fs.readFileSync(path.join(dir, "bin/link"), "utf8")).toBe("data\n");
  // 1 MiB spans several xz output chunks: a smaller archive never hits the
  // cancel-after-finish crash in xz-decompress.
  expect(fs.statSync(path.join(dir, "lib/big.bin")).size).toBe(1024 * 1024);
};

describe("downloadAndExtract", () => {
  test("extracts .tar.xz without its top-level directory", async () => {
    let dest = path.join(tmp, "xz");
    await downloadAndExtract(`${baseUrl}/tool-1.0.tar.xz`, dest);
    expectTool(dest);
    expect(fs.existsSync(path.join(dest, "tool-1.0"))).toBe(false);
  });

  // xz-decompress serialises its streams through a mutex, so a stream that
  // ends badly can hang every later .tar.xz install in the process.
  test("extracts .tar.xz again in the same process", async () => {
    let dest = path.join(tmp, "xz-again");
    await downloadAndExtract(`${baseUrl}/tool-1.0.tar.xz`, dest);
    expectTool(dest);
  });

  test("extracts .tar.gz as is", async () => {
    let dest = path.join(tmp, "gz");
    await downloadAndExtract(`${baseUrl}/tool-1.0.tar.gz`, dest);
    expectTool(dest);
  });
});

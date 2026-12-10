import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cliArgs, parseArgs } from "../editClient";

describe("parseArgs", () => {
  it("reads the files to edit", () => {
    assert.deepEqual(parseArgs(["edit", "/repo/a", "b"], "/repo"), {
      command: "edit",
      files: ["/repo/a", "/repo/b"],
    });
  });

  it("reads the file and line to edit, with or without waiting", () => {
    assert.deepEqual(parseArgs(["edit-at-line", "12", "a"], "/repo"), {
      command: "editAtLine",
      file: "/repo/a",
      line: 12,
      wait: false,
    });
    assert.deepEqual(parseArgs(["edit-at-line-and-wait", "12", "a"], "/repo"), {
      command: "editAtLine",
      file: "/repo/a",
      line: 12,
      wait: true,
    });
  });

  it("reads the directory to open", () => {
    assert.deepEqual(parseArgs(["open-dir", "wt"], "/repo"), {
      command: "openDir",
      dir: "/repo/wt",
    });
  });

  it("rejects invalid arguments", () => {
    for (const args of [
      [],
      ["edit"],
      ["edit-at-line", "a"],
      ["edit-at-line", "0", "a"],
      ["edit-at-line", "x", "a"],
      ["edit-at-line", "1", "a", "b"],
      ["open-dir"],
      ["open-dir", "a", "b"],
      ["blame", "a"],
    ]) {
      assert.equal(parseArgs(args, "/repo"), undefined, args.join(" "));
    }
  });
});

describe("cliArgs", () => {
  it("asks VS Code's CLI for what lazygit's edit preset for VS Code asks", () => {
    assert.deepEqual(cliArgs({ command: "edit", files: ["/a", "/b"] }), [
      "--reuse-window",
      "--",
      "/a",
      "/b",
    ]);
    assert.deepEqual(
      cliArgs({ command: "editAtLine", file: "/a", line: 3, wait: false }),
      ["--reuse-window", "--goto", "--", "/a:3"],
    );
    assert.deepEqual(
      cliArgs({ command: "editAtLine", file: "/a", line: 3, wait: true }),
      ["--reuse-window", "--goto", "--wait", "--", "/a:3"],
    );
    assert.deepEqual(cliArgs({ command: "openDir", dir: "/wt" }), [
      "--",
      "/wt",
    ]);
  });
});

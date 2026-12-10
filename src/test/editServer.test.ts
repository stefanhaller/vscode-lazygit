import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { askExtension, EditRequest } from "../editClient";
import { editSocketPath, listenForEditRequests } from "../editServer";

describe("listenForEditRequests", () => {
  let dir: string;
  let socket: string;
  let server: net.Server | undefined;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-lazygit-test-"));
    socket =
      process.platform === "win32"
        ? `\\\\.\\pipe\\${path.basename(dir)}`
        : path.join(dir, "socket");
  });

  afterEach(() => {
    server?.close();
    server = undefined;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("passes the client's request to the handler, and its answer back", async () => {
    let request: EditRequest | undefined;
    server = await listenForEditRequests(socket, (r) => {
      request = r;
      return Promise.resolve({ result: "useCli" });
    });

    assert.deepEqual(
      await askExtension(socket, ["edit-at-line", "3", "a"], "/repo"),
      { result: "useCli" },
    );
    assert.deepEqual(request, {
      command: "editAtLine",
      file: path.resolve("/repo", "a"),
      line: 3,
      wait: false,
    });
  });

  it("answers invalid arguments with an error", async () => {
    server = await listenForEditRequests(socket, () =>
      Promise.resolve({ result: "done" }),
    );

    const answer = await askExtension(socket, ["edit"], "/repo");
    assert.equal(answer?.result, "error");
  });

  it("answers with an error if the handler fails", async () => {
    server = await listenForEditRequests(socket, () =>
      Promise.reject(new Error("Couldn't open")),
    );

    assert.deepEqual(await askExtension(socket, ["edit", "a"], "/repo"), {
      result: "error",
      message: "Couldn't open",
    });
  });

  it(
    "replaces a socket file that nothing listens at",
    { skip: process.platform === "win32" },
    async () => {
      fs.writeFileSync(socket, "");

      server = await listenForEditRequests(socket, () =>
        Promise.resolve({ result: "done" }),
      );
      assert.deepEqual(await askExtension(socket, ["edit", "a"], "/repo"), {
        result: "done",
      });
    },
  );

  it("rejects if another server listens at the path", async () => {
    server = await listenForEditRequests(socket, () =>
      Promise.resolve({ result: "done" }),
    );

    await assert.rejects(
      listenForEditRequests(socket, () => Promise.resolve({ result: "done" })),
    );
  });

  it("lets the client know if nothing listens", async () => {
    assert.equal(await askExtension(socket, ["edit", "a"], "/repo"), undefined);
  });
});

describe("editSocketPath", () => {
  it(
    "puts the socket in a directory that only the user can access",
    { skip: process.platform === "win32" },
    () => {
      const socket = editSocketPath("test");
      assert.equal(path.basename(socket), "test.sock");
      assert.equal(fs.statSync(path.dirname(socket)).mode & 0o777, 0o700);
    },
  );
});

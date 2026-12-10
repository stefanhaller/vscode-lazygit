import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LayoutCommands,
  Part,
  PartHider,
  parseVisibility,
  partsToHide,
  Visibility,
} from "../layout";

describe("parseVisibility", () => {
  it("reads the context key values from the keybinding's args", () => {
    assert.deepEqual(
      parseVisibility({
        sideBarVisible: true,
        panelVisible: false,
        auxiliaryBarVisible: true,
      }),
      { sideBar: true, panel: false, auxiliaryBar: true },
    );
  });

  it("returns undefined if the command was run without args", () => {
    assert.equal(parseVisibility(undefined), undefined);
  });

  it("returns undefined if a value is missing or not a boolean", () => {
    assert.equal(
      parseVisibility({ sideBarVisible: true, panelVisible: false }),
      undefined,
    );
    assert.equal(
      parseVisibility({
        sideBarVisible: true,
        panelVisible: false,
        auxiliaryBarVisible: "true",
      }),
      undefined,
    );
  });
});

describe("partsToHide", () => {
  it("returns the parts that are visible and configured to be hidden", () => {
    assert.deepEqual(
      partsToHide(
        { sideBar: true, panel: false, auxiliaryBar: true },
        { sideBar: true, panel: true, auxiliaryBar: false },
      ),
      ["sideBar"],
    );
  });
});

class FakeCommands implements LayoutCommands {
  readonly calls: string[] = [];
  readonly failingCalls = new Set<string>();

  hide(part: Part) {
    return this.record(`hide ${part}`);
  }

  show(part: Part) {
    return this.record(`show ${part}`);
  }

  focusEditor() {
    return this.record("focusEditor");
  }

  // Like VS Code's commands, these finish asynchronously, so the operations of
  // a PartHider can overlap.
  private record(call: string) {
    this.calls.push(call);
    return new Promise<void>((resolve, reject) =>
      setImmediate(() =>
        this.failingCalls.has(call)
          ? reject(new Error(`${call} failed`))
          : resolve(),
      ),
    );
  }
}

function visible(...visibleParts: Part[]): Visibility {
  return {
    sideBar: visibleParts.includes("sideBar"),
    panel: visibleParts.includes("panel"),
    auxiliaryBar: visibleParts.includes("auxiliaryBar"),
  };
}

function setUp() {
  const commands = new FakeCommands();
  const settings: Record<Part, boolean> = {
    sideBar: true,
    panel: true,
    auxiliaryBar: true,
  };
  const hider = new PartHider(commands, () => settings);
  return { commands, settings, hider };
}

describe("PartHider", () => {
  it("hides the visible parts, and shows them again when lazygit's tab stops being visible", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("sideBar", "auxiliaryBar"));
    await hider.update(true);
    assert.deepEqual(commands.calls, ["hide sideBar", "hide auxiliaryBar"]);

    await hider.update(false);
    assert.deepEqual(commands.calls.slice(2), [
      "show sideBar",
      "show auxiliaryBar",
      "focusEditor",
    ]);
  });

  it("applies the settings as they are when hiding", async () => {
    const { commands, settings, hider } = setUp();
    settings.panel = false;

    await hider.rememberAndHide(visible("sideBar", "panel"));
    await hider.update(true);
    await hider.update(false);
    settings.panel = true;
    await hider.update(true);
    assert.deepEqual(commands.calls, [
      "hide sideBar",
      "show sideBar",
      "focusEditor",
      "hide sideBar",
      "hide panel",
    ]);
  });

  it("keeps the parts hidden until lazygit's tab has been visible", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("panel"));
    await hider.update(false);
    assert.deepEqual(commands.calls, ["hide panel"]);
  });

  it("shows the hidden parts again when lazygit quits before its tab was visible", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("panel"));
    await hider.restore();
    assert.deepEqual(commands.calls, [
      "hide panel",
      "show panel",
      "focusEditor",
    ]);
  });

  it("shows the hidden parts only once", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("panel"));
    await hider.update(true);
    await hider.update(false);
    await hider.update(false);
    await hider.restore();
    assert.deepEqual(commands.calls, [
      "hide panel",
      "show panel",
      "focusEditor",
    ]);
  });

  it("does nothing if no part was visible", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible());
    await hider.update(true);
    await hider.update(false);
    assert.deepEqual(commands.calls, []);
  });

  it("shows all parts that were hidden by several key presses", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("sideBar"));
    await hider.rememberAndHide(visible("panel"));
    await hider.update(true);
    await hider.update(false);
    assert.deepEqual(commands.calls.slice(2), [
      "show sideBar",
      "show panel",
      "focusEditor",
    ]);
  });

  it("hides the remembered parts when lazygit's tab becomes visible in another way", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("sideBar", "panel"));
    await hider.update(true);
    await hider.update(false);
    await hider.update(true);
    await hider.update(false);
    assert.deepEqual(commands.calls.slice(5), [
      "hide sideBar",
      "hide panel",
      "show sideBar",
      "show panel",
      "focusEditor",
    ]);
  });

  it("leaves the parts alone if the key hasn't been used yet", async () => {
    const { commands, hider } = setUp();

    await hider.update(true);
    await hider.update(false);
    assert.deepEqual(commands.calls, []);
  });

  it("remembers the parts that were visible at the last key press", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("sideBar"));
    await hider.update(true);
    await hider.update(false);
    await hider.rememberAndHide(visible("panel"));
    await hider.update(true);
    await hider.update(false);
    await hider.update(true);
    assert.deepEqual(commands.calls.slice(6), ["hide panel"]);
  });

  it("remembers the hidden parts if the key is pressed while lazygit's tab is visible", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("sideBar", "panel"));
    await hider.update(true);
    // lazygit is visible in an editor group that doesn't have focus, and the
    // keybinding sees the parts that the extension has hidden as hidden.
    await hider.rememberAndHide(visible());
    await hider.update(false);
    await hider.update(true);
    assert.deepEqual(commands.calls.slice(5), ["hide sideBar", "hide panel"]);
  });

  it("finishes a restore before hiding, and hides the restored parts again", async () => {
    const { commands, hider } = setUp();
    await hider.rememberAndHide(visible("sideBar", "panel"));
    await hider.update(true);

    // The user switches away from lazygit and presses the key again before
    // the parts are shown again, so the keybinding sees them hidden.
    const restoring = hider.update(false);
    const hiding = hider.rememberAndHide(visible("auxiliaryBar"));
    await Promise.all([restoring, hiding]);
    assert.deepEqual(commands.calls.slice(2), [
      "show sideBar",
      "show panel",
      "focusEditor",
      "hide sideBar",
      "hide panel",
      "hide auxiliaryBar",
    ]);

    await hider.update(true);
    await hider.update(false);
    assert.deepEqual(commands.calls.slice(8), [
      "show sideBar",
      "show panel",
      "show auxiliaryBar",
      "focusEditor",
    ]);
  });

  it("keeps the parts hidden while a new lazygit replaces one whose tab is visible", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("panel"));
    await hider.update(true);
    hider.lazygitReplaced();
    await hider.update(false);
    await hider.update(true);
    assert.deepEqual(commands.calls, ["hide panel"]);

    await hider.update(false);
    assert.deepEqual(commands.calls.slice(1), ["show panel", "focusEditor"]);
  });

  it("shows the parts again if the new lazygit quits before its tab was visible", async () => {
    const { commands, hider } = setUp();

    await hider.rememberAndHide(visible("panel"));
    await hider.update(true);
    hider.lazygitReplaced();
    await hider.update(false);
    await hider.restore();
    assert.deepEqual(commands.calls, [
      "hide panel",
      "show panel",
      "focusEditor",
    ]);
  });

  it("keeps working after a command failed", async () => {
    const { commands, hider } = setUp();
    commands.failingCalls.add("hide panel");

    await assert.rejects(hider.rememberAndHide(visible("panel")));
    await hider.update(true);
    await hider.update(false);
    assert.deepEqual(commands.calls, [
      "hide panel",
      "show panel",
      "focusEditor",
    ]);
  });

  it("tells when it has shown the parts again", async () => {
    const { commands, hider } = setUp();
    await hider.rememberAndHide(visible("panel"));
    await hider.update(true);

    void hider.update(false);
    await hider.whenSettled();
    assert.deepEqual(commands.calls.slice(1), ["show panel", "focusEditor"]);
  });
});

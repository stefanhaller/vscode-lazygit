import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GroupMaximizer, Tab, TabGroup, Workbench } from "../maximize";

class FakeTab implements Tab {
  constructor(readonly group: FakeGroup) {}

  get isActive() {
    return this.group.activeTab === this;
  }
}

class FakeGroup implements TabGroup {
  readonly tabs: FakeTab[] = [];
  activeTab: FakeTab | undefined;

  constructor(private readonly workbench: FakeWorkbench) {}

  get isActive() {
    return this.workbench.activeGroup === this;
  }
}

/** Behaves like VS Code in the ways that matter to GroupMaximizer. */
class FakeWorkbench implements Workbench {
  readonly groups: FakeGroup[] = [];
  activeGroup: FakeGroup;
  maximizedGroup: FakeGroup | undefined;
  toggleCount = 0;
  closeEmptyGroups = true;

  constructor(groupCount: number) {
    for (let i = 0; i < groupCount; i++) {
      this.groups.push(new FakeGroup(this));
    }
    this.activeGroup = this.groups[0];
  }

  toggleMaximizedGroup() {
    this.toggleCount++;
    if (this.maximizedGroup) {
      this.maximizedGroup = undefined;
    } else if (this.groups.length > 1) {
      this.maximizedGroup = this.activeGroup;
    }
    return Promise.resolve();
  }

  groupCount() {
    return this.groups.length;
  }

  closesEmptyGroups() {
    return this.closeEmptyGroups;
  }

  /** Opens a tab in a group, and selects it there. */
  openTab(group: FakeGroup = this.activeGroup): FakeTab {
    const tab = new FakeTab(group);
    group.tabs.push(tab);
    group.activeTab = tab;
    return tab;
  }

  activate(group: FakeGroup) {
    this.activeGroup = group;
    if (this.maximizedGroup !== group) {
      this.maximizedGroup = undefined;
    }
  }

  addGroup(): FakeGroup {
    const group = new FakeGroup(this);
    this.groups.push(group);
    this.maximizedGroup = undefined;
    return group;
  }

  /** Removes a tab from its group, without doing anything else. */
  removeTab(tab: FakeTab) {
    const { group } = tab;
    group.tabs.splice(group.tabs.indexOf(tab), 1);
    group.activeTab = group.tabs.at(-1);
  }

  closeTab(tab: FakeTab) {
    const { group } = tab;
    this.removeTab(tab);
    if (group.tabs.length === 0 && this.closeEmptyGroups) {
      this.groups.splice(this.groups.indexOf(group), 1);
      this.activate(this.groups[0]);
      this.maximizedGroup = undefined;
    }
  }
}

function setUp(groupCount = 2) {
  const workbench = new FakeWorkbench(groupCount);
  const settings = { maximize: true };
  const maximizer = new GroupMaximizer(workbench, () => settings.maximize);
  const file = workbench.openTab();
  return { workbench, settings, maximizer, file };
}

describe("GroupMaximizer", () => {
  it("maximizes lazygit's group while its tab is visible", async () => {
    const { workbench, maximizer, file } = setUp();
    const lazygit = workbench.openTab();

    await maximizer.update(lazygit);
    assert.equal(workbench.maximizedGroup, lazygit.group);

    workbench.openTab(file.group);
    await maximizer.update(lazygit);
    assert.equal(workbench.maximizedGroup, undefined);
  });

  it("does nothing if there is only one group", async () => {
    const { workbench, maximizer } = setUp(1);
    const lazygit = workbench.openTab();

    await maximizer.update(lazygit);
    await maximizer.restore();
    assert.equal(workbench.toggleCount, 0);
  });

  it("does nothing if the setting is off", async () => {
    const { workbench, settings, maximizer } = setUp();
    settings.maximize = false;
    const lazygit = workbench.openTab();

    await maximizer.update(lazygit);
    await maximizer.restore();
    assert.equal(workbench.toggleCount, 0);
  });

  it("restores the sizes even if the setting was turned off in the meantime", async () => {
    const { workbench, settings, maximizer } = setUp();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);

    settings.maximize = false;
    await maximizer.restore();
    assert.equal(workbench.maximizedGroup, undefined);
  });

  it("doesn't maximize lazygit's group when its tab becomes visible in a group that doesn't have focus", async () => {
    const { workbench, maximizer } = setUp();
    const lazygit = workbench.openTab(workbench.groups[1]);

    await maximizer.update(lazygit);
    assert.equal(workbench.toggleCount, 0);
  });

  it("leaves the sizes alone after VS Code restored them because another group became active", async () => {
    const { workbench, maximizer, file } = setUp();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);

    workbench.activate(workbench.groups[1]);
    await maximizer.update(lazygit);
    workbench.activate(lazygit.group);
    await maximizer.update(lazygit);
    workbench.openTab(file.group);
    await maximizer.update(lazygit);
    assert.equal(workbench.toggleCount, 1);
    assert.equal(workbench.maximizedGroup, undefined);
  });

  it("maximizes lazygit's group again when the toggle command shows lazygit from another group", async () => {
    const { workbench, maximizer } = setUp();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);
    workbench.activate(workbench.groups[1]);
    await maximizer.update(lazygit);

    maximizer.requestMaximize();
    workbench.activate(lazygit.group);
    await maximizer.update(lazygit);
    assert.equal(workbench.maximizedGroup, lazygit.group);
  });

  it("maximizes only once when the toggle command starts lazygit", async () => {
    const { workbench, maximizer } = setUp();

    maximizer.requestMaximize();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);
    await maximizer.update(lazygit);
    assert.equal(workbench.toggleCount, 1);
    assert.equal(workbench.maximizedGroup, lazygit.group);
  });

  it("doesn't toggle again while lazygit's group is maximized", async () => {
    const { workbench, maximizer } = setUp();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);

    maximizer.requestMaximize();
    await maximizer.update(lazygit);
    assert.equal(workbench.maximizedGroup, lazygit.group);
  });

  it("leaves the sizes alone after VS Code restored them because groups were added", async () => {
    const { workbench, maximizer, file } = setUp();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);

    workbench.addGroup();
    maximizer.groupsAddedOrRemoved();
    await maximizer.update(lazygit);
    workbench.openTab(file.group);
    await maximizer.update(lazygit);
    assert.equal(workbench.toggleCount, 1);
    assert.equal(workbench.maximizedGroup, undefined);
  });

  it("restores the sizes when lazygit quits", async () => {
    const { workbench, maximizer } = setUp();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);

    await maximizer.restore();
    workbench.closeTab(lazygit);
    await maximizer.update(undefined);
    assert.equal(workbench.maximizedGroup, undefined);
  });

  it("leaves the sizes alone when lazygit quits as the last tab of its group", async () => {
    const { workbench, maximizer } = setUp();
    const lazygit = workbench.openTab(workbench.groups[1]);
    workbench.activate(lazygit.group);
    await maximizer.update(lazygit);

    // VS Code tells the extension that the terminal has closed while the tab
    // is still in the group. By then, VS Code may have restored the sizes
    // already, and toggling again would maximize another group.
    await maximizer.restore();
    workbench.closeTab(lazygit);
    await maximizer.update(undefined);
    assert.equal(workbench.toggleCount, 1);
  });

  it("leaves the sizes alone when lazygit's tab is removed from its group before lazygit quits", async () => {
    const { workbench, maximizer } = setUp();
    const lazygit = workbench.openTab(workbench.groups[1]);
    workbench.activate(lazygit.group);
    await maximizer.update(lazygit);

    workbench.removeTab(lazygit);
    await maximizer.update(undefined);
    await maximizer.restore();
    assert.equal(workbench.toggleCount, 1);
  });

  it("restores the sizes when lazygit quits as the last tab of a group that VS Code doesn't close", async () => {
    const { workbench, maximizer } = setUp();
    workbench.closeEmptyGroups = false;
    const lazygit = workbench.openTab(workbench.groups[1]);
    workbench.activate(lazygit.group);
    await maximizer.update(lazygit);

    await maximizer.restore();
    workbench.closeTab(lazygit);
    assert.equal(workbench.maximizedGroup, undefined);
  });

  it("tells when it has restored the sizes", async () => {
    const { workbench, maximizer, file } = setUp();
    const lazygit = workbench.openTab();
    await maximizer.update(lazygit);
    // Like VS Code's command, this finishes asynchronously.
    const toggle = workbench.toggleMaximizedGroup.bind(workbench);
    workbench.toggleMaximizedGroup = () =>
      new Promise<void>((resolve) =>
        setImmediate(() => {
          void toggle();
          resolve();
        }),
      );

    workbench.openTab(file.group);
    void maximizer.update(lazygit);
    await maximizer.whenSettled();
    assert.equal(workbench.maximizedGroup, undefined);
  });
});

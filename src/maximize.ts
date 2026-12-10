/** The properties of `vscode.Tab` that GroupMaximizer uses. */
export interface Tab {
  readonly group: TabGroup;
  /** Whether the tab is the selected tab in its group. */
  readonly isActive: boolean;
}

/** The properties of `vscode.TabGroup` that GroupMaximizer uses. */
export interface TabGroup {
  readonly tabs: readonly Tab[];
  readonly isActive: boolean;
}

export interface Workbench {
  /**
   * Restores the sizes of the editor groups if one of them is maximized, and
   * maximizes the active group otherwise.
   */
  toggleMaximizedGroup(): Thenable<unknown>;
  groupCount(): number;
  /** Whether VS Code closes an editor group when its last tab is closed. */
  closesEmptyGroups(): boolean;
}

/**
 * Maximizes lazygit's editor group while lazygit is shown, and restores the
 * sizes of the groups when lazygit's tab stops being visible.
 *
 * VS Code can only toggle between maximizing a group and restoring the sizes,
 * and extensions can't ask it whether a group is maximized. So this remembers
 * the group that it has maximized, and forgets it when VS Code restores the
 * sizes by itself: when another group becomes active, and when groups are
 * added or removed. If users maximize or restore lazygit's group themselves,
 * toggling can do the opposite of what it should.
 */
export class GroupMaximizer {
  private maximized: { group: TabGroup; lazygitTab: Tab } | undefined;
  private lazygitWasVisible = false;
  private maximizeRequested = false;
  private toggling: Promise<void> = Promise.resolve();

  constructor(
    private readonly workbench: Workbench,
    private readonly shouldMaximize: () => boolean,
  ) {}

  /**
   * Call this when a command shows lazygit. lazygit's group is then maximized
   * even if lazygit's tab was visible before, in a group that didn't have
   * focus.
   */
  requestMaximize(): void {
    this.maximizeRequested = true;
  }

  /** Call this when editor groups have been added or removed. */
  groupsAddedOrRemoved(): void {
    // VS Code restores the sizes then.
    this.maximized = undefined;
  }

  /**
   * Call this whenever lazygit's tab may have become visible or hidden, or
   * another editor group may have become active. `lazygitTab` is lazygit's
   * tab, if it is known.
   */
  update(lazygitTab: Tab | undefined): Promise<void> {
    this.forgetIfRestoredByVSCode();
    const visible = lazygitTab?.isActive ?? false;
    const becameVisible = visible && !this.lazygitWasVisible;
    this.lazygitWasVisible = visible;
    if (!lazygitTab || !visible) {
      return this.restore();
    }
    // Clicking into lazygit after working in another group doesn't maximize
    // its group, so that users can keep the other group in view.
    if (
      !lazygitTab.group.isActive ||
      !(becameVisible || this.maximizeRequested)
    ) {
      return Promise.resolve();
    }
    this.maximizeRequested = false;
    if (
      this.maximized ||
      this.workbench.groupCount() < 2 ||
      !this.shouldMaximize()
    ) {
      return Promise.resolve();
    }
    this.maximized = { group: lazygitTab.group, lazygitTab };
    return this.toggleMaximizedGroup();
  }

  /** Restores the sizes of the groups if lazygit's group is maximized. */
  restore(): Promise<void> {
    this.forgetIfRestoredByVSCode();
    const maximized = this.maximized;
    this.maximized = undefined;
    if (!maximized) {
      return Promise.resolve();
    }
    // When lazygit quits, its tab may or may not have been removed from the
    // group yet. If it was the group's last tab, and VS Code closes empty
    // groups, VS Code restores the sizes by itself.
    const groupCloses =
      !maximized.group.tabs.some((tab) => tab !== maximized.lazygitTab) &&
      this.workbench.closesEmptyGroups();
    if (groupCloses) {
      return Promise.resolve();
    }
    return this.toggleMaximizedGroup();
  }

  /**
   * Resolves when the groups that this has started to maximize or restore are
   * maximized or restored.
   */
  whenSettled(): Promise<void> {
    return this.toggling;
  }

  private toggleMaximizedGroup(): Promise<void> {
    const toggled = Promise.resolve(this.workbench.toggleMaximizedGroup()).then(
      () => undefined,
    );
    const previous = this.toggling;
    // If the toggle fails, the groups have settled as well.
    this.toggling = toggled.then(
      () => previous,
      () => previous,
    );
    return toggled;
  }

  private forgetIfRestoredByVSCode(): void {
    if (this.maximized && !this.maximized.group.isActive) {
      this.maximized = undefined;
    }
  }
}

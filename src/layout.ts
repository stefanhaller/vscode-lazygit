/**
 * A part of the workbench that can be hidden while lazygit is shown. The
 * names are those that VS Code uses in its context keys and commands.
 */
export type Part = "sideBar" | "panel" | "auxiliaryBar";

export const parts: readonly Part[] = ["sideBar", "panel", "auxiliaryBar"];

export type Visibility = Record<Part, boolean>;

/**
 * Extensions can't ask VS Code which parts are visible, but keybindings can
 * check this in their `when` clauses. So the keybindings of the extension's
 * commands pass the values of the `sideBarVisible`, `panelVisible` and
 * `auxiliaryBarVisible` context keys as the command's argument. When the
 * command is run in another way, for example from the command palette, the
 * argument is missing.
 */
export function parseVisibility(args: unknown): Visibility | undefined {
  if (typeof args !== "object" || args === null) {
    return undefined;
  }
  const values = args as Record<string, unknown>;
  const visibility: Partial<Visibility> = {};
  for (const part of parts) {
    const visible = values[`${part}Visible`];
    if (typeof visible !== "boolean") {
      return undefined;
    }
    visibility[part] = visible;
  }
  return visibility as Visibility;
}

export function partsToHide(
  visibility: Visibility,
  hideWhileShown: Record<Part, boolean>,
): Part[] {
  return parts.filter((part) => visibility[part] && hideWhileShown[part]);
}

export interface LayoutCommands {
  hide(part: Part): Thenable<unknown>;
  show(part: Part): Thenable<unknown>;
  focusEditor(): Thenable<unknown>;
}

/**
 * Hides parts of the workbench while lazygit is shown, and shows them again
 * when lazygit's tab stops being visible.
 */
export class PartHider {
  private readonly hiddenParts = new Set<Part>();
  private rememberedVisibility: Visibility = {
    sideBar: false,
    panel: false,
    auxiliaryBar: false,
  };
  private lazygitWasVisible = false;
  private replacingLazygit = false;
  // Hiding or showing the parts takes several commands. Run the operations one
  // after the other, so that their commands don't interleave.
  private queue: Promise<void> = Promise.resolve();
  private readonly unfinishedRestores = new Set<readonly Part[]>();

  constructor(
    private readonly commands: LayoutCommands,
    private readonly hideWhileShown: () => Record<Part, boolean>,
  ) {}

  /**
   * Call this right before a key shows lazygit, with the visibility that its
   * keybinding passes. Hides the visible parts, and remembers them for when
   * lazygit's tab becomes visible in another way.
   */
  rememberAndHide(visibility: Visibility): Promise<void> {
    // The keybinding passes the parts that were visible when the key was
    // pressed. An unfinished restore shows its parts after that, so they must
    // be hidden as well.
    const restoredParts = new Set([...this.unfinishedRestores].flat());
    const visibleNow = visibilityOf(
      (part) => visibility[part] || restoredParts.has(part),
    );
    // The parts that we hide are visible as far as the user is concerned.
    this.rememberedVisibility = visibilityOf(
      (part) => visibleNow[part] || this.hiddenParts.has(part),
    );
    return this.hide(partsToHide(visibleNow, this.hideWhileShown()));
  }

  /**
   * Call this when a new lazygit replaces the running one. VS Code shows the
   * new lazygit's tab a moment before the extension can tell that the tab is
   * lazygit's, so keep the parts hidden until the new tab is visible. Showing
   * them for a moment would resize the new terminal while it starts, and VS
   * Code then sometimes shows only the top part of it.
   */
  lazygitReplaced(): void {
    this.replacingLazygit = true;
  }

  /** Call this whenever lazygit's tab may have become visible or hidden. */
  update(lazygitVisible: boolean): Promise<void> {
    if (this.replacingLazygit) {
      if (!lazygitVisible) {
        return Promise.resolve();
      }
      this.replacingLazygit = false;
    }
    if (lazygitVisible === this.lazygitWasVisible) {
      return Promise.resolve();
    }
    this.lazygitWasVisible = lazygitVisible;
    if (!lazygitVisible) {
      return this.restore();
    }
    // If the tab became visible in another way than with a key, we don't know
    // which parts are visible. The parts that were visible when a key was last
    // used are the best guess. After a key, they are hidden already.
    return this.hide(
      partsToHide(this.rememberedVisibility, this.hideWhileShown()).filter(
        (part) => !this.hiddenParts.has(part),
      ),
    );
  }

  /** Shows the hidden parts again. */
  restore(): Promise<void> {
    const partsToShow = [...this.hiddenParts];
    this.hiddenParts.clear();
    this.lazygitWasVisible = false;
    this.replacingLazygit = false;
    if (partsToShow.length === 0) {
      return Promise.resolve();
    }
    this.unfinishedRestores.add(partsToShow);
    return this.enqueue(async () => {
      try {
        for (const part of partsToShow) {
          await this.commands.show(part);
        }
        // Showing a part moves the focus into it.
        await this.commands.focusEditor();
      } finally {
        this.unfinishedRestores.delete(partsToShow);
      }
    });
  }

  /**
   * Resolves when the parts that this has started to hide or show are hidden
   * or shown.
   */
  whenSettled(): Promise<void> {
    return this.queue;
  }

  private hide(toHide: readonly Part[]): Promise<void> {
    if (toHide.length === 0) {
      return Promise.resolve();
    }
    for (const part of toHide) {
      this.hiddenParts.add(part);
    }
    return this.enqueue(async () => {
      for (const part of toHide) {
        await this.commands.hide(part);
      }
    });
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const result = this.queue.then(operation);
    // If a command fails, the operations after it must still run.
    this.queue = result.catch(() => undefined);
    return result;
  }
}

function visibilityOf(isVisible: (part: Part) => boolean): Visibility {
  return {
    sideBar: isVisible("sideBar"),
    panel: isVisible("panel"),
    auxiliaryBar: isVisible("auxiliaryBar"),
  };
}

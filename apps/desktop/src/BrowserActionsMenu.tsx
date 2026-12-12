import { Fragment, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  MoreHorizontal,
} from "lucide-react";
import { CheckMenuItem, Menu, MenuItem, Submenu } from "@tauri-apps/api/menu";
import { isTauri } from "@/lib/ipc";
import { useWindowMenu, windowsDesktop } from "./windowChrome";
import {
  DropdownMenu,
  IconButton,
  MenuItem as UiMenuItem,
  MenuLabel,
  MenuSeparator,
  Switch,
  cn,
} from "@/ui";

export type BrowserAction = {
  id: string;
  label: string;
  group: string;
  disabled?: boolean;
  checked?: boolean;
  run: () => void;
};

function hasOpenModal(): boolean {
  return Boolean(
    document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'),
  );
}

// Both entry points use the current selection and the same enabled/checked state.
export function useNativeBrowserMenu(actions: BrowserAction[]) {
  const latest = useRef(actions);
  const [native, setNative] = useState<Map<
    string,
    MenuItem | CheckMenuItem
  > | null>(null);
  const [failed, setFailed] = useState(false);
  const signature = JSON.stringify(
    actions.map(({ id, label, disabled, checked }) => ({
      id,
      label,
      disabled,
      checked,
    })),
  );
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    const resources: { close: () => Promise<void> }[] = [];
    let previous: Menu | null = null;
    let installed = false;
    const setup = (async () => {
      const menu = await Menu.default();
      resources.push(menu);
      const items = new Map<string, MenuItem | CheckMenuItem>();
      for (const action of latest.current) {
        const options = {
          id: `browser-${action.id}`,
          text: action.label,
          enabled: false,
          action: () => {
            const current = latest.current.find(
              (item) => item.id === action.id,
            );
            if (!stopped && current && !current.disabled && !hasOpenModal())
              current.run();
          },
        };
        const item =
          action.checked === undefined
            ? await MenuItem.new(options)
            : await CheckMenuItem.new({ ...options, checked: action.checked });
        items.set(action.id, item);
        resources.push(item);
      }
      const groups = [...new Set(latest.current.map((action) => action.group))];
      const submenus: Submenu[] = [];
      for (const group of groups) {
        const submenu = await Submenu.new({
          text: group,
          items: latest.current
            .filter((action) => action.group === group)
            .map((action) => items.get(action.id)!),
        });
        resources.push(submenu);
        submenus.push(submenu);
      }
      const operations = await Submenu.new({ text: "操作", items: submenus });
      resources.push(operations);
      await menu.insert(operations, 1);
      if (stopped) return;
      if (windowsDesktop) {
        const entries = await menu.items();
        // items() creates resource handles, including ones for default submenus.
        resources.push(...entries);
        const titleMenus = await Promise.all(
          entries
            .filter((item): item is Submenu => item instanceof Submenu)
            .map(async (submenu) => ({
              label: (await submenu.text()).replace(/&/g, ""),
              menu: submenu,
            })),
        );
        if (!stopped) useWindowMenu.setState({ items: titleMenus });
      } else {
        previous = await menu.setAsAppMenu();
        installed = true;
      }
      if (!stopped) setNative(items);
    })().catch(() => {
      if (!stopped) setFailed(true);
    });
    return () => {
      stopped = true;
      if (windowsDesktop) useWindowMenu.setState({ items: [] });
      void setup
        .then(async () => {
          if (installed && previous) await previous.setAsAppMenu();
          await Promise.allSettled(resources.map((item) => item.close()));
          await previous?.close();
        })
        .catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!native) return;
    let stopped = false;
    let queue = Promise.resolve();
    const sync = () => {
      queue = queue
        .then(async () => {
          if (stopped) return;
          const blocked = hasOpenModal();
          for (const action of latest.current) {
            if (stopped) return;
            const item = native.get(action.id);
            if (!item) continue;
            await item.setText(action.label);
            await item.setEnabled(!action.disabled && !blocked);
            if (item instanceof CheckMenuItem)
              await item.setChecked(action.checked ?? false);
          }
        })
        .catch(() => {
          if (!stopped) setFailed(true);
        });
    };
    sync();
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            record.target instanceof HTMLDialogElement ||
            (record.target instanceof Element &&
              record.target.getAttribute("role") === "dialog") ||
            [...record.addedNodes, ...record.removedNodes].some(
              (node) =>
                node instanceof Element &&
                (node.matches('dialog, [role="dialog"]') ||
                  node.querySelector('dialog, [role="dialog"]')),
            ),
        )
      )
        sync();
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["open", "role"],
    });
    return () => {
      stopped = true;
      observer.disconnect();
    };
  }, [native, signature]);
  return failed;
}

export function BrowserActionsMenu({
  actions,
  nativeFailed,
}: {
  actions: BrowserAction[];
  nativeFailed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const groups = [...new Set(actions.map((action) => action.group))];

  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      align="end"
      side="bottom"
      minWidth={232}
      trigger={
        <IconButton
          aria-label="更多操作"
          tooltip="更多操作"
          size="sm"
          variant="ghost"
          active={open}
        >
          <MoreHorizontal size={16} strokeWidth={1.75} />
        </IconButton>
      }
    >
      {nativeFailed && (
        <div className="mb-1 flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-subtle px-2 py-1.5 text-[11px] leading-snug text-secondary">
          <AlertCircle size={12} className="shrink-0 text-muted" />
          <span>系统菜单不可用，可在此操作。</span>
        </div>
      )}
      {groups.map((group, groupIndex) => {
        const groupActions = actions.filter((action) => action.group === group);
        return (
          <Fragment key={group}>
            {groupIndex > 0 && <MenuSeparator />}
            <MenuLabel>{group}</MenuLabel>
            {groupActions.map((action) =>
              action.checked !== undefined ? (
                <div
                  key={action.id}
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled={action.disabled || undefined}
                  onMouseMove={(event) => {
                    if (
                      !action.disabled &&
                      document.activeElement !== event.currentTarget
                    ) {
                      event.currentTarget.focus({ preventScroll: true });
                    }
                  }}
                  onClick={() => {
                    if (!action.disabled) action.run();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      if (!action.disabled) action.run();
                    }
                  }}
                  className={cn(
                    "flex h-7 w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-sm)] px-2 text-[12px] text-primary select-none outline-none transition-colors duration-[var(--duration-fast)] hover:bg-hover focus:bg-hover",
                    action.disabled && "pointer-events-none opacity-40",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {action.label}
                  </span>
                  <Switch
                    size="sm"
                    tabIndex={-1}
                    checked={action.checked}
                    disabled={action.disabled}
                    aria-label={action.label}
                    onClick={(event) => event.stopPropagation()}
                    onCheckedChange={() => {
                      if (!action.disabled) action.run();
                    }}
                  />
                </div>
              ) : (
                <UiMenuItem
                  key={action.id}
                  disabled={action.disabled}
                  onSelect={action.run}
                >
                  {action.label}
                </UiMenuItem>
              ),
            )}
          </Fragment>
        );
      })}
    </DropdownMenu>
  );
}

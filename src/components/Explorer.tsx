import {
  ChevronRight,
  ChevronsDownUp,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Link2,
  Search,
} from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useShallow } from "zustand/react/shallow";
import type { Entry } from "../lib/api";
import { parentOf } from "../lib/paths";
import {
  attachFile,
  collapseAll,
  createEntry,
  deleteEntry,
  notify,
  openFile,
  renameEntry,
  toggleFolder,
} from "../state/actions";
import { type Folder as FolderData, set, useApp } from "../state/store";
import { FileIcon } from "./FileIcon";
import { Menu, type MenuItem } from "./Menu";
import { IconButton } from "./ui";

export interface Row extends Entry {
  depth: number;
  open: boolean;
}

/** The visible rows, top to bottom. */
export function flatten(
  folders: Record<string, FolderData>,
  expanded: Record<string, true>,
  path = "",
  depth = 0,
): Row[] {
  return (folders[path]?.entries ?? []).flatMap((e) => {
    const open = e.kind === "folder" && !!expanded[e.path] && !!folders[e.path];
    const row = { ...e, depth, open };
    return open ? [row, ...flatten(folders, expanded, e.path, depth + 1)] : [row];
  });
}

function menuFor(row: Row | null): MenuItem[] {
  const parent = row ? (row.kind === "folder" ? row.path : parentOf(row.path)) : "";
  const items: MenuItem[] = [
    ...(row?.kind === "file"
      ? [{ id: "attach", label: "Add to task", run: () => attachFile(row.path) }]
      : []),
    { id: "file", label: "New file", run: () => createEntry("file", parent) },
    { id: "folder", label: "New folder", run: () => createEntry("folder", parent) },
  ];
  if (row) {
    items.push(
      {
        id: "rename",
        label: "Rename",
        keys: "F2",
        separated: true,
        run: () => renameEntry(row.path),
      },
      {
        id: "delete",
        label: "Delete",
        keys: "Del",
        danger: true,
        run: () => deleteEntry(row.path, row.kind),
      },
    );
  }
  return items;
}

function RowIcon({ row }: { row: Row }) {
  const shared = { size: 16, strokeWidth: 1.75, className: "shrink-0 text-muted" };
  if (row.kind === "link") return <Link2 {...shared} />;
  if (row.kind === "file") return <FileIcon name={row.name} />;
  return row.open ? <FolderOpen {...shared} /> : <Folder {...shared} />;
}

function tipIfCut(row: HTMLElement, name: string) {
  const text = row.querySelector<HTMLElement>("[data-name]");
  if (text && text.scrollWidth > text.clientWidth) row.dataset.tip = name;
  else delete row.dataset.tip;
}

export function ExplorerActions() {
  const icon = { size: 16, strokeWidth: 1.75 };
  return (
    <>
      <IconButton label="Go to file" keys="Mod+P" onClick={() => set({ palette: "files" })}>
        <Search {...icon} />
      </IconButton>
      <IconButton label="New file" onClick={() => createEntry("file", "")}>
        <FilePlus {...icon} />
      </IconButton>
      <IconButton label="New folder" onClick={() => createEntry("folder", "")}>
        <FolderPlus {...icon} />
      </IconButton>
      <IconButton label="Close all folders" onClick={collapseAll}>
        <ChevronsDownUp {...icon} />
      </IconButton>
    </>
  );
}

export function Explorer() {
  const folders = useApp((s) => s.folders);
  const expanded = useApp((s) => s.expanded);
  const selected = useApp((s) => s.selected);
  const active = useApp((s) => s.active);
  const name = useApp((s) => s.project?.name);
  const editorShown = useApp((s) => s.settings.mode !== "task");
  const unsaved = useApp(useShallow((s) => s.tabs.filter((t) => t.dirty).map((t) => t.path)));
  const task = useApp((s) => s.tasks.find((t) => t.id === s.task));
  const changed = task?.changed ?? [];
  const [menu, setMenu] = useState<{ x: number; y: number; row: Row | null } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const tree = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => flatten(folders, expanded), [folders, expanded]);
  const at = rows.findIndex((r) => r.path === selected);
  const cut = Object.values(folders).some((f) => f.truncated);

  const find = useCallback(
    (path: string) => tree.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`),
    [],
  );
  const shown = !!active && rows.some((r) => r.path === active);
  useEffect(() => {
    if (shown && active) find(active)?.scrollIntoView({ block: "nearest" });
  }, [active, shown, find]);

  const activate = (row: Row) => {
    set({ selected: row.path });
    if (row.kind === "folder") void toggleFolder(row.path);
    else if (row.kind === "file") void openFile(row.path);
    else notify("This is a link to another location, so it is not opened from here.");
  };

  const focusRow = (i: number) => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (!row) return;
    set({ selected: row.path });
    find(row.path)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // Act on the row that has focus; it can differ from the selected one.
    const focused = (e.target as HTMLElement).dataset.path;
    const at = rows.findIndex((r) => r.path === (focused ?? selected));
    const row = rows[at];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowDown") focusRow(at + 1);
    else if (e.key === "ArrowUp") focusRow(at - 1);
    else if (e.key === "Home") focusRow(0);
    else if (e.key === "End") focusRow(rows.length - 1);
    else if (!row) return;
    else if (e.key === "ArrowRight") {
      if (row.kind === "folder" && !row.open) void toggleFolder(row.path, true);
      else if (row.open) focusRow(at + 1);
    } else if (e.key === "ArrowLeft") {
      if (row.open) void toggleFolder(row.path, false);
      else focusRow(rows.findIndex((r) => r.path === parentOf(row.path)));
    } else if (e.key === "Enter" || e.key === " ") activate(row);
    else if (e.key === "F2") void renameEntry(row.path);
    else if (e.key === "Delete") void deleteEntry(row.path, row.kind);
    else return;
    e.preventDefault();
  };

  const openMenu = (e: MouseEvent, row: Row | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (row) set({ selected: row.path });
    // The menu key reports no useful pointer position.
    const box = e.currentTarget.getBoundingClientRect();
    const keyboard = e.clientX === 0 && e.clientY === 0;
    setMenu({ x: keyboard ? box.left + 24 : e.clientX, y: keyboard ? box.bottom : e.clientY, row });
  };

  return (
    <>
      <div
        ref={tree}
        role="tree"
        tabIndex={rows.length ? -1 : 0}
        aria-label={`Files in ${name}`}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => openMenu(e, null)}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-3 pl-2"
      >
        {rows.map((row, i) => {
          const open = editorShown && row.path === active;
          const chosen = row.path === selected;
          return (
            <button
              key={row.path}
              type="button"
              role="treeitem"
              data-path={row.path}
              aria-level={row.depth + 1}
              aria-selected={chosen}
              aria-expanded={row.kind === "folder" ? row.open : undefined}
              aria-current={open ? "true" : undefined}
              tabIndex={i === Math.max(0, at) ? 0 : -1}
              onClick={() => activate(row)}
              onContextMenu={(e) => openMenu(e, row)}
              // A name that is cut off is shown whole on hover and on focus.
              onPointerOver={(e) => tipIfCut(e.currentTarget, row.name)}
              onFocus={(e) => tipIfCut(e.currentTarget, row.name)}
              className={`tree-row relative flex h-6 w-full items-center gap-0 rounded-l-md pr-3 pl-1.5 text-left ${
                open ? "bg-fill" : chosen ? "bg-hover" : "answers"
              }`}
            >
              {Array.from({ length: row.depth }, (_, d) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: guides are identical and never move
                  key={d}
                  className="ml-2 h-full w-2 shrink-0 border-l border-rule"
                  aria-hidden="true"
                />
              ))}
              <ChevronRight
                size={16}
                strokeWidth={1.75}
                className={`shrink-0 text-muted transition-transform duration-100 ${
                  row.open ? "rotate-90" : ""
                } ${row.kind === "folder" ? "" : "invisible"}`}
              />
              <RowIcon row={row} />
              <span data-name="" className={`ml-1.5 truncate ${open ? "" : "text-text/80"}`}>
                {row.name}
              </span>
              <span className="flex-1" />
              {unsaved.includes(row.path) && (
                <span className="ml-2 size-1.5 shrink-0 rounded-full bg-text">
                  <span className="sr-only">(unsaved)</span>
                </span>
              )}
              {task && changed.includes(row.path) ? (
                <span
                  data-tip="Changed by this task"
                  className={`ml-2 size-1.5 shrink-0 rounded-full bg-track`}
                >
                  <span className="sr-only">(changed by this task)</span>
                </span>
              ) : null}
              {task?.files.includes(row.path) && !changed.includes(row.path) && (
                <span
                  data-tip="Attached to this task"
                  className={`ml-2 size-2 shrink-0 rounded-full border border-track`}
                >
                  <span className="sr-only">(attached to this task)</span>
                </span>
              )}
            </button>
          );
        })}
        {folders[""] && rows.length === 0 && (
          <p className="px-2 py-1 text-muted">
            This folder is empty. Use New file above to add the first one.
          </p>
        )}
        {cut && (
          <p className="px-2 py-3 text-sm text-muted">
            Some folders hold over 5,000 items, so part of them is not listed.
          </p>
        )}
      </div>
      {menu && (
        <Menu
          label={menu.row ? `Actions for ${menu.row.name}` : "File actions"}
          x={menu.x}
          y={menu.y}
          items={menuFor(menu.row)}
          close={closeMenu}
        />
      )}
    </>
  );
}

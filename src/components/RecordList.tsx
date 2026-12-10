import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { SelectCheckbox, SelectionBar, useSelection } from '@unisim/sdk';
import type { Target } from '../lib/arrange';
import { DragHandle, DropLine, useArrangeDrag } from './arrange';
import { BinIcon, CheckIcon, EmptyState, ExampleChip, Key, PlusIcon, SyncedChip, btnDanger, plural, btnGhost, btnPrimary, card, confirmAction, exampleBorder, liveBorder, orbitCard, plainBorder } from './ui';

/**
 * The shape the Clients, Catalogue and Companies tabs share: a list, one row
 * open for editing at a time, edited as a DRAFT and saved on Save — so a
 * half-typed address never reaches a document made in another tab meanwhile.
 * Every row can be ticked for "Delete selected" (the suite's list rule), and
 * the built-in example carries an Example chip and a dashed border.
 *
 * With `tree` the list is ARRANGED (the catalogue): rows sit in folders and
 * in the order they were dragged into, by a handle on each (arrange.tsx).
 */
export type TreeNode<T> = { kind: 'folder'; id: string; rows: T[] } | { kind: 'row'; row: T };

export default function RecordList<T extends { id: string; example?: boolean }>({
  rows,
  make,
  noun,
  emptyText,
  summary,
  form,
  onSave,
  canSave,
  onDelete,
  deleteWarning,
  onExample,
  startNew = false,
  onStarted,
  onDuplicate,
  live,
  onExport,
  onAdd,
  adding,
  onDropFiles,
  toolbar,
  tree,
  onMove,
  onStep,
  folderHead,
  aside,
  selectionActions,
  addBelow = false,
  prepare = (row) => row,
  editorActions,
}: {
  rows: T[];
  make: () => T;
  noun: string;
  emptyText: ReactNode;
  summary: (row: T) => ReactNode;
  form: (draft: T, set: (patch: Partial<T>) => void) => ReactNode;
  onSave: (row: T) => Promise<void>;
  /** Whether the draft can be saved yet (a required field). Save is greyed out until it can. */
  canSave?: (row: T) => boolean;
  onDelete: (ids: string[]) => Promise<void>;
  deleteWarning?: (row: T) => string;
  /** "See an example", offered while the list is empty. */
  onExample?: () => void;
  /** Open with a blank form ready (the "register your company first" prompt). */
  startNew?: boolean;
  onStarted?: () => void;
  /** "Duplicate" in the editor: saves a copy and opens it, so it can be renamed. */
  onDuplicate?: (row: T) => Promise<T | undefined>;
  /** A row that follows something elsewhere (the live Universal ID company): a Synced chip and a sky border. */
  live?: (row: T) => boolean;
  /** "Export to spreadsheet" for the ticked rows. */
  onExport?: (ids: string[]) => void;
  /** Replaces the one-row "Add a …" form with the list's own (the catalogue's add-many rows). */
  onAdd?: () => void;
  /** That form, while it is open — shown where the one-row form would be. */
  adding?: ReactNode;
  /** Files dropped on a row's card (a picture for that product). */
  onDropFiles?: (row: T, files: File[]) => void;
  /** More buttons beside "Add a …" ("New folder"). */
  toolbar?: ReactNode;
  /** Folders and rows in their arranged order; `rows` is still the flat list, for selecting. */
  tree?: TreeNode<T>[];
  /** A drop: the dragged row, or every ticked row when the dragged one is ticked. */
  onMove?: (ids: string[], target: Target) => void;
  /** ↑ / ↓ on a handle. */
  onStep?: (id: string, dir: -1 | 1) => void;
  /** A folder's heading, after its handle and its open/closed arrow: name, rename, delete (and, folded, the catalogue's thumbnails). */
  folderHead?: (id: string, count: number, open: boolean) => ReactNode;
  /** Beside a row's card, outside its button (Your companies' "Make active"). */
  aside?: (row: T) => ReactNode;
  /** More actions for the ticked rows, in the selection bar (the catalogue's "Sold by…"). */
  selectionActions?: (ids: string[], clear: () => void) => ReactNode;
  /**
   * "Add a …" under the list, its form opening there, and orange only while
   * there is none of your own yet (Your companies; James, 2026-11-04).
   */
  addBelow?: boolean;
  /** The draft a row is edited as, made when it opens (a company's address split into lines). */
  prepare?: (row: T) => T;
  /** More buttons after Duplicate in a saved row's editor (a company's Share). */
  editorActions?: (draft: T) => ReactNode;
}) {
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [draft, setDraft] = useState<T | null>(null);
  const isNew = draft !== null && !rows.some((r) => r.id === draft.id);
  const sel = useSelection(rows.map((r) => r.id));
  // Folders start folded to their first product, with "Open more" for the
  // rest (James, 2026-11-30: "collapse the folders by default - show one item
  // and then a 'Open more' to open the folder for each group"). The ones
  // opened this visit:
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const toggleFolder = (id: string) =>
    setOpened((o) => {
      const next = new Set(o);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const levels = useMemo(() => {
    const out = new Map<string | null, string[]>([[null, (tree ?? []).map((n) => (n.kind === 'folder' ? n.id : n.row.id))]]);
    for (const n of tree ?? []) if (n.kind === 'folder') out.set(n.id, n.rows.map((r) => r.id));
    return out;
  }, [tree]);
  const { drag, handle } = useArrangeDrag({
    levels,
    // A folded folder still shows its first product, so a drop under its
    // heading lands above that one, as in an open folder.
    open: () => true,
    // Dragging a ticked row takes all the ticked ones with it; they are unticked once moved.
    onMove: (id, target) => {
      const many = sel.has(id) && sel.selected.size > 1;
      onMove?.(many ? [...sel.selected] : [id], target);
      if (many) sel.clear();
    },
    onStep: (id, dir) => onStep?.(id, dir),
  });
  // Arranging waits while a row is open or new rows are being added.
  const still = draft !== null || !!adding;
  // How many go with the dragged row: all the ticked ones, if it is one of them.
  const carrying = drag?.kind === 'item' && sel.has(drag.id) ? sel.selected.size : 1;
  const carried = (id: string) => drag !== null && (drag.id === id || (carrying > 1 && sel.has(id)));
  const lineAt = (parent: string | null, before: string | null) =>
    drag?.target && drag.target.parent === parent && drag.target.before === before ? (
      <DropLine label={carrying > 1 ? `${carrying} ${plural(noun)}` : undefined} />
    ) : null;

  useEffect(() => {
    if (!startNew) return;
    setDraft(prepare(make()));
    onStarted?.();
    // Once, when asked: `make` and `onStarted` are fresh closures every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNew]);

  const editor = (d: T) => (
    <div className={`${card} ring-2 ring-orange-200 dark:ring-orange-900`}>
      {d.example && (
        <p className="mb-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <ExampleChip /> This is the example. It goes as soon as you add one of your own.
        </p>
      )}
      {form(d, (patch) => setDraft({ ...d, ...patch }))}
      {/* Pinned to the foot of the screen while a long form (a company) scrolls
          past — above the phone's docked section tabs (--u-dock-space). */}
      <div className="sticky bottom-[var(--u-dock-space,0px)] z-10 -mx-4 -mb-4 mt-4 flex flex-wrap gap-2 rounded-b-2xl border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:-mb-5 sm:px-5 dark:border-slate-800 dark:bg-slate-900/95">
        <button
          type="button"
          className={btnPrimary}
          disabled={canSave ? !canSave(d) : false}
          onClick={async () => {
            await onSave(d);
            setDraft(null);
          }}
        >
          <Key>
            <CheckIcon />
          </Key>
          Save
        </button>
        <button type="button" className={btnGhost} onClick={() => setDraft(null)}>
          Cancel
        </button>
        {!isNew && onDuplicate && (
          <button
            type="button"
            className={btnGhost}
            onClick={async () => {
              const copy = await onDuplicate(d);
              if (copy) setDraft(prepare(structuredClone(copy)));
            }}
          >
            Duplicate
          </button>
        )}
        {!isNew && editorActions?.(d)}
        {!isNew && (
          <button
            type="button"
            className={`${btnDanger} ml-auto`}
            onClick={async () => {
              if (!confirmAction(deleteWarning?.(d) ?? `Delete this ${noun}? This cannot be undone.`)) return;
              await onDelete([d.id]);
              setDraft(null);
            }}
          >
            <Key>
              <BinIcon />
            </Key>
            Delete
          </button>
        )}
      </div>
    </div>
  );

  const rowView = (row: T, parent: string | null) =>
    draft?.id === row.id ? (
      <div key={row.id}>{editor(draft)}</div>
    ) : (
      <div
        key={row.id}
        className={`flex items-stretch gap-3 ${carried(row.id) ? 'opacity-40' : ''}`}
        data-drop={tree ? 'item' : undefined}
        data-id={row.id}
        data-parent={parent ?? ''}
        data-top={tree && parent === null ? row.id : undefined}
      >
        {tree && <DragHandle label={`Move this ${noun}`} disabled={still} {...handle(row.id, 'item')} />}
        <div className={`flex items-center ${tree ? '' : 'pl-1'}`}>
          <SelectCheckbox checked={sel.has(row.id)} onChange={() => sel.toggle(row.id)} label={`Select this ${noun}`} />
        </div>
        <button
          type="button"
          disabled={draft !== null}
          onClick={() => setDraft(prepare(structuredClone(row)))}
          onDragOver={
            onDropFiles &&
            ((e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              e.stopPropagation();
              setDropOn(row.id);
            })
          }
          onDragLeave={onDropFiles && (() => setDropOn(null))}
          onDrop={
            onDropFiles &&
            ((e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              e.stopPropagation();
              setDropOn(null);
              onDropFiles(row, [...e.dataTransfer.files]);
            })
          }
          // A row you tap to open: the Orbit corner (ui.tsx → orbitCard). The
          // tick box and the aside stay beside it, outside the button.
          className={`${orbitCard} ${row.example ? exampleBorder : live?.(row) ? liveBorder : plainBorder} ${dropOn === row.id ? 'ring-2 ring-orange-400' : ''} min-w-0 flex-1 text-left disabled:opacity-60`}
        >
          {row.example || live?.(row) ? (
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">{summary(row)}</div>
              {row.example ? <ExampleChip /> : <SyncedChip />}
            </div>
          ) : (
            summary(row)
          )}
        </button>
        {aside && <div className="flex w-24 shrink-0 items-center justify-end">{aside(row)}</div>}
      </div>
    );

  const addButton = (
    <button
      type="button"
      className={addBelow && rows.some((r) => !r.example) ? btnGhost : btnPrimary}
      disabled={draft !== null || !!adding}
      onClick={() => (onAdd ? onAdd() : setDraft(prepare(make())))}
    >
      <Key>
        <PlusIcon />
      </Key>
      Add a {noun}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {!addBelow && addButton}
          {toolbar}
        </div>
        {!draft && <SelectionBar sel={sel} total={rows.length} noun={noun} onDelete={onDelete} onExport={onExport} extra={selectionActions?.([...sel.selected], sel.clear)} />}
      </div>
      {!addBelow && isNew && draft && editor(draft)}
      {!addBelow && adding}
      {rows.length === 0 && !draft && !adding && (
        <EmptyState
          title={`No ${plural(noun)} yet`}
          action={
            onExample && (
              <button type="button" className={btnGhost} onClick={onExample}>
                See an example
              </button>
            )
          }
        >
          {emptyText}
        </EmptyState>
      )}
      {tree
        ? tree.map((node) => {
            if (node.kind === 'row') {
              return (
                <div key={node.row.id} className="space-y-3">
                  {lineAt(null, node.row.id)}
                  {rowView(node.row, null)}
                </div>
              );
            }
            const open = opened.has(node.id);
            // Folded: the first product, and the one open for editing if it is further in.
            const shown = open ? node.rows : node.rows.filter((r, i) => i === 0 || r.id === draft?.id);
            const more = node.rows.length - shown.length;
            // Dropping into an empty folder lights its heading; one with products shows the line.
            const into = drag?.kind === 'item' && drag.target?.parent === node.id && !node.rows.length;
            return (
              <div key={node.id} className="space-y-3">
                {lineAt(null, node.id)}
                <div data-top={node.id} className={`space-y-3 ${drag?.id === node.id ? 'opacity-40' : ''}`}>
                  <div
                    data-drop="folder"
                    data-id={node.id}
                    className={`flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-2 py-2 dark:border-slate-800 dark:bg-slate-900/60 ${into ? 'ring-2 ring-orange-400' : ''}`}
                  >
                    <DragHandle label="Move this folder" disabled={still} {...handle(node.id, 'folder')} />
                    <button
                      type="button"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-xs text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                      aria-expanded={open}
                      aria-label={open ? 'Fold this folder' : 'Open this folder'}
                      onClick={() => toggleFolder(node.id)}
                    >
                      <span className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>▶</span>
                    </button>
                    <div className="min-w-0 flex-1">{folderHead?.(node.id, node.rows.length, open)}</div>
                  </div>
                  <div className="space-y-3 border-l-2 border-slate-200 pl-3 sm:pl-5 dark:border-slate-800">
                    {shown.map((row) => {
                      // Folded, a drop under a product lands before the hidden one after it.
                      const next = node.rows[node.rows.indexOf(row) + 1];
                      return (
                        <div key={row.id} className="space-y-3">
                          {lineAt(node.id, row.id)}
                          {rowView(row, node.id)}
                          {next && !shown.includes(next) && lineAt(node.id, next.id)}
                        </div>
                      );
                    })}
                    {more > 0 && (
                      <button type="button" className={`${btnGhost} u-btn--sm`} aria-expanded={false} onClick={() => toggleFolder(node.id)}>
                        Open more
                        <span className="text-slate-500 dark:text-slate-400">· {more}</span>
                      </button>
                    )}
                    {shown.length > 0 && shown[shown.length - 1] === node.rows[node.rows.length - 1] && lineAt(node.id, null)}
                    {!node.rows.length && (
                      // An empty folder: the Viewfinder with nothing in frame
                      // (BRANDING.md → Boxes, D · empty), its leading corner
                      // lighting while rows are dragged over it.
                      <div
                        data-drop="into"
                        data-id={node.id}
                        className={`u-box u-box--frame u-box--row px-4 py-3 text-left text-sm text-slate-500 dark:text-slate-400 ${into ? 'bg-orange-50 dark:bg-orange-950/30' : 'u-box--empty'}`}
                      >
                        {into && carrying > 1 ? `Drop ${carrying} ${plural(noun)} here.` : `Empty. Drag ${plural(noun)} here by their handle.`}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        : rows.map((row) => rowView(row, null))}
      {tree && lineAt(null, null)}
      {addBelow && (isNew && draft ? editor(draft) : adding || <div>{addButton}</div>)}
    </div>
  );
}

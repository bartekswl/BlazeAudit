import './customTemplateStudio.css';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  Grid3x3,
  Info,
  PencilRuler,
  Redo2,
  Save,
  Sun,
  Undo2,
} from 'lucide-react';
import {
  emptyDocument,
  choiceAnswers,
  choiceRowIds,
  newBlockId,
  scrollToDocumentBlock,
} from '../../../shared/document';
import type { Block, ChecklistItem, ChoiceOption, Document, Template } from '../../../shared/document';
import { cn } from '../../lib/cn';
import { useRegisterDocumentOutline } from '../documents/DocumentOutlineContext';
import { A4TemplateCanvas } from './A4TemplateCanvas';
import type { TemplatePresetId } from './blockCatalog';
import { BlockPalette } from './BlockPalette';
import {
  autoPackPageBlocks,
  boxesOverlap,
  buildStarterPageChildren,
  clampGridBox,
  computePageGeometry,
  createPageSectionBlock,
  ensurePagedDocument,
  findOpenGridSpot,
  getPageOrientation,
  growReportBlock,
  insertPresetIntoPages,
  readGridBox,
  reflowPageBlocks,
  relabelDefaultPages,
  sortChildrenReadingOrder,
  writeGridBox,
  type GridBox,
  type PageOrientation,
  type StarterLayoutId,
} from './pageModel';

type EditorSnapshot = {
  name: string;
  description: string;
  document: Document;
};

const MAX_HISTORY = 45;

function cloneBlockWithFreshIds(block: Block): Block {
  const nextId = newBlockId();
  const nextConfig = structuredClone(block.config);
  let value: unknown = block.value == null ? null : structuredClone(block.value);
  if (block.type === 'choice') {
    const options = (block.config.options as ChoiceOption[] | undefined) ?? [];
    const optionIds = new Map(options.map((option) => [option.id, newBlockId()]));
    const rows = choiceRowIds(block);
    const rowIds = rows.map((rowId) => rowId === block.id ? nextId : newBlockId());
    const answers = choiceAnswers(block);
    nextConfig.options = options.map((option) => ({ ...option, id: optionIds.get(option.id)! }));
    nextConfig.rowIds = rowIds;
    value = Object.fromEntries(rows.flatMap((rowId, index) => {
      const answer = optionIds.get(answers[rowId]);
      return answer ? [[rowIds[index], answer]] : [];
    }));
  }
  if (block.type === 'checklist' && Array.isArray(nextConfig.items)) {
    nextConfig.items = (nextConfig.items as ChecklistItem[]).map((it) => ({
      ...it,
      id: newBlockId(),
    }));
  }
  return {
    ...block,
    id: nextId,
    config: nextConfig,
    value,
    children: block.children?.map(cloneBlockWithFreshIds),
  };
}

function isEditableElementTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function TemplateEditor({
  templateId,
  initial,
  onSaved,
  onDirtyChange,
}: {
  templateId: string | null;
  initial?: Template;
  onSaved: (template: Template) => void;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [name, setName] = useState(() => initial?.name ?? 'New Custom Template');
  const [description, setDescription] = useState(() => initial?.description ?? '');
  const [documentState, setDocumentState] = useState<Document>(() =>
    ensurePagedDocument(
      initial?.document ??
        emptyDocument({
          title: initial?.name ?? 'New Custom Template',
          inspectionType: 'Fire Safety Inspection',
        }),
    ),
  );

  const [activePageIndex, setActivePageIndex] = useState(0);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [paletteCollapsed, setPaletteCollapsed] = useState(false);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [showDots, setShowDots] = useState(true);
  const [snapToGrid] = useState(true);
  const [forceWhitePaper, setForceWhitePaper] = useState(false);
  const [showMetaPopover, setShowMetaPopover] = useState(false);
  const [draggingPresetId, setDraggingPresetId] = useState<TemplatePresetId | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const metaPopoverRef = useRef<HTMLDivElement>(null);

  // Undo / Redo ring stack
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const lastCoalesceRef = useRef<{ key: string; at: number } | null>(null);

  const currentSnapshotRef = useRef<EditorSnapshot>({
    name,
    description,
    document: documentState,
  });
  currentSnapshotRef.current = { name, description, document: documentState };

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!showMetaPopover) return;
    const onDocDown = (e: MouseEvent) => {
      if (!metaPopoverRef.current?.contains(e.target as Node)) {
        setShowMetaPopover(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMetaPopover(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [showMetaPopover]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const recordHistory = useCallback((coalesceKey?: string) => {
    const now = Date.now();
    if (
      coalesceKey &&
      lastCoalesceRef.current &&
      lastCoalesceRef.current.key === coalesceKey &&
      now - lastCoalesceRef.current.at < 700
    ) {
      lastCoalesceRef.current.at = now;
      return;
    }
    lastCoalesceRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
    const snap = structuredClone(currentSnapshotRef.current);
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
    setRedoStack([]);
  }, []);

  const markEdited = useCallback(
    (coalesceKey?: string) => {
      recordHistory(coalesceKey);
      setIsDirty(true);
    },
    [recordHistory],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const target = prev[prev.length - 1];
      const current = structuredClone(currentSnapshotRef.current);
      setRedoStack((r) => [...r.slice(-(MAX_HISTORY - 1)), current]);
      setName(target.name);
      setDescription(target.description);
      setDocumentState(target.document);
      setIsDirty(true);
      lastCoalesceRef.current = null;
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const target = prev[prev.length - 1];
      const current = structuredClone(currentSnapshotRef.current);
      setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), current]);
      setName(target.name);
      setDescription(target.description);
      setDocumentState(target.document);
      setIsDirty(true);
      lastCoalesceRef.current = null;
      return prev.slice(0, -1);
    });
  }, []);

  const pages = documentState.blocks;
  const safePageIndex = Math.max(0, Math.min(pages.length - 1, activePageIndex));

  const syncMeta = (nextName: string, doc: Document): Document => ({
    ...doc,
    meta: {
      ...doc.meta,
      title: nextName.trim() || 'Untitled template',
      clientId: null,
      inspectionDate: null,
    },
  });

  const handleNameChange = (value: string) => {
    markEdited('meta-name');
    setName(value);
    setDocumentState((prev) => syncMeta(value, prev));
  };

  const handleInspectionTypeChange = (value: string) => {
    markEdited('meta-type');
    setDocumentState((prev) => ({
      ...prev,
      meta: { ...prev.meta, inspectionType: value },
    }));
  };

  const handleDescriptionChange = (value: string) => {
    markEdited('meta-desc');
    setDescription(value);
  };

  const updatePages = useCallback(
    (updater: (currentPages: Block[]) => Block[], coalesceKey?: string) => {
      markEdited(coalesceKey);
      setDocumentState((prev) => ({
        ...prev,
        blocks: updater(prev.blocks),
      }));
    },
    [markEdited],
  );

  // Outline navigation from right-hand Contents rail
  const handleOutlineNavigate = useCallback(
    (blockId: string) => {
      const pageIdx = pages.findIndex((p) => p.id === blockId);
      if (pageIdx >= 0) {
        setActivePageIndex(pageIdx);
        setSelectedBlockId(null);
        scrollToDocumentBlock(blockId);
        return;
      }
      for (let i = 0; i < pages.length; i++) {
        const found = (pages[i].children ?? []).find((c) => c.id === blockId);
        if (found) {
          setActivePageIndex(i);
          setSelectedBlockId(found.id);
          scrollToDocumentBlock(blockId);
          return;
        }
      }
    },
    [pages],
  );

  useRegisterDocumentOutline(documentState.blocks, handleOutlineNavigate);

  // Insert from left palette (click or drop)
  const handleInsertPreset = useCallback(
    (
      presetId: TemplatePresetId,
      targetIdx = safePageIndex,
      spot?: { col: number; row: number },
    ) => {
      markEdited();
      setDocumentState((prev) => {
        const result = insertPresetIntoPages(prev.blocks, presetId, targetIdx, spot);
        setActivePageIndex(result.targetPageIndex);
        setSelectedBlockId(result.insertedBlockId);
        if (result.createdNewPage) {
          setNotice(
            `Page ${targetIdx + 1} printable area was full — placed onto Page ${result.targetPageIndex + 1}.`,
          );
          window.requestAnimationFrame(() => {
            const newPage = result.pages[result.targetPageIndex];
            if (newPage) scrollToDocumentBlock(newPage.id);
          });
        }
        return { ...prev, blocks: result.pages };
      });
    },
    [markEdited, safePageIndex],
  );

  const handleChangePageLabel = useCallback(
    (pageIndex: number, label: string) => {
      updatePages(
        (cur) =>
          cur.map((p, idx) => (idx === pageIndex ? { ...p, label } : p)),
        `page-label-${pageIndex}`,
      );
    },
    [updatePages],
  );

  const handleChangePageOrientation = useCallback(
    (pageIndex: number, orientation: PageOrientation) => {
      const pages = currentSnapshotRef.current.document.blocks;
      const page = pages[pageIndex];
      if (!page || getPageOrientation(page) === orientation) return;
      const children = reflowPageBlocks(page.children ?? [],
        computePageGeometry(getPageOrientation(page)),
        computePageGeometry(orientation));
      if (!children) {
        setNotice('The blocks need more space to fit in that orientation.');
        return;
      }
      updatePages((cur) => cur.map((p, idx) => idx === pageIndex
        ? { ...p, config: { ...p.config, pageOrientation: orientation }, children }
        : p));
    },
    [updatePages],
  );

  const handleAutoPackPage = useCallback(
    (pageIndex: number) => {
      updatePages((cur) => {
        return cur.map((p, idx) =>
          idx === pageIndex ? autoPackPageBlocks(p) : p,
        );
      });
    },
    [updatePages],
  );

  const handleSetAllPageLocks = useCallback(
    (pageIndex: number, locked: boolean) => {
      updatePages((cur) => {
        return cur.map((p, idx) => {
          if (idx !== pageIndex) return p;
          const geo = computePageGeometry(getPageOrientation(p));
          return {
            ...p,
            children: (p.children ?? []).map((child) => {
              const box = readGridBox(child, geo);
              return writeGridBox(child, { ...box, locked });
            }),
          };
        });
      });
    },
    [updatePages],
  );

  const handleAddPage = useCallback(
    (orientation: PageOrientation) => {
      markEdited();
      setDocumentState((prev) => {
        const nextIdx = prev.blocks.length;
        const newPage = createPageSectionBlock(nextIdx + 1, orientation, []);
        const nextPages = relabelDefaultPages([...prev.blocks, newPage]);
        setActivePageIndex(nextIdx);
        setSelectedBlockId(null);
        window.requestAnimationFrame(() => scrollToDocumentBlock(newPage.id));
        return { ...prev, blocks: nextPages };
      });
    },
    [markEdited],
  );

  const handleMovePage = useCallback(
    (pageIndex: number, dir: -1 | 1) => {
      const pages = currentSnapshotRef.current.document.blocks;
      const target = pageIndex + dir;
      if (target < 0 || target >= pages.length) return;
      const copy = [...pages];
      [copy[pageIndex], copy[target]] = [copy[target], copy[pageIndex]];
      updatePages(() => relabelDefaultPages(copy));
      setActivePageIndex(target);
      requestAnimationFrame(() => scrollToDocumentBlock(copy[target].id));
    },
    [updatePages],
  );

  const handleDuplicatePage = useCallback(
    (pageIndex: number) => {
      markEdited();
      setDocumentState((prev) => {
        const src = prev.blocks[pageIndex];
        if (!src) return prev;
        const cloned = cloneBlockWithFreshIds(src);
        cloned.label = /^page\s+\d+$/i.test(src.label ?? '')
          ? ''
          : `${src.label} (copy)`;
        const copy = [...prev.blocks];
        copy.splice(pageIndex + 1, 0, cloned);
        const nextPages = relabelDefaultPages(copy);
        setActivePageIndex(pageIndex + 1);
        setSelectedBlockId(null);
        window.requestAnimationFrame(() => scrollToDocumentBlock(cloned.id));
        return { ...prev, blocks: nextPages };
      });
    },
    [markEdited],
  );

  const handleDeletePage = useCallback(
    (pageIndex: number) => {
      const pages = currentSnapshotRef.current.document.blocks;
      if (pages.length <= 1) return;
      const next = pages.filter((_, idx) => idx !== pageIndex);
      updatePages(() => relabelDefaultPages(next));
      setActivePageIndex((prev) => Math.max(0, Math.min(pages.length - 2, prev)));
      setSelectedBlockId(null);
    },
    [updatePages],
  );

  const handleApplyStarterLayout = useCallback(
    (pageIndex: number, starterId: StarterLayoutId) => {
      updatePages((cur) => {
        return cur.map((p, idx) => {
          if (idx !== pageIndex) return p;
          const geo = computePageGeometry(getPageOrientation(p));
          return {
            ...p,
            children: buildStarterPageChildren(starterId, geo),
          };
        });
      });
    },
    [updatePages],
  );

  const handleChangeElementBox = useCallback(
    (pageIndex: number, blockId: string, nextBox: GridBox, coalesceKey?: string, widthPreset = false) => {
      const cur = currentSnapshotRef.current.document.blocks;
      const page = cur[pageIndex];
      const children = page?.children ?? [];
      const block = children.find((child) => child.id === blockId);
      if (!page || !block) return;
      const geometry = computePageGeometry(getPageOrientation(page));
      let next = clampGridBox(nextBox, block, geometry);
      const previous = readGridBox(block, geometry);
      const moved = next.col !== previous.col || next.row !== previous.row ||
        next.colSpan !== previous.colSpan || next.rowSpan !== previous.rowSpan;
      if (moved) {
        const occupied = children.filter((other) => other.id !== blockId).map((other) => readGridBox(other, geometry));
        if (occupied.some((box) => boxesOverlap(next, box))) {
          if (!widthPreset) {
            setNotice('That position overlaps another block.');
            return;
          }
          const spot = findOpenGridSpot(occupied, next.colSpan, next.rowSpan, geometry, previous);
          if (!spot) {
            setNotice('There is no free space for that width on this page.');
            return;
          }
          next = { ...next, ...spot };
          setNotice('Moved the block to make room for the new width.');
          requestAnimationFrame(() => scrollToDocumentBlock(blockId));
        }
      }
      if (!moved && Boolean(next.locked) === Boolean(previous.locked)) return;
      updatePages((cur) => {
        return cur.map((p, idx) => {
          if (idx !== pageIndex) return p;
          const geo = computePageGeometry(getPageOrientation(p));
          const nextChildren = (p.children ?? []).map((child) => {
            if (child.id !== blockId) return child;
            return writeGridBox(child, next);
          });
          return {
            ...p,
            children: sortChildrenReadingOrder(nextChildren, geo),
          };
        });
      }, coalesceKey);
    },
    [updatePages],
  );

  const handlePatchElement = useCallback(
    (pageIndex: number, blockId: string, updater: (current: Block) => Block) => {
      const pages = currentSnapshotRef.current.document.blocks;
      const page = pages[pageIndex];
      const children = page?.children ?? [];
      const block = children.find((child) => child.id === blockId);
      if (!page || !block) return;
      const geo = computePageGeometry(getPageOrientation(page));
      const next = growReportBlock(block, updater(block), children, geo, block.type === 'choice');
      if (!next) {
        setNotice('This block needs more room. Unlock or move it to make space.');
        return;
      }
      updatePages((cur) => {
        return cur.map((p, idx) => {
          if (idx !== pageIndex) return p;
          const nextChildren = (p.children ?? []).map((child) =>
            child.id === blockId ? writeGridBox(next, readGridBox(next, geo)) : child,
          );
          return { ...p, children: nextChildren };
        });
      }, `patch-${blockId}`);
    },
    [updatePages],
  );

  const handleDuplicateElement = useCallback(
    (pageIndex: number, blockId: string) => {
      markEdited();
      setDocumentState((prev) => {
        const page = prev.blocks[pageIndex];
        if (!page) return prev;
        const geo = computePageGeometry(getPageOrientation(page));
        const source = (page.children ?? []).find((c) => c.id === blockId);
        if (!source) return prev;

        const srcBox = readGridBox(source, geo);
        const cloned = cloneBlockWithFreshIds(source);
        const occupied = (page.children ?? []).map((c) => readGridBox(c, geo));
        const openSpot = findOpenGridSpot(
          occupied,
          srcBox.colSpan,
          srcBox.rowSpan,
          geo,
        );

        if (openSpot) {
          const placed = writeGridBox(
            cloned,
            clampGridBox(
              { ...srcBox, col: openSpot.col, row: openSpot.row, locked: false },
              cloned,
              geo,
            ),
          );
          setSelectedBlockId(placed.id);
          return {
            ...prev,
            blocks: prev.blocks.map((p, idx) =>
              idx === pageIndex
                ? {
                    ...p,
                    children: sortChildrenReadingOrder([...(p.children ?? []), placed], geo),
                  }
                : p,
            ),
          };
        }

        // Current page full — place duplicate on next A4 page
        const nextIdx = pageIndex + 1;
        const nextGeo = geo;
        const placed = writeGridBox(
          cloned,
          clampGridBox(
            {
              col: 0,
              row: 0,
              colSpan: Math.min(nextGeo.gridCols, srcBox.colSpan),
              rowSpan: Math.min(nextGeo.gridRows, srcBox.rowSpan),
              locked: false,
            },
            cloned,
            nextGeo,
          ),
        );
        const newPage = createPageSectionBlock(
          nextIdx + 1,
          getPageOrientation(page),
          [placed],
        );
        const nextPages = [...prev.blocks];
        nextPages.splice(nextIdx, 0, newPage);
        setActivePageIndex(nextIdx);
        setSelectedBlockId(placed.id);
        setNotice(`Page ${pageIndex + 1} was full — duplicated onto Page ${nextIdx + 1}.`);
        return { ...prev, blocks: relabelDefaultPages(nextPages) };
      });
    },
    [markEdited],
  );

  const handleDeleteElement = useCallback(
    (pageIndex: number, blockId: string) => {
      updatePages((cur) =>
        cur.map((p, idx) =>
          idx === pageIndex
            ? {
                ...p,
                children: (p.children ?? []).filter((c) => c.id !== blockId),
              }
            : p,
        ),
      );
      setSelectedBlockId((prev) => (prev === blockId ? null : prev));
    },
    [updatePages],
  );

  const save = useCallback(async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Template name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: trimmedName,
        description: description.trim(),
        document: syncMeta(trimmedName, documentState),
      };
      const saved = templateId
        ? await window.blazeaudit.templates.custom.update(templateId, payload)
        : await window.blazeaudit.templates.custom.create(payload);
      setIsDirty(false);
      onSaved(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }, [name, description, documentState, templateId, onSaved]);

  // Studio keyboard shortcuts: Ctrl+S, Ctrl+Z/Y, Delete, Arrow-key dot-grid nudging
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
        return;
      }

      if (isEditableElementTarget(e.target)) return;

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (
        (mod && e.key.toLowerCase() === 'y') ||
        (mod && e.key.toLowerCase() === 'z' && e.shiftKey)
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (mode !== 'edit' || !selectedBlockId) return;

      const page = pages[safePageIndex];
      const block = (page?.children ?? []).find((c) => c.id === selectedBlockId);
      if (!page || !block) return;

      const geo = computePageGeometry(getPageOrientation(page));
      const box = readGridBox(block, geo);

      if (e.key === 'Escape') {
        setSelectedBlockId(null);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (box.locked) return;
        e.preventDefault();
        handleDeleteElement(safePageIndex, block.id);
        return;
      }

      if (
        !box.locked &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 6 : 1;
        const nextBox: GridBox = { ...box };
        if (e.key === 'ArrowLeft') nextBox.col -= step;
        if (e.key === 'ArrowRight') nextBox.col += step;
        if (e.key === 'ArrowUp') nextBox.row -= step;
        if (e.key === 'ArrowDown') nextBox.row += step;
        handleChangeElementBox(
          safePageIndex,
          block.id,
          clampGridBox(nextBox, block, geo),
          `nudge-${block.id}`,
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    save,
    handleUndo,
    handleRedo,
    mode,
    selectedBlockId,
    pages,
    safePageIndex,
    handleDeleteElement,
    handleChangeElementBox,
  ]);

  const totalElementCount = useMemo(
    () => pages.reduce((sum, p) => sum + (p.children?.length ?? 0), 0),
    [pages],
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2.5">
      {/* Slim Top Studio Toolbar */}
      <div className="relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ba-panel-border)] bg-[var(--ba-panel-bg)] px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Template name…"
            aria-label="Template name"
            className="ba-input !w-auto min-w-44 max-w-72 flex-1 !py-1.5 text-sm font-semibold"
          />

          <div ref={metaPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setShowMetaPopover((v) => !v)}
              aria-expanded={showMetaPopover}
              title="Template description & settings"
              className={cn(
                'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition-colors',
                showMetaPopover || description.trim()
                  ? 'border-flame-500/35 bg-flame-500/10 text-flame-300'
                  : 'border-[var(--ba-panel-border)] text-[var(--ba-text-muted)] hover:bg-[var(--ba-hover-bg)] hover:text-[var(--ba-text-primary)]',
              )}
            >
              <Info className="size-3.5" />
              <span className="hidden md:inline">Details</span>
            </button>

            {showMetaPopover && (
              <div className="ct-details-popover absolute top-full left-0 z-50 mt-1.5 w-80 rounded-xl border p-3.5 shadow-2xl">
                <div className="space-y-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-[var(--ba-text-muted)]">
                      Inspection Type
                    </span>
                    <input
                      type="text"
                      value={documentState.meta.inspectionType}
                      onChange={(e) => handleInspectionTypeChange(e.target.value)}
                      placeholder="e.g. Annual Fire Safety Inspection"
                      className="ba-input !py-1.5 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-[var(--ba-text-muted)]">
                      Template Description
                    </span>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => handleDescriptionChange(e.target.value)}
                      placeholder="Short note shown in your Custom Templates list…"
                      className="ba-input resize-none !py-1.5 text-xs"
                    />
                  </label>
                  <p className="text-[10.5px] text-[var(--ba-text-faint)]">
                    {pages.length} A4 {pages.length === 1 ? 'page' : 'pages'} ·{' '}
                    {totalElementCount} {totalElementCount === 1 ? 'element' : 'elements'} ·{' '}
                    {templateId ? `v${initial?.version ?? 1}` : 'Draft'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <span className="hidden text-xs text-[var(--ba-text-faint)] lg:inline">
            {pages.length}p · {totalElementCount} {totalElementCount === 1 ? 'block' : 'blocks'}
          </span>
        </div>

        {/* Center/Right Studio Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Undo / Redo */}
          <div className="inline-flex rounded-lg border border-[var(--ba-panel-border)] p-0.5">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo (Ctrl+Z)"
              className="rounded-md p-1.5 text-[var(--ba-text-muted)] transition-colors hover:bg-[var(--ba-hover-bg)] hover:text-[var(--ba-text-primary)] disabled:opacity-30"
            >
              <Undo2 className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo (Ctrl+Y)"
              className="rounded-md p-1.5 text-[var(--ba-text-muted)] transition-colors hover:bg-[var(--ba-hover-bg)] hover:text-[var(--ba-text-primary)] disabled:opacity-30"
            >
              <Redo2 className="size-3.5" />
            </button>
          </div>

          {/* Dot Grid & White Paper Toggles */}
          {mode === 'edit' && (
            <>
              <button
              type="button"
              onClick={() => setShowDots((v) => !v)}
              aria-pressed={showDots}
              title="Toggle the alignment grid. Blocks always snap to it."
              className="ct-studio-toggle inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
            >
              <Grid3x3 className="size-3.5" />
              {showDots ? 'Hide grid' : 'Show grid'}
            </button>
            <button
            type="button"
            onClick={() => setForceWhitePaper((v) => !v)}
            aria-pressed={forceWhitePaper}
            title="View the page on white paper while editing"
            className="ct-studio-toggle inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
          >
            <Sun className="size-3.5" />
            {forceWhitePaper ? 'Use app theme' : 'White paper'}
          </button>
            </>
          )}

          {/* Edit / Preview Mode Switch */}
          <div className="inline-flex rounded-lg border border-[var(--ba-panel-border)] p-0.5">
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                mode === 'edit'
                  ? 'bg-flame-500 text-white'
                  : 'text-[var(--ba-text-muted)] hover:text-[var(--ba-text-primary)]',
              )}
            >
              <PencilRuler className="size-3.5" />
              Design
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('preview');
                setSelectedBlockId(null);
              }}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                mode === 'preview'
                  ? 'bg-flame-500 text-white'
                  : 'text-[var(--ba-text-muted)] hover:text-[var(--ba-text-primary)]',
              )}
            >
              <Eye className="size-3.5" />
              Preview
            </button>
          </div>

          {/* Save Button */}
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            title="Save template (Ctrl+S)"
            className="inline-flex items-center gap-1.5 rounded-lg bg-flame-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-flame-600 disabled:opacity-50"
          >
            {templateId && !isDirty ? (
              <Check className="size-3.5" />
            ) : (
              <Save className="size-3.5" />
            )}
            {saving ? 'Saving…' : templateId && !isDirty ? 'Saved' : 'Save template'}
          </button>
        </div>
      </div>

      {/* Transient Notices / Errors */}
      {error && (
        <div className="shrink-0 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="shrink-0 rounded-lg border border-flame-500/30 bg-flame-500/10 px-3 py-1.5 text-xs text-flame-300">
          {notice}
        </div>
      )}

      {/* Main Studio Workspace: Left Building-Block Palette + Centered A4 Canvas */}
      <div className="flex min-h-0 flex-1 gap-2.5 overflow-hidden">
        {mode === 'edit' && (
          <BlockPalette
            collapsed={paletteCollapsed}
            activePageNumber={safePageIndex + 1}
            onToggleCollapsed={() => setPaletteCollapsed((v) => !v)}
            onInsertPreset={(presetId) => handleInsertPreset(presetId, safePageIndex)}
            onStartDragPreset={setDraggingPresetId}
            onEndDragPreset={() => setDraggingPresetId(null)}
            onAddPage={handleAddPage}
          />
        )}

        <A4TemplateCanvas
          pages={pages}
          templateName={name}
          activePageIndex={safePageIndex}
          selectedBlockId={selectedBlockId}
          editable={mode === 'edit'}
          showDots={showDots}
          snapToGrid={snapToGrid}
          forceWhitePaper={forceWhitePaper}
          draggingPresetId={draggingPresetId}
          onSelectPage={setActivePageIndex}
          onSelectBlock={(pageIdx, blockId) => {
            setActivePageIndex(pageIdx);
            setSelectedBlockId(blockId);
          }}
          onChangePageLabel={handleChangePageLabel}
          onChangePageOrientation={handleChangePageOrientation}
          onAutoPackPage={handleAutoPackPage}
          onSetAllPageLocks={handleSetAllPageLocks}
          onMovePage={handleMovePage}
          onDuplicatePage={handleDuplicatePage}
          onDeletePage={handleDeletePage}
          onAddPage={handleAddPage}
          onApplyStarterLayout={handleApplyStarterLayout}
          onDropPresetOnPage={(pageIdx, presetId, spot) =>
            handleInsertPreset(presetId, pageIdx, spot)
          }
          onChangeElementBox={(pageIdx, blockId, nextBox, widthPreset) =>
            handleChangeElementBox(pageIdx, blockId, nextBox, undefined, widthPreset)
          }
          onPatchElement={handlePatchElement}
          onDuplicateElement={handleDuplicateElement}
          onDeleteElement={handleDeleteElement}
        />
      </div>
    </div>
  );
}

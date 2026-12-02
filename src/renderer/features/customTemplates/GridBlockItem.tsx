import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  GripVertical,
  Lock,
  LockOpen,
  Maximize2,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Block } from '../../../shared/document';
import { docAnchorId } from '../../../shared/document/outline';
import { cn } from '../../lib/cn';
import { blockSpanRules, blockTypeLabel } from './blockCatalog';
import { CanvasBlockView } from './CanvasBlockView';
import { defaultReportHeaderColors, reportHeaderColor, supportsReportHeaderColors } from './reportHeaderStyle';
import {
  GRID_CELL_PX,
  gridBoxStyle,
  gridSpanToMm,
  idealRowSpanForBlock,
  type GridBox,
  type PageGeometry,
} from './pageModel';

type ResizeHandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type InteractionMode = 'move' | ResizeHandleDir;

const RESIZE_HANDLES: ResizeHandleDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function ReportHeaderColorControls({ block, onPatch }: {
  block: Block;
  onPatch: (update: (current: Block) => Block) => void;
}) {
  const defaults = defaultReportHeaderColors(block);
  const background = reportHeaderColor(block.config.headerBackground);
  const foreground = reportHeaderColor(block.config.headerForeground);
  return (
    <div className="ct-heading-colors">
      <ReportColorInput label="Background" color={background ?? defaults.background}
        onColor={(headerBackground) =>
          onPatch((current) => ({ ...current, config: { ...current.config, headerBackground } }))} />
      <ReportColorInput label="Text" color={foreground ?? defaults.foreground}
        onColor={(headerForeground) =>
          onPatch((current) => ({ ...current, config: { ...current.config, headerForeground } }))} />
      {(background || foreground) && (
        <button type="button" className="rounded px-1 py-0.5" onClick={() => onPatch((current) => {
          const config = { ...current.config };
          delete config.headerBackground;
          delete config.headerForeground;
          return { ...current, config };
        })}>Reset colors</button>
      )}
    </div>
  );
}

function ReportColorInput({ label, color, onColor }: {
  label: string;
  color: string;
  onColor: (color: string) => void;
}) {
  const [text, setText] = useState(color);
  useEffect(() => setText(color), [color]);
  const setColor = (value: string) => {
    const color = reportHeaderColor(value.trim());
    if (color) onColor(color);
  };
  return (
    <div className="ct-color-field" title={`${label} color`}>
      <span>{label}</span>
      <input type="color" aria-label={`${label} color picker`} value={color}
        onInput={(event) => setColor(event.currentTarget.value)} />
      <input type="text" className="ct-color-hex" aria-label={`${label} hex color`} value={text} maxLength={7}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setText(next);
          if (next !== color) setColor(next);
        }}
        onBlur={() => setText(color)} />
    </div>
  );
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function GridBlockItem({
  block,
  box,
  geometry,
  gridElementRef,
  editable,
  selected,
  overlapping,
  snapToGrid,
  onSelect,
  onChangeBox,
  onPatchBlock,
  onDuplicate,
  onDelete,
}: {
  block: Block;
  box: GridBox;
  geometry: PageGeometry;
  gridElementRef: React.RefObject<HTMLDivElement | null>;
  editable: boolean;
  selected: boolean;
  overlapping: boolean;
  snapToGrid: boolean;
  onSelect: () => void;
  onChangeBox: (nextBox: GridBox, widthPreset?: boolean) => void;
  onPatchBlock: (updater: (current: Block) => Block) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [liveBox, setLiveBox] = useState<GridBox | null>(null);
  const activeBox = liveBox ?? box;
  const isLocked = Boolean(box.locked);
  const toolbarWidth = Math.min(650, geometry.gridWidthPx - 4);

  useEffect(() => {
    setLiveBox(null);
  }, [box.col, box.row, box.colSpan, box.rowSpan, box.locked]);

  const startPointerInteraction = (
    e: React.PointerEvent,
    mode: InteractionMode,
  ) => {
    if (!editable) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect();

    if (isLocked) return;

    const gridEl = gridElementRef.current;
    if (!gridEl) return;
    const rect = gridEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    e.preventDefault();

    const pxPerCol = rect.width / geometry.gridCols;
    const pxPerRow = rect.height / geometry.gridRows;
    const startX = e.clientX;
    const startY = e.clientY;
    const initial = { ...box };
    const right0 = initial.col + initial.colSpan;
    const bottom0 = initial.row + initial.rowSpan;

    const rules = blockSpanRules(block.type, block);
    const minCols = Math.min(rules.minColSpan, geometry.gridCols);
    const minRows = Math.min(rules.minRowSpan, geometry.gridRows);

    const quantize = (raw: number) => (snapToGrid ? Math.round(raw) : Math.round(raw));

    let latest: GridBox = initial;

    const handleMove = (ev: PointerEvent) => {
      const dCols = (ev.clientX - startX) / pxPerCol;
      const dRows = (ev.clientY - startY) / pxPerRow;

      if (mode === 'move') {
        const nextCol = clampInt(
          quantize(initial.col + dCols),
          0,
          geometry.gridCols - initial.colSpan,
        );
        const nextRow = clampInt(
          quantize(initial.row + dRows),
          0,
          geometry.gridRows - initial.rowSpan,
        );
        latest = { ...initial, col: nextCol, row: nextRow };
        setLiveBox(latest);
        return;
      }

      let col = initial.col;
      let row = initial.row;
      let colSpan = initial.colSpan;
      let rowSpan = initial.rowSpan;

      if (mode.includes('e')) {
        const nextRight = clampInt(
          quantize(right0 + dCols),
          initial.col + minCols,
          geometry.gridCols,
        );
        colSpan = nextRight - initial.col;
      }
      if (mode.includes('w')) {
        const nextCol = clampInt(
          quantize(initial.col + dCols),
          0,
          right0 - minCols,
        );
        col = nextCol;
        colSpan = right0 - nextCol;
      }
      if (mode.includes('s')) {
        const nextBottom = clampInt(
          quantize(bottom0 + dRows),
          initial.row + minRows,
          geometry.gridRows,
        );
        rowSpan = nextBottom - initial.row;
      }
      if (mode.includes('n')) {
        const nextRow = clampInt(
          quantize(initial.row + dRows),
          0,
          bottom0 - minRows,
        );
        row = nextRow;
        rowSpan = bottom0 - nextRow;
      }

      latest = { ...initial, col, row, colSpan, rowSpan };
      setLiveBox(latest);
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      setLiveBox(null);
      if (
        latest.col !== initial.col ||
        latest.row !== initial.row ||
        latest.colSpan !== initial.colSpan ||
        latest.rowSpan !== initial.rowSpan
      ) {
        onChangeBox(latest);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const applyWidthFraction = (fraction: number) => {
    if (isLocked) return;
    const rules = blockSpanRules(block.type, block);
    const rawCols = Math.floor(geometry.gridCols * fraction);
    const colSpan = Math.max(rules.minColSpan, Math.min(geometry.gridCols, rawCols));
    const col = Math.min(box.col, geometry.gridCols - colSpan);
    onChangeBox({ ...box, col, colSpan }, true);
  };

  const fitBlockHeight = () => {
    if (isLocked) return;
    const ideal = idealRowSpanForBlock(block, geometry);
    const maxAllowed = geometry.gridRows - box.row;
    const nextRowSpan = Math.max(
      blockSpanRules(block.type, block).minRowSpan,
      Math.min(maxAllowed, ideal),
    );
    onChangeBox({ ...box, rowSpan: nextRowSpan });
  };

  const widthPct = Math.round((activeBox.colSpan / geometry.gridCols) * 100);
  const toolbarBelow = activeBox.row < 3;

  return (
    <>
      {/* Live snap shadow on dot grid while moving or resizing */}
      {liveBox && (
        <div
          className="ct-grid-ghost"
          style={gridBoxStyle(liveBox)}
        />
      )}

      <div
        id={docAnchorId(block.id)}
        onPointerDown={(e) => {
          if (!editable) return;
          e.stopPropagation();
          onSelect();
          if (!isLocked) {
            startPointerInteraction(e, 'move');
          }
        }}
        style={gridBoxStyle(activeBox)}
        className={cn(
          'ct-grid-item scroll-mt-6',
          editable && 'ct-grid-item--editable',
          editable && !isLocked && 'cursor-grab active:cursor-grabbing',
          selected && editable && 'ct-grid-item--selected',
          isLocked && 'ct-grid-item--locked',
          overlapping && editable && 'ct-grid-item--overlap',
        )}
      >
        {/* Subtle lock badge in corner when locked and not selected */}
        {editable && isLocked && !selected && (
          <span
            title="Locked to grid"
            className="pointer-events-none absolute top-1 right-1 z-10 inline-flex items-center gap-0.5 rounded bg-sky-500/90 px-1 py-0.5 text-[8px] font-bold text-white shadow"
          >
            <Lock className="size-2.5" />
          </span>
        )}

        {/* Overlap warning badge */}
        {editable && overlapping && (
          <span
            title="Overlaps another element on this page"
            className="pointer-events-none absolute bottom-1 right-1 z-10 inline-flex items-center gap-0.5 rounded bg-amber-500/95 px-1.5 py-0.5 text-[8px] font-bold text-neutral-950 shadow"
          >
            <AlertTriangle className="size-2.5" />
            Overlap
          </span>
        )}

        {/* Live dimension readout while actively dragging/resizing */}
        {liveBox && (
          <div className="pointer-events-none absolute -bottom-6 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded bg-neutral-950/95 px-2 py-0.5 text-[9.5px] font-semibold text-flame-300 shadow-lg ring-1 ring-flame-500/40">
            {liveBox.colSpan}×{liveBox.rowSpan} dots · {gridSpanToMm(liveBox.colSpan)}×
            {gridSpanToMm(liveBox.rowSpan)} mm ({widthPct}% W)
          </div>
        )}

        {/* Floating Quick Toolbar when selected */}
        {editable && selected && !liveBox && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{ maxWidth: toolbarWidth, left: Math.min(0, geometry.gridWidthPx - activeBox.col * GRID_CELL_PX - toolbarWidth - 2) }}
            className={cn(
              'ct-block-toolbar absolute z-40 flex w-max flex-wrap items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] shadow-xl',
              toolbarBelow ? 'top-full mt-1.5' : 'bottom-full mb-1.5',
            )}
          >
            <span
              onPointerDown={(e) => startPointerInteraction(e, 'move')}
              title={isLocked ? 'Element is locked to grid' : 'Drag to move on dot grid'}
              className={cn(
                'inline-flex items-center gap-1 rounded px-1 py-0.5 font-semibold',
                !isLocked && 'cursor-grab active:cursor-grabbing',
              )}
            >
              <GripVertical className="size-3 ct-toolbar-muted" />
              {blockTypeLabel(block.type)}
              <span className="font-normal ct-toolbar-muted">
                {activeBox.colSpan}×{activeBox.rowSpan}
              </span>
            </span>

            <span className="ct-toolbar-divider" />

            {/* Quick Width Fractions */}
            <div className="flex items-center gap-0.5" role="group" aria-label="Block width">
              {([
                { label: '⅓ width', fraction: 1 / 3, description: 'one third of the printable area' },
                { label: '½ width', fraction: 1 / 2, description: 'half the printable area' },
                { label: 'Full width', fraction: 1, description: 'the full printable width' },
              ]).map(({ label, fraction, description }) => {
                const cols = Math.floor(geometry.gridCols * fraction);
                const tooNarrow = cols < blockSpanRules(block.type, block).minColSpan;
                const active = activeBox.colSpan === cols;
                return <button key={label} type="button" aria-pressed={active} disabled={isLocked || tooNarrow}
                  title={tooNarrow ? 'This block needs more width' : `Set width to ${description}`}
                  onClick={() => applyWidthFraction(fraction)}
                  className={cn('rounded px-1.5 py-0.5 text-[9.5px] font-medium disabled:opacity-35', active && 'ct-toolbar-current')}>
                  {label}
                </button>;
              })}
            </div>

            {(block.type === 'checklist' ||
              block.type === 'table' ||
              block.type === 'lines') && (
              <button
                type="button"
                disabled={isLocked}
                onClick={fitBlockHeight}
                title="Auto-fit height to rows (clamped to A4 page)"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-medium disabled:opacity-35"
              >
                <Maximize2 className="size-2.5" />
                Fit H
              </button>
            )}

            {/* Block-specific quick toggles */}
            {block.type === 'heading' && (
              <>
                <span className="ct-toolbar-divider" />
                {([1, 2, 3] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() =>
                      onPatchBlock((cur) => ({
                        ...cur,
                        config: { ...cur.config, level: lvl },
                      }))
                    }
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[9.5px] font-semibold',
                      Number(block.config.level ?? 2) === lvl
                        ? 'ct-toolbar-current'
                        : 'ct-toolbar-muted',
                    )}
                  >
                    H{lvl}
                  </button>
                ))}
              </>
            )}

            {block.type === 'textField' && block.config.inputType !== 'date' && (
              <>
                <span className="ct-toolbar-divider" />
                <button
                  type="button"
                  onClick={() =>
                    onPatchBlock((cur) => ({
                      ...cur,
                      config: { ...cur.config, multiline: !cur.config.multiline },
                    }))
                  }
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[9.5px] font-medium',
                    block.config.multiline
                      ? 'ct-toolbar-current'
                      : 'ct-toolbar-muted',
                  )}
                >
                  {block.config.multiline ? 'Multiline' : 'Single-line'}
                </button>
              </>
            )}

            {block.type === 'lines' && (
              <>
                <span className="ct-toolbar-divider" />
                <div className="inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      onPatchBlock((cur) => ({
                        ...cur,
                        config: {
                          ...cur.config,
                          count: Math.max(1, Number(cur.config.count ?? 4) - 1),
                        },
                      }))
                    }
                    title="Fewer lines"
                    className="rounded p-0.5"
                  >
                    <Minus className="size-3" />
                  </button>
                  <span className="px-1 text-[9.5px]">
                    {Number(block.config.count ?? 4)}L
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onPatchBlock((cur) => ({
                        ...cur,
                        config: {
                          ...cur.config,
                          count: Math.min(40, Number(cur.config.count ?? 4) + 1),
                        },
                      }))
                    }
                    title="More lines"
                    className="rounded p-0.5"
                  >
                    <Plus className="size-3" />
                  </button>
                </div>
              </>
            )}

            {block.type === 'checklist' && (
              <>
                <span className="ct-toolbar-divider" />
                <button
                  type="button"
                  onClick={() =>
                    onPatchBlock((cur) => ({
                      ...cur,
                      config: {
                        ...cur.config,
                        choiceStyle:
                          cur.config.choiceStyle === 'yesNo' ? 'passFail' : 'yesNo',
                      },
                    }))
                  }
                  className="rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                >
                  {block.config.choiceStyle === 'yesNo' ? 'Yes/No' : 'Pass/Fail'}
                </button>
              </>
            )}

            {supportsReportHeaderColors(block.type) && (
              <ReportHeaderColorControls block={block} onPatch={onPatchBlock} />
            )}

            {block.type === 'spacer' && (
              <>
                <span className="ct-toolbar-divider" />
                <button
                  type="button"
                  onClick={() =>
                    onPatchBlock((cur) => ({
                      ...cur,
                      config: {
                        ...cur.config,
                        showRule: cur.config.showRule === false,
                      },
                    }))
                  }
                  className="rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                >
                  {block.config.showRule === false ? 'Blank gap' : 'Line rule'}
                </button>
              </>
            )}

            <span className="ct-toolbar-divider" />

            {/* Lock / Unlock Element to Dot Grid */}
            <button
              type="button"
              onClick={() => onChangeBox({ ...box, locked: !isLocked })}
              title={
                isLocked
                  ? 'Locked to grid — click to unlock position & size'
                  : 'Lock element position & size to dot grid'
              }
              className={cn(
                'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors',
                isLocked
                  ? 'ct-toolbar-locked'
                  : 'text-neutral-300',
              )}
            >
              {isLocked ? (
                <>
                  <Lock className="size-2.5" />
                  Locked
                </>
              ) : (
                <>
                  <LockOpen className="size-2.5" />
                  Lock
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onDuplicate}
              title="Duplicate block"
              className="rounded p-1"
            >
              <Copy className="size-3" />
            </button>

            <button
              type="button"
              onClick={onDelete}
              title="Delete block (Del)"
              className="rounded p-1 ct-toolbar-danger"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        )}

        {/* Actual Report-Styled Block Content */}
        <div className="h-full w-full overflow-hidden">
          <CanvasBlockView
            block={block}
            box={activeBox}
            editable={editable}
            selected={selected}
            onPatchBlock={onPatchBlock}
          />
        </div>

        {/* 8-Direction Resize Handles (only when selected, editable, and unlocked) */}
        {editable &&
          selected &&
          !isLocked &&
          RESIZE_HANDLES.map((dir) => (
            <div
              key={dir}
              onPointerDown={(e) => startPointerInteraction(e, dir)}
              title="Drag to resize on dot grid"
              className={cn('ct-resize-handle', `ct-resize-handle--${dir}`)}
            />
          ))}
      </div>
    </>
  );
}

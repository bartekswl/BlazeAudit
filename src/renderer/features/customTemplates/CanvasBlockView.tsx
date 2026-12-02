import { useRef, type CSSProperties } from 'react';
import { ImagePlus, Plus, X } from 'lucide-react';
import {
  DEFAULT_TABLE_COL_WIDTH,
  DEFAULT_TABLE_ROW_HEIGHT,
  choiceAnswers,
  choiceRowIds,
  newBlockId,
  radioGroup,
  readTableValue,
  REPORT_CONTACT_FIELDS,
} from '../../../shared/document';
import type { Block, ChecklistItem, ChoiceOption, DocumentContext, ReportContactDetails, TableColumn } from '../../../shared/document';
import { cn } from '../../lib/cn';
import { formatMmDdYyFromIso } from '../../../shared/dates';
import { InspectionDateField } from '../../components/InspectionDateField';
import { FormCheckGlyph } from '../form/FormCheckGlyph';
import { gridSpanToMm, type GridBox } from './pageModel';
import { reportHeaderColor } from './reportHeaderStyle';

type CanvasBlockProps = {
  block: Block;
  box: GridBox;
  editable: boolean;
  fillIn?: boolean;
  allowRows?: boolean;
  selected: boolean;
  context?: DocumentContext | null;
  onPatchBlock: (updater: (current: Block) => Block) => void;
};

export function CanvasBlockView(props: CanvasBlockProps) {
  const { block } = props;
  const background = reportHeaderColor(block.config.headerBackground);
  const foreground = reportHeaderColor(block.config.headerForeground);
  const style = {
    '--ct-header-background': background,
    '--ct-header-foreground': foreground,
  } as CSSProperties;

  return <div className="ct-report-content" style={style}
    data-header-background={background} data-header-foreground={foreground}><CanvasBlockContent {...props} /></div>;
}

function CanvasBlockContent({
  block, box, editable, selected, context, onPatchBlock, fillIn = false, allowRows = false,
}: CanvasBlockProps) {
  const stopDragFromInput = (e: React.PointerEvent | React.MouseEvent) => {
    e.stopPropagation();
  };
  const writeValue = (value: unknown) => onPatchBlock((current) => ({ ...current, value }));

  switch (block.type) {
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(block.config.level ?? 2)));
      const text = (block.config.text as string) ?? '';
      return (
        <div className="ct-heading-banner" data-heading-level={level}>
          {editable ? (
            <input
              type="text"
              value={text}
              onPointerDown={stopDragFromInput}
              onChange={(e) =>
                onPatchBlock((cur) => ({
                  ...cur,
                  config: { ...cur.config, text: e.target.value },
                }))
              }
              placeholder="Section heading…"
              className="ct-inline-input form-page-section-title"
            />
          ) : (
            <span className="form-page-section-title ct-report-value">{text}</span>
          )}
        </div>
      );
    }

    case 'paragraph': {
      const text = (block.config.text as string) ?? '';
      return (
        <div className="ct-paragraph-block flex h-full w-full flex-col overflow-hidden rounded border border-[var(--ct-line-soft)] border-l-[3px] border-l-slate-500 bg-[var(--ct-surface-card)] px-2.5 py-1.5 text-[10px] leading-snug text-[var(--ct-ink-secondary)]">
          {editable ? (
            <textarea
              value={text}
              onPointerDown={stopDragFromInput}
              onChange={(e) =>
                onPatchBlock((cur) => ({
                  ...cur,
                  config: { ...cur.config, text: e.target.value },
                }))
              }
              placeholder="Enter static instruction, code reference, or note…"
              className="ct-inline-input h-full w-full resize-none leading-snug"
            />
          ) : (
            <p className="whitespace-pre-wrap">{text}</p>
          )}
        </div>
      );
    }

    case 'textField': {
      const value = typeof block.value === 'string' ? block.value : '';
      const inputType = block.config.inputType === 'date' ? 'date' : 'text';
      const displayValue = inputType === 'date' && value ? formatMmDdYyFromIso(value) || value : value;
      const multiline = inputType === 'text' && Boolean(block.config.multiline);
      const placeholder = (block.config.placeholder as string) ?? '';
      return (
        <div className="ct-field-card bg-[var(--ct-surface-card)]">
          <div className="ct-field-label">
            {editable ? (
              <input
                type="text"
                value={block.label ?? ''}
                onPointerDown={stopDragFromInput}
                onChange={(e) =>
                  onPatchBlock((cur) => ({ ...cur, label: e.target.value }))
                }
                placeholder="FIELD LABEL"
                className="ct-inline-input uppercase"
              />
            ) : (
              <span>{block.label || 'Field'}</span>
            )}
          </div>
          <div className="ct-field-input-well flex items-start">
            {editable && inputType === 'text' ? (
              multiline ? (
                <textarea
                  value={placeholder}
                  onPointerDown={stopDragFromInput}
                  onChange={(e) =>
                    onPatchBlock((cur) => ({
                      ...cur,
                      config: { ...cur.config, placeholder: e.target.value },
                    }))
                  }
                  placeholder="Optional field hint / placeholder…"
                  className="ct-inline-input h-full w-full resize-none text-[10px] italic text-[var(--ct-ink-muted)] placeholder:text-[var(--ct-ink-faint)]"
                />
              ) : (
                <input
                  type="text"
                  value={placeholder}
                  onPointerDown={stopDragFromInput}
                  onChange={(e) =>
                    onPatchBlock((cur) => ({
                      ...cur,
                      config: { ...cur.config, placeholder: e.target.value },
                    }))
                  }
                  placeholder="Optional placeholder…"
                  className="ct-inline-input text-[10px] italic text-[var(--ct-ink-muted)] placeholder:text-[var(--ct-ink-faint)]"
                />
              )
            ) : fillIn && inputType === 'date' ? (
              <InspectionDateField value={value} onChange={writeValue} compact className="ct-report-date"
                ariaLabel={block.label || 'Date'} dateBounds={CUSTOM_DATE_BOUNDS} />
            ) : fillIn ? (
              <ReportValueInput
                value={value}
                type={inputType}
                label={block.label || 'Field'}
                placeholder={placeholder}
                multiline={multiline}
                onChange={writeValue}
              />
            ) : (
              <span className="ct-report-value">{displayValue || '\u00a0'}</span>
            )}
          </div>
        </div>
      );
    }

    case 'choice':
      return <ReportChoiceBlock block={block} editing={editable} selected={selected}
        fillIn={fillIn} onPatch={onPatchBlock} />;

    case 'checkbox':
    case 'radio': {
      const radio = block.type === 'radio';
      const checked = block.value === true;
      const label = block.label || (radio ? 'Radio option' : 'Checkbox');
      const group = radioGroup(block);
      return (
        <div className="ct-mark-panel">
          <label className="ct-single-mark">
            {fillIn ? radio ? (
              <input type="radio" name={group ? `standalone-${group}` : block.id} aria-label={label}
                checked={checked} onChange={() => writeValue(true)}
                onClick={() => { if (checked) writeValue(false); }} />
            ) : (
              <input type="checkbox" aria-label={label} checked={checked}
                onChange={(event) => writeValue(event.currentTarget.checked)} />
            ) : radio ? (
              <span className="ct-printed-radio" data-checked={checked} aria-hidden />
            ) : (
              <FormCheckGlyph className="ct-report-choice-glyph" checked={checked} />
            )}
            {editable ? <input className="ct-inline-input" aria-label="Mark label"
              value={block.label ?? ''} onPointerDown={stopDragFromInput}
              onChange={(event) => {
                const label = event.currentTarget.value;
                onPatchBlock((current) => ({ ...current, label }));
              }} /> : <span className="ct-report-value">{label}</span>}
          </label>
          {editable && radio && <input className="ct-mark-group ct-inline-input" aria-label="Radio group"
            title="Radio buttons with the same group name share one selection"
            placeholder="Optional radio group" value={(block.config.group as string | undefined) ?? ''}
            onPointerDown={stopDragFromInput} onChange={(event) => {
              const group = event.currentTarget.value;
              onPatchBlock((current) => ({ ...current, config: { ...current.config, group } }));
            }} />}
        </div>
      );
    }

    case 'contactDetails': {
      const contactValues = (block.value ?? {}) as ReportContactDetails;
      return (
        <div className="ct-contact-panel">
          <div className="ct-panel-caption">
            {editable ? <input aria-label="Contact block title" className="ct-inline-input"
              value={block.label ?? ''} onPointerDown={stopDragFromInput}
              onChange={(event) => {
                const label = event.currentTarget.value;
                onPatchBlock((current) => ({ ...current, label }));
              }} /> : <span>{block.label || 'Site Contacts'}</span>}
          </div>
          <dl className="ct-contact-fields">
            {REPORT_CONTACT_FIELDS.map(({ key, label }) => {
              const value = contactValues[key] ?? context?.client[key] ?? '';
              return (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{fillIn ? <ReportValueInput label={label} value={value} onChange={(text) =>
                    onPatchBlock((current) => ({
                      ...current, value: { ...(current.value as ReportContactDetails | null), [key]: text },
                    }))
                  } /> : <span className="ct-report-value">{value || '\u00a0'}</span>}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      );
    }

    case 'lines': {
      const count = Math.max(1, Math.min(40, Number(block.config.count ?? 4)));
      const previousLines = Array.isArray(block.value) ? block.value : typeof block.value === 'string' ? block.value.split(/\r?\n/) : [];
      return (
        <div className="ct-lined-notes-panel">
          <div className="ct-lined-notes-header">
            {editable ? (
              <input
                type="text"
                value={block.label ?? ''}
                onPointerDown={stopDragFromInput}
                onChange={(e) =>
                  onPatchBlock((cur) => ({ ...cur, label: e.target.value }))
                }
                placeholder="NOTES SECTION TITLE"
                className="ct-inline-input uppercase text-white placeholder:text-white/50"
              />
            ) : (
              <span className="truncate">{block.label || 'Notes'}</span>
            )}
          </div>
          <div className="ct-lined-notes-rows">
            {Array.from({ length: Math.max(count, previousLines.length) }, (_, index) => {
              const value = typeof previousLines[index] === 'string' ? previousLines[index] : '';
              return (
                <div key={index} className="ct-lined-rule">
                  {fillIn ? (
                    <ReportValueInput value={value} label={`${block.label || 'Notes'}, line ${index + 1}`} onChange={(text) => {
                      const lines = Array.from({ length: Math.max(count, previousLines.length) }, (_, i) => previousLines[i] ?? '');
                      lines[index] = text;
                      writeValue(lines);
                    }} />
                  ) : <span className="ct-report-value">{value || '\u00a0'}</span>}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case 'checklist':
      return (
        <ChecklistBlockCanvas
          block={block}
          editable={editable}
          fillIn={fillIn}
          selected={selected}
          onPatchBlock={onPatchBlock}
        />
      );

    case 'table':
      return (
        <TableBlockCanvas
          block={block}
          editable={editable}
          fillIn={fillIn}
          allowRows={fillIn && allowRows}
          selected={selected}
          onPatchBlock={onPatchBlock}
        />
      );

    case 'signature': {
      const signature = (block.value as { name?: string; date?: string | null } | null) ?? {};
      return (
        <div className="ct-signoff-panel">
          <div className="ct-panel-caption">
            {editable ? (
              <input
                type="text"
                value={block.label ?? ''}
                onPointerDown={stopDragFromInput}
                onChange={(e) =>
                  onPatchBlock((cur) => ({ ...cur, label: e.target.value }))
                }
                placeholder="TECHNICIAN AFFIRMATION"
                className="ct-inline-input uppercase"
              />
            ) : (
              <span className="truncate">{block.label || 'Signature'}</span>
            )}
          </div>
          <div className="grid flex-1 grid-cols-2 gap-2 px-2.5 py-1.5 text-[9.5px]">
            <div className="flex flex-col justify-between border-b border-[var(--ct-line-strong)] pb-1">
              <span className="text-[8px] font-bold uppercase tracking-wider text-[var(--ct-ink-muted)]">
                Inspector / Technician Name
              </span>
              {fillIn ? (
                <ReportValueInput label="Inspector / Technician Name" value={signature.name ?? ''}
                  onChange={(name) => writeValue({ ...signature, name })} />
              ) : <span className="ct-report-value">{signature.name || '\u00a0'}</span>}
            </div>
            <div className="flex flex-col justify-between border-b border-[var(--ct-line-strong)] pb-1">
              <span className="text-[8px] font-bold uppercase tracking-wider text-[var(--ct-ink-muted)]">
                Date Signed
              </span>
              {fillIn ? (
                <ReportValueInput label="Date Signed" type="date" value={signature.date ?? ''}
                  onChange={(date) => writeValue({ ...signature, date: date || null })} />
              ) : <span className="ct-report-value">{signature.date || '\u00a0'}</span>}
            </div>
            <div className="col-span-2 flex items-end justify-between border-b border-[var(--ct-ink-secondary)] pb-0.5 pt-1">
              <span className="text-[8px] font-bold uppercase tracking-wider text-[var(--ct-ink-muted)]">
                Authorized Signature
              </span>
              <span className="text-[9px] text-[var(--ct-ink-faint)]">×</span>
            </div>
          </div>
        </div>
      );

    }
    case 'image':
      return (
        <div className="ct-image-block flex h-full w-full flex-col justify-between overflow-hidden rounded border border-dashed border-[var(--ct-line-strong)] bg-[var(--ct-surface-subtle)] p-2">
          <div className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-wider text-[var(--ct-ink-secondary)]">
            {editable ? (
              <input
                type="text"
                value={block.label ?? ''}
                onPointerDown={stopDragFromInput}
                onChange={(e) =>
                  onPatchBlock((cur) => ({ ...cur, label: e.target.value }))
                }
                placeholder="PHOTO / DIAGRAM CAPTION"
                className="ct-inline-input uppercase"
              />
            ) : (
              <span className="truncate">{block.label || 'Photo'}</span>
            )}
            <span className="shrink-0 font-normal text-[var(--ct-ink-faint)]">
              {gridSpanToMm(box.colSpan)}×{gridSpanToMm(box.rowSpan)} mm
            </span>
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center text-[var(--ct-ink-faint)]">
            <ImagePlus className="size-4 opacity-70" />
            <span className="text-[9px]">Photo / Diagram Frame</span>
          </div>
        </div>
      );

    case 'spacer': {
      const showRule = block.config.showRule !== false;
      return (
        <div className="ct-spacer-block flex h-full w-full items-center px-1">
          {showRule ? (
            <div className="h-px w-full border-t border-[var(--ct-line-strong)]" />
          ) : (
            <div className="h-full w-full rounded border border-dashed border-[var(--ct-printable-guide)] opacity-40" />
          )}
        </div>
      );
    }

    default:
      return null;
  }
}

function ReportValueInput({ value, label, placeholder, multiline, type = 'text', onChange }: {
  value: string;
  label: string;
  placeholder?: string;
  multiline?: boolean;
  type?: 'text' | 'date';
  onChange: (value: string) => void;
}) {
  if (multiline) {
    return <textarea className="ct-report-input ct-report-input--multiline" aria-label={label} value={value}
      placeholder={placeholder} onChange={(event) => onChange(event.currentTarget.value)} />;
  }
  return <input className="ct-report-input" aria-label={label} type={type} value={value}
    placeholder={placeholder} onChange={(event) => onChange(event.currentTarget.value)} />;
}

const CHECKLIST_CHOICES = ['pass', 'fail', 'na'] as const;
const CUSTOM_DATE_BOUNDS = { min: '1900-01-01', max: '9999-12-31' };

function ReportChoiceBlock({ block, editing, selected, fillIn, onPatch }: {
  block: Block;
  editing: boolean;
  selected: boolean;
  fillIn: boolean;
  onPatch: CanvasBlockProps['onPatchBlock'];
}) {
  const options = (block.config.options as ChoiceOption[] | undefined) ?? [];
  const rows = choiceRowIds(block);
  const answers = choiceAnswers(block);
  const label = block.label || 'Result';
  const updateGrid = (options: ChoiceOption[], rowIds: string[]) => onPatch((current) => ({
    ...current,
    config: { ...current.config, options, rowIds },
    value: Object.fromEntries(Object.entries(choiceAnswers(current)).filter(([rowId, answer]) =>
      rowIds.includes(rowId) && options.some((option) => option.id === answer))),
  }));
  const choose = (rowId: string, optionId: string | null) => onPatch((current) => {
    const value = { ...choiceAnswers(current) };
    if (optionId === null) delete value[rowId];
    else value[rowId] = optionId;
    return { ...current, value };
  });
  return (
    <div className="ct-choice-panel">
      <div className="ct-panel-caption">
        {editing ? <input className="ct-inline-input" aria-label="Question title" value={block.label ?? ''}
          onPointerDown={(event) => event.stopPropagation()} onChange={(event) => {
            const label = event.currentTarget.value;
            onPatch((current) => ({ ...current, label }));
          }} /> : <span>{label}</span>}
        {editing && selected && <div className="ct-choice-actions" onPointerDown={(event) => event.stopPropagation()}>
          <button type="button" className="ct-report-action"
            onClick={() => updateGrid([...options, { id: newBlockId(), label: `Option ${options.length + 1}` }], rows)}>
            Add option
          </button>
          <button type="button" className="ct-report-action" onClick={() => updateGrid(options, [...rows, newBlockId()])}>
            Add row
          </button>
          {rows.length > 1 && <button type="button" className="ct-report-action"
            title="Remove the last choice row" onClick={() => updateGrid(options, rows.slice(0, -1))}>Remove row</button>}
        </div>}
      </div>
      <div className="ct-choice-table-body">
        <table className="ct-choice-table" aria-label={label}>
          <thead><tr>{options.map((option, index) => <th key={option.id} scope="col">
            <div className="ct-choice-label">
              {editing ? <input className="ct-inline-input" aria-label={`Option ${index + 1} label`} value={option.label}
                onPointerDown={(event) => event.stopPropagation()} onChange={(event) => {
                  const label = event.currentTarget.value;
                  updateGrid(options.map((item) => item.id === option.id ? { ...item, label } : item), rows);
                }} /> : <span>{option.label}</span>}
              {editing && selected && options.length > 2 && <button type="button" aria-label={`Remove option ${index + 1}`}
                className="ct-choice-remove" onPointerDown={(event) => event.stopPropagation()}
                onClick={() => updateGrid(options.filter((item) => item.id !== option.id), rows)}><X className="size-3" /></button>}
            </div>
          </th>)}</tr></thead>
          <tbody>{rows.map((rowId, index) => <tr key={rowId}>{options.map((option) =>
            <td key={option.id}>
              {fillIn ? <label className="ct-choice-mark">
                <input type="radio" className="ct-report-choice" name={`${block.id}-${rowId}`} value={option.id}
                  aria-label={rows.length > 1 ? `Row ${index + 1}: ${option.label}` : option.label}
                  checked={answers[rowId] === option.id} onChange={() => choose(rowId, option.id)}
                  onClick={() => { if (answers[rowId] === option.id) choose(rowId, null); }} />
              </label> : <span className="ct-choice-mark"><FormCheckGlyph className="ct-report-choice-glyph"
                checked={answers[rowId] === option.id} /></span>}
            </td>,
          )}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function ChecklistBlockCanvas({
  block,
  editable,
  fillIn,
  selected,
  onPatchBlock,
}: {
  block: Block;
  editable: boolean;
  fillIn: boolean;
  selected: boolean;
  onPatchBlock: (updater: (current: Block) => Block) => void;
}) {
  const items = ((block.config.items as ChecklistItem[] | undefined) ?? []);
  const choiceStyle = block.config.choiceStyle === 'yesNo' ? 'yesNo' : 'passFail';
  const colYes = choiceStyle === 'yesNo' ? 'YES' : 'PASS';
  const colNo = choiceStyle === 'yesNo' ? 'NO' : 'FAIL';
  const labels = [colYes, colNo, 'N/A'];
  const values = (block.value as Record<string, string | null> | null) ?? {};
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const stopDrag = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

  const updateItemLabel = (id: string, label: string) => {
    onPatchBlock((cur) => {
      const curItems = (cur.config.items as ChecklistItem[] | undefined) ?? [];
      return {
        ...cur,
        config: {
          ...cur.config,
          items: curItems.map((it) => (it.id === id ? { ...it, label } : it)),
        },
      };
    });
  };

  const insertItemAfter = (afterIndex: number) => {
    const nextId = newBlockId();
    onPatchBlock((cur) => {
      const curItems = [...((cur.config.items as ChecklistItem[] | undefined) ?? [])];
      curItems.splice(afterIndex + 1, 0, {
        id: nextId,
        label: `Checklist item ${curItems.length + 1}`,
      });
      return { ...cur, config: { ...cur.config, items: curItems } };
    });
    window.requestAnimationFrame(() => {
      const el = inputRefs.current[nextId];
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const removeItem = (id: string) => {
    onPatchBlock((cur) => {
      const curItems = (cur.config.items as ChecklistItem[] | undefined) ?? [];
      if (curItems.length <= 1) return cur;
      return {
        ...cur,
        config: {
          ...cur.config,
          items: curItems.filter((it) => it.id !== id),
        },
      };
    });
  };

  return (
    <div className="ct-checklist-panel">
      <div className="ct-panel-caption">
        {editable ? (
          <input
            type="text"
            value={block.label ?? ''}
            onPointerDown={stopDrag}
            onChange={(e) =>
              onPatchBlock((cur) => ({ ...cur, label: e.target.value }))
            }
            placeholder="CHECKLIST TITLE"
            className="ct-inline-input uppercase"
          />
        ) : (
          <span className="truncate">{block.label || 'Checklist'}</span>
        )}

        {editable && selected && (
          <button
            type="button"
            onPointerDown={stopDrag}
            onClick={() => insertItemAfter(items.length - 1)}
            className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#f97316]/20 px-1.5 py-0.5 text-[8.5px] font-bold text-[#f97316] hover:bg-[#f97316]/30"
          >
            <Plus className="size-2.5" />
            Item
          </button>
        )}
        {fillIn && items.length > 0 && (
          <button className="ct-report-action" type="button" onClick={() =>
            onPatchBlock((current) => ({ ...current, value: Object.fromEntries(items.map(({ id }) => [id, 'na'])) }))
          }>Mark all N/A</button>
        )}
      </div>

      <div className="ct-report-table-body">
        <table className="ct-report-table">
          <thead>
            <tr>
              <th className="ct-report-th w-[26px] text-center">#</th>
              <th className="ct-report-th text-left">Inspection / Verification Item</th>
              <th className="ct-report-th ct-report-th--pass w-[36px]">{colYes}</th>
              <th className="ct-report-th ct-report-th--fail w-[36px]">{colNo}</th>
              <th className="ct-report-th ct-report-th--na w-[36px]">N/A</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => (
              <tr key={item.id} className="group">
                <td className="ct-report-td text-center text-[9.5px] font-semibold text-[var(--ct-ink-muted)]">
                  {idx + 1}
                </td>
                <td className="ct-report-td">
                  <div className="flex items-center gap-1">
                    {editable ? (
                      <input
                        ref={(el) => {
                          inputRefs.current[item.id] = el;
                        }}
                        type="text"
                        value={item.label}
                        onPointerDown={stopDrag}
                        onChange={(e) => updateItemLabel(item.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            insertItemAfter(idx);
                          } else if (
                            e.key === 'Backspace' &&
                            item.label === '' &&
                            items.length > 1
                          ) {
                            e.preventDefault();
                            removeItem(item.id);
                          }
                        }}
                        className="ct-inline-input text-[10px]"
                      />
                    ) : (
                      <span className="ct-report-value">{item.label}</span>
                    )}
                    {editable && selected && items.length > 1 && (
                      <button
                        type="button"
                        onPointerDown={stopDrag}
                        onClick={() => removeItem(item.id)}
                        title="Remove checklist line"
                        className="shrink-0 rounded p-0.5 text-[var(--ct-ink-faint)] opacity-0 transition-opacity group-hover:opacity-100 hover:text-red-400"
                      >
                        <X className="size-2.5" />
                      </button>
                    )}
                  </div>
                </td>
                {CHECKLIST_CHOICES.map((choice, index) => (
                  <td key={choice} className="ct-report-td text-center">
                    {fillIn ? (
                      <input type="radio" className="ct-report-choice" name={`${block.id}-${item.id}`}
                        aria-label={`${item.label}: ${labels[index]}`} checked={values[item.id] === choice}
                        onChange={() => onPatchBlock((current) => ({
                          ...current, value: { ...(current.value as Record<string, string> | null), [item.id]: choice },
                        }))} />
                    ) : <FormCheckGlyph className="ct-report-choice-glyph" checked={values[item.id] === choice} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TableBlockCanvas({
  block,
  editable,
  fillIn,
  allowRows,
  selected,
  onPatchBlock,
}: {
  block: Block;
  editable: boolean;
  fillIn: boolean;
  allowRows: boolean;
  selected: boolean;
  onPatchBlock: (updater: (current: Block) => Block) => void;
}) {
  const columns = (block.config.columns as TableColumn[] | undefined) ?? [];
  const tableVal = readTableValue(block.value);
  const rows = tableVal.rows;
  const isDanger = block.config.accent === 'danger';

  const totalColWeight = Math.max(
    1,
    columns.reduce((sum, col) => sum + (col.width ?? DEFAULT_TABLE_COL_WIDTH), 0),
  );

  const stopDrag = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

  const updateColTitle = (key: string, title: string) => {
    onPatchBlock((cur) => {
      const curCols = (cur.config.columns as TableColumn[] | undefined) ?? [];
      return {
        ...cur,
        config: {
          ...cur.config,
          columns: curCols.map((c) => (c.key === key ? { ...c, title } : c)),
        },
      };
    });
  };

  const addColumn = () => {
    onPatchBlock((cur) => {
      const curCols = [...((cur.config.columns as TableColumn[] | undefined) ?? [])];
      const nextKey = `col_${newBlockId().slice(0, 6)}`;
      curCols.push({
        key: nextKey,
        title: `Column ${curCols.length + 1}`,
        width: DEFAULT_TABLE_COL_WIDTH,
      });
      const val = readTableValue(cur.value);
      const nextRows = val.rows.map((r) => ({ ...r, [nextKey]: '' }));
      return {
        ...cur,
        config: { ...cur.config, columns: curCols },
        value: { ...val, rows: nextRows },
      };
    });
  };

  const removeColumn = (key: string) => {
    onPatchBlock((cur) => {
      const curCols = (cur.config.columns as TableColumn[] | undefined) ?? [];
      if (curCols.length <= 1) return cur;
      const filtered = curCols.filter((c) => c.key !== key);
      const val = readTableValue(cur.value);
      const nextRows = val.rows.map((r) => {
        const copy = { ...r };
        delete copy[key];
        return copy;
      });
      return {
        ...cur,
        config: { ...cur.config, columns: filtered },
        value: { ...val, rows: nextRows },
      };
    });
  };

  const addStarterRow = () => {
    onPatchBlock((cur) => {
      const curCols = (cur.config.columns as TableColumn[] | undefined) ?? [];
      const val = readTableValue(cur.value);
      const emptyRow: Record<string, string> = {};
      for (const c of curCols) emptyRow[c.key] = '';
      return {
        ...cur,
        value: {
          rows: [...val.rows, emptyRow],
          rowHeights: [...(val.rowHeights ?? []), DEFAULT_TABLE_ROW_HEIGHT],
        },
      };
    });
  };

  const removeStarterRow = (rowIndex: number) => {
    onPatchBlock((cur) => {
      const val = readTableValue(cur.value);
      return {
        ...cur,
        value: {
          rows: val.rows.filter((_, idx) => idx !== rowIndex),
          rowHeights: (val.rowHeights ?? []).filter((_, idx) => idx !== rowIndex),
        },
      };
    });
  };

  const updateStarterCell = (rowIndex: number, colKey: string, text: string) => {
    onPatchBlock((cur) => {
      const val = readTableValue(cur.value);
      const nextRows = val.rows.map((r, idx) =>
        idx === rowIndex ? { ...r, [colKey]: text } : r,
      );
      return {
        ...cur,
        value: { ...val, rows: nextRows },
      };
    });
  };

  return (
    <div className="ct-data-table-panel">
      <div className={cn('ct-panel-caption', isDanger && 'ct-panel-caption--danger')}>
        {editable ? (
          <input
            type="text"
            value={block.label ?? ''}
            onPointerDown={stopDrag}
            onChange={(e) =>
              onPatchBlock((cur) => ({ ...cur, label: e.target.value }))
            }
            placeholder="TABLE TITLE"
            className="ct-inline-input uppercase"
          />
        ) : (
          <span className="truncate">{block.label || 'Table'}</span>
        )}

        {((editable && selected) || allowRows) && (
          <div className="flex shrink-0 items-center gap-1">
            {editable && <button
              type="button"
              onPointerDown={stopDrag}
              onClick={addColumn}
              className="inline-flex items-center gap-0.5 rounded bg-[#f97316]/20 px-1.5 py-0.5 text-[8.5px] font-bold text-[#f97316] hover:bg-[#f97316]/30"
            >
              <Plus className="size-2.5" />
              Col
            </button>}
            <button
              type="button"
              onPointerDown={stopDrag}
              onClick={addStarterRow}
              aria-label="Add table row"
              className="inline-flex items-center gap-0.5 rounded bg-[#f97316]/20 px-1.5 py-0.5 text-[8.5px] font-bold text-[#f97316] hover:bg-[#f97316]/30"
            >
              <Plus className="size-2.5" />
              Row
            </button>
          </div>
        )}
      </div>

      <div className="ct-report-table-body">
        <table className="ct-report-table">
          <colgroup>
            {columns.map((col) => {
              const pct = ((col.width ?? DEFAULT_TABLE_COL_WIDTH) / totalColWeight) * 100;
              return <col key={col.key} style={{ width: `${pct.toFixed(2)}%` }} />;
            })}
          </colgroup>
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key} className="ct-report-th group text-left">
                  <div className="flex items-center gap-0.5">
                    {editable ? (
                      <input
                        type="text"
                        value={col.title}
                        onPointerDown={stopDrag}
                        onChange={(e) => updateColTitle(col.key, e.target.value)}
                        className="ct-inline-input font-bold uppercase"
                      />
                    ) : (
                      <span className="ct-report-value">{col.title}</span>
                    )}
                    {editable && selected && columns.length > 1 && (
                      <button
                        type="button"
                        onPointerDown={stopDrag}
                        onClick={() => removeColumn(col.key)}
                        title="Remove column"
                        className="shrink-0 rounded p-0.5 text-[var(--ct-ink-faint)] opacity-0 transition-opacity group-hover:opacity-100 hover:text-red-400"
                      >
                        <X className="size-2.5" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(1, columns.length)}
                  className="ct-report-td py-2 text-center text-[9.5px] italic text-[var(--ct-ink-faint)]"
                >
                  Dynamic table — rows added during inspection (or click + Row for starter rows)
                </td>
              </tr>
            ) : (
              rows.map((row, rowIdx) => (
                <tr key={rowIdx} className="group/row">
                  {columns.map((col, colIdx) => (
                    <td key={col.key} className="ct-report-td relative">
                      <div className="flex items-center gap-0.5">
                        {editable ? (
                          <input
                            type="text"
                            value={row[col.key] ?? ''}
                            onPointerDown={stopDrag}
                            onChange={(e) =>
                              updateStarterCell(rowIdx, col.key, e.target.value)
                            }
                            placeholder="—"
                            className="ct-inline-input text-[9.5px] placeholder:text-[var(--ct-ink-faint)]/60"
                          />
                        ) : fillIn ? (
                          <ReportValueInput label={`${col.title}, row ${rowIdx + 1}`} value={row[col.key] ?? ''}
                            onChange={(text) => updateStarterCell(rowIdx, col.key, text)} />
                        ) : (
                          <span className="ct-report-value">{row[col.key] || '\u00a0'}</span>
                        )}
                        {((editable && selected) || allowRows) &&
                          colIdx === columns.length - 1 && (
                            <button
                              type="button"
                              onPointerDown={stopDrag}
                              onClick={() => removeStarterRow(rowIdx)}
                              title="Remove table row"
                              className="shrink-0 rounded p-0.5 text-[var(--ct-ink-faint)] opacity-0 transition-opacity group-hover/row:opacity-100 hover:text-red-400"
                            >
                              <X className="size-2.5" />
                            </button>
                          )}
                      </div>
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Copy, FileDown, Undo2, Users } from 'lucide-react';

import { CADENCE_PRESETS, cadenceLabel, type CadencePreset } from '../../../shared/cadence';

import type { Block, BlockPath, Document, DocumentContext } from '../../../shared/document';

import { setBlockValue, updateBlock } from '../../../shared/document';

import type { Inspection, InspectionStatus } from '../../../shared/inspection';
import { formatDateTimeCompact } from '../../../shared/dates';
import { isFormInspectionDocument, isBlockDocument } from '../../../shared/form';
import type { Client } from '../../../shared/types';

import { BlockFillIn } from './BlockFillIn';
import { FormInspectionEditor } from './FormInspectionEditor';
import { ReassignClientDialog } from './ReassignClientDialog';
import { useRegisterDocumentOutline } from './DocumentOutlineContext';
import { useDocumentAutosave } from './useDocumentAutosave';
import { useDocumentUndoHotkey, useDocumentUndoStack } from './useDocumentUndoStack';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { LoadingOverlay, PdfExportOverlay } from '../../components/LoadingOverlay';
import { CustomReportEditor } from '../customTemplates/CustomReportPages';
import { computePageGeometry, getPageOrientation, growReportBlock, hasCustomReportGrid } from '../customTemplates/pageModel';

const compactInputCls =
  'w-full min-w-0 rounded border border-white/10 bg-neutral-950 px-2 py-1 text-xs text-neutral-100 outline-none focus:border-flame-500';

type BlockEditorSnapshot = {
  title: string;
  status: InspectionStatus;
  inspector: string;
  inspectedAt: string;
  projectNumber: string;
  cadence: CadencePreset;
  document: Document;
};



export function InspectionEditor({
  inspection,
  onSaved,
  onBack,
  metaPinned,
  onToggleMetaPin,
}: {
  inspection: Inspection;
  onSaved: (inspection: Inspection) => void;
  onBack: () => void;
  metaPinned?: boolean;
  onToggleMetaPin?: () => void;
}) {
  if (isFormInspectionDocument(inspection.document)) {
    return (
      <FormInspectionEditor
        key={inspection.id}
        inspection={inspection}
        onSaved={onSaved}
        onBack={onBack}
        metaPinned={metaPinned}
        onToggleMetaPin={onToggleMetaPin}
      />
    );
  }
  return (
    <BlockInspectionEditor key={inspection.id} inspection={inspection} onSaved={onSaved} onBack={onBack} />
  );
}

function BlockInspectionEditor(props: {
  inspection: Inspection;
  onSaved: (inspection: Inspection) => void;
  onBack: () => void;
}) {
  if (!isBlockDocument(props.inspection.document)) {
    return <p className="text-sm text-red-300">Invalid block inspection document.</p>;
  }
  return (
    <BlockInspectionEditorInner
      {...props}
      blockDocument={props.inspection.document}
    />
  );
}

function BlockInspectionEditorInner({
  inspection,
  blockDocument,
  onSaved,
}: {
  inspection: Inspection;
  blockDocument: Document;
  onSaved: (inspection: Inspection) => void;
  onBack: () => void;
}) {
  const [title, setTitle] = useState(inspection.title);

  const [status, setStatus] = useState<InspectionStatus>(inspection.status);

  const [inspector, setInspector] = useState(inspection.inspector);

  const [inspectedAt, setInspectedAt] = useState(inspection.inspectedAt ?? '');

  const [projectNumber, setProjectNumber] = useState(inspection.projectNumber ?? '');

  const [cadence, setCadence] = useState(

    (CADENCE_PRESETS.some((p) => p.id === inspection.cadence)

      ? inspection.cadence

      : 'annual') as CadencePreset,

  );

  const [document, setDocument] = useState<Document>(blockDocument);
  const [context, setContext] = useState<DocumentContext | null>(null);
  const hasGrid = hasCustomReportGrid(document);

  useEffect(() => {
    if (!hasGrid) return;
    let active = true;
    void window.blazeaudit.inspections.resolveContext(inspection.id).then(
      (next) => { if (active) setContext(next); },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not load report details.');
      },
    );
    return () => { active = false; };
  }, [hasGrid, inspection.id, inspection.clientId]);

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const [exportingPdf, setExportingPdf] = useState(false);

  const [pdfMessage, setPdfMessage] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const [isDirty, setIsDirty] = useState(false);

  const [pendingDuplicate, setPendingDuplicate] = useState(false);

  const [duplicating, setDuplicating] = useState(false);

  const [reassignOpen, setReassignOpen] = useState(false);

  const [reassignClients, setReassignClients] = useState<Client[]>([]);

  const [reassigning, setReassigning] = useState(false);

  const inspectionIdRef = useRef(inspection.id);

  const snapshotRef = useRef<BlockEditorSnapshot>({
    title,
    status,
    inspector,
    inspectedAt,
    projectNumber,
    cadence,
    document,
  });
  snapshotRef.current = {
    title,
    status,
    inspector,
    inspectedAt,
    projectNumber,
    cadence,
    document,
  };

  const { canUndo, push: pushUndo, undo: popUndo, clear: clearUndo } =
    useDocumentUndoStack<BlockEditorSnapshot>();

  const recordUndo = useCallback(
    (coalesceKey?: string) => {
      pushUndo(snapshotRef.current, coalesceKey);
    },
    [pushUndo],
  );

  const applyUndo = useCallback(() => {
    const prev = popUndo();
    if (!prev) return;
    setTitle(prev.title);
    setStatus(prev.status);
    setInspector(prev.inspector);
    setInspectedAt(prev.inspectedAt);
    setProjectNumber(prev.projectNumber);
    setCadence(prev.cadence);
    setDocument(prev.document);
    setIsDirty(true);
    setSaveState((s) => (s === 'saved' || s === 'error' ? 'idle' : s));
  }, [popUndo]);

  useDocumentUndoHotkey(canUndo, applyUndo);

  useEffect(() => {

    const isNewInspection = inspectionIdRef.current !== inspection.id;

    inspectionIdRef.current = inspection.id;

    if (!isNewInspection && isDirty) return;

    clearUndo();

    setTitle(inspection.title);

    setStatus(inspection.status);

    setInspector(inspection.inspector);

    setInspectedAt(inspection.inspectedAt ?? '');

    setProjectNumber(inspection.projectNumber ?? '');

    setCadence(

      (CADENCE_PRESETS.some((p) => p.id === inspection.cadence)

        ? inspection.cadence

        : 'annual') as CadencePreset,

    );

    setDocument(blockDocument);

  }, [inspection.id, inspection.updatedAt, blockDocument, inspection.title, inspection.status, inspection.inspector, inspection.inspectedAt, inspection.projectNumber, inspection.cadence]);



  const buildPayload = useCallback(

    (overrides?: { status?: InspectionStatus }) => {

      const effectiveStatus = overrides?.status ?? status;

      const nextDocument: Document = {

        ...document,

        meta: {

          ...document.meta,

          title,

          clientId: inspection.clientId,

          inspectionDate: inspectedAt || null,

          inspectionType: document.meta.inspectionType,

        },

      };

      return {

        title: title.trim(),

        status: effectiveStatus,

        inspector: inspector.trim(),

        document: nextDocument,

        inspectedAt: inspectedAt || null,

        projectNumber: projectNumber.trim(),

        cadence,

      };

    },

    [title, status, inspector, inspectedAt, projectNumber, cadence, document, inspection.clientId],

  );



  const save = useCallback(

    async (overrides?: { status?: InspectionStatus }): Promise<boolean> => {

      const payload = buildPayload(overrides);

      if (!payload.title) {

        setSaveState('error');

        setError('Title is required.');

        return false;

      }

      setSaveState('saving');

      setError(null);

      try {

        const saved = await window.blazeaudit.inspections.update(inspection.id, {

          title: payload.title,

          status: payload.status,

          inspector: payload.inspector,

          document: payload.document,

          inspectedAt: payload.inspectedAt,

          projectNumber: payload.projectNumber,

          cadence: payload.cadence,

        });

        setIsDirty(false);

        setSaveState('saved');

        setStatus(saved.status);

        onSaved(saved);

        return true;

      } catch (e) {

        setSaveState('error');

        setError(e instanceof Error ? e.message : 'Save failed.');

        return false;

      }

    },

    [buildPayload, inspection.id, onSaved],

  );

  const confirmDuplicate = useCallback(async () => {
    setPendingDuplicate(false);
    setDuplicating(true);
    setError(null);
    try {
      if (isDirty) {
        const ok = await save();
        if (!ok) return;
      }
      const created = await window.blazeaudit.inspections.duplicate(inspection.id);
      onSaved(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to duplicate report.');
    } finally {
      setDuplicating(false);
    }
  }, [inspection.id, isDirty, onSaved, save]);

  const openReassign = useCallback(async () => {
    setError(null);
    try {
      setReassignClients(await window.blazeaudit.clients.list());
      setReassignOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load clients.');
    }
  }, []);

  const confirmReassign = useCallback(
    async (clientId: string) => {
      setReassigning(true);
      setError(null);
      try {
        if (isDirty) {
          const ok = await save();
          if (!ok) throw new Error('Save failed before reassign.');
        }
        const updated = await window.blazeaudit.inspections.reassign(inspection.id, clientId);
        setDocument((prev) =>
          prev.meta.clientId === updated.clientId
            ? prev
            : { ...prev, meta: { ...prev.meta, clientId: updated.clientId } },
        );
        setReassignOpen(false);
        onSaved(updated);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to reassign document.');
        throw e;
      } finally {
        setReassigning(false);
      }
    },
    [inspection.id, isDirty, onSaved, save],
  );

  useDocumentAutosave(
    () => {
      void save();
    },
    isDirty,
    saveState === 'saving',
    inspection.id,
  );

  const markDirty = useCallback(() => {

    setIsDirty(true);

    setSaveState((prev) => (prev === 'saved' || prev === 'error' ? 'idle' : prev));

  }, []);



  const handleValueChange = useCallback((path: BlockPath, value: unknown) => {

    recordUndo(`block:${path.join('.')}`);

    setDocument((prev) => ({ ...prev, blocks: setBlockValue(prev.blocks, path, value) }));

    markDirty();

  }, [markDirty, recordUndo]);



  const handlePatchBlocks = useCallback((mutator: (blocks: Block[]) => Block[]) => {

    recordUndo();

    setDocument((prev) => ({ ...prev, blocks: mutator(prev.blocks) }));

    markDirty();

  }, [markDirty, recordUndo]);

  const handlePatchReportBlock = useCallback((path: BlockPath, updater: (block: Block) => Block) => {
    const pages = snapshotRef.current.document.blocks;
    const page = pages[path[0]];
    const block = page?.children?.[path[1]];
    if (!page || !block) return;
    const geometry = computePageGeometry(getPageOrientation(page));
    const next = growReportBlock(block, updater(block), page.children ?? [], geometry);
    if (!next) {
      setError('This table has no room for another row on the page.');
      return;
    }
    recordUndo(`block:${path.join('.')}`);
    setDocument((previous) => ({
      ...previous,
      blocks: next.config === block.config
        ? setBlockValue(previous.blocks, path, next.value)
        : updateBlock(previous.blocks, path, next),
    }));
    markDirty();
  }, [markDirty, recordUndo]);



  useRegisterDocumentOutline(document.blocks);



  const toggleStatus = async () => {

    const next: InspectionStatus = status === 'complete' ? 'draft' : 'complete';

    setStatus(next);

    await save({ status: next });

  };



  const pdfExportRunRef = useRef(0);

  const cancelPdfExport = useCallback(() => {
    pdfExportRunRef.current += 1;
    setExportingPdf(false);
    void window.blazeaudit.inspections.cancelPdfExport();
  }, []);

  const exportPdf = async () => {
    setPdfMessage(null);
    setError(null);

    const targetPath = await window.blazeaudit.inspections.pickPdfPath(inspection.id);
    if (!targetPath) return;

    const runId = pdfExportRunRef.current + 1;
    pdfExportRunRef.current = runId;

    flushSync(() => {
      setExportingPdf(true);
    });

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

    try {
      if (!await save() || pdfExportRunRef.current !== runId) return;
      const payload = buildPayload();
      let html: string | undefined;
      if (hasCustomReportGrid(payload.document)) {
        const [{ buildCustomReportPrintHtml }, reportContext] = await Promise.all([
          import('../customTemplates/buildCustomReportPrintHtml'),
          window.blazeaudit.inspections.resolveContext(inspection.id),
        ]);
        html = await buildCustomReportPrintHtml(payload.document, reportContext);
      }
      if (pdfExportRunRef.current !== runId) return;
      const result = await window.blazeaudit.inspections.exportPdf(
        inspection.id,
        html,
        targetPath,
      );
      if (pdfExportRunRef.current !== runId) return;

      if (result.saved) {
        setPdfMessage(`PDF saved to ${result.filePath}`);
      }
    } catch (e) {
      if (pdfExportRunRef.current !== runId) return;
      setError(e instanceof Error ? e.message : 'PDF export failed.');
    } finally {
      if (pdfExportRunRef.current === runId) {
        setExportingPdf(false);
      }
    }
  };



  return (

    <div className="relative flex h-full min-h-0 flex-col gap-2">

      {exportingPdf ? (
        <PdfExportOverlay label="Creating PDF..." onCancel={cancelPdfExport} />
      ) : null}
      {duplicating ? <LoadingOverlay label="Duplicating report…" /> : null}
      {reassigning ? <LoadingOverlay label="Reassigning…" /> : null}
      {pendingDuplicate ? (
        <ConfirmDialog
          title="Duplicate report?"
          icon={Copy}
          confirmLabel="Duplicate"
          onCancel={() => setPendingDuplicate(false)}
          onConfirm={() => void confirmDuplicate()}
        >
          <p>
            Create a copy of this report with today&apos;s date and{' '}
            <span className="font-medium text-[var(--ba-text-primary)]">- duplicate</span> added to
            the name.
          </p>
          <p>All other content stays the same.</p>
        </ConfirmDialog>
      ) : null}
      {reassignOpen ? (
        <ReassignClientDialog
          clients={reassignClients}
          currentClientId={inspection.clientId}
          documentTitle={title}
          onClose={() => setReassignOpen(false)}
          onReassign={confirmReassign}
        />
      ) : null}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">

        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-neutral-500">

          <button
            type="button"
            disabled={duplicating || reassigning || saveState === 'saving'}
            onClick={() => setPendingDuplicate(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-flame-500/30 bg-flame-500/10 px-2.5 py-1 text-xs text-flame-300 hover:bg-flame-500/20 disabled:opacity-50"
            title="Create a copy of this report with today's date"
          >
            <Copy className="size-3.5" />
            Duplicate Report
          </button>
          <button
            type="button"
            disabled={duplicating || reassigning || saveState === 'saving'}
            onClick={() => void openReassign()}
            className="inline-flex items-center gap-1.5 rounded-md border border-flame-500/30 bg-flame-500/10 px-2.5 py-1 text-xs text-flame-300 hover:bg-flame-500/20 disabled:opacity-50"
            title="Assign this report to a different client. Address and other form fields stay as written."
          >
            <Users className="size-3.5" />
            Change Client
          </button>

          <span

            className={

              status === 'complete'

                ? 'rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300'

                : 'rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-300'

            }

          >

            {status === 'complete' ? 'Complete' : 'Draft'}

          </span>

          <span>

            {saveState === 'saving'

              ? 'Saving…'

              : saveState === 'saved'

                ? 'Saved'

                : saveState === 'error'

                  ? 'Save error'

                  : isDirty

                    ? 'Unsaved changes'

                    : 'All changes saved'}

          </span>

          {inspection.templateName && <span className="truncate">From {inspection.templateName}</span>}

        </div>

        <div className="flex shrink-0 gap-1.5">

          <button

            type="button"

            disabled={!canUndo}

            onClick={applyUndo}

            title="Undo last change (Ctrl+Z)"

            className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/5 disabled:opacity-50"

          >

            <Undo2 className="size-3.5" />

            Undo

          </button>

          <button

            type="button"

            onClick={() => void save()}

            className="rounded-md border border-white/10 px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/5"

          >

            Save now

          </button>

          <button

            type="button"

            disabled={exportingPdf || saveState === 'saving'}

            onClick={() => void exportPdf()}

            className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/5 disabled:opacity-50"

          >

            <FileDown className="size-3.5" />

            {exportingPdf ? 'Exporting…' : 'Save as PDF'}

          </button>

          <button

            type="button"

            onClick={() => void toggleStatus()}

            className="rounded-md bg-flame-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-flame-600"

          >

            {status === 'complete' ? 'Reopen as draft' : 'Mark complete'}

          </button>

        </div>

      </div>



      {error && (

        <div className="shrink-0 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-300">

          {error}

        </div>

      )}

      {pdfMessage && (

        <div className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-200">

          {pdfMessage}

        </div>

      )}



      <div className="shrink-0 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2">

        <div className="grid grid-cols-2 gap-x-3 gap-y-2 md:grid-cols-4 lg:grid-cols-6">

          <HeaderField label="Title" className="col-span-2 md:col-span-2 lg:col-span-2">

            <input

              className={compactInputCls}

              value={title}

              onChange={(e) => {

                recordUndo('meta:title');

                setTitle(e.target.value);

                markDirty();

              }}

            />

          </HeaderField>

          <HeaderField label="Client">

            <p

              className="truncate rounded border border-white/5 bg-neutral-950/60 px-2 py-1 text-xs text-neutral-300"

              title={inspection.clientName}

            >

              {inspection.clientName}

            </p>

          </HeaderField>

          <HeaderField label="Type">

            <p

              className="truncate rounded border border-white/5 bg-neutral-950/60 px-2 py-1 text-xs text-neutral-400"

              title={document.meta.inspectionType}

            >

              {document.meta.inspectionType || '—'}

            </p>

          </HeaderField>

          <HeaderField label="Inspector">

            <input

              className={compactInputCls}

              value={inspector}

              onChange={(e) => {

                recordUndo('meta:inspector');

                setInspector(e.target.value);

                markDirty();

              }}

            />

          </HeaderField>

          <HeaderField label="Date">

            <input

              className={compactInputCls}

              type="date"

              value={inspectedAt}

              onChange={(e) => {

                recordUndo('meta:inspectedAt');

                setInspectedAt(e.target.value);

                markDirty();

              }}

            />

          </HeaderField>

          <HeaderField label="Project Number">

            <input

              className={compactInputCls}

              type="text"

              value={projectNumber}

              onChange={(e) => {

                recordUndo('meta:projectNumber');

                setProjectNumber(e.target.value);

                markDirty();

              }}

              placeholder="—"

            />

          </HeaderField>

          <HeaderField label="Modified">

            <p

              className="truncate rounded border border-white/5 bg-neutral-950/60 px-2 py-1 text-xs tabular-nums text-neutral-400"

              title={inspection.updatedAt}

            >

              {formatDateTimeCompact(inspection.updatedAt)}

            </p>

          </HeaderField>

          <HeaderField label={`Cadence · ${cadenceLabel(cadence)}`}>

            <select

              className={compactInputCls}

              value={cadence}

              onChange={(e) => {

                recordUndo('meta:cadence');

                setCadence(e.target.value as CadencePreset);

                markDirty();

              }}

            >

              {CADENCE_PRESETS.map((preset) => (

                <option key={preset.id} value={preset.id}>

                  {preset.label}

                </option>

              ))}

            </select>

          </HeaderField>

        </div>

      </div>



      <div className="min-h-0 min-w-0 flex-1 overflow-auto pr-1">
        {hasGrid ? (
          <CustomReportEditor
            document={document}
            title={title}
            allowRows={status === 'draft'}
            context={context && { ...context, inspection: { ...context.inspection, inspectedAt: inspectedAt || null } }}
            onPatchBlock={handlePatchReportBlock}
          />
        ) : (
          <BlockFillIn blocks={document.blocks} onValueChange={handleValueChange}
            onPatchBlocks={handlePatchBlocks} canEditStructure={status === 'draft'} />
        )}
      </div>

    </div>

  );

}



function HeaderField({

  label,

  children,

  className,

}: {

  label: string;

  children: ReactNode;

  className?: string;

}) {

  return (

    <label className={`block min-w-0 ${className ?? ''}`}>

      <span className="mb-0.5 block text-[11px] font-bold text-neutral-500">{label}</span>

      {children}

    </label>

  );

}



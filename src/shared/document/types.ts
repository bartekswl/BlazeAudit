// Document / block model shared across main and renderer (see DATA_MODEL.md §2).

export const DOCUMENT_SCHEMA_VERSION = 1;

export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'textField'
  | 'choice'
  | 'checkbox'
  | 'radio'
  | 'contactDetails'
  | 'lines'
  | 'checklist'
  | 'table'
  | 'signature'
  | 'section'
  | 'spacer'
  | 'image';

export interface TableColumn {
  key: string;
  title: string;
  /** Column width in pixels (optional; defaults in the UI). */
  width?: number;
}

/** Table fill-in payload (`block.value` for type `table`). */
export interface TableValue {
  rows: Record<string, string>[];
  /** Per-row height in pixels, aligned with `rows` indices. */
  rowHeights?: number[];
}

export interface ChecklistItem {
  id: string;
  label: string;
}

export interface ChoiceOption {
  id: string;
  label: string;
}

export const REPORT_CONTACT_FIELDS = [
  { key: 'contactName', label: 'Contact Person' },
  { key: 'phone', label: 'Contact Phone' },
  { key: 'ownerManagerName', label: 'Owner / Property Manager' },
  { key: 'ownerManagerPhone', label: 'Owner Phone' },
  { key: 'signalReceivingCenterName', label: 'Fire Signal Receiving Centre' },
  { key: 'signalReceivingCenterPhone', label: 'Receiving Centre Phone' },
] as const;

export type ReportContactDetails = Partial<Record<(typeof REPORT_CONTACT_FIELDS)[number]['key'], string>>;

export interface DocumentMeta {
  title: string;
  clientId: string | null;
  inspectionType: string;
  inspectionDate: string | null;
  branding?: { company?: string };
}

export interface Block {
  id: string;
  type: BlockType;
  label?: string;
  config: Record<string, unknown>;
  value: unknown;
  children?: Block[];
}

export interface Document {
  schemaVersion: number;
  meta: DocumentMeta;
  blocks: Block[];
}

export interface Template {
  id: string;
  name: string;
  description: string;
  document: Document;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type TemplateKind = 'builtin' | 'custom';

/** Pointer to a row in either template table — use for cross-type resolution. */
export interface TemplateRef {
  kind: TemplateKind;
  id: string;
}

export interface BuiltinTemplateSummary {
  id: string;
  seedId: string;
  name: string;
  description: string;
  code: string;
  title: string;
  version: number;
  updatedAt: string;
  blockCount: number;
  pageCount: number;
}

export interface CustomTemplateSummary {
  id: string;
  name: string;
  description: string;
  version: number;
  updatedAt: string;
  blockCount: number;
}

/** Built-in + custom templates merged for inspection creation pickers. */
export interface TemplatePickerItem {
  kind: TemplateKind;
  id: string;
  name: string;
  description: string;
  version: number;
  blockCount: number;
}

/** @deprecated Prefer BuiltinTemplateSummary or CustomTemplateSummary. */
export type TemplateSummary = BuiltinTemplateSummary | CustomTemplateSummary;

/** Fields supplied when creating or updating a custom template. */
export interface TemplateInput {
  name: string;
  description?: string;
  document: Document;
}

/** Portable JSON envelope for export/import. */
export interface TemplateExportPayload {
  kind: 'blazeaudit-template';
  exportedAt: string;
  appVersion: string;
  template: {
    name: string;
    description: string;
    document: Document;
  };
}

import type { DocumentContext } from '../../../shared/document';
import { resolveFormPageMetaHeader, type BuiltinTemplate } from '../../../shared/form';
import { cn } from '../../lib/cn';
import { FormPageHeaderBranding } from './FormPageHeaderBranding';

const LONG_VALUE_CHARS = 22;

function metaValueClass(value: string): string {
  return cn(
    'form-page-meta-value',
    value.trim().length > LONG_VALUE_CHARS && 'form-page-meta-value--expand',
  );
}

export function FormPageMetaHeader({
  context,
  template,
  reportTitle,
  branded = false,
  enlargeValues = false,
}: {
  context?: DocumentContext | null;
  template?: Pick<BuiltinTemplate, 'code' | 'title' | 'name'>;
  reportTitle?: string;
  branded?: boolean;
  /** ULC 536 pages 2+: slightly larger value text (table flex is always on for meta headers). */
  enlargeValues?: boolean;
}) {
  const meta = resolveFormPageMetaHeader(context ?? null);
  const codeName =
    reportTitle ||
    meta.codeName ||
    [template?.code, template?.title].filter(Boolean).join(' - ') ||
    '';

  const content = (
    <>
      <div className="form-page-meta-code">{codeName || '\u00a0'}</div>
      <table className="form-page-meta-table">
        <tbody>
          <tr>
            <td className="form-page-meta-label">Building Name:</td>
            <td className={metaValueClass(meta.buildingName)}>{meta.buildingName || '\u00a0'}</td>
            <td className="form-page-meta-label">Date:</td>
            <td className={metaValueClass(meta.date)}>{meta.date || '\u00a0'}</td>
          </tr>
          <tr>
            <td className="form-page-meta-label">Address:</td>
            <td className={metaValueClass(meta.address)}>{meta.address || '\u00a0'}</td>
            <td className="form-page-meta-label">City:</td>
            <td className={metaValueClass(meta.city)}>{meta.city || '\u00a0'}</td>
          </tr>
        </tbody>
      </table>
    </>
  );

  return (
    <div
      className={cn(
        'form-page-header form-page-header--meta',
        enlargeValues && 'form-page-header--meta-enlarged',
      )}
    >
      {branded ? <FormPageHeaderBranding context={context}>{content}</FormPageHeaderBranding> : content}
    </div>
  );
}

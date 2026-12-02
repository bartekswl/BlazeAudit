import type { DocumentContext } from '../../../shared/document';
import { FormPageMetaHeader } from '../form/FormPageMetaHeader';

export function A4PageHeader({ title, context, height }: {
  title: string;
  context?: DocumentContext | null;
  height: number;
}) {
  return (
    <header className="ct-report-header" style={{ height }}>
      <FormPageMetaHeader context={context} reportTitle={title} />
    </header>
  );
}

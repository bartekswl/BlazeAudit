import type { ReactNode } from 'react';
import type { DocumentContext } from '../../../shared/document';
import { cn } from '../../lib/cn';
import { FormPageFooter } from '../form/FormPageFooter';
import { A4PageHeader } from './A4PageHeader';
import type { PageGeometry } from './pageModel';

export function CustomReportSheet({
  geometry,
  scale = 1,
  pageIndex,
  totalPages,
  title,
  context,
  lightPaper,
  className,
  guides,
  children,
}: {
  geometry: PageGeometry;
  scale?: number;
  pageIndex: number;
  totalPages: number;
  title: string;
  context?: DocumentContext | null;
  lightPaper?: boolean;
  className?: string;
  guides?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={cn('form-page-sheet ct-a4-sheet', geometry.orientation === 'landscape' && 'form-page-sheet--landscape', className)}
      style={{
        width: geometry.sheetWidthPx,
        height: geometry.sheetHeightPx,
        transform: scale !== 1 ? `scale(${scale})` : undefined,
        transformOrigin: 'top left',
        padding: `${geometry.marginTopPx}px ${geometry.marginRightPx}px ${geometry.marginBottomPx}px ${geometry.marginLeftPx}px`,
      }}
      data-theme={lightPaper ? 'light' : undefined}
    >
      {guides}
      <A4PageHeader
        title={title}
        context={context}
        height={geometry.headerHeightPx}
      />
      {children}
      <FormPageFooter pageIndex={pageIndex} totalPages={totalPages} height={geometry.footerHeightPx} />
    </div>
  );
}

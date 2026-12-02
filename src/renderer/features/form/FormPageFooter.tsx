import { FORM_REPORT_DISCLAIMER } from '../../../shared/form/disclaimer';

export function FormPageFooter({ pageIndex, totalPages, height }: {
  pageIndex: number;
  totalPages: number;
  height?: number | string;
}) {
  return (
    <footer className="form-page-footer" style={height != null ? { height } : undefined}>
      <div className="form-page-footer-count">Page {pageIndex + 1} of {totalPages}</div>
      <p className="form-page-footer-disclaimer">{FORM_REPORT_DISCLAIMER}</p>
    </footer>
  );
}

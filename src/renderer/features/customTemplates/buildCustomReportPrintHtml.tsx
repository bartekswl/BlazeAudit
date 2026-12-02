import { renderToStaticMarkup } from 'react-dom/server';
import type { Document, DocumentContext } from '../../../shared/document';
import { collectDocumentCss } from '../form/collectDocumentCss';
import { CustomReportPages } from './CustomReportPages';

export async function buildCustomReportPrintHtml(document: Document, context: DocumentContext) {
  const css = await collectDocumentCss();
  const title = renderToStaticMarkup(<title>{document.meta.title}</title>);
  const pages = renderToStaticMarkup(<CustomReportPages document={document} title={document.meta.title} context={context} printing />);

  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8">
  ${title}
  <style>${css}</style>
  <style>
    @page { size: A4; margin: 0; }
    html, body { height: auto; margin: 0; padding: 0; overflow: visible; background: #fff; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  </style>
</head>
<body><main class="ct-print-root" data-pdf-page-size="a4">${pages}</main></body>
</html>`;
}

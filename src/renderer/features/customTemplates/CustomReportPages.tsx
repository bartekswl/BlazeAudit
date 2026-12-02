import './customTemplateStudio.css';
import { useEffect, useRef, useState } from 'react';
import type { Block, BlockPath, Document, DocumentContext } from '../../../shared/document';
import { docAnchorId } from '../../../shared/document';
import { CanvasBlockView } from './CanvasBlockView';
import { CustomReportSheet } from './CustomReportSheet';
import { computePageGeometry, getPageOrientation, gridBoxStyle, readGridBox } from './pageModel';

type ReportProps = {
  document: Document;
  title: string;
  context: DocumentContext | null;
  allowRows?: boolean;
  onPatchBlock?: (path: BlockPath, updater: (current: Block) => Block) => void;
};

export function CustomReportPages({ document, title, context, allowRows, onPatchBlock, scale = 1, printing = false }: ReportProps & {
  scale?: number; printing?: boolean;
}) {
  return document.blocks.map((page, pageIndex) => {
    const geometry = computePageGeometry(getPageOrientation(page));
    const sheet = (
      <CustomReportSheet
        key={page.id}
        geometry={geometry}
        scale={scale}
        pageIndex={pageIndex}
        totalPages={document.blocks.length}
        title={title}
        context={context}
        lightPaper={printing}
      >
        <div className="ct-dot-grid" style={{ flexShrink: 0, width: geometry.gridWidthPx, height: geometry.gridHeightPx }}>
          {page.children?.map((block, blockIndex) => {
            const box = readGridBox(block, geometry);
            return (
              <div key={block.id} id={printing ? undefined : docAnchorId(block.id)} className="ct-grid-item ct-report-block"
                data-report-block={block.label || block.type} style={gridBoxStyle(box)}>
                <CanvasBlockView block={block} box={box} editable={false} fillIn={Boolean(onPatchBlock)}
                  context={context} allowRows={allowRows} selected={false} onPatchBlock={(update) => onPatchBlock?.([pageIndex, blockIndex], update)} />
              </div>
            );
          })}
        </div>
      </CustomReportSheet>
    );
    return printing ? sheet : (
      <div key={page.id} id={docAnchorId(page.id)}
        style={{ width: geometry.sheetWidthPx * scale, height: geometry.sheetHeightPx * scale }}>
        {sheet}
      </div>
    );
  });
}

export function CustomReportEditor(props: ReportProps) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const sheetWidth = Math.max(...props.document.blocks.map((page) =>
    computePageGeometry(getPageOrientation(page)).sheetWidthPx,
  ));
  const scale = width > 0 ? Math.min(1, Math.max(0.55, (width - 24) / sheetWidth)) : 1;
  return (
    <div ref={container} className="ct-report-pages py-3">
      <CustomReportPages {...props} scale={scale} />
    </div>
  );
}

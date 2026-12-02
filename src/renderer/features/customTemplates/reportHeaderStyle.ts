import type { Block, BlockType } from '../../../shared/document';

export function supportsReportHeaderColors(type: BlockType): boolean {
  return type !== 'section';
}

export function reportHeaderColor(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
}

export function defaultReportHeaderColors(block: Block) {
  if (block.type === 'lines') return { background: '#1e3a5f', foreground: '#ffffff' };
  if (block.type === 'table' && block.config.accent === 'danger') {
    return { background: '#9b1c1c', foreground: '#ffffff' };
  }
  return { background: block.type === 'heading' ? '#ffffff' : '#eef2f7', foreground: '#171717' };
}

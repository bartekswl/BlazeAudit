import type { Block } from './types';

export function choiceRowIds(block: Block): string[] {
  return Array.isArray(block.config.rowIds) && block.config.rowIds.length
    ? (block.config.rowIds as string[])
    : [block.id];
}

export function choiceAnswers(block: Block): Record<string, string> {
  if (typeof block.value === 'string') return { [choiceRowIds(block)[0]]: block.value };
  return (block.value ?? {}) as Record<string, string>;
}

export function radioGroup(block: Block): string {
  return typeof block.config.group === 'string' ? block.config.group.trim().toLowerCase() : '';
}

import { createObject, objectMedia, objectOf, type ObjectStyle } from './canvasObjects';
import type { CanvasNode } from './types';

export type StructureKind = 'table' | 'todo' | 'timeline' | 'calendar';
export const structureLabels: Record<StructureKind, string> = { table: '表格', todo: '待办清单', timeline: '时间线', calendar: '简单日历' };
export const structureOf = (node: CanvasNode) => {
  const value = objectOf(node)?.structure;
  return value && Object.prototype.hasOwnProperty.call(structureLabels, value) ? value : undefined;
};
// Content is the single source of truth: readable Markdown survives search, AI context,
// copying, exports and older clients without a second hidden copy of the user's text.
const encodeCell = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\|/g, '&#124;').replace(/\r?\n/g, '<br>').replace(/^ +| +$/g, spaces => '&#32;'.repeat(spaces.length));
const decodeCell = (text: string) => text.replace(/<br>/g, '\n').replace(/&#124;/g, '|').replace(/&#32;/g, ' ').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
export function structureRows(content: string): string[][] {
  return content.split('\n').filter(line => line.trim().startsWith('|'))
    .map(line => line.trim().slice(1, -1).split('|').map(cell => decodeCell(cell.trim())))
    .filter((row, index) => index !== 1 || !row.every(cell => /^:?-+:?$/.test(cell)));
}
export function structureTable(rows: string[][], heading = ''): string {
  if (!rows.length) return heading;
  const line = (row: string[]) => `| ${row.map(encodeCell).join(' | ')} |`;
  return [heading, line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].filter(Boolean).join('\n');
}
export function structureTasks(content: string) {
  return content.split('\n').filter(Boolean).map(line => { const match = /^- \[([ xX])\] (.*)$/.exec(line); return { done: !!match && match[1] !== ' ', text: match?.[2] ?? line }; });
}
export const writeStructureTasks = (tasks: ReturnType<typeof structureTasks>) => tasks.map(task => `- [${task.done ? 'x' : ' '}] ${task.text.replace(/\r?\n/g, ' ')}`).join('\n');
export function calendarRows(month: string): string[][] {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match || Number(match[1]) < 1000 || Number(match[1]) > 9999 || Number(match[2]) < 1 || Number(match[2]) > 12) throw Error('请选择有效月份');
  const year = Number(match[1]), m = Number(match[2]);
  const offset = (new Date(year, m - 1, 1).getDay() + 6) % 7, count = new Date(year, m, 0).getDate();
  const cells = Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, i) => i >= offset && i < offset + count ? String(i - offset + 1) : '');
  return [['周一', '周二', '周三', '周四', '周五', '周六', '周日'], ...Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))];
}
export function createStructure(kind: StructureKind, point: { x: number; y: number }, style: ObjectStyle, options: { rows?: number; columns?: number; month?: string } = {}): CanvasNode {
  const size = (n: number | undefined, fallback: number, max: number) => Number.isFinite(n) ? Math.max(1, Math.min(max, Math.floor(n!))) : fallback;
  const rows = size(options.rows, 3, 12), columns = size(options.columns, 3, 8);
  const date = new Date(), month = options.month || `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  let content: string;
  if (kind === 'todo') content = writeStructureTasks(Array.from({ length: rows }, (_, i) => ({ done: false, text: `待办事项 ${i + 1}` })));
  else if (kind === 'timeline') content = structureTable([['时间', '事项'], ...Array.from({ length: rows }, (_, i) => [`阶段 ${i + 1}`, '填写事项'])]);
  else if (kind === 'calendar') content = structureTable(calendarRows(month), `### ${month}`);
  else content = structureTable([Array.from({ length: columns }, (_, i) => `列 ${i + 1}`), ...Array.from({ length: rows }, () => Array(columns).fill(''))]);
  const width = kind === 'calendar' ? 700 : kind === 'table' ? Math.max(360, columns * 120) : 420;
  const height = kind === 'calendar' ? 460 : Math.max(220, (rows + 2) * 52);
  const node = createObject('text', [[point.x, point.y]], { ...style, fontSize: 16, fill: 'transparent' });
  return { ...node, title: structureLabels[kind], content, width, height, media: objectMedia(node, { ...objectOf(node)!, structure: kind, viewWidth: width, viewHeight: height }) };
}

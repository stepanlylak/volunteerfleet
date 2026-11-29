import type { Template } from 'liquidjs';
import { FileNameTag, liquid, type ParsedTemplate } from './engine';

export const FILE_NAME_MAX_LENGTH = 255;

export interface FileNameIssue {
  message: string;
  line: number;
  col: number;
}

interface FileNameBlock {
  tag: FileNameTag;
  nested: boolean;
}

const UNESCAPE: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&#34;': '"',
  '&#39;': "'",
};

function childrenSync(node: Template): Template[] {
  const iterator = node.children!(false, true);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

function findFileNameBlocks(parsed: ParsedTemplate): FileNameBlock[] {
  const blocks: FileNameBlock[] = [];
  const walk = (nodes: Template[], nested: boolean) => {
    for (const node of nodes) {
      if (node instanceof FileNameTag) {
        blocks.push({ tag: node, nested });
        continue;
      }
      if (node.children) walk(childrenSync(node), true);
    }
  };
  walk(parsed, false);
  return blocks;
}

export function checkFileName(parsed: ParsedTemplate): FileNameIssue[] {
  const blocks = findFileNameBlocks(parsed);
  return blocks.flatMap(({ tag, nested }, index) => {
    const at = { line: tag.line, col: tag.col };
    if (index > 0) {
      return [{ message: 'У шаблоні може бути лише один блок {% filename %}', ...at }];
    }
    if (nested) {
      return [
        {
          message:
            'Блок {% filename %} має стояти на верхньому рівні шаблону, а не всередині if / for',
          ...at,
        },
      ];
    }
    return [];
  });
}

// The document name from {% filename %}, or null without a valid block or when it renders empty.
// Output escaping is undone: the name is plain text, not HTML.
export function renderFileName(
  parsed: ParsedTemplate,
  context: Record<string, unknown>,
): string | null {
  const blocks = findFileNameBlocks(parsed);
  const [block] = blocks;
  if (!block || blocks.length > 1 || block.nested) return null;
  let rendered: string;
  try {
    rendered = liquid.renderSync(block.tag.templates, context) as string;
  } catch {
    return null;
  }
  const name = rendered
    .replace(/&(amp|lt|gt|#34|#39);/g, (entity) => UNESCAPE[entity]!)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, FILE_NAME_MAX_LENGTH)
    .trim();
  return name || null;
}

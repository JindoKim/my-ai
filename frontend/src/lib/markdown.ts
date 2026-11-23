/**
 * Markdown helpers & custom remark plugin for Korean / CJK typography.
 *
 * CommonMark's strict right-flanking delimiter rule fails on Korean text whenever
 * bold/strikethrough ends with punctuation and is immediately followed by a Korean particle:
 *   e.g. **특정 건축물(예: 콜로세움)**에, **"타조의 비밀"**이라는, **[파일.pptx]**을
 *
 * This remark plugin operates directly on the mdast AST (so fenced code blocks, inline code,
 * and LaTeX math nodes are never touched) and converts remaining literal **...**, ***...***,
 * and ~~...~~ spans into proper mdast strong / emphasis / delete nodes without inserting any
 * invisible zero-width characters.
 */

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

const SKIP_TYPES = new Set(["code", "inlineCode", "math", "inlineMath", "html"]);

// Matches ***...***, **...**, or ~~...~~ where content doesn't start/end with whitespace
const INLINE_RE = /(\*\*\*(?!\s)([^*\n]+?(?<!\s))\*\*\*|\*\*(?!\s)((?:[^*\n]|\*(?!\*))+?(?<!\s))\*\*|~~(?!\s)([^~\n]+?(?<!\s))~~)/g;

function splitTextNode(value: string): MdastNode[] | null {
  INLINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  let lastIdx = 0;
  const out: MdastNode[] = [];

  while ((match = INLINE_RE.exec(value)) !== null) {
    if (match.index > lastIdx) {
      out.push({ type: "text", value: value.slice(lastIdx, match.index) });
    }
    if (match[2] !== undefined) {
      out.push({
        type: "strong",
        children: [{ type: "emphasis", children: [{ type: "text", value: match[2] }] }],
      });
    } else if (match[3] !== undefined) {
      out.push({
        type: "strong",
        children: [{ type: "text", value: match[3] }],
      });
    } else if (match[4] !== undefined) {
      out.push({
        type: "delete",
        children: [{ type: "text", value: match[4] }],
      });
    }
    lastIdx = match.index + match[0].length;
  }

  if (out.length === 0) return null;
  if (lastIdx < value.length) {
    out.push({ type: "text", value: value.slice(lastIdx) });
  }
  return out;
}

/**
 * Also handles cross-node unmatched ** pairs inside the same phrasing parent,
 * e.g. `**` + inlineCode(`foo`) + `**을` or `**` + link(`[파일](url)`) + `**을`.
 */
function repairCrossNodeStrong(children: MdastNode[]): MdastNode[] {
  const result: MdastNode[] = [];
  let i = 0;

  while (i < children.length) {
    const node = children[i];
    if (node.type === "text" && node.value && node.value.includes("**")) {
      const openPos = node.value.lastIndexOf("**");
      // Make sure ** is not immediately followed by whitespace if there's trailing text in same node
      const afterOpen = node.value.slice(openPos + 2);
      const validOpen = !afterOpen.startsWith(" ");

      if (validOpen) {
        // Search forward for a closing ** in a subsequent text node
        let closeNodeIdx = -1;
        let closePos = -1;
        for (let j = i + 1; j < children.length; j++) {
          const cand = children[j];
          if (cand.type === "text" && cand.value && cand.value.includes("**")) {
            const pos = cand.value.indexOf("**");
            const beforeClose = cand.value.slice(0, pos);
            if (!beforeClose.endsWith(" ")) {
              closeNodeIdx = j;
              closePos = pos;
              break;
            }
          }
        }

        if (closeNodeIdx !== -1) {
          const beforeOpen = node.value.slice(0, openPos);
          if (beforeOpen) result.push({ type: "text", value: beforeOpen });

          const inner: MdastNode[] = [];
          if (afterOpen) inner.push({ type: "text", value: afterOpen });
          for (let k = i + 1; k < closeNodeIdx; k++) {
            inner.push(children[k]);
          }
          const closeVal = children[closeNodeIdx].value || "";
          const beforeClose = closeVal.slice(0, closePos);
          const afterClose = closeVal.slice(closePos + 2);
          if (beforeClose) inner.push({ type: "text", value: beforeClose });

          result.push({ type: "strong", children: inner });

          if (afterClose) {
            // Re-queue remaining text after closing ** so additional pairs in the same node still parse
            children = [
              ...children.slice(0, closeNodeIdx),
              { type: "text", value: afterClose },
              ...children.slice(closeNodeIdx + 1),
            ];
            i = closeNodeIdx;
            continue;
          }
          i = closeNodeIdx + 1;
          continue;
        }
      }
    }
    result.push(node);
    i += 1;
  }

  return result;
}

function transformNode(node: MdastNode): void {
  if (!node || SKIP_TYPES.has(node.type) || !Array.isArray(node.children)) return;

  // Step 1: Split literal **...** / ***...*** / ~~...~~ within individual text nodes
  const expanded: MdastNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && child.value) {
      const parts = splitTextNode(child.value);
      if (parts) {
        expanded.push(...parts);
        continue;
      }
    }
    expanded.push(child);
  }

  // Step 2: Pair any remaining cross-node ** ... ** spans in phrasing containers
  const paired = repairCrossNodeStrong(expanded);
  node.children = paired;

  // Recurse into children
  for (const child of node.children) {
    transformNode(child);
  }
}

export function remarkCjkMarkdown() {
  return (tree: MdastNode) => {
    transformNode(tree);
  };
}

/**
 * Normalize \[...\] and \(...\) LaTeX delimiters to $$...$$ / $...$ outside code blocks.
 */
export function preprocessMarkdown(input: string): string {
  if (!input) return "";
  // Split around fenced code blocks and inline code so code is never altered
  const segments = input.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg; // code segment
      return seg
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, body) => `$$\n${body.trim()}\n$$`)
        .replace(/\\\((.+?)\\\)/g, (_m, body) => `$${body}$`);
    })
    .join("");
}

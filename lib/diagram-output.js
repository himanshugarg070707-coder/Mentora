import { parse } from 'parse5';
import { renderMermaid } from '../templates/lesson/tools/mermaid.mjs';
import { escape } from './render.js';

const pages = new Map();

export function diagramImage(source) {
  if (typeof source !== 'string' || source.length > 8192 || !source.trim()) return null;
  try {
    const svg = renderMermaid(source.trim());
    return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  } catch {
    return null;
  }
}

const hasClass = (node, name) => node.attrs?.some(attr => attr.name === 'class' && attr.value.split(/\s+/).includes(name));

function diagramSource(node) {
  if (node.tagName === 'pre' || node.tagName === 'div') {
    const children = node.childNodes.filter(child => child.nodeName !== '#text' || child.value.trim());
    const child = children[0];
    const code = node.tagName === 'pre' && children.length === 1 && child?.tagName === 'code' &&
      hasClass(child, 'language-mermaid') ? child : hasClass(node, 'mermaid') ? node : null;
    if (code?.childNodes.every(item => item.nodeName === '#text')) {
      return code.childNodes.map(item => item.value).join('');
    }
  }
}

export function renderDiagramBlocks(html, inlineStyles = true) {
  if (!html.includes('mermaid')) return html;
  const key = inlineStyles ? html : '\0' + html;
  const cached = pages.get(key);
  if (cached !== undefined) return cached;

  const figureStyle = inlineStyles ? ' style="margin:1rem 0"' : '';
  const imageStyle = inlineStyles ? ' style="display:block;max-width:100%;height:auto;margin:auto"' : '';
  const nodes = [parse(html, { sourceCodeLocationInfo: true })];
  const diagrams = [];
  while (nodes.length && diagrams.length < 12) {
    const node = nodes.pop();
    const location = node.sourceCodeLocation;
    const source = location && diagramSource(node);
    if (source) {
      const image = diagramImage(source);
      if (image) diagrams.push({ start: location.startOffset, end: location.endOffset,
        html: `<figure class="lesson-mermaid"${figureStyle}><img src="${image}" alt="Mermaid diagram"${imageStyle}><details><summary>View Mermaid diagram source</summary><pre><code>${escape(source)}</code></pre></details></figure>` });
      continue;
    }
    if (node.childNodes) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) nodes.push(node.childNodes[i]);
    }
  }
  let output = html;
  for (const { start, end, html: rendered } of diagrams.reverse()) {
    output = output.slice(0, start) + rendered + output.slice(end);
  }
  if (pages.size >= 4) pages.delete(pages.keys().next().value);
  pages.set(key, output);
  return output;
}

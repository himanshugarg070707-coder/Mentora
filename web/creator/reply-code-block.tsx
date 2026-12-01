import { Fragment, isValidElement, useEffect, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { highlightReply, makeDiagram } from './api';
import type { HighlightedLines } from './api';

type Presentation = { kind: 'diagram'; image: string } | { kind: 'highlight'; lines: HighlightedLines };

function FormattedCode({ source, language }: { source: string; language: string }) {
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const request = language === 'mermaid'
      ? makeDiagram(source, controller.signal).then((image): Presentation | null => image ? { kind: 'diagram', image } : null)
      : highlightReply(source, language, controller.signal).then((lines): Presentation | null => lines ? { kind: 'highlight', lines } : null);
    request.then(result => {
      if (!controller.signal.aborted) setPresentation(result);
    }).catch(() => {});
    return () => controller.abort();
  }, [source, language]);

  const code = <pre><code className={'language-' + language}>{source}</code></pre>;
  if (presentation?.kind === 'highlight') {
    return <pre><code className={'language-' + language}>{presentation.lines.map((line, index) =>
      <Fragment key={index}>{index > 0 && '\n'}{line.map(({ text, color }, token) =>
        <span key={token} style={{ color }}>{text}</span>)}</Fragment>)}</code></pre>;
  }
  if (presentation?.kind !== 'diagram') return code;
  return <figure className="reply-diagram">
    <img src={presentation.image} alt="Mermaid diagram" />
    <details>
      <summary>View Mermaid diagram source</summary>
      {code}
    </details>
  </figure>;
}

export function ReplyCodeBlock({ children }: ComponentProps<'pre'>) {
  if (isValidElement<{ className?: string; children?: ReactNode }>(children) && children.type === 'code' &&
      typeof children.props.children === 'string') {
    const language = children.props.className?.match(/(?:^|\s)language-([\w-]+)/)?.[1];
    if (language) return <FormattedCode key={language + '\0' + children.props.children}
      source={children.props.children} language={language} />;
  }
  return <pre>{children}</pre>;
}

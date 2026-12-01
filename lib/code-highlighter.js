import { createHighlighterCore } from '@shikijs/core';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';
import css from '@shikijs/langs/css';
import html from '@shikijs/langs/html';
import javascript from '@shikijs/langs/javascript';
import json from '@shikijs/langs/json';
import jsx from '@shikijs/langs/jsx';
import python from '@shikijs/langs/python';
import shellscript from '@shikijs/langs/shellscript';
import tsx from '@shikijs/langs/tsx';
import typescript from '@shikijs/langs/typescript';
import light from '@shikijs/themes/github-light';

const names = new Map([
  ['js', 'javascript'], ['javascript', 'javascript'], ['jsx', 'jsx'],
  ['ts', 'typescript'], ['typescript', 'typescript'], ['tsx', 'tsx'],
  ['py', 'python'], ['python', 'python'], ['css', 'css'], ['html', 'html'], ['json', 'json'],
  ['bash', 'shellscript'], ['sh', 'shellscript'], ['shell', 'shellscript'], ['shellscript', 'shellscript'],
]);
let highlighter;

export async function highlightCode(source, language) {
  const lang = typeof language === 'string' ? names.get(language.toLowerCase()) : undefined;
  if (!lang || typeof source !== 'string' || source.length > 8192 || !source.trim()) return null;
  try {
    highlighter ??= createHighlighterCore({
      langs: [css, html, javascript, json, jsx, python, shellscript, tsx, typescript],
      themes: [light],
      engine: createJavaScriptRegexEngine(),
    }).catch(error => {
      highlighter = undefined;
      throw error;
    });
    const { tokens } = (await highlighter).codeToTokens(source, { lang, theme: 'github-light' });
    return tokens.map(line => line.map(({ content, color }) => ({ text: content,
      color: /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(color ?? '') ? color : undefined })));
  } catch {
    return null;
  }
}

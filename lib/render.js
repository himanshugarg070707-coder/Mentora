export const escape = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);

function sectionHtml(section, index) {
  const heading = `<h2>${escape(section.heading)}</h2>`;
  if (section.type === 'text') return heading + section.paragraphs.map(text => `<p>${escape(text)}</p>`).join('');
  if (section.type === 'quiz') {
    const choices = section.options.map(option => `<button type="button" data-correct="${option.correct}" data-feedback="${escape(option.feedback)}" aria-pressed="false">${escape(option.text)}</button>`).join('');
    return `${heading}<p>${escape(section.question)}</p><div class="choices">${choices}</div><p class="feedback" aria-live="polite"></p>`;
  }
  if (section.type === 'practice') {
    const hints = section.hints.map((hint, index) =>
      `<details><summary>Hint ${index + 1}</summary><p>${escape(hint)}</p></details>`).join('');
    return `${heading}<p>${escape(section.prompt)}</p>${hints}
      <details><summary>Show worked answer</summary><p>${escape(section.answer)}</p></details>`;
  }
  const available = section.steps.map((step, position) => `<button type="button" aria-pressed="${position === 0}" data-step="${position}">${escape(step.label)}</button>`).join('<span class="arrow" aria-hidden="true">→</span>');
  const mermaid = ['flowchart LR', ...section.steps.map((step, position) =>
    `  s${position}["${step.label.replaceAll('"', '“').replace(/[\r\n]/g, ' ')}"]`),
    ...section.steps.slice(1).map((_, position) => `  s${position} --> s${position + 1}`)].join('\n');
  return `${heading}<div class="trace" aria-label="Interactive diagram">${available}</div>
    <ol class="steps">${section.steps.map(step => `<li>${escape(step.detail)}</li>`).join('')}</ol>
    <details id="diagram-${index}"><summary>Flow diagram</summary>
    <pre><code class="language-mermaid">${escape(mermaid)}</code></pre></details>`;
}

export function lessonHtml(doc, minutes, assets, assetBase, label) {
  const media = doc.media.map(item => {
    const status = assets[item.kind];
    const body = status === 'ready'
      ? `<${item.kind} controls preload="metadata" src="${assetBase}/${item.kind}"></${item.kind}>`
      : `<p>${status === 'failed' ? 'Media could not be prepared.' : status === 'pending' ? 'Media is being prepared.' : 'Media is planned.'}</p>`;
    return `<aside><h2>${escape(item.title)}</h2>${body}${item.transcript
      ? `<details><summary>Transcript</summary><p>${escape(item.transcript)}</p></details>` : ''}</aside>`;
  }).join('');
  const lessons = doc.sections.map((section, index) => `<section data-type="${section.type}">${sectionHtml(section, index)}</section>`);
  const content = doc.layout === 'media-first' ? media + lessons.join('') : [lessons[0], media, ...lessons.slice(1)].join('');
  const citations = doc.citations.length ? `<footer><h2>Sources</h2><ul>${doc.citations.map(item =>
    `<li><a rel="noreferrer" href="${escape(item.url)}">${escape(item.title)}</a></li>`).join('')}</ul></footer>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${escape(doc.title)}</title>
<style>
:root{font:1rem/1.65 system-ui,sans-serif;color:#172942;background:#f2f5fa}*{box-sizing:border-box}body{margin:0}
header{background:#142944;color:#fff;padding:clamp(2.5rem,8vw,5rem) max(1.25rem,calc((100% - 46rem)/2)) 2.5rem}
h1,h2{line-height:1.13;font-family:Georgia,serif;font-weight:normal}h1{font-size:clamp(2.6rem,8vw,4.8rem);margin:.35em 0}
h2{font-size:1.8rem;margin:0 0 .45em}p{max-width:67ch}main{max-width:49rem;padding:1rem 1.5rem 4rem;margin:auto}
section,aside,footer{padding:1.5rem 0;border-bottom:1px solid #c6d1e3}video,audio{width:100%;max-height:29rem}
button{font:inherit;cursor:pointer;border:1px solid #9badc7;border-radius:.4rem;background:#fff;color:inherit;padding:.5rem .85rem;text-align:left}
button[aria-pressed=true]{background:#dae7fc;border-color:#304a7c}button[data-correct=true][aria-pressed=true]{background:#cdebdc}
button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #4c72b7;outline-offset:3px}summary{cursor:pointer}
.trace,.choices{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center}.choices{align-items:stretch;flex-direction:column}
.feedback{min-height:1.7rem}pre{overflow:auto}a{color:#243f81}
</style></head><body><header><div>${label ? escape(label) + ' · ' : ''}${minutes} min</div>
<h1>${escape(doc.title)}</h1><p>${escape(doc.goal)}</p></header><main>${content}${citations}</main>
<script>
for (const section of document.querySelectorAll('[data-type=quiz]')) {
  const choices = [...section.querySelectorAll('button')];
  for (const choice of choices) choice.addEventListener('click', () => {
    for (const button of choices) button.setAttribute('aria-pressed', String(button === choice));
    section.querySelector('.feedback').textContent = choice.dataset.feedback;
  });
}
for (const section of document.querySelectorAll('[data-type=trace]')) {
  const buttons = [...section.querySelectorAll('[data-step]')];
  const steps = [...section.querySelectorAll('.steps li')];
  const select = index => {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    steps.forEach((step, i) => { step.hidden = i !== index; step.parentElement.start = index + 1; });
  };
  buttons.forEach((button, i) => button.addEventListener('click', () => select(i)));
  select(0);
}
</script></body></html>`;
}

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function string(value, label, max = 2000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new InputError(`${label} must contain 1–${max} characters.`);
  }
  return value.trim();
}

export function duration(value) {
  const target = Number(value ?? 5);
  if (!Number.isInteger(target) || target < 1 || target > 240) {
    throw new InputError('Choose a duration between 1 and 240 minutes.');
  }
  return target;
}

function list(value, label, max, min = 0) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new InputError(`${label} needs ${min}–${max} items.`);
  }
  return value;
}

export const mediaTypes = { video: 'video/mp4', audio: 'audio/mpeg' };

export function validateLesson(data) {
  if (!data || typeof data !== 'object') throw new InputError('A lesson document is required.');
  const { title, goal, layout, sections, citations, media } = data;
  const document = {
    title: string(title, 'Title', 130),
    goal: string(goal, 'Learning goal', 400),
    layout: layout === 'media-first' ? 'media-first' : 'reading',
    sections: list(sections, 'Sections', 30, 1).map(section => {
      const heading = string(section?.heading, 'Section heading', 120);
      switch (section?.type) {
        case 'text':
          return { type: 'text', heading, paragraphs: list(section.paragraphs, 'Paragraphs', 10, 1)
            .map(value => string(value, 'Paragraph')) };
        case 'quiz': {
          const options = list(section.options, 'Quiz choices', 6, 2).map(option => ({
            text: string(option?.text, 'Choice', 240),
            feedback: string(option?.feedback, 'Feedback', 500),
            correct: option?.correct === true,
          }));
          if (options.filter(option => option.correct).length !== 1) {
            throw new InputError('Each quiz needs exactly one correct choice.');
          }
          return { type: 'quiz', heading, question: string(section.question, 'Question', 500), options };
        }
        case 'practice':
          return { type: 'practice', heading, prompt: string(section.prompt, 'Practice prompt', 800),
            hints: list(section.hints ?? [], 'Hints', 4).map(hint => string(hint, 'Hint', 500)),
            answer: string(section.answer, 'Worked answer', 2000) };
        case 'trace':
          return { type: 'trace', heading, steps: list(section.steps, 'Trace steps', 12, 2).map(step => ({
            label: string(step?.label, 'Step label', 65),
            detail: string(step?.detail, 'Step explanation', 600),
          })) };
        default:
          throw new InputError('Each section must be text, quiz, or trace.');
      }
    }),
    citations: list(citations ?? [], 'Citations', 25).map(citation => {
      const href = string(citation?.url, 'Citation URL', 1000);
      let url;
      try { url = new URL(href); } catch { throw new InputError('Citation URL is invalid.'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new InputError('Citations must link to HTTP(S) sources without credentials.');
      }
      return { title: string(citation?.title, 'Citation title', 200), url: url.href };
    }),
    media: [...new Map(list(media ?? [], 'Media', 2).map(item => {
      const kind = item?.kind;
      if (!Object.hasOwn(mediaTypes, kind)) throw new InputError('Media must be audio or video.');
      return [kind, { kind, title: string(item.title, 'Media title', 120), required: item.required === true,
        transcript: item.transcript ? string(item.transcript, 'Transcript', 3000) : '',
        ...(kind === 'video' && item.beats != null && { beats: list(item.beats, 'Narration beats', 6, 2)
          .map(beat => ({ step: beat?.step, text: string(beat?.text, 'Narration beat', 300) })) }) }];
    })).values()],
  };
  const trace = document.sections.find(section => section.type === 'trace');
  for (const item of document.media) {
    if (!item.beats) continue;
    if (item.beats.some(({ step }, index) => !Number.isInteger(step) || step < 0 ||
        step >= (trace?.steps.length ?? 0) || (index > 0 && step <= item.beats[index - 1].step))) {
      throw new InputError('Narration beats must reference increasing steps in the first trace.');
    }
    item.transcript = item.beats.map(beat => beat.text).join(' ');
  }
  return document;
}

export const starterGoal = 'Explain why dry plant matter gains mass as a plant grows.';
export const narration = 'A leaf takes in carbon dioxide from the air. With water and light energy, it makes sugars. The plant uses some of those sugars to build dry matter, including cellulose in stems and leaves. The carbon in that new material came from the air.';

export function starterLesson(brief = { minutes: 5, request: '' }) {
  const expanded = brief.minutes >= 15 || /easier|practi[cs]e|exampl|revis/i.test(brief.request);
  const sections = [
    { type: 'text', heading: 'Where did the mass come from?', paragraphs: [
      'Picture a seedling growing in a pot. Months later, its dry stems and leaves weigh much more than the original seed. Where did the carbon in that new tissue come from?',
      'Leaves take in carbon dioxide. Using light energy, the plant combines carbon dioxide and water to make sugars. It uses some of those sugars to grow roots, stems, and leaves.',
    ] },
    { type: 'trace', heading: 'Follow the carbon', steps: [
      { label: 'Carbon dioxide in air', detail: 'A carbon dioxide molecule enters the leaf through a pore.' },
      { label: 'Sugar in the leaf', detail: 'Photosynthesis incorporates the carbon into sugars. Light provides energy for the process.' },
      { label: 'New plant tissue', detail: 'Some of the sugar becomes cellulose, a carbon-containing material in plant cell walls.' },
    ] },
  ];
  if (expanded) sections.push({ type: 'text', heading: 'Try it with a bean plant', paragraphs: [
    'Imagine a bean plant with enough water and minerals. Its roots help it stay alive, but the carbon atoms in its new dry stem entered through its leaves as carbon dioxide.',
    'Compare a leaf in bright light with one kept in the dark. Predict which can make new sugar by photosynthesis, then explain what the other leaf is missing.',
  ] });
  sections.push({ type: 'quiz', heading: 'Check your understanding', question: 'What provides most of the carbon in a plant’s new dry stem?',
    options: [
      { text: 'Minerals in the soil', feedback: 'Minerals are important for growth. The carbon atoms arrive mainly through the leaves.' },
      { text: 'Carbon dioxide in the air', feedback: 'Correct. The plant builds sugars using carbon from carbon dioxide.', correct: true },
      { text: 'The energy in sunlight', feedback: 'Sunlight provides energy. The carbon atoms are supplied by carbon dioxide.' },
    ] });
  return validateLesson({ title: 'How plants build mass', goal: starterGoal, sections,
    citations: [{ title: 'OpenStax Biology 2e, Overview of Photosynthesis', url: 'https://openstax.org/books/biology-2e/pages/8-1-overview-of-photosynthesis' }],
    media: [{ kind: 'video', title: 'Watch the carbon move', transcript: narration }, { kind: 'audio', title: 'Listen to the explanation', transcript: narration }],
  });
}

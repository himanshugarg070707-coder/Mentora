const models = new Map([
  ['gpt-6-luna', { label: 'Swift', min: 1, max: 10, warning: 'Swift is best for lessons of 10 minutes or less.' }],
  ['gpt-6.1-terra', { label: 'Balanced', min: 1, max: 20, warning: 'Balanced is best for lessons of 20 minutes or less.' }],
  ['gpt-6.2-sol', { label: 'Deep Focus', min: 10, max: 240, warning: 'Deep Focus is best for lessons of 10 minutes or more.' }],
]);

export function modelLabel(model: string) {
  return models.get(model)?.label ?? model;
}

export function buildFit(minutes: number, model: string | undefined, available: string[]) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) return {};

  const recommendation = [...models].find(([candidate, { min, max }]) =>
    available.includes(candidate) && minutes >= min && minutes <= max)?.[0];
  const selected = model ? models.get(model) : undefined;
  const warning = selected && (minutes < selected.min || minutes > selected.max) ? selected.warning : undefined;
  return { recommendation, warning };
}

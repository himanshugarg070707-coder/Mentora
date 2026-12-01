const lab = document.querySelector('.lab');
const stageButtons = [...lab.querySelectorAll('[data-stage-button]')];
const stageDetails = [...lab.querySelectorAll('[data-stage-detail]')];

function selectStage(index) {
  lab.dataset.stage = index;
  stageButtons.forEach((button, position) => {
    button.setAttribute('aria-pressed', String(position === index));
    stageDetails[position].hidden = position !== index;
  });
}

for (const [index, button] of stageButtons.entries()) {
  button.addEventListener('click', () => selectStage(index));
}
selectStage(0);

for (const question of document.querySelectorAll('[data-question]')) {
  const options = [...question.querySelectorAll('button')];
  const feedback = question.querySelector('.feedback');
  for (const option of options) {
    option.addEventListener('click', () => {
      for (const button of options) button.setAttribute('aria-pressed', String(button === option));
      feedback.textContent = option.dataset.feedback;
      feedback.dataset.correct = option.dataset.correct === 'true';
    });
  }
}

const players = [...document.querySelectorAll('video, audio')];
for (const player of players) {
  player.addEventListener('play', () => {
    for (const other of players) {
      if (other !== player) other.pause();
    }
  });
}

const film = document.querySelector('video');
const chapters = document.querySelector('.film-chapters');
for (const button of chapters.querySelectorAll('[data-seek]')) {
  button.addEventListener('click', () => {
    film.currentTime = Number(button.dataset.seek);
  });
}
chapters.hidden = false;

const massChart = document.querySelector('[data-mass-chart]');
const massData = [...document.querySelector('[data-mass-data]').rows];
const massModes = [...massChart.querySelectorAll('[data-mass-mode]')];
const massRows = [...massChart.querySelectorAll('.mass-row')];
const massPlot = massChart.querySelector('[data-mass-plot]');
const massReading = massChart.querySelector('[data-mass-reading]');

function showMass(mode) {
  const dry = mode === 'dry';
  for (const [index, row] of massRows.entries()) {
    const sample = massData[index].cells;
    const reading = sample[dry ? 2 : 1].textContent;
    const meter = row.querySelector('meter');
    meter.value = Number.parseInt(reading, 10);
    meter.setAttribute('aria-label', `${sample[0].textContent} ${mode} mass`);
    row.querySelector('strong').textContent = reading;
  }
  for (const button of massModes) {
    button.setAttribute('aria-pressed', String(button.dataset.massMode === mode));
  }
  massPlot.dataset.massPlot = mode;
  massReading.textContent = dry
    ? 'Dry mass is what remains after removing water. The scale stays the same.'
    : 'Fresh mass includes the water inside each seedling.';
}

for (const button of massModes) {
  button.addEventListener('click', () => showMass(button.dataset.massMode));
}
showMass('fresh');
massChart.hidden = false;

const waterControls = document.querySelector('[data-water-controls]');
const waterSlider = waterControls.querySelector('input');
const dryMass = Number(waterControls.querySelector('[data-dry-mass]').textContent);
const waterReading = waterControls.querySelector('[data-water-reading]');
const freshReading = waterControls.querySelector('[data-fresh-reading]');
waterSlider.addEventListener('input', () => {
  const water = waterSlider.valueAsNumber;
  const fresh = dryMass + water;
  const waterUnit = water === 1 ? 'gram' : 'grams';
  waterSlider.setAttribute('aria-valuetext', `${water} ${waterUnit} of water, ${fresh} grams fresh mass`);
  waterReading.textContent = `${water} g`;
  freshReading.textContent = `${fresh} g`;
});
waterControls.hidden = false;

const trial = document.querySelector('[data-trial]');
const trialResult = trial.querySelector('.trial-result');
const changeFeedback = trial.querySelector('[data-trial-change]');
const measurementFeedback = trial.querySelector('[data-trial-measurement]');
const conditions = {
  carbon: 'Changing only CO₂ lets you compare growth under two carbon dioxide levels.',
  both: 'Changing both CO₂ and light leaves two possible causes for any difference in growth.',
  light: 'Changing light tests the effect of light. For this question, change CO₂ and keep light equal.',
};
const measurements = {
  fresh: 'Fresh mass includes water. A better measure of new dry material is dry mass.',
  dry: 'Compare the groups’ average dry mass gains. Use a matching starting sample for a baseline.',
  height: 'A taller stem can be thinner. Compare dry mass to measure how much dry material the groups added.',
};

trial.addEventListener('submit', event => {
  event.preventDefault();
  const { change, measurement } = Object.fromEntries(new FormData(trial));
  changeFeedback.textContent = conditions[change];
  measurementFeedback.textContent = measurements[measurement];
  trialResult.dataset.checked = change === 'carbon' && measurement === 'dry' ? 'ready' : 'revise';
});
trial.addEventListener('change', () => {
  delete trialResult.dataset.checked;
  changeFeedback.textContent = '';
  measurementFeedback.textContent = '';
});
trial.hidden = false;

const printSheet = document.querySelector('[data-print-sheet]');
printSheet.addEventListener('click', () => window.print());
printSheet.hidden = false;

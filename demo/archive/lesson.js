const viewButtons = [...document.querySelectorAll('[data-view]')];
const copies = document.querySelector('[data-copy-view]');
const viewStatus = document.querySelector('[data-view-status]');
for (const button of viewButtons) {
  button.addEventListener('click', () => {
    const view = button.dataset.view;
    for (const choice of viewButtons) choice.setAttribute('aria-pressed', String(choice === button));
    for (const image of copies.querySelectorAll('[data-plate]')) image.hidden = image.dataset.plate !== view;
    copies.dataset.copyView = view;
    viewStatus.textContent = view === 'full'
      ? 'Showing both full copies.'
      : 'Showing the lower-right edge of both copies.';
  });
}
document.querySelector('[data-views]').hidden = false;

const claims = [...document.querySelectorAll('.claim')];
const claimStatus = document.querySelector('[data-evidence-status]');
const checkEvidence = document.querySelector('[data-check-evidence]');
for (const claim of claims) {
  claim.querySelector('select').addEventListener('change', () => {
    delete claim.dataset.result;
    claim.querySelector('[data-feedback-output]').textContent = '';
    claimStatus.textContent = '';
  });
}
checkEvidence.addEventListener('click', () => {
  const unanswered = claims.find(claim => !claim.querySelector('select').value);
  if (unanswered) {
    claimStatus.textContent = 'Choose evidence for each claim.';
    unanswered.querySelector('select').focus();
    return;
  }
  let correct = 0;
  for (const claim of claims) {
    const matched = claim.querySelector('select').value === claim.dataset.correct;
    const feedback = claim.querySelector('[data-feedback-output]');
    claim.dataset.result = matched ? 'matched' : 'recheck';
    feedback.textContent = (matched ? 'Matched. ' : 'Recheck. ') + claim.dataset.feedback;
    if (matched) correct++;
  }
  claimStatus.textContent = correct + ' of ' + claims.length + ' claims matched.';
});
checkEvidence.hidden = false;

const draft = document.querySelector('#draft');
const wordCount = document.querySelector('#caption-length');
draft.addEventListener('input', () => {
  const count = draft.value.match(/\S+/g)?.length ?? 0;
  wordCount.textContent = count + (count === 1 ? ' word' : ' words');
});
wordCount.hidden = false;

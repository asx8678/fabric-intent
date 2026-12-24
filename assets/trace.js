// All data is illustrative. Opening this file makes no requests to Pi or a model.
const $ = selector => document.querySelector(selector);
const chapters = [...document.querySelectorAll('nav a')];
const notes = [...document.querySelectorAll('article')];
const timeline = $('#timeline');
const play = $('#play');
const stills = $('#stills');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const pad = n => String(n).padStart(2, '0');
let index = 0;
let timer;

function stopTour() {
  clearInterval(timer);
  timer = undefined;
  play.textContent = index === notes.length - 1 ? 'Replay' : 'Play tour';
}

function draw() {
  // Use an explicit still fragment too: some browsers cache the motion
  // preference that was active when an external SVG was first decoded.
  const staticFrame = reduced.matches || stills.checked;
  const chapter = chapters[Math.floor(index / 3)];
  const beat = index % 3;
  const art = `${chapter.dataset.art}#${staticFrame ? 'p' : 's'}${beat + 1}`;
  // Phone crops follow the two column dividers measured in each SVG's viewBox.
  const cuts = [12, ...chapter.dataset.cuts.split(' ').map(Number), 948];
  const panel = $('#panel');
  panel.style.setProperty('--left', `${cuts[beat] / 960 * 100}%`);
  panel.style.setProperty('--right', `${(960 - cuts[beat + 1]) / 960 * 100}%`);
  panel.style.setProperty('--offset', `${-(cuts[beat] + cuts[beat + 1]) / 1920 * 100}%`);
  $('#enlarge').href = art;
  panel.alt = `Open full diagram: ${notes[index].querySelector('h2').textContent}`;
  if (panel.getAttribute('src') !== art) panel.src = art;
  stills.closest('label').hidden = reduced.matches;
  play.hidden = staticFrame;
}

function show(step, automatic = false) {
  const previous = notes[index];
  index = Math.max(0, Math.min(notes.length - 1, step));
  if (!automatic || index === notes.length - 1) stopTour();
  if (previous !== notes[index]) previous.querySelector('details').open = false;
  notes.forEach((article, i) => { article.hidden = index !== i; });
  chapters.forEach((link, i) => {
    if (i === Math.floor(index / 3)) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  });
  timeline.value = index + 1;
  timeline.setAttribute('aria-valuetext', `Step ${index + 1}: ${notes[index].querySelector('h2').textContent}`);
  $('#counter').textContent = `${pad(index + 1)} / ${notes.length}`;
  $('#prev').disabled = index === 0;
  $('#next').disabled = index === notes.length - 1;
  history.replaceState(null, '', `#${notes[index].id}`);
  draw();
}

function fromLink() {
  show(notes.findIndex(note => note.id === location.hash.slice(1)));
}
chapters.forEach((link, i) => link.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  show(i * 3);
}));
$('#prev').addEventListener('click', () => show(index - 1));
$('#next').addEventListener('click', () => show(index + 1));
timeline.addEventListener('input', () => show(timeline.valueAsNumber - 1));
window.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target.matches('input, select')) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    show(index + (event.key === 'ArrowRight' ? 1 : -1));
  }
});
play.addEventListener('click', () => {
  if (timer) return stopTour();
  if (index === notes.length - 1) show(0);
  notes[index].querySelector('details').open = false;
  play.textContent = 'Stop tour';
  timer = setInterval(() => show(index + 1, true), 10000);
});
for (const control of [stills, reduced]) control.addEventListener('change', () => {
  stopTour();
  draw();
});
for (const detail of document.querySelectorAll('details')) {
  detail.addEventListener('toggle', () => { if (detail.open) stopTour(); });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) stopTour(); });
window.addEventListener('hashchange', fromLink);
window.addEventListener('pageshow', fromLink);

// In this fixture the report has one row for each ID, 01 through 42.
const expected = Array.from({ length: 42 }, (_, i) => i + 1);
const samples = {
  missing: expected.filter(id => id !== 31),
  duplicate: expected.map(id => id === 31 ? 12 : id),
  match: expected,
};
function compare() {
  const sample = $('#sample').value;
  const rows = samples[sample];
  const counts = expected.map(id => rows?.filter(row => row === id).length);
  const issues = [];
  const cells = counts.map((count, i) => {
    const cell = document.createElement('span');
    const id = pad(expected[i]);
    cell.textContent = rows ? id : '–';
    if (!rows) cell.className = 'unknown';
    else if (count !== 1) {
      cell.className = count === 0 ? 'missing' : 'extra';
      issues.push(count === 0 ? `${id} is missing` : `${id} appears ${count} times`);
    }
    return cell;
  });
  $('#grid').replaceChildren(...cells);
  const verdict = $('#verdict');
  verdict.textContent = verdict.dataset.status = !rows ? 'HOLD' : issues.length ? 'REVISE' : 'ACCEPT';
  $('#finding').textContent = !rows
    ? sample === 'denied' ? 'The file could not be read. No IDs can be compared.' : 'The files refer to different revisions. Obtain a matching pair.'
    : issues.length ? `${issues.join('; ')}. The report expects each ID once.` : 'All 42 IDs appear once. This says nothing about permission to write.';
}
$('#sample').addEventListener('change', () => {
  stopTour();
  compare();
});
compare();
fromLink();
$('.screen').hidden = $('.lab').hidden = false;
document.body.classList.add('ready');

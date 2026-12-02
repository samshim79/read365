import { t } from '../i18n.js';
// Progress through the 365 days: days marked done out of 365, as a bar and a percentage.
// Only the 365 day lectures count (not the intro videos in the playlist).

export function renderProgress(root, store, videos) {
  const days = videos.filter((v) => v.day);
  const done = days.filter((v) => store.isDone(v.id)).length;
  const total = days.length;
  const pct = Math.round((done / total) * 100);

  root.replaceChildren();
  const add = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    root.appendChild(el);
    return el;
  };

  add('p', 'big', t('daysDone', done, total, pct));
  const track = add('div', 'track');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-valuenow', pct);
  track.setAttribute('aria-valuemin', 0);
  track.setAttribute('aria-valuemax', 100);
  const fill = document.createElement('div');
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  add('p', 'muted', t('daysLeft', total - done));
}

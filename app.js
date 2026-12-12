import videos from './data/videos.js';
import * as store from './store.js';
import * as player from './player.js';
import readings from './data/readings.js';
import { VERSIONS, versionById, passageUrl, audioUrl, passageAudio } from './bible.js';
import * as reader from './reader.js';
import { hasVideos, buildQueue } from './reading.js';
import { renderPlaylist } from './views/playlist.js';
import { renderProgress } from './views/progress.js';
import { t, applyStatic, videoTitle, LANGUAGES } from './i18n.js';

const $ = (id) => document.getElementById(id);
const indexOf = (id) => videos.findIndex((v) => v.id === id);

store.load(videos[0].id);
if (indexOf(store.current()) < 0) store.setCurrent(videos[0].id);

function showError(msg, id) {
  const box = $('error');
  box.textContent = msg + ' ';
  if (id) {
    const a = document.createElement('a');
    a.href = `https://www.youtube.com/watch?v=${id}&t=${store.position(id)}s`;
    a.textContent = t('openInYouTube');
    box.appendChild(a);
  }
  box.hidden = false;
}

// Chips pick which passage the Bible pane shows; the first passage of a new video loads automatically.
let shownVideo = null;
let shownIdx = 0;
let loadedKey = null; // what the pane currently shows, so unrelated refreshes (Mark done) don't reload it or stop read-aloud
let speakChip = null;
let reading = null;     // { queue, i } while the Bible reading videos are playing in the lecture's player
let readingToken = 0;   // bumped whenever reading is started or cancelled, so a slow start can't take over later
let advanceAfterReading = false; // set when the lecture ends and the day's passages are being read aloud
let autoSpeak = false; // set when read-aloud moves on to the next passage by itself, so it keeps reading once that text loads

function paintSpeakChip() {
  if (!speakChip) return;
  const on = reader.isPlaying();
  speakChip.textContent = on ? '⏹' : '🔊';
  speakChip.setAttribute('aria-label', on ? t('stopReading') : t('readAloud'));
  speakChip.classList.toggle('active', on);
}
reader.setStateListener(paintSpeakChip);
reader.setBeforeSpeak(() => player.pause()); // don't talk over the lecture
// A day can have several passages (e.g. day 288 has four): when one finishes, carry on with the next chip.
reader.setFinishedListener(() => {
  const video = videos[indexOf(store.current())];
  if (shownIdx < (readings[video.day] || []).length - 1) { shownIdx++; autoSpeak = true; renderPassages(video); }
  else if (advanceAfterReading) advanceAfterReading = false; // all read: stay on this lecture
});

function renderPassages(video) {
  if (shownVideo !== video.id) { shownVideo = video.id; shownIdx = 0; }
  const box = $('passages'); // one row of passage chips under the title
  const tools = $('tools');  // 🔊 and ↗, on the title row at the right
  const list = readings[video.day] || [];
  const version = versionById(store.activeVersion());
  box.replaceChildren();
  tools.replaceChildren();
  speakChip = null;
  list.forEach(([label, ref], i) => {
    const a = document.createElement('a');
    a.className = 'chip' + (i === shownIdx ? ' active' : '');
    a.textContent = label;
    a.href = passageUrl(ref, version.id); // fallback: opens YouVersion in a new tab if scripting fails
    a.onclick = (e) => {
      e.preventDefault();
      advanceAfterReading = false;
      if (reading) { startReading(video, i); return; } // jump the reading videos to this passage
      shownIdx = i;
      renderPassages(video);
    };
    box.appendChild(a);
  });
  const active = box.querySelector('.chip.active'); // the row scrolls sideways when a day has many passages
  if (active) active.scrollIntoView({ block: 'nearest', inline: 'center' });
  $('bibleWrap').hidden = !list.length;
  if (!list.length) { reader.stop(); loadedKey = null; return; }
  const [label, ref, endChapter, endVerse] = list[shownIdx];
  if (store.readingSource() && hasVideos(list, store.readingSource())) { // ▶ plays the reading videos from the selected passage; ⏹ goes back to the lecture
    const play = document.createElement('a');
    play.className = 'chip toggle' + (reading ? ' active' : '');
    play.textContent = reading ? '⏹' : '▶';
    play.setAttribute('aria-label', reading ? t('stopVideos') : t('playVideos'));
    play.href = '#';
    play.onclick = (e) => {
      e.preventDefault();
      if (reading) open(store.current());
      else { player.flush(); startReading(video, shownIdx); }
    };
    tools.appendChild(play);
  }
  // Listen mode: YouVersion's narrated audio page (bible.com) in the pane, for versions that have it.
  const listening = store.listen() && !!version.yvAudio;
  const frame = $('bible');
  frame.hidden = !listening;
  $('reader').hidden = listening;
  if (version.yvAudio) {
    const ear = document.createElement('a');
    ear.className = 'chip toggle' + (listening ? ' active' : '');
    ear.textContent = '🎧';
    ear.setAttribute('aria-label', listening ? t('backToText') : t('listen'));
    ear.href = '#';
    ear.onclick = (e) => { e.preventDefault(); advanceAfterReading = false; store.setListen(!listening); renderPassages(video); };
    tools.appendChild(ear);
  }
  if (listening) {
    reader.stop();
    loadedKey = null; // so the text reloads when Listen is turned off
    const url = audioUrl(ref, version.id);
    if (frame.dataset.url !== url) { frame.dataset.url = url; frame.src = url; }
  } else if (frame.dataset.url) {
    delete frame.dataset.url;
    frame.src = 'about:blank'; // stops the narration
  }
  const tracks = version.audio ? passageAudio(ref, endChapter) : []; // recorded audio plays on the lock screen; text-to-speech doesn't
  if (!listening && (tracks.length || (reader.canSpeak && version.bolls))) {
    speakChip = document.createElement('a');
    speakChip.className = 'chip toggle';
    speakChip.href = '#';
    speakChip.onclick = (e) => {
      e.preventDefault();
      if (reader.isPlaying()) advanceAfterReading = false; // stopped by hand: stay on this lecture
      reader.toggle();
    };
    tools.appendChild(speakChip);
    paintSpeakChip();
  }
  const yv = document.createElement('a');
  yv.className = 'chip';
  yv.textContent = '↗';
  yv.setAttribute('aria-label', t('openInYouVersion'));
  yv.href = passageUrl(ref, version.id);
  yv.target = '_blank';
  yv.rel = 'noopener';
  tools.appendChild(yv);
  const key = `${video.id}|${shownIdx}|${version.id}`;
  if (!listening && key !== loadedKey) {
    loadedKey = key;
    const resume = autoSpeak;
    autoSpeak = false;
    reader.show({ el: $('reader'), bolls: version.bolls, ref, endChapter, endVerse, lang: version.lang, fallbackUrl: passageUrl(ref, version.id), tracks, title: label })
      .then((ok) => {
        if (ok) { if (resume) reader.speak(0); }
        else if (advanceAfterReading) advanceAfterReading = false; // the text didn't load: stay on this lecture
      });
  }
}

// Play the day's Bible reading videos in the lecture's player, one after another, from passage `fromPassage`.
// Resolves false when there are no videos for this day (the caller then falls back to the Bible app).
// The day's queue is built ahead, when the lecture opens, so that at the lecture's end the first reading starts at once
// (with the screen locked there is no time to wait for verse times to load).
let prepared = null; // { id, source, queue: Promise }
function prepareReadings(id) {
  const source = store.readingSource();
  const video = videos[indexOf(id)];
  prepared = source && video ? { id, source, queue: buildQueue(readings[video.day] || [], 0, source).catch(() => null) } : null;
}

async function startReading(video, fromPassage = 0) {
  const mine = ++readingToken;
  reader.stop();
  const source = store.readingSource();
  const ready = fromPassage === 0 && prepared && prepared.id === video.id && prepared.source === source;
  const queue = await (ready ? prepared.queue : buildQueue(readings[video.day] || [], fromPassage, source));
  if (mine !== readingToken) return true; // something else took over while the verse times loaded
  if (!queue || !queue.length) return false;
  reading = { queue, i: 0 };
  playSegment();
  return true;
}

function playSegment() {
  const s = reading.queue[reading.i];
  shownIdx = s.passage;
  refresh();
  // In the same chapter video as the passage before: seek, so the sound doesn't stop (screen locked). Otherwise load.
  // A whole chapter has no `end` and plays until the video ends.
  if (reading.i > 0 && player.jump(s.id, s.start, s.end)) return;
  player.load(s.id, s.start, s.end, s.duration + 5);
}

// A reading video finished (or couldn't play): the next one. After the last, back to this lecture (never on to the
// next one by itself: the reader moves on with 다음 / Next).
function nextSegment() {
  reading.i++;
  if (reading.i < reading.queue.length) playSegment();
  else open(store.current());
}

// The lecture ended: open the day's first passage in the YouVersion app, as if ↗ was tapped. False if the day has no reading.
// The app stays on this lecture so the other passage chips are still there on return.
function openBibleApp(video) {
  const list = readings[video.day] || [];
  if (!list.length) return false;
  shownIdx = 0;
  renderPassages(video);
  const url = passageUrl(list[0][1], store.activeVersion());
  // Browsers may block a new window that wasn't opened by a tap (and nothing opens while the screen is locked):
  // then show a one-tap link instead.
  const win = window.open(url, '_blank');
  if (win) { win.opener = null; return true; }
  const box = $('notice');
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = t('openInBibleApp', list[0][0]);
  link.onclick = () => { box.hidden = true; };
  box.replaceChildren(link);
  box.hidden = false;
  return true;
}

// Parked: reading the day's passages aloud when the lecture ends (replaced for now by openBibleApp).
// The lecture ended: read all of today's passages aloud from the first one. False if there is nothing to read.
function readDay(video) {
  const list = readings[video.day] || [];
  const version = versionById(store.activeVersion());
  if (store.listen() && version.yvAudio) return list.length > 0; // Listen mode: stay on this lecture so the narration can be played
  if (!list.length || !(version.audio || (reader.canSpeak && version.bolls))) return false;
  advanceAfterReading = true;
  autoSpeak = true;
  shownIdx = 0;
  loadedKey = null; // reload so the first passage starts from the top
  renderPassages(video);
  return true;
}

function refresh() {
  const id = store.current();
  const i = indexOf(id);
  renderPassages(videos[i]);
  const s = reading && reading.queue[reading.i];
  $('where').textContent = s
    ? t('readingNow', videoTitle(videos[i].title), s.label, reading.i + 1, reading.queue.length)
    : `${videoTitle(videos[i].title)} · ${i + 1} / ${videos.length}`;
  $('prev').disabled = i === 0;
  $('next').disabled = i === videos.length - 1;
  $('done').textContent = store.isDone(id) ? t('done') : t('markDone');
  $('done').classList.toggle('on', store.isDone(id));
  const days = videos.filter((v) => v.day);
  $('doneCount').textContent = t('doneCount', days.filter((v) => store.isDone(v.id)).length, days.length);
}

function open(id) {
  advanceAfterReading = false;
  reading = null;
  readingToken++;
  store.setCurrent(id);
  $('error').hidden = true;
  $('notice').hidden = true;
  player.cue(id, store.position(id));
  prepareReadings(id);
  refresh();
}

function go(delta) {
  const i = indexOf(store.current()) + delta;
  if (i >= 0 && i < videos.length) open(videos[i].id);
}

let currentView = 'playerView';
function show(view) {
  currentView = view;
  for (const v of ['playerView', 'playlistView', 'settingsView']) $(v).hidden = v !== view;
  $('navPlayer').classList.toggle('active', view === 'playerView');
  $('navPlaylist').classList.toggle('active', view === 'playlistView');
  if (view === 'settingsView') renderProgress($('progress'), store, videos); // progress sits in Settings
  $('navSettings').classList.toggle('active', view === 'settingsView');
  if (view === 'playlistView') renderPlaylist($('list'), videos, store, (id) => { open(id); show('playerView'); }, refresh);
}

$('prev').onclick = () => go(-1);
$('next').onclick = () => go(1);
$('done').onclick = () => { store.toggleDone(store.current()); refresh(); };
$('navPlayer').onclick = () => show('playerView');
$('navPlaylist').onclick = () => show('playlistView');
$('reset').onclick = () => {
  if (!confirm(t('startOverConfirm'))) return;
  const day1 = (videos.find((v) => v.day === 1) || videos[0]).id;
  store.resetProgress(day1);
  show('playerView');
  open(day1);
};
$('navSettings').onclick = () => show('settingsView');

for (const v of VERSIONS) $('version').add(new Option(v.name, v.id));
for (const [code, name] of LANGUAGES) $('language').add(new Option(name, code));
$('language').onchange = (e) => {
  store.setLanguage(e.target.value);
  applyStatic();
  renderSettings();
  loadedKey = null; // redraw the Bible pane's messages in the new language
  refresh();
  show(currentView);
};
// Only the versions that fit the "Bible reading - video" choice can be picked (the reading videos are Korean).
function renderSettings() {
  for (const o of $('version').options) o.disabled = !store.versionAllowed(Number(o.value));
  $('version').value = String(store.activeVersion());
  $('afterLecture').value = store.afterLecture();
  $('language').value = store.language();
  $('versionNote').hidden = !store.readingSource();
  $('versionNote').textContent = t(store.readingSource() === 'esv' ? 'versionNoteEsv' : 'versionNote');
}
applyStatic();
renderSettings();
$('version').onchange = (e) => { store.setBibleVersion(Number(e.target.value)); renderSettings(); refresh(); };
$('afterLecture').onchange = (e) => { store.setAfterLecture(e.target.value); renderSettings(); refresh(); };

function flush() { player.flush(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('pagehide', flush);

async function start() {
  $('retry').hidden = true;
  try {
    await player.mount($('yt'), {
      onTick: (t) => { if (!reading) store.savePosition(store.current(), t); },
      onEnded: () => {
        if (reading) { nextSegment(); return; }
        const id = store.current();
        store.savePosition(id, 0);
        // Done is only marked by the reader (the 완료 / Mark done button or the list), never automatically
        refresh();
        const video = videos[indexOf(id)];
        // Per the Settings choice: the reading videos when the day has them; otherwise the Bible app
        const videosFirst = store.readingSource() ? startReading(video) : Promise.resolve(false);
        videosFirst.then((ok) => { if (!ok) openBibleApp(video); }); // and stay on this lecture
      },
      onError: (code) => reading ? nextSegment() : showError(
        code === 100 ? t('videoRemoved') : t('videoBlocked'),
        store.current(),
      ),
    });
    open(store.current());
  } catch (e) {
    showError(e.message);
    $('retry').hidden = false;
  }
}
$('retry').onclick = start;

refresh();
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

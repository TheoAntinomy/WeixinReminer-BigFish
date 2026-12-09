'use strict';
const container = document.getElementById('reminder');
const video = document.getElementById('pet');
const fallback = document.getElementById('fallback');
const bubble = document.getElementById('bubble');
const petArea = document.getElementById('pet-area');
const message = document.getElementById('message');
let finishTimer;
let generation = 0;
let dragging = false;
let disposeMedia = () => {};

function appearance(data) {
  document.documentElement.style.setProperty('--pet-width', `${data.width}px`);
  document.documentElement.style.setProperty('--bubble-width', `${data.bubbleWidth}px`);
  document.documentElement.style.setProperty('--font-size', `${data.fontSize}px`);
  document.documentElement.style.setProperty('--bubble-gap', `${data.bubbleGap}px`);
  document.getElementById('edit-hint').hidden = !data.editing;
}
function stop() {
  generation += 1;
  dragging = false;
  document.body.classList.remove('dragging');
  clearTimeout(finishTimer);
  disposeMedia(); disposeMedia = () => {};
  video.pause(); video.removeAttribute('src'); video.load();
  container.hidden = true;
  window.reminder.interactive(false);
}
window.reminder.onAppearance(appearance);
window.reminder.onPlay((data) => {
  stop();
  const ticket = generation;
  appearance(data.appearance);
  container.hidden = false;
  message.textContent = data.text;
  message.title = data.text;
  video.hidden = false; fallback.hidden = true;
  let reported = false;
  const onPlaying = () => {
    if (generation !== ticket || reported) return;
    reported = true;
    window.reminder.mediaStatus({ id: data.id, status: 'playing', animation: data.animation, width: video.videoWidth, height: video.videoHeight });
  };
  const onError = () => {
    if (generation !== ticket || reported) return;
    reported = true;
    video.hidden = true; fallback.hidden = false;
    message.textContent = '动画播放失败 · 请查看托盘状态';
    window.reminder.mediaStatus({ id: data.id, status: 'error', animation: data.animation, code: video.error?.code || 0 });
  };
  video.addEventListener('playing', onPlaying);
  video.addEventListener('error', onError);
  disposeMedia = () => { video.removeEventListener('playing', onPlaying); video.removeEventListener('error', onError); };
  video.src = data.src;
  video.play().catch(onError);
  // The main process owns lifetime after decoder-ready, including drag extensions.
});
window.reminder.onStop(stop);
for (const element of [bubble, petArea]) {
  element.addEventListener('pointerenter', () => window.reminder.interactive(true));
  element.addEventListener('pointerleave', () => { if (!dragging) window.reminder.interactive(false); });
  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button')) return;
    event.preventDefault();
    dragging = true;
    document.body.classList.add('dragging');
    element.setPointerCapture(event.pointerId);
    window.reminder.drag('start');
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('dragging');
    window.reminder.drag('end');
    window.reminder.interactive(false);
  };
  element.addEventListener('pointerup', end);
  element.addEventListener('pointercancel', end);
  element.addEventListener('lostpointercapture', end);
  element.addEventListener('wheel', (event) => {
    event.preventDefault();
    const field = element === petArea ? 'width' : event.ctrlKey ? 'bubbleWidth' : 'fontSize';
    const step = field === 'fontSize' ? 1 : 20;
    window.reminder.resize(field, event.deltaY < 0 ? step : -step);
  }, { passive: false });
  element.addEventListener('contextmenu', (event) => { event.preventDefault(); window.reminder.openSettings(); });
}
document.getElementById('dismiss').addEventListener('click', () => window.reminder.dismiss());
document.getElementById('settings').addEventListener('click', () => window.reminder.openSettings());
window.reminder.ready();

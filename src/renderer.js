'use strict';
const container = document.getElementById('reminder');
const video = document.getElementById('pet');
const fallback = document.getElementById('fallback');
const bubble = document.getElementById('bubble');
const message = document.getElementById('message');
let current;
let finishTimer;
let generation = 0;
let disposeMedia = () => {};

function stop() {
  generation += 1;
  clearTimeout(finishTimer);
  disposeMedia();
  disposeMedia = () => {};
  video.pause();
  video.removeAttribute('src');
  video.load();
  container.hidden = true;
  window.reminder.interactive(false);
}

window.reminder.onPlay((data) => {
  stop();
  current = data;
  const ticket = generation;
  container.hidden = false;
  message.textContent = data.text;
  video.hidden = false;
  fallback.hidden = true;
  let reported = false;
  const onPlaying = () => {
    if (generation !== ticket || reported) return;
    reported = true;
    window.reminder.mediaStatus({
      status: 'playing', animation: data.animation,
      width: video.videoWidth, height: video.videoHeight
    });
  };
  const onError = () => {
    if (generation !== ticket || reported) return;
    reported = true;
    video.hidden = true;
    fallback.hidden = false;
    message.textContent = '动画播放失败 · 请查看托盘检测状态';
    window.reminder.mediaStatus({ status: 'error', animation: data.animation, code: video.error?.code || 0 });
  };
  const onEnded = () => {
    if (generation !== ticket) return;
    // Leave the last frame visible until the readable reminder duration expires.
    // The next message selects a fresh action; short animations need not loop.
  };
  video.addEventListener('playing', onPlaying);
  video.addEventListener('error', onError);
  video.addEventListener('ended', onEnded);
  disposeMedia = () => {
    video.removeEventListener('playing', onPlaying);
    video.removeEventListener('error', onError);
    video.removeEventListener('ended', onEnded);
  };
  video.src = data.src;
  video.play().catch(onError);
  finishTimer = setTimeout(() => {
    if (generation === ticket) window.reminder.finished(data.id);
  }, data.durationMs);
});
window.reminder.onStop(stop);
bubble.addEventListener('mouseenter', () => window.reminder.interactive(true));
bubble.addEventListener('mouseleave', () => window.reminder.interactive(false));
document.getElementById('dismiss').addEventListener('click', () => window.reminder.dismiss());
window.reminder.ready();

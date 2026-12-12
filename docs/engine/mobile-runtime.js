// Keep the game clock and audio in step when the page leaves the foreground.
// Only the browser game loop is paced. UI events keep their native timing.
const gameDisplay = (() => {
  const touch = matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 1 && matchMedia('(any-pointer: coarse)').matches);
  const framePeriod = 1000 / 30;
  let nextFrame = 0;
  let hiddenAt = document.hidden ? performance.now() : null;
  let hiddenTime = 0;
  let resumeAudio = false;
  let resumeMovie = false;

  function clock() {
    return (hiddenAt ?? performance.now()) - hiddenTime;
  }

  function shouldRun(timestamp) {
    if (hiddenAt !== null) return false;
    if (!touch || !Number.isFinite(timestamp)) return true;
    if (timestamp + 1 < nextFrame) return false;
    // Keep a stable cadence on 60/90/120 Hz displays. Discard time missed
    // during a long map load instead of drawing a burst of catch-up frames.
    if (!nextFrame || timestamp - nextFrame >= framePeriod) nextFrame = timestamp;
    nextFrame += framePeriod;
    return true;
  }

  function wakeAudio() {
    const ctx = window.Module?.SDL2?.audioContext;
    if (!document.hidden && ctx && ['suspended', 'interrupted'].includes(ctx.state)) {
      ctx.resume().catch(() => {});
    }
  }

  function visibility(hidden) {
    if (hidden === (hiddenAt !== null)) return;
    const video = document.getElementById('movie');
    const ctx = window.Module?.SDL2?.audioContext;
    if (hidden) {
      hiddenAt = performance.now();
      resumeAudio = ctx?.state === 'running' || ctx?.state === 'interrupted';
      if (resumeAudio) ctx.suspend().catch(() => {});
      resumeMovie = Boolean(video && !video.paused && !video.ended);
      if (resumeMovie) video.pause();
    } else {
      hiddenTime += performance.now() - hiddenAt;
      hiddenAt = null;
      nextFrame = 0;
      if (resumeAudio) wakeAudio();
      if (resumeMovie && video?.src) video.play().catch(() => { video.controls = true; });
    }
  }

  document.addEventListener('visibilitychange', () => visibility(document.hidden));
  window.addEventListener('pagehide', () => visibility(true));
  window.addEventListener('pageshow', () => visibility(document.hidden));
  for (const name of ['pointerup', 'touchend', 'keydown']) {
    document.addEventListener(name, wakeAudio, {capture:true, passive:true});
  }
  return {touch, clock, shouldRun};
})();

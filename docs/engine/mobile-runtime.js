// Keep the game clock and audio in step when the page leaves the foreground.
// Only the browser game loop is paced. UI events keep their native timing.
const gameDisplay = (() => {
  const override = new URLSearchParams(location.search).get('touch');
  const touch = override === '1' || (override !== '0' && (matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 1 && matchMedia('(any-pointer: coarse)').matches)));
  let match = false;
  let paused = false;
  let insetsDirty = true;
  let simple = false;
  try { simple = localStorage.getItem('wc3-simple') === '1'; } catch {}
  let framePeriod = 1000 / 30;
  let nextFrame = 0;
  let hiddenAt = document.hidden ? performance.now() : null;
  let hiddenTime = 0;
  let resumeAudio = false;
  let resumeMovie = false;

  function pace() {
    framePeriod = 1000 / (simple || (touch && (!match || paused)) ? 30 : 60);
    nextFrame = 0;
  }
  function setMatch(value, frozen) {
    if (paused !== frozen) {
      paused = frozen;
      pace();
    }
    if (match === value) return;
    match = value;
    insetsDirty = true;
    document.documentElement.classList.toggle('desktop-match', !touch && value);
    pace();
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  function setSimple(enabled) {
    simple = enabled;
    try { localStorage.setItem('wc3-simple', simple ? '1' : '0'); } catch {}
    pace();
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  function insets() {
    insetsDirty = false;
    const style = getComputedStyle(document.body);
    const norm = (name, size) => Math.min(0.2, (parseFloat(style[name]) || 0) / Math.max(1, size));
    return [norm('paddingLeft', innerWidth), norm('paddingTop', innerHeight),
      norm('paddingRight', innerWidth), norm('paddingBottom', innerHeight)];
  }
  window.addEventListener('resize', () => { insetsDirty = true; });

  function clock() {
    return (hiddenAt ?? performance.now()) - hiddenTime;
  }

  function shouldRun(timestamp) {
    if (hiddenAt !== null) return false;
    if (!Number.isFinite(timestamp)) return true;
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
  pace();
  return {touch, clock, shouldRun, setMatch, setSimple, insets,
    get match() { return match; }, get simple() { return simple; },
    get insetsDirty() { return insetsDirty; }};
})();

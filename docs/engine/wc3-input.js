/* WC3 browser client input layer — touch (mobile) + gamepad (USB/Bluetooth).
 *
 * The engine consumes emscripten-SDL events; this module synthesizes the
 * matching DOM events (mouse/keyboard/wheel) and uses native hit tests for gameplay.
 *
 * Touch (auto on (pointer:coarse), ?touch=1 forces on, ?touch=0 forces off):
 *   tap               select (left click)
 *   long-press 450ms  command (right click)
 *   drag              pan camera or move via minimap
 *   tap then drag     box select
 *   double tap        order on ground, skip in-engine cinematic
 *   two-finger tap    command (right click) at midpoint
 *   pinch             zoom (wheel)
 * Controller (Gamepad API — OS-paired USB or Bluetooth pads):
 *   left stick / d-pad   move cursor / pan camera
 *   A                    select (left click)
 *   B                    command (right click)
 *   L1 / R1              zoom out / in (wheel)
 *   L2 / R2              rotate camera (Insert / Delete)
 *   Start                menu (Escape)
 *   Back                 quests (F9)
 *   ?fakegamepad=1       test shim: window.fakeGamepad.set({axes:[],buttons:[]})
 */
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var canvas = document.getElementById('canvas');
  if (!canvas) return;
  var statusEl = document.getElementById('input-status');
  function setStatus(msg) { if (statusEl) statusEl.textContent = msg || ''; }

  /* ---------- synthesized DOM events ---------- */
  function dispatchMouse(type, x, y, button) {
    var buttons = type === 'mouseup' ? 0 : (button === 2 ? 2 : button === 1 ? 4 : 1);
    canvas.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, view: window,
      clientX: x, clientY: y, button: button, buttons: buttons
    }));
  }
  function clickAt(x, y, button) {
    dispatchMouse('mousemove', x, y, 0);
    dispatchMouse('mousedown', x, y, button);
    dispatchMouse('mouseup', x, y, button);
  }
  function wheelAt(x, y, delta) {
    canvas.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, view: window,
      clientX: x, clientY: y, deltaY: delta, deltaMode: 0
    }));
  }
  function keyEvent(code, key, down) {
    canvas.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {
      bubbles: true, cancelable: true, view: window, code: code, key: key
    }));
  }

  /* ---------- touch ---------- */
  if (touchControls) {
    document.documentElement.classList.add('touch-mode');
    // WC3_PhoneTarget uses the same rectangles and camera as the engine.
    const MOVIE = -1, UI = 0, GROUND = 1, MAP = 2;
    const fingers = new Map();
    const passive = { passive: false };
    let lastTap = null, hold, drag = null, pair = null;
    function target(x, y) {
      if (!gameDisplay.match || !Module._WC3_PhoneTarget) return UI;
      const r = canvas.getBoundingClientRect();
      return Module._WC3_PhoneTarget((x-r.left)/r.width, (y-r.top)/r.height);
    }
    function endDrag(cancelled) {
      if (!drag) return;
      if (cancelled) Module._WC3_CancelGesture?.();
      dispatchMouse('mouseup', drag.x, drag.y, drag.button);
      drag = null;
    }
    function cancel() {
      clearTimeout(hold);
      endDrag(true);
      lastTap = pair = null;
      fingers.clear();
    }
    function update(t) {
      const p = fingers.get(t.identifier);
      if (!p) return;
      p.x = t.clientX;
      p.y = t.clientY;
      if (Math.hypot(p.x-p.x0, p.y-p.y0) > 9) {
        p.moved = true;
        clearTimeout(hold);
        if (pair) pair.tap = false;
      }
      return p;
    }
    canvas.addEventListener('touchstart', e => {
      e.preventDefault();
      clearTimeout(hold);
      const now = performance.now();
      for (const t of e.changedTouches) {
        const x = t.clientX, y = t.clientY;
        const area = target(x, y);
        const twice = lastTap && now - lastTap.time < 300 &&
          Math.hypot(x-lastTap.x, y-lastTap.y) < 30 && lastTap.area === area;
        fingers.set(t.identifier, {x, y, x0:x, y0:y, time:now, area, twice});
      }
      lastTap = null;
      if (pair) { pair.tap = false; return; }
      if (fingers.size === 1) {
        const [p] = fingers.values();
        if (p.area !== MOVIE && gameDisplay.match) {
          hold = setTimeout(() => {
            if (p.moved || !fingers.size || target(p.x,p.y) !== p.area) return;
            p.held = true;
            clickAt(p.x, p.y, 2);
            navigator.vibrate?.(15);
          }, 450);
        }
        return;
      }
      const [a,b] = fingers.values();
      // Own the whole gesture until both releases, even if the OS delivers
      // them separately. A pinch must never turn into a tap or a camera pan.
      pair = { x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.hypot(a.x-b.x,a.y-b.y),
        tap:fingers.size === 2 && !a.held && !a.moved && a.area > UI && b.area > UI,
        time:a.time };
      endDrag(true);
    }, passive);

    canvas.addEventListener('touchmove', e => {
      e.preventDefault();
      for (const t of e.changedTouches) update(t);
      if (pair) {
        if (fingers.size !== 2 || !gameDisplay.match) return;
        const [a,b] = fingers.values();
        const distance = Math.hypot(a.x-b.x, a.y-b.y);
        if (Math.abs(distance - pair.distance) >= 18) {
          const x = (a.x+b.x)/2, y = (a.y+b.y)/2;
          dispatchMouse('mousemove', x, y, 0);
          wheelAt(x, y, distance > pair.distance ? -120 : 120);
          pair.distance = distance;
          pair.tap = false;
        }
        return;
      }
      const [p] = fingers.values();
      // SDL dispatches wheel events to the control under its last mouse
      // position. Keep that position in the list even if the finger leaves it.
      if (p?.moved && !gameDisplay.match && p.area === UI) {
        const step = Math.max(18, Math.min(32, innerHeight / 30));
        const distance = (p.scrollY ?? p.y0) - p.y;
        if (Math.abs(distance) >= step) {
          dispatchMouse('mousemove', p.x0, p.y0, 0);
          const count = Math.min(8, Math.floor(Math.abs(distance) / step));
          for (let i = 0; i < count; i++) wheelAt(p.x0, p.y0, Math.sign(distance) * 120);
          p.scrollY = (p.scrollY ?? p.y0) - count * step * Math.sign(distance);
        }
        return;
      }
      if (!p || !p.moved || p.held || p.area <= UI) return;
      if (!drag) {
        // One finger pans. A tap followed by a drag draws a selection box.
        const button = p.area === MAP || p.twice ? 0 : 1;
        drag = {button};
        dispatchMouse('mousemove', p.x0, p.y0, 0);
        dispatchMouse('mousedown', p.x0, p.y0, button);
      }
      drag.x = p.x;
      drag.y = p.y;
      dispatchMouse('mousemove', p.x, p.y, drag.button);
    }, passive);

    canvas.addEventListener('touchend', e => {
      e.preventDefault();
      clearTimeout(hold);
      let p;
      for (const t of e.changedTouches) {
        p = update(t);
        fingers.delete(t.identifier);
      }
      if (fingers.size) return;
      const now = performance.now();
      if (pair) {
        if (pair.tap && now-pair.time < 300) clickAt(pair.x, pair.y, 2);
        pair = null;
      } else if (drag) {
        endDrag(false);
      } else if (p && !p.held && !p.moved && now-p.time < 450) {
        if (p.area === MOVIE) {
          if (p.twice && target(p.x,p.y) === MOVIE) {
            keyEvent('Escape','Escape',true);
            keyEvent('Escape','Escape',false);
          }
        } else {
          clickAt(p.x, p.y, p.twice && p.area === GROUND ? 2 : 0);
        }
        if (!p.twice && p.area !== UI) lastTap = {...p, time:now};
      }
    }, passive);
    canvas.addEventListener('touchcancel', cancel);
    for (const name of ['resize','orientationchange','blur','pagehide']) window.addEventListener(name, cancel);
    document.addEventListener('visibilitychange', cancel);
    setStatus('Touch controls on — tap select · hold command · drag pan · pinch zoom');
  }

  /* ---------- gamepad (USB + Bluetooth via Gamepad API) ---------- */
  var padIndex = null;
  var cursor = null;
  var CURSOR_SPEED = 900;   // px/sec at full stick deflection
  var DEAD = 0.18, ROTATE_DEAD = 0.45;
  var prevButtons = [];

  function padStatus(pad) { setStatus('Controller: ' + (pad ? pad.id : '') + (pad ? ' — A select · B command · L1/R1 zoom · L2/R2 rotate · Start menu' : '')); }

  var framePending = false;
  function schedulePadPoll() {
    if (framePending) return;
    framePending = true;
    requestAnimationFrame(poll);
  }
  window.addEventListener('gamepadconnected', function (e) {
    if (e.gamepad) { padIndex = e.gamepad.index; padStatus(e.gamepad); }
    schedulePadPoll();
  });
  window.addEventListener('gamepaddisconnected', function (e) { if (padIndex === e.gamepad.index) { padIndex = null; padStatus(null); } });

  var lastT = performance.now();
  function btn(pad, n) { var b = pad.buttons[n]; return !!(b && (b.pressed || b.value > 0.5)); }

  function poll(now) {
    framePending = false;
    var dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    var pads = navigator.getGamepads ? navigator.getGamepads() : [];
    var pad = null;
    if (padIndex !== null && pads && pads[padIndex]) pad = pads[padIndex];
    if (!pad) {
      for (var i = 0; i < (pads ? pads.length : 0); i++) if (pads[i]) { pad = pads[i]; padIndex = pad.index; padStatus(pad); break; }
    }
    if (pad) {
      var rect = canvas.getBoundingClientRect();
      if (!cursor) cursor = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      var lx = pad.axes[0] || 0, ly = pad.axes[1] || 0;
      if (Math.abs(lx) > DEAD) cursor.x += lx * CURSOR_SPEED * dt;
      if (Math.abs(ly) > DEAD) cursor.y += ly * CURSOR_SPEED * dt;
      cursor.x = Math.max(rect.left + 2, Math.min(rect.right - 2, cursor.x));
      cursor.y = Math.max(rect.top + 2, Math.min(rect.bottom - 2, cursor.y));
      dispatchMouse('mousemove', cursor.x, cursor.y, 0);

      /* d-pad pans camera via arrows */
      var dp = [btn(pad, 12), btn(pad, 13), btn(pad, 14), btn(pad, 15)];
      var dpCodes = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      for (var d = 0; d < 4; d++) if (dp[d] !== !!prevButtons['dp' + d]) { keyEvent(dpCodes[d], dpCodes[d], dp[d]); prevButtons['dp' + d] = dp[d]; }

      /* face + shoulders */
      var b0 = btn(pad, 0), b1 = btn(pad, 1), l1 = btn(pad, 4), r1 = btn(pad, 5), l2 = btn(pad, 6), r2 = btn(pad, 7), start = btn(pad, 9), back = btn(pad, 8);
      if (b0 && !prevButtons.b0) clickAt(cursor.x, cursor.y, 0);
      if (b1 && !prevButtons.b1) clickAt(cursor.x, cursor.y, 2);
      if (r1 && !prevButtons.r1) wheelAt(cursor.x, cursor.y, -120);
      if (l1 && !prevButtons.l1) wheelAt(cursor.x, cursor.y, 120);
      if (r2 !== !!prevButtons.r2) keyEvent('Delete', 'Delete', r2);
      if (l2 !== !!prevButtons.l2) keyEvent('Insert', 'Insert', l2);
      if (start && !prevButtons.start) keyEvent('Escape', 'Escape', true), keyEvent('Escape', 'Escape', false);
      if (back && !prevButtons.back) keyEvent('F9', 'F9', true), keyEvent('F9', 'F9', false);
      prevButtons.b0 = b0; prevButtons.b1 = b1; prevButtons.l1 = l1; prevButtons.r1 = r1;
      prevButtons.l2 = l2; prevButtons.r2 = r2; prevButtons.start = start; prevButtons.back = back;
      schedulePadPoll();
    }
  }
  schedulePadPoll();

  /* ---------- fake gamepad test shim (inert unless ?fakegamepad=1) ---------- */
  if (params.get('fakegamepad') === '1') {
    var fakeState = { id: 'Fake BT Pad (test shim)', index: 0, connected: true, mapping: 'standard',
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, function () { return { pressed: false, value: 0 }; }) };
    var fakeGamepads = function () { var a = []; a[0] = fakeState; return a; };
    try { Object.defineProperty(navigator, 'getGamepads', { value: fakeGamepads, configurable: true }); } catch (e) {}
    window.fakeGamepad = {
      set: function (s) {
        if (s.axes) fakeState.axes = s.axes;
        if (s.buttons) for (var i = 0; i < s.buttons.length; i++) fakeState.buttons[i] = { pressed: !!s.buttons[i], value: s.buttons[i] ? 1 : 0 };
      }
    };
    setTimeout(function () { window.dispatchEvent(new Event('gamepadconnected')); }, 500);
  }
})();

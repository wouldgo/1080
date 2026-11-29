/*
 * Look around inside the 360 video (3DoF: yaw and pitch).
 *
 * A transparent layer gets the mouse / touch / keyboard input and moves
 * the camera of the 360 sphere (sphere.js). The sound field follows the
 * camera (audio.js).
 *
 * Each of the 3 videos has its own view. When you go to another video and
 * then come back, the view is the same as when you left it.
 */
import {setView, degreesPerPixel} from './sphere.js';

const bodyElement = document.querySelector('body')
  , dragLayer = document.querySelector('.drag-layer')
  , views = new Map()
  // Vertical fov (degrees, see sphere.js). It can be changed from the URL
  // to try other values, e.g. ?fov=70
  , urlFov = Number.parseFloat(
    new window.URLSearchParams(window.location.search).get('fov'))
  , defaultView = {
    'yaw': 0,
    'pitch': 0,
    'fov': Number.isFinite(urlFov) ? Math.max(30, Math.min(150, urlFov)) : 90
  }
  , keyStep = 5
  , clampPitch = value => Math.max(-90, Math.min(90, value))
  , wrapYaw = value => ((value % 360) + 360) % 360
  // Inertia after the drag: the speed goes down by e every frictionMs
  , frictionMs = 325
  // Below this speed (degrees per ms) the inertia stops
  , minSpeed = 0.002
  // If the pointer did not move in the last stillMs before release, no inertia
  , stillMs = 80;

let focused = null
  , drag = null
  , inertia = null;

const viewOf = index => {
    if (!views.has(index)) {
      // First time: start from the center of the video
      views.set(index, Object.assign({}, defaultView));
    }

    return views.get(index);
  }
  , apply = () => {
    if (focused) {
      setView(viewOf(focused.index));
    }
  }
  , turn = (deltaYaw, deltaPitch) => {
    if (!focused) {

      return;
    }
    const view = viewOf(focused.index);

    view.yaw = wrapYaw(view.yaw + deltaYaw);
    view.pitch = clampPitch(view.pitch + deltaPitch);
    apply();
  };

const stopInertia = () => {
    if (inertia) {
      window.cancelAnimationFrame(inertia.request);
      inertia = null;
    }
  }
  , startInertia = (speedYaw, speedPitch) => {
    stopInertia();
    if (Math.hypot(speedYaw, speedPitch) < minSpeed) {

      return;
    }
    inertia = {
      'yaw': speedYaw,
      'pitch': speedPitch,
      'last': window.performance.now(),
      'request': 0
    };

    const step = now => {
      if (!inertia) {

        return;
      }
      const elapsed = Math.min(now - inertia.last, 50)
        , decay = Math.exp(-elapsed / frictionMs);

      inertia.last = now;
      turn(inertia.yaw * elapsed, inertia.pitch * elapsed);
      inertia.yaw *= decay;
      inertia.pitch *= decay;

      if (Math.hypot(inertia.yaw, inertia.pitch) < minSpeed) {
        inertia = null;

        return;
      }
      inertia.request = window.requestAnimationFrame(step);
    };

    inertia.request = window.requestAnimationFrame(step);
  };

// End of the video: the next play starts again from the center
bodyElement.addEventListener('player:ended', () => {
  stopInertia();
  views.clear();
  focused = null;
}, false);

bodyElement.addEventListener('player:focus', event => {
  const {index} = event.detail;

  stopInertia();
  focused = {index};
  // Put back the saved view of this video
  apply();
}, false);

dragLayer.addEventListener('pointerdown', event => {
  if (!focused) {

    return;
  }
  stopInertia();
  drag = {
    'posX': event.clientX,
    'posY': event.clientY,
    'time': event.timeStamp,
    'speedYaw': 0,
    'speedPitch': 0
  };
  dragLayer.setPointerCapture(event.pointerId);
  dragLayer.classList.add('dragging');
  dragLayer.focus();
}, false);

dragLayer.addEventListener('pointermove', event => {
  if (!drag || !focused) {

    return;
  }
  // Degrees for each pixel in the middle of the screen (sphere.js)
  const degPerPixel = degreesPerPixel()
    , deltaX = event.clientX - drag.posX
    , deltaY = event.clientY - drag.posY
    // "Grab" feeling, like on YouTube: drag right -> look left
    , deltaYaw = -deltaX * degPerPixel
    , deltaPitch = deltaY * degPerPixel
    , elapsed = event.timeStamp - drag.time;

  if (elapsed > 0) {
    // Smooth the speed a bit, so one jumpy event does not decide the inertia
    const weight = Math.min(1, elapsed / 50);

    drag.speedYaw += ((deltaYaw / elapsed) - drag.speedYaw) * weight;
    drag.speedPitch += ((deltaPitch / elapsed) - drag.speedPitch) * weight;
  }
  drag.posX = event.clientX;
  drag.posY = event.clientY;
  drag.time = event.timeStamp;
  turn(deltaYaw, deltaPitch);
}, false);

const endDrag = event => {
  if (drag &&
    event.type === 'pointerup' &&
    event.timeStamp - drag.time < stillMs) {
    startInertia(drag.speedYaw, drag.speedPitch);
  }
  drag = null;
  dragLayer.classList.remove('dragging');
};

dragLayer.addEventListener('pointerup', endDrag, false);
dragLayer.addEventListener('pointercancel', endDrag, false);

dragLayer.addEventListener('keydown', event => {
  const moves = {
    'ArrowLeft': [-keyStep, 0],
    'ArrowRight': [keyStep, 0],
    'ArrowUp': [0, keyStep],
    'ArrowDown': [0, -keyStep]
  }
  , move = moves[event.key];

  if (move) {
    event.preventDefault();
    stopInertia();
    turn(move[0], move[1]);
  }
}, false);

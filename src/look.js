/*
 * Look around inside the 360 video (3DoF: yaw and pitch).
 *
 * We do not depend on the drag inside the YouTube iframe. A transparent
 * layer gets the mouse / touch / keyboard input and we move the camera
 * with the official IFrame API: player.setSphericalProperties().
 * https://developers.google.com/youtube/iframe_api_reference#Spherical_Video_Controls
 *
 * Each of the 3 videos has its own view. When you go to another video and
 * then come back, the view is the same as when you left it.
 */
const bodyElement = document.querySelector('body')
  , dragLayer = document.querySelector('.drag-layer')
  , views = new Map()
  , keyStep = 5
  , clampPitch = value => Math.max(-90, Math.min(90, value))
  , wrapYaw = value => ((value % 360) + 360) % 360;

let focused = null
  , drag = null;

const viewOf = (index, player) => {
    if (!views.has(index)) {
      // First time: start from the default view of the video
      const start = (player.getSphericalProperties && player.getSphericalProperties()) || {};

      views.set(index, {
        'yaw': Number(start.yaw) || 0,
        'pitch': Number(start.pitch) || 0,
        'fov': Number(start.fov) || 100
      });
    }

    return views.get(index);
  }
  , apply = () => {
    if (!focused || !focused.player.setSphericalProperties) {

      return;
    }
    const view = viewOf(focused.index, focused.player);

    focused.player.setSphericalProperties({
      'yaw': view.yaw,
      'pitch': view.pitch,
      'roll': 0,
      'fov': view.fov
    });
  }
  , turn = (deltaYaw, deltaPitch) => {
    if (!focused) {

      return;
    }
    const view = viewOf(focused.index, focused.player);

    view.yaw = wrapYaw(view.yaw + deltaYaw);
    view.pitch = clampPitch(view.pitch + deltaPitch);
    apply();
  };

bodyElement.addEventListener('player:focus', event => {
  const {index, player} = event.detail;

  focused = {index, player};
  // Put back the saved view of this video. Do it again a bit later,
  // because the 360 renderer can need some time after the switch.
  apply();
  window.setTimeout(apply, 150);
  window.setTimeout(apply, 600);

  const props = player.getSphericalProperties ? player.getSphericalProperties() : null;

  if (!props || Object.keys(props).length === 0) {
    console.warn(`Video ${index}: YouTube does not report it as a 360 video in the embedded player.`);
  }
}, false);

dragLayer.addEventListener('pointerdown', event => {
  if (!focused) {

    return;
  }
  drag = {'x': event.clientX, 'y': event.clientY};
  dragLayer.setPointerCapture(event.pointerId);
  dragLayer.classList.add('dragging');
  dragLayer.focus();
}, false);

dragLayer.addEventListener('pointermove', event => {
  if (!drag || !focused) {

    return;
  }
  const view = viewOf(focused.index, focused.player)
    // Degrees for each pixel: the field of view divided by the width
    , degPerPixel = view.fov / (dragLayer.clientWidth || 800)
    , deltaX = event.clientX - drag.x
    , deltaY = event.clientY - drag.y;

  drag = {'x': event.clientX, 'y': event.clientY};
  // "Grab" feeling, like on YouTube: drag right -> look left
  turn(-deltaX * degPerPixel, deltaY * degPerPixel);
}, false);

const endDrag = () => {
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
    turn(move[0], move[1]);
  }
}, false);

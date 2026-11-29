/*
 * Draws the 360 video with the Pannini projection.
 *
 * The video is equirectangular. A shader runs for each pixel of the screen:
 * it finds the direction you see there (Pannini projection, then the
 * rotation of the view) and reads the video at that direction. Pannini
 * shows a wide field with much less stretching at the sides than the usual
 * perspective, and keeps the vertical lines straight (when pitch is 0).
 *
 * Pannini strength d: 0 = the usual perspective, 1 = full Pannini. It can be
 * changed from the URL to try other values, e.g. ?pannini=0.7
 *
 * View convention (used by look.js; yaw and pitch as in the old YouTube API):
 *  - yaw: degrees, 0 = center of the video, grows when you turn right
 *  - pitch: degrees, positive = look up
 *  - fov: degrees, vertical (from the bottom to the top of the viewport).
 *    On narrow viewports (phone held upright) the view gets taller, so that
 *    the horizontal fov is never below minHorizontalFov.
 *
 * The video is drawn only when something changes: the shown video plays,
 * the view moves, the video changes or jumps to another time. When nothing
 * moves (pause, welcome screen) the GPU does no work.
 */
/* eslint-disable id-length */
// three.js uses x, y, z for its axes
import * as THREE from 'three';

const urlStrength = Number.parseFloat(
    new window.URLSearchParams(window.location.search).get('pannini'))
  , strength = Number.isFinite(urlStrength) ? Math.max(0, urlStrength) : 0.5
  , canvas = document.createElement('canvas')
  , renderer = new THREE.WebGLRenderer({canvas, 'antialias': false})
  , scene = new THREE.Scene()
  // Not used to draw: it holds the rotation of the view, for the shader
  // and for the sound field (audio.js)
  , camera = new THREE.PerspectiveCamera()
  , material = new THREE.ShaderMaterial({
    'uniforms': {
      'map': {'value': null},
      'hasMap': {'value': false},
      // Half size of the screen on the projection plane
      'halfSize': {'value': new THREE.Vector2(1, 1)},
      'strength': {'value': strength},
      // From the view to the world (three.js: x right, y up, -z forward)
      'rotation': {'value': new THREE.Matrix3()}
    },
    'vertexShader': `
      varying vec2 screen;

      void main() {
        screen = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    'fragmentShader': `
      uniform sampler2D map;
      uniform bool hasMap;
      uniform vec2 halfSize;
      uniform float strength;
      uniform mat3 rotation;
      varying vec2 screen;

      const float PI = 3.141592653589793;

      void main() {
        vec2 p = screen * halfSize;
        float d = strength;
        // Inverse Pannini: from the horizontal position to the longitude
        float k = (p.x * p.x) / ((d + 1.0) * (d + 1.0));
        float disc = k * k * d * d - (k + 1.0) * (k * d * d - 1.0);

        if (!hasMap || disc < 0.0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        float cosLon = (-k * d + sqrt(disc)) / (k + 1.0);
        float s = (d + 1.0) / (d + cosLon);
        vec3 view = normalize(vec3(p.x / s, p.y / s, -cosLon));
        vec3 world = rotation * view;
        float lon = atan(world.x, -world.z);
        float lat = asin(clamp(world.y, -1.0, 1.0));

        // The video colors go to the screen as they are (both sRGB)
        gl_FragColor = texture2D(map, vec2(0.5 + lon / (2.0 * PI), 0.5 + lat / PI));
      }
    `,
    'depthTest': false,
    'depthWrite': false
  })
  , screenQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  , textures = new Map()
  , listeners = []
  , toRad = THREE.MathUtils.degToRad
  , toDeg = THREE.MathUtils.radToDeg
  // Smallest horizontal fov (degrees), for the phone held upright
  , minHorizontalFov = 60
  // After a video change or a seek, draw a few frames: the new frame can
  // reach the texture one or two frames after the event
  , framesAfterSeek = 5
  // Above 2 the cost grows a lot and the 4K video does not get sharper
  , maxPixelRatio = 2;

// How many more frames to draw even if the video does not play
let pendingFrames = 1
  , shown = null
  // Vertical fov of the last view (see setView)
  , lastFov = 90
  , aspect = 4 / 3
  , viewHeight = 600;

const redraw = frames => {
  pendingFrames = Math.max(pendingFrames, frames);
};
const redrawAfterSeek = () => redraw(framesAfterSeek);

screenQuad.frustumCulled = false;
scene.add(screenQuad);

camera.rotation.order = 'YXZ';
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
canvas.className = 'sphere';
console.info(`Pannini projection, strength ${strength}`);

const textureOf = video => {
  if (!textures.has(video)) {
    const texture = new THREE.VideoTexture(video);

    // No color conversion: the shader copies the video colors as they are.
    // (With SRGBColorSpace three.js does not decode video textures for a
    // custom shader, and the picture comes out too bright.)
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    // The left and right edges of the video touch: no seam behind you
    texture.wrapS = THREE.RepeatWrapping;
    textures.set(video, texture);
  }

  return textures.get(video);
};

/**
 * Pannini: distance from the middle of the screen, on the projection plane,
 * of a point at this longitude (radians).
 */
const panniniX = lon => (strength + 1) * Math.sin(lon) / (strength + Math.cos(lon));

/**
 * Size of the screen on the projection plane. In the middle of the screen
 * one unit of the plane is one radian, in both directions.
 *  - height: from the vertical fov (Pannini: tan, like the perspective)
 *  - width: from the height and the shape of the screen, made bigger
 *    (and the height with it) when it would show less than minHorizontalFov
 */
const applyFov = () => {
  const halfWidth = Math.max(Math.tan(toRad(lastFov) / 2) * aspect,
    panniniX(toRad(minHorizontalFov) / 2));

  material.uniforms.halfSize.value.set(halfWidth, halfWidth / aspect);
};

/**
 * Degrees for one pixel in the middle of the screen, e.g. for the drag.
 */
export const degreesPerPixel = () =>
  toDeg(2 * material.uniforms.halfSize.value.y) / viewHeight;

const resize = (width, height) => {
  // Hidden (welcome screen): keep the last size
  if (width < 1 || height < 1) {

    return;
  }
  renderer.setSize(width, height);
  aspect = width / height;
  viewHeight = height;
  applyFov();
  redraw(1);
};

/**
 * Put the canvas in the page, before the given element. The canvas always
 * takes the size of the parent, also when the window changes.
 */
export const mount = (parent, before) => {
  parent.insertBefore(canvas, before || null);
  new window.ResizeObserver(entries => {
    const {width, height} = entries[entries.length - 1].contentRect;

    resize(Math.round(width), Math.round(height));
  }).observe(parent);
};

/**
 * Show this video.
 */
export const setVideo = video => {
  if (shown) {
    shown.removeEventListener('seeked', redrawAfterSeek);
    shown.removeEventListener('loadeddata', redrawAfterSeek);
  }
  shown = video;
  // A jump while paused (restart, progress bar) shows a new frame
  video.addEventListener('seeked', redrawAfterSeek);
  video.addEventListener('loadeddata', redrawAfterSeek);
  redrawAfterSeek();

  material.uniforms.map.value = textureOf(video);
  material.uniforms.hasMap.value = true;
};

/**
 * Move the view. See the view convention at the top of the file.
 */
export const setView = ({yaw, pitch, fov}) => {
  camera.rotation.y = -toRad(yaw);
  camera.rotation.x = toRad(pitch);
  camera.updateMatrixWorld();
  material.uniforms.rotation.value.setFromMatrix4(camera.matrixWorld);
  lastFov = fov;
  applyFov();
  redraw(1);
};

/**
 * Called on every animation frame (drawn or not) with the camera, e.g. to
 * rotate the sound field.
 */
export const onFrame = listener => {
  listeners.push(listener);
};

renderer.setAnimationLoop(() => {
  const isPlaying = shown && !shown.paused && !shown.ended;

  if (isPlaying || pendingFrames > 0) {
    renderer.render(scene, camera);
    pendingFrames = Math.max(0, pendingFrames - 1);
  }
  listeners.forEach(listener => listener(camera));
});

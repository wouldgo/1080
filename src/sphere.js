/*
 * Draws the 360 video: the video is a texture on the inside of a sphere,
 * and the camera is at the center.
 *
 * View convention (the same as the old YouTube API, used by look.js):
 *  - yaw: degrees, 0 = center of the video, grows when you turn right
 *  - pitch: degrees, positive = look up
 *  - fov: degrees, measured on the longer side of the viewport
 *
 * The sphere is drawn only when something changes: the shown video plays,
 * the view moves, the video changes or jumps to another time. When nothing
 * moves (pause, welcome screen) the GPU does no work.
 */
/* eslint-disable id-length */
// three.js uses x, y, z for its axes
import * as THREE from 'three';

const canvas = document.createElement('canvas')
  , renderer = new THREE.WebGLRenderer({canvas, 'antialias': false})
  , scene = new THREE.Scene()
  , camera = new THREE.PerspectiveCamera(75, 4 / 3, 1, 1000)
  , geometry = new THREE.SphereGeometry(500, 96, 48)
  , material = new THREE.MeshBasicMaterial({'color': 0x000000})
  , sphere = new THREE.Mesh(geometry, material)
  , textures = new Map()
  , listeners = []
  , toRad = THREE.MathUtils.degToRad
  , toDeg = THREE.MathUtils.radToDeg
  // After a video change or a seek, draw a few frames: the new frame can
  // reach the texture one or two frames after the event
  , framesAfterSeek = 5
  // Above 2 the cost grows a lot and the 4K video does not get sharper
  , maxPixelRatio = 2;

// How many more frames to draw even if the video does not play
let pendingFrames = 1
  , shown = null
  // fov of the last view, measured on the longer side (see setView)
  , lastFov = 100;

const redraw = frames => {
  pendingFrames = Math.max(pendingFrames, frames);
};
const redrawAfterSeek = () => redraw(framesAfterSeek);

// Look at the sphere from the inside
geometry.scale(-1, 1, 1);
// three.js puts the center of the texture on -X: turn it to -Z (forward)
sphere.rotation.y = -Math.PI / 2;
scene.add(sphere);

camera.rotation.order = 'YXZ';
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
canvas.className = 'sphere';

const textureOf = video => {
  if (!textures.has(video)) {
    const texture = new THREE.VideoTexture(video);

    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    textures.set(video, texture);
  }

  return textures.get(video);
};

/**
 * three.js wants the vertical fov; ours is on the longer side.
 */
const applyFov = () => {
  const vertical = camera.aspect >= 1 ?
    2 * toDeg(Math.atan(Math.tan(toRad(lastFov) / 2) / camera.aspect)) :
    lastFov;

  if (camera.fov !== vertical) {
    camera.fov = vertical;
    camera.updateProjectionMatrix();
  }
};

const resize = (width, height) => {
  // Hidden (welcome screen): keep the last size
  if (width < 1 || height < 1) {

    return;
  }
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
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
 * Show this video on the sphere.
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

  material.map = textureOf(video);
  material.color.set(0xffffff);
  material.needsUpdate = true;
};

/**
 * Move the camera. See the view convention at the top of the file.
 */
export const setView = ({yaw, pitch, fov}) => {
  camera.rotation.y = -toRad(yaw);
  camera.rotation.x = toRad(pitch);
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

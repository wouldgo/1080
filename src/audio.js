/*
 * Spatial audio. The videos carry first-order ambisonics (AmbiX: ACN channel
 * order W, Y, Z, X with SN3D normalization). The sound field turns with the
 * camera, so what you look at is in front of you.
 *
 * Two modes:
 *  - 'headphones': binaural rendering with Omnitone (HRTF filters)
 *  - 'speakers': two virtual cardioid microphones at +-60 degrees from
 *    where you look, for normal stereo speakers
 *
 * Graph:
 *   video -> source -> gain (crossfade) -> bus -> router -> Omnitone  -> out
 *                                                       \-> stereo   -/
 */
import Omnitone from 'omnitone';

const context = new (window.AudioContext || window.webkitAudioContext)()
  , isSafari = (/^((?!chrome|android).)*safari/i).test(window.navigator.userAgent)
  // Safari decodes 4 channel AAC in another order
  , channelMap = isSafari ? [2, 0, 1, 3] : [0, 1, 2, 3]
  , micAngle = Math.PI / 3
  , fadeSeconds = 0.25
  , gains = []
  , fourChannels = node => {
    node.channelCount = 4;
    node.channelCountMode = 'explicit';
    node.channelInterpretation = 'discrete';

    return node;
  }
  , bus = fourChannels(context.createGain())
  , routerIn = context.createChannelSplitter(4)
  , routerOut = context.createChannelMerger(4)
  , foa = Omnitone.createFOARenderer(context)
  , stereoIn = context.createChannelSplitter(4)
  , stereoOut = context.createChannelMerger(2)
  // stereoGains[mic][channel]
  , stereoGains = [0, 1].map(mic => [0, 1, 2, 3].map(channel => {
    const gain = context.createGain();

    stereoIn.connect(gain, channel);
    gain.connect(stereoOut, 0, mic);

    return gain;
  }))
  , ready = foa.initialize();

let mode = null;

bus.connect(routerIn);
channelMap.forEach((from, to) => {
  routerIn.connect(routerOut, from, to);
});
routerOut.connect(foa.input);
routerOut.connect(stereoIn);

/**
 * Send the audio of this video into the spatial renderer.
 */
export const attach = video => {
  const source = context.createMediaElementSource(video)
    , gain = fourChannels(context.createGain());

  gain.gain.value = 0;
  source.connect(gain);
  gain.connect(bus);
  gains.push(gain);

  return gains.length - 1;
};

/**
 * Crossfade to the audio of video number `index`.
 */
export const setActive = index => {
  const now = context.currentTime;

  gains.forEach((gain, gainIndex) => {
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(gainIndex === index ? 1 : 0, now + fadeSeconds);
  });
};

/**
 * Browsers start audio only after a user gesture: call this on click.
 */
export const resume = () => context.resume();

export const getMode = () => mode;

export const setMode = newMode => {
  if (newMode === mode) {

    return;
  }
  mode = newMode;
  foa.output.disconnect();
  stereoOut.disconnect();
  if (mode === 'speakers') {
    foa.setRenderingMode('off');
    stereoOut.connect(context.destination);
  } else {
    foa.setRenderingMode('ambisonic');
    foa.output.connect(context.destination);
  }
};

/**
 * Turn the sound field with the camera (a three.js camera at the origin).
 */
export const setOrientation = camera => {
  if (mode === 'speakers') {
    // Columns of the camera matrix: right (x) and back (z), in three.js space
    const matrix = camera.matrixWorld.elements
      , forward = [-matrix[8], -matrix[9], -matrix[10]]
      , left = [-matrix[0], -matrix[1], -matrix[2]];

    [1, -1].forEach((side, mic) => {
      // Microphone direction in three.js space (x right, y up, -z forward)
      const dir = forward.map((value, axis) => (Math.cos(micAngle) * value) +
          (side * Math.sin(micAngle) * left[axis]))
        // To ambisonic space: X forward, Y left, Z up
        , ambiX = -dir[2]
        , ambiY = -dir[0]
        , ambiZ = dir[1]
        // Cardioid: 0.5 * (W + d . (X, Y, Z)), channels in ACN order W Y Z X
        , weights = [0.5, 0.5 * ambiY, 0.5 * ambiZ, 0.5 * ambiX];

      weights.forEach((weight, channel) => {
        stereoGains[mic][channel].gain.value = weight;
      });
    });
  } else {
    // The sound field turns the opposite way of the camera: use the inverse
    // (the Omnitone README says matrixWorld, but that turns it the wrong way)
    foa.setRotationMatrix4(camera.matrixWorldInverse.elements);
  }
};

export const whenReady = () => ready;

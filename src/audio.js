/*
 * Spatial audio. The videos carry first-order ambisonics (AmbiX: ACN channel
 * order W, Y, Z, X with SN3D normalization). The sound field turns with the
 * camera, so what you look at is in front of you. Omnitone renders it
 * binaurally (HRTF filters), for headphones.
 *
 * Graph:
 *   video -> source -> gain (crossfade) -> bus -> router -> Omnitone -> out
 */
import Omnitone from 'omnitone';

const context = new (window.AudioContext || window.webkitAudioContext)()
  , isSafari = (/^((?!chrome|android).)*safari/i).test(window.navigator.userAgent)
  // Safari decodes 4 channel AAC in another order
  , channelMap = isSafari ? [2, 0, 1, 3] : [0, 1, 2, 3]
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
  , ready = foa.initialize();

bus.connect(routerIn);
channelMap.forEach((from, to) => {
  routerIn.connect(routerOut, from, to);
});
routerOut.connect(foa.input);
foa.output.connect(context.destination);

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

/**
 * Turn the sound field with the camera (a three.js camera at the origin).
 */
export const setOrientation = camera => {
  // The sound field turns the opposite way of the camera: use the inverse
  // (the Omnitone README says matrixWorld, but that turns it the wrong way)
  foa.setRotationMatrix4(camera.matrixWorldInverse.elements);
};

export const whenReady = () => ready;

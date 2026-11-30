/*
 * The three synchronized 360 videos (stage, orchestra pit, stalls).
 *
 * Only one video plays at a time; the others wait paused. Two things keep
 * the switch fast:
 *  - Parking: while you watch, the paused videos are moved near the current
 *    time when their buffer does not cover it. So at the switch the data is
 *    already downloaded and only the decoding is left.
 *  - Measured lead: the next video is paused a bit ahead of the current time
 *    and starts when the current one reaches it, so the music does not jump.
 *    The lead is not fixed: it comes from how long the last seeks and starts
 *    took on this device.
 * At the start a short download measures the connection, and the biggest
 * video size that it can carry is chosen (or the one asked with ?q=).
 *
 * The picture changes on the first frame of the new video
 * (requestVideoFrameCallback), never on an old or black frame.
 *
 * Events on <body> (used by controls.js and look.js):
 *  player:ready, player:playing, player:paused, player:ended,
 *  player:time {buffer, progress, currentTime, duration},
 *  player:focus {index}
 */
import {videoBase, videos, firstVideo, encodings, renditions, framerate, audioBitrate}
  from './config.js';
import * as sphere from './sphere.js';
import * as audio from './audio.js';

const bodyElement = document.querySelector('body')
  , stageElement = document.querySelector('.stage')
  , dragLayer = stageElement.querySelector('.drag-layer')
  // Parking: the paused videos must have data from now to now + parkCover
  , parkCover = 3
  , parkEveryMs = 500
  // A video is parked again only after this many seconds of playback, in
  // case the browser buffers little for paused videos
  , parkMinGap = 1.5
  // Lead = seek time * leadFactor + start time, between leadMin and leadMax
  , leadFactor = 1.3
  , leadMin = 0.08
  , leadMax = 2
  // Bandwidth measure at the start: download for at most measureMaxMs or
  // measureBytes. The choice is pessimistic (the size does not change
  // later): a size is chosen when the line carries its highest bitrate
  // times bandwidthMargin, i.e. all the 3 videos downloading at the same
  // time (the paused ones are parked).
  , measureMaxMs = 3000
  , measureBytes = 3 * 1024 * 1024
  , bandwidthMargin = 3
  , emit = (name, detail) => {
    bodyElement.dispatchEvent(new window.CustomEvent(name, {detail}));
  }
  , once = (target, name) => new Promise(resolve => {
    target.addEventListener(name, resolve, {'once': true});
  })
  , nextFrame = () => new Promise(resolve => {
    window.requestAnimationFrame(resolve);
  })
  // First frame of a video that just started to play
  , firstFrame = video => new Promise(resolve => {
    if (video.requestVideoFrameCallback) {
      video.requestVideoFrameCallback(() => resolve());
    } else {
      once(video, 'playing').then(resolve);
    }
  })
  // Seconds, averaged on the last measures (starting guesses)
  , timing = {'seek': 0.15, 'start': 0.04}
  , measure = (key, seconds) => {
    timing[key] = (timing[key] * 0.7) + (seconds * 0.3);
  }
  , lead = () => Math.max(leadMin,
    Math.min(leadMax, (timing.seek * leadFactor) + timing.start))
  , covers = (video, from, to) => {
    for (let index = 0; index < video.buffered.length; index += 1) {
      if (video.buffered.start(index) <= from && to <= video.buffered.end(index)) {

        return true;
      }
    }

    return false;
  }
  , elements = []
  // Media time of the last park, for each video
  , parkedAt = [];

let focused = firstVideo
  , isReady = false
  , isPlaying = false
  , hasStarted = false
  , isSwitching = false
  , maxDuration = -1
  , lastSecond = -1
  , lastPark = 0;

/**
 * AV1 when the browser decodes it smoothly at this size, otherwise H.264.
 */
const chooseEncoding = async rendition => {
  const probe = document.createElement('video')
    , fallback = encodings[encodings.length - 1];

  for (const encoding of encodings.slice(0, -1)) {
    if (probe.canPlayType(encoding.contentType) !== '' &&
      window.navigator.mediaCapabilities) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const info = await window.navigator.mediaCapabilities.decodingInfo({
          'type': 'file',
          'video': {
            'contentType': encoding.contentType.replace(/, mp4a[^"]*/, ''),
            'width': rendition.width,
            'height': rendition.height,
            'bitrate': rendition.bitrate[encoding.name],
            framerate
          }
        });

        if (info.supported && info.smooth) {

          return encoding;
        }
      } catch (error) {
        console.warn('decodingInfo failed', error);
      }
    }
  }

  return fallback;
};

/**
 * Download the start of a file for a short time and return the speed of
 * the connection in bits per second (0 if the download fails). The time
 * counts from the request, so the delay of the server is in the measure:
 * the player does many small requests (seeks), and that delay matters.
 */
const measureBandwidth = async url => {
  const controller = new window.AbortController()
    , timer = window.setTimeout(() => controller.abort(), measureMaxMs)
    , begin = window.performance.now();
  let bytes = 0;

  try {
    const response = await window.fetch(url, {
        'cache': 'no-store',
        'signal': controller.signal
      })
      , reader = response.body.getReader();

    while (bytes < measureBytes) {
      // eslint-disable-next-line no-await-in-loop
      const {done, value} = await reader.read();

      if (done) {
        break;
      }
      bytes += value.length;
    }
    controller.abort();
  } catch (error) {
    // Aborted after measureMaxMs: the bytes so far are the measure
    if (error.name !== 'AbortError') {
      console.warn('Bandwidth measure failed', error);

      return 0;
    }
  } finally {
    window.clearTimeout(timer);
  }
  const seconds = (window.performance.now() - begin) / 1000;

  return seconds > 0 ? bytes * 8 / seconds : 0;
};

/**
 * The biggest size (and its encoding) that the connection can carry, or
 * the one asked in the URL (?q=4k, 1080, 720, 480).
 */
const chooseRendition = async() => {
  const asked = renditions.find(({name}) =>
      name === new window.URLSearchParams(window.location.search).get('q'))
    , smallest = renditions[renditions.length - 1];

  if (asked) {
    const encoding = await chooseEncoding(asked);

    console.info(`Video size ${asked.name} (from the URL), ${encoding.name}`);

    return {'rendition': asked, encoding};
  }

  const bandwidth = await measureBandwidth(
    `${videoBase}${videos[0].name}${smallest.suffix}` +
    `${encodings[encodings.length - 1].suffix}`);
  let choice = null;

  if (bandwidth > 0) {
    for (const rendition of renditions) {
      // eslint-disable-next-line no-await-in-loop
      const encoding = await chooseEncoding(rendition)
        , needed = (rendition.bitrate[encoding.name] + audioBitrate) *
          bandwidthMargin;

      if (needed <= bandwidth) {
        choice = {rendition, encoding};
        break;
      }
    }
  }
  if (!choice) {
    // Slower than the smallest size, or no measure: the smallest size
    choice = {'rendition': smallest, 'encoding': await chooseEncoding(smallest)};
  }
  console.info(`Bandwidth ${(bandwidth / 1e6).toFixed(1)} Mbit/s: ` +
    `video size ${choice.rendition.name}, ${choice.encoding.name}`);

  return choice;
};

const createVideo = src => {
  const video = document.createElement('video');

  video.className = 'source';
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.preload = 'auto';
  video.src = src;
  stageElement.insertBefore(video, dragLayer);

  return video;
};

const emitTime = force => {
  const video = elements[focused]
    , time = video.currentTime
    , second = Math.floor(time);

  if (!force && second === lastSecond) {

    return;
  }
  lastSecond = second;

  let buffered = time;

  for (let index = 0; index < video.buffered.length; index += 1) {
    if (video.buffered.start(index) <= time && time <= video.buffered.end(index)) {
      buffered = video.buffered.end(index);
    }
  }

  emit('player:time', {
    'buffer': maxDuration > 0 ? buffered / maxDuration : 0,
    'progress': maxDuration > 0 ? time / maxDuration : 0,
    'currentTime': Math.round(time),
    'duration': maxDuration
  });
};

/**
 * Move the paused videos near the current time when their buffer does not
 * cover it, so that a switch finds the data already there.
 */
const park = () => {
  if (!isPlaying || isSwitching) {

    return;
  }
  const now = elements[focused].currentTime
    , to = Math.min(now + parkCover, maxDuration);

  elements.forEach((video, index) => {
    const last = parkedAt[index]
      , canPark = last === undefined || now < last || now - last >= parkMinGap;

    if (index !== focused && canPark && !video.seeking && !covers(video, now, to)) {
      parkedAt[index] = now;
      video.currentTime = now;
    }
  });
};

const onFrame = () => {
  if (!hasStarted) {

    return;
  }
  emitTime(false);

  const time = window.performance.now();

  if (time - lastPark > parkEveryMs) {
    lastPark = time;
    park();
  }
};

/**
 * Show video `index`: picture, sound and saved view (look.js).
 */
const focus = index => {
  focused = index;
  sphere.setVideo(elements[index]);
  audio.setActive(index);
  emit('player:focus', {index});
};

/**
 * Seek and wait until the frame is ready. Returns the seconds it took.
 */
const seek = async(video, time) => {
  const begin = window.performance.now();

  video.currentTime = time;
  await once(video, 'seeked');

  return (window.performance.now() - begin) / 1000;
};

const switchTo = async newIndex => {
  if (!isReady || isSwitching || newIndex === focused) {

    return;
  }
  isSwitching = true;

  const oldVideo = elements[focused]
    , newVideo = elements[newIndex]
    , clicked = window.performance.now()
    , buffered = covers(newVideo, oldVideo.currentTime, oldVideo.currentTime + 1);
  let margin = lead();

  try {
    if (oldVideo.paused) {
      await seek(newVideo, oldVideo.currentTime);
    } else {
      for (;;) {
        const target = Math.min(oldVideo.currentTime + margin, maxDuration)
          // eslint-disable-next-line no-await-in-loop
          , seconds = await seek(newVideo, target);

        measure('seek', seconds);
        if (oldVideo.currentTime < target) {
          // Start the new video when the old one is at the target, minus
          // the time a start takes on this device
          while (!oldVideo.paused &&
            oldVideo.currentTime < target - timing.start) {
            // eslint-disable-next-line no-await-in-loop
            await nextFrame();
          }
          break;
        }
        // The seek was slower than the lead: try again with more margin
        margin = Math.min(leadMax, margin * 2);
      }

      if (!oldVideo.paused) {
        const begin = window.performance.now()
          , shown = firstFrame(newVideo);

        await newVideo.play();
        await shown;
        measure('start', (window.performance.now() - begin) / 1000);
      }
    }

    focus(newIndex);
    oldVideo.pause();
    console.info(`Switch to ${videos[newIndex].name}: ` +
      `${Math.round(window.performance.now() - clicked)} ms ` +
      `(data ${buffered ? 'already buffered' : 'not buffered'}, ` +
      `seek ${Math.round(timing.seek * 1000)} ms, ` +
      `start ${Math.round(timing.start * 1000)} ms, ` +
      `drift ${Math.round((oldVideo.currentTime - newVideo.currentTime) * 1000)} ms)`);
  } catch (error) {
    console.error('Switch failed', error);
  } finally {
    isSwitching = false;
    if (isPlaying) {
      emit('player:playing');
    }
  }
};

export const nextVideo = () => switchTo((focused + 1) % elements.length);

export const prevVideo = () => switchTo((focused - 1 + elements.length) % elements.length);

export const restart = () => {
  elements.forEach(video => {
    video.currentTime = 0;
  });
  lastSecond = -1;
  emitTime(true);
};

export const play = async() => {
  if (!isReady) {

    return;
  }
  const video = elements[focused];

  if (isPlaying) {
    isPlaying = false;
    video.pause();
    emit('player:paused');

    return;
  }

  isPlaying = true;
  try {
    await audio.resume();
    await video.play();
  } catch (error) {
    isPlaying = false;
    console.error('Play failed', error);

    return;
  }

  stageElement.classList.add('active');
  if (!hasStarted) {
    hasStarted = true;
    focus(focused);
  }
  emit('player:playing');
};

bodyElement.addEventListener('controls:skipTo', event => {
  const {detail} = event;

  if (isReady && maxDuration > 0 && typeof detail === 'number') {
    elements[focused].currentTime = maxDuration * Math.max(0, Math.min(1, detail));
    lastSecond = -1;
  }
}, false);

/**
 * At the end: everything as on the first load, without reloading the page.
 * The welcome screen comes back (controls.js), the first video is ready.
 */
const backToStart = () => {
  isPlaying = false;
  hasStarted = false;
  elements.forEach(video => {
    video.pause();
    video.currentTime = 0;
  });
  parkedAt.length = 0;
  lastSecond = -1;
  focused = firstVideo;
  sphere.setVideo(elements[firstVideo]);
  audio.setActive(firstVideo);
  stageElement.classList.remove('active');
  emit('player:ended');
};

const start = async() => {
  const {rendition, encoding} = await chooseRendition();

  sphere.mount(stageElement, dragLayer);
  sphere.onFrame(audio.setOrientation);
  sphere.onFrame(onFrame);

  videos.forEach(({name}) => {
    const video = createVideo(
      `${videoBase}${name}${rendition.suffix}${encoding.suffix}`);

    elements.push(video);
    audio.attach(video);
    video.addEventListener('ended', () => {
      if (video === elements[focused]) {
        backToStart();
      }
    });
    video.addEventListener('error', () => {
      console.error(`Video ${name}: cannot load`, video.error);
    });
  });

  await Promise.all([
    ...elements.map(video => once(video, 'loadedmetadata')),
    once(elements[focused], 'canplay'),
    audio.whenReady()
  ]);

  maxDuration = Math.max(...elements.map(video => video.duration));
  sphere.setVideo(elements[focused]);
  isReady = true;
  emit('player:ready');
};

start().catch(error => {
  console.error('Player start failed', error);
});

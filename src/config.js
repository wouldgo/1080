/*
 * Where the videos are and how they are encoded.
 *
 * Online the videos come from the Cloudflare R2 bucket "listen-to-the-theatre"
 * (its CORS policy must allow the origin of the page). On localhost they are
 * served from video/web/ next to the page; add ?videos=r2 to the URL to try
 * the online videos from localhost.
 */
const r2Base = 'https://pub-03babead75384abe9f8db05a22b683c4.r2.dev/'
  , localBase = './video/web/'
  , isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  , forceR2 = new window.URLSearchParams(window.location.search).get('videos') === 'r2';

export const videoBase = isLocal && !forceR2 ? localBase : r2Base;

// Same order as the old YouTube players: stage, orchestra pit, stalls
export const videos = [
  {'name': 'palco', 'label': 'Palco'},
  {'name': 'orchestra', 'label': 'Buca d\'orchestra'},
  {'name': 'platea', 'label': 'Platea'}
];

// The video shown first, on load and when the performance starts again
export const firstVideo = videos.findIndex(({name}) => name === 'orchestra');

// Each video exists in two versions. AV1 first: it is used when the browser
// can decode it smoothly, otherwise H.264. The audio is the same in both:
// first-order ambisonics (AmbiX, 4 channels) in AAC.
export const encodings = [
  {
    'name': 'av1',
    'suffix': '.av1.mp4',
    'contentType': 'video/mp4; codecs="av01.0.12M.08, mp4a.40.2"'
  },
  {
    'name': 'h264',
    'suffix': '.h264.mp4',
    'contentType': 'video/mp4; codecs="avc1.640033, mp4a.40.2"'
  }
];

// Each video in each encoding exists in these sizes, the biggest first
// (scripts/encode-renditions.sh makes the smaller ones). The file is
// <name><suffix><encoding suffix>, e.g. palco.720.av1.mp4.
// bitrate: the video bitrate to plan for (bits per second), used to choose
// the size that the connection can carry. H.264: the cap of the encoder.
// AV1: the highest average of the 3 videos + 30% (its cap is much higher,
// but it only stops rare peaks: see scripts/encode-renditions.sh).
export const renditions = [
  {
    'name': '4k',
    'suffix': '',
    'width': 3840,
    'height': 1920,
    'bitrate': {'av1': 11000000, 'h264': 16000000}
  },
  {
    'name': '1080',
    'suffix': '.1080',
    'width': 2160,
    'height': 1080,
    'bitrate': {'av1': 4300000, 'h264': 5500000}
  },
  {
    'name': '720',
    'suffix': '.720',
    'width': 1440,
    'height': 720,
    'bitrate': {'av1': 2600000, 'h264': 2800000}
  },
  {
    'name': '480',
    'suffix': '.480',
    'width': 960,
    'height': 480,
    'bitrate': {'av1': 1500000, 'h264': 1400000}
  }
];

export const framerate = 30000 / 1001;

// Bits per second of the audio track (the same in all the files)
export const audioBitrate = 256000;

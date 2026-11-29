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

// Each video exists in two versions. AV1 first: it is used when the browser
// can decode it smoothly, otherwise H.264. The audio is the same in both:
// first-order ambisonics (AmbiX, 4 channels) in AAC.
export const encodings = [
  {
    'suffix': '.av1.mp4',
    'contentType': 'video/mp4; codecs="av01.0.12M.08, mp4a.40.2"',
    'bitrate': 11000000
  },
  {
    'suffix': '.h264.mp4',
    'contentType': 'video/mp4; codecs="avc1.640033, mp4a.40.2"',
    'bitrate': 16000000
  }
];

export const videoSize = {'width': 3840, 'height': 1920, 'framerate': 30000 / 1001};

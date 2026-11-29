/*
 * Where the videos are and how they are encoded.
 *
 * In development the videos are served from video/web/ next to the page.
 * For production, change videoBase to the public URL of the R2 bucket
 * (the bucket must send CORS headers for this origin).
 */
export const videoBase = './video/web/';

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

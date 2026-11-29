#!/usr/bin/env bash
#
# Encodes the 360 videos in smaller resolutions, for slow connections.
#
# For each source in video/ and each height it writes, in video/web/:
#   <name>.<height>.av1.mp4   AV1 (SVT-AV1)
#   <name>.<height>.h264.mp4  H.264 (x264)
# The audio (first-order ambisonics, 4 channels, AAC) is copied as it is.
# The 4K files (<name>.av1.mp4, <name>.h264.mp4) are not touched.
#
# Same structure as the 4K files: 2:1 equirectangular, a keyframe every
# 30 frames (fast seeks: the switch between videos seeks a lot), moov at
# the start (playback starts before the download ends).
#
# Usage: scripts/encode-renditions.sh [height...]   (default: 1080 720 480)
# Env:   JOBS=3 parallel encodes, FORCE=1 to overwrite existing files,
#        CODECS="av1 h264" the codecs to encode.
set -euo pipefail

cd "$(dirname "$0")/../video"
mkdir -p web

# source file -> name used by the player (src/config.js)
declare -A sources=(
  [Palc_Finale_HQ_02.mp4]=palco
  [Orch_Finale_HQ_02.mp4]=orchestra
  [Plat_Finale_HQ_02.mp4]=platea
)

# Max bitrate (kbps) for each height: AV1 and H.264. The quality is set by
# the CRF; the cap keeps the busy scenes inside what a slow line can carry.
# AV1: SVT-AV1 "capped CRF" starves the whole GOP when the cap is near the
# bitrate of a busy scene (moving people become blurred ghosts), so the cap
# is high and the buffer large (4x): it only stops the rare peaks.
declare -A av1Max=([1440]=8500 [1080]=5000 [720]=3600 [480]=2100)
declare -A h264Max=([1440]=9000 [1080]=5500 [720]=2800 [480]=1400)

if (($#)); then
  heights=("$@")
else
  heights=(1080 720 480)
fi
jobs=${JOBS:-3}
read -r -a codecs <<< "${CODECS:-av1 h264}"

encode() {
  local source=$1 name=$2 height=$3 codec=$4
  local width=$((height * 2))
  local out="web/${name}.${height}.${codec}.mp4"
  local video

  if [[ -e $out && -z ${FORCE:-} ]]; then
    echo "skip $out (exists)"
    return
  fi

  if [[ $codec == av1 ]]; then
    video=(-c:v libsvtav1 -preset 6 -crf 32
      -maxrate "${av1Max[$height]}k" -bufsize "$((av1Max[$height] * 4))k")
  else
    video=(-c:v libx264 -preset slow -profile:v high -crf 21
      -maxrate "${h264Max[$height]}k" -bufsize "$((h264Max[$height] * 2))k"
      -keyint_min 30 -sc_threshold 0)
  fi

  echo "start $out"
  ffmpeg -hide_banner -loglevel error -nostdin -y -i "$source" \
    -map 0:v:0 -map 0:a:0 \
    -vf "scale=${width}:${height}:flags=lanczos" -pix_fmt yuv420p -g 30 \
    "${video[@]}" \
    -c:a copy -movflags +faststart \
    "${out}.part.mp4" 2> >(grep -v '^Svt' >&2)
  mv "${out}.part.mp4" "$out"
  echo "done  $out ($(du -h "$out" | cut -f1))"
}
for height in "${heights[@]}"; do
  if [[ -z ${av1Max[$height]:-} ]]; then
    echo "unknown height $height (known: ${!av1Max[*]})" >&2
    exit 1
  fi
done

for height in "${heights[@]}"; do
  for source in "${!sources[@]}"; do
    for codec in "${codecs[@]}"; do
      printf '%s %s %s %s\n' "$source" "${sources[$source]}" "$height" "$codec"
    done
  done
done | xargs -P "$jobs" -L 1 bash -c "$(declare -A -p av1Max h264Max); $(declare -f encode); encode \"\$@\"" _

---
id: ffmpeg
name: Video and sound with FFmpeg
does: cut, convert, shrink or join videos and sound, make a GIF
words: ffmpeg, video, mp4, mp3, gif, clip, trim, convert, audio, mov, mkv, webm, subtitle
needs: ffmpeg 4
files:
---
Work on files inside the project folder; ask the user to put the video there. Always write a new file, never over the old one. -n refuses to overwrite. Commands get no typing.
Look first:
check $ ffprobe -v error -show_entries format=duration:stream=codec_type,width,height -of json in.mp4
Cut 10 seconds from second 5:
start $ ffmpeg -n -ss 5 -i in.mp4 -t 10 -c:v libx264 -crf 20 -c:a aac cut.mp4
Smaller, 720 high:
start $ ffmpeg -n -i in.mp4 -vf scale=-2:720 -c:v libx264 -crf 28 -c:a aac small.mp4
Only the sound:
start $ ffmpeg -n -i in.mp4 -vn -q:a 2 sound.mp3
GIF:
start $ ffmpeg -n -i in.mp4 -vf "fps=12,scale=480:-1:flags=lanczos" clip.gif
Join: list.txt with lines file 'a.mp4', all of the same kind:
start $ ffmpeg -n -f concat -safe 1 -i list.txt -c copy joined.mp4
Upright 9:16: -vf "crop=ih*9/16:ih,scale=1080:1920".
check $ ffprobe -v error -show_entries format=duration -of csv=p=0 cut.mp4
check file cut.mp4
if "not divisible by 2": use -2 in scale, not -1.
if "already exists": choose another name.
if "No such file or directory": check the name with list_files; put names with spaces in quotes.
if "Unknown encoder": use mpeg4 in place of libx264.
if "moov atom not found": the video is damaged or not finished.

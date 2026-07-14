# Third-party notices

## PyInstaller

Windows release packages use [PyInstaller](https://pyinstaller.org/) 6.21.0 to
create the local server executable. PyInstaller is licensed under GPL-2.0-or-later
with a special exception that permits distributing programs built with it.

PyInstaller is a build-time dependency. It is not required when running from
source with Python.

## FFmpeg

FFmpeg is **not bundled** with this project or its release package.

Modern Edge and Chrome can record H.264/AAC MP4 directly. On browsers that only
provide WebM, the local server may use an independently installed FFmpeg found
on the system PATH. FFmpeg remains a separate program and is governed by its
own license and build configuration. See <https://ffmpeg.org/legal.html>.

#!/bin/sh
# Builds the app icon and Android icons from assets/logo/*.svg (the RF
# monogram Matt chose on 2026-12-03). Needs rsvg-convert and ImageMagick
# (brew install librsvg imagemagick). Run from the repo root.
set -e
A=assets
BG='#11342D'
# iOS / Expo icon and web favicon: 1024 px, opaque RGB (App Store refuses alpha).
rsvg-convert -w 1024 -h 1024 $A/logo/referralfit-icon.svg | magick - -background "$BG" -alpha remove -alpha off -define png:color-type=2 $A/icon-referralfit.png
# Android adaptive icon: the mark inside the 66% safe zone of a 1024 canvas.
rsvg-convert -w 560 $A/logo/referralfit-mark.svg | magick -size 1024x1024 xc:none - -gravity center -composite $A/android-icon-foreground.png
magick -size 1024x1024 xc:"$BG" -define png:color-type=2 $A/android-icon-background.png
rsvg-convert -w 560 $A/logo/referralfit-mark.svg | magick - -fill white -colorize 100 miff:- | magick -size 1024x1024 xc:none - -gravity center -composite $A/android-icon-monochrome.png

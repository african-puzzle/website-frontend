# Test content of the help pages

Not in the public build. `node scripts/help/test-build.mjs` copies `src/content/help/`, lays `content/` on top
of it, makes grey sample recordings with ffmpeg, and builds into `node_modules/.cache/help-test/dist/`.
The texts are for pictures and measures only. They are not checked and must not be published.

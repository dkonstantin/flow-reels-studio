# Tactile reel template (no character)
bash setup.sh                       # fonts, textures, puppeteer-core
node render.mjs --stills 20,200,520 # QA stills -> out/still_<f>.jpg
npm run render                      # out/video.mp4 + out/sfx.wav -> out/reel.mp4
Edit: src/scenes_a.js, src/scenes_b.js (scenes + buildGlobals: header sections, captions, halftone wipes).
Do not edit engine.js unless a rule in SKILL.md section 10 requires it.

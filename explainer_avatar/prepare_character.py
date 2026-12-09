"""Reuse the project's calibrated four-pose mouth engine for Remotion sprites."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
ROOT = Path(__file__).resolve().parents[3]
PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'character-lipsync/scripts'))
from mouth import open_mouth
from lipsync import load_audio, mouth_envelope
cfg = json.loads((ROOT / 'reels/png-avatar-guide/char_config.json').read_text())
cfg['schedule'] = [[0,'1'], [1.7,'2'], [3.4,'3'], [5.1,'4'], [6.8,'1'], [16.8,'2'], [22.7,'4'], [29.35,'1'], [38.15,'2'], [48.4,'4'], [56.5,'1']]
for key, pose in cfg['poses'].items():
    pose['image'] = f'../../char/pose{key}.png'
cfg['character']['anchor'] = 'bottom-center'
cfg['character']['offset'] = [0,0]
(PROJECT / 'char_config.json').write_text(json.dumps(cfg, ensure_ascii=False, indent=2))
y,sr = load_audio(str(PROJECT / 'voice.wav'))
env = mouth_envelope(y,sr,30,cfg['threshold'],cfg['gate_db'])
(PROJECT/'src/mouth_envelope.json').write_text(json.dumps({'mouth':[round(float(x),3) for x in env]}))
target=PROJECT/'public/character';target.mkdir(exist_ok=True)
for key, pose in cfg['poses'].items():
    original=np.array(Image.open(ROOT/f'char/pose{key}.png').convert('RGBA'))
    (x0,y0),(x1,y1)=pose['lips']
    for level in range(9):
        output=target/f'pose{key}_{level}.png'
        if output.exists(): continue
        im=Image.fromarray(open_mouth(original,pose['lips'],(x1-x0)*cfg['hmax_ratio']*level/8,curve=pose['curve']))
        im.thumbnail((720,720),Image.Resampling.LANCZOS)
        im.save(output)
print('Prepared calibrated four-pose character and lipsync')

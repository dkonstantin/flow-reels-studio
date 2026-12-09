import subprocess
from PIL import Image, ImageDraw, ImageFont

frames = [340, 480, 600, 1040, 1340]
# 340: Script
# 480: Voice
# 600: Timings
# 1040: Cards
# 1340: Sound

def render_stills(prefix):
    for f in frames:
        cmd = f'export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" && npx remotion still Reel out/{prefix}_f{f}.png --frame {f}'
        subprocess.run(cmd, shell=True, check=True)


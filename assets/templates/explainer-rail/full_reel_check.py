import subprocess
from PIL import Image

# 8 key frames across the whole video:
# 40: Hook avatar
# 150: Hook invoice
# 340: 01 Script
# 600: 03 Timings
# 1040: 06 Cards
# 1460: 09 Render (Dark mode)
# 1680: Recap
# 1980: Outro Profile
frames = [40, 150, 340, 600, 1040, 1460, 1680, 1980]

for f in frames:
    cmd = f'export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" && npx remotion still Reel out/final_f{f}.png --frame {f}'
    subprocess.run(cmd, shell=True, check=True)

images = [Image.open(f'out/final_f{f}.png') for f in frames]
tw, th = 300, 533
resized = [im.resize((tw, th), Image.Resampling.LANCZOS) for im in images]

# 2 rows of 4
sheet = Image.new('RGB', (tw * 4 + 36, th * 2 + 12), (244, 242, 238))
for i, im in enumerate(resized):
    col = i % 4
    row = i // 4
    sheet.paste(im, (col * (tw + 12), row * (th + 12)))

sheet.save('out/full_reel_contact_sheet.jpg', quality=92)
print("Saved out/full_reel_contact_sheet.jpg")

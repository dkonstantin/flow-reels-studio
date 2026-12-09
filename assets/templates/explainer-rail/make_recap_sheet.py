from PIL import Image

frames = [1600, 1680, 1850, 1980]
images = [Image.open(f'out/b_f{f}.png') for f in frames]

tw, th = 360, 640
resized = [im.resize((tw, th), Image.Resampling.LANCZOS) for im in images]

sheet = Image.new('RGB', (tw * len(images) + (len(images) - 1) * 12, th), (244, 242, 238))
for i, im in enumerate(resized):
    sheet.paste(im, (i * (tw + 12), 0))

sheet.save('out/recap_outro_sheet.jpg', quality=90)
print("Saved out/recap_outro_sheet.jpg")

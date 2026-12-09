from PIL import Image

frames = [150, 340, 600, 1040, 1460]
images = [Image.open(f'out/b_f{f}.png') for f in frames]

# Resize for 5-column contact sheet
tw, th = 360, 640
resized = [im.resize((tw, th), Image.Resampling.LANCZOS) for im in images]

sheet = Image.new('RGB', (tw * len(images) + (len(images) - 1) * 12, th), (244, 242, 238))
for i, im in enumerate(resized):
    sheet.paste(im, (i * (tw + 12), 0))

sheet.save('out/option_b_contact_sheet.jpg', quality=90)
print("Saved out/option_b_contact_sheet.jpg")

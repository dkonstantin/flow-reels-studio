import subprocess
from PIL import Image, ImageDraw, ImageFont

img_opt1 = Image.open('out/centered_test_600.png') # Option 1 (subtitles top)
img_opt2 = Image.open('out/layout2_f600.png')        # Option 2 (subtitles under avatar)

w, h = img_opt1.size
combined = Image.new('RGB', (w * 2 + 40, h), (244, 242, 238))
combined.paste(img_opt1, (0, 0))
combined.paste(img_opt2, (w + 40, 0))

draw = ImageDraw.Draw(combined)
# Label option 1
draw.rectangle([20, 20, 360, 70], fill=(20, 20, 20))
draw.text((35, 30), "Вариант А: Субтитры вверху", fill=(255, 255, 255))

# Label option 2
draw.rectangle([w + 60, 20, w + 450, 70], fill=(253, 56, 32))
draw.text((w + 75, 30), "Вариант Б: Субтитры под главой", fill=(255, 255, 255))

combined.save('out/compare_layouts.jpg', quality=90)
print("Saved out/compare_layouts.jpg")

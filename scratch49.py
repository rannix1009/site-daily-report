from PIL import Image
import base64
from io import BytesIO

img_path = r'C:\Users\USER\.gemini\antigravity\brain\8b6f5524-539e-45db-bf3f-eb52e270bf9f\.user_uploaded\media__1785679026794.png'
try:
    img = Image.open(img_path)
    w, h = img.size
    print(f'Image shape: {w}x{h}')
    
    # We want the top right area where the logo is.
    # From visual estimate of typical A4 scans:
    # Logo is usually at the top right, Y: 2% to 6%, X: 50% to 95%
    # Let's crop: left=w*0.5, top=0, right=w, bottom=int(h*0.07)
    left = int(w * 0.55)
    top = int(h * 0.035)
    right = int(w * 0.95)
    bottom = int(h * 0.065)
    
    crop_img = img.crop((left, top, right, bottom))
    crop_img.save('logo_crop.png')
    
    buffered = BytesIO()
    crop_img.save(buffered, format="PNG")
    img_str = base64.b64encode(buffered.getvalue()).decode('utf-8')
    print('Base64 length:', len(img_str))
    
    with open('logo_base64.txt', 'w') as f:
        f.write('data:image/png;base64,' + img_str)
        
    print('Cropped logo saved to logo_crop.png and base64 string to logo_base64.txt')
except Exception as e:
    print('Error:', e)

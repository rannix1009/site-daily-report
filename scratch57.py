from PIL import Image
import base64
from io import BytesIO

img_path = r'C:\Users\USER\.gemini\antigravity\brain\8b6f5524-539e-45db-bf3f-eb52e270bf9f\.user_uploaded\media__1785761248589.png'
try:
    img = Image.open(img_path)
    w, h = img.size
    print(f'Original Image shape: {w}x{h}')
    
    # Let's resize it so height is around 40px since it's displayed as 18px in HTML
    new_h = 40
    new_w = int((w / h) * new_h)
    img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
    
    buffered = BytesIO()
    img.save(buffered, format="PNG", optimize=True)
    img_str = base64.b64encode(buffered.getvalue()).decode('utf-8')
    print('New Base64 length:', len(img_str))
    
    with open('c:/Users/USER/site-daily-report/new_logo_base64.txt', 'w') as f:
        f.write('data:image/png;base64,' + img_str)
        
    print('Compressed Base64 string saved')
except Exception as e:
    print('Error:', e)

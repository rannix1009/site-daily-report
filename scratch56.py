from PIL import Image
import base64
from io import BytesIO

img_path = r'C:\Users\USER\.gemini\antigravity\brain\8b6f5524-539e-45db-bf3f-eb52e270bf9f\.user_uploaded\media__1785761248589.png'
try:
    img = Image.open(img_path)
    # The user gave us exactly the logo they want, no cropping needed!
    buffered = BytesIO()
    img.save(buffered, format="PNG")
    img_str = base64.b64encode(buffered.getvalue()).decode('utf-8')
    print('Base64 length:', len(img_str))
    
    with open('c:/Users/USER/site-daily-report/new_logo_base64.txt', 'w') as f:
        f.write('data:image/png;base64,' + img_str)
        
    print('Base64 string saved to new_logo_base64.txt')
except Exception as e:
    print('Error:', e)

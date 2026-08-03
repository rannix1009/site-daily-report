import cv2
import base64
import os

img_path = r'C:\Users\USER\.gemini\antigravity\brain\8b6f5524-539e-45db-bf3f-eb52e270bf9f\.user_uploaded\media__1785679026794.png'
img = cv2.imread(img_path)

if img is not None:
    h, w, c = img.shape
    print(f'Image shape: {h}x{w}')
    
    # We want the top right area where the logo is.
    # Let's crop roughly the top 10% and right 50%
    # Assuming logo is in the top right
    crop_img = img[0:int(h*0.08), int(w*0.5):w]
    
    # Let's save it temporarily to inspect
    cv2.imwrite('logo_crop.png', crop_img)
    print('Cropped logo saved to logo_crop.png')
else:
    print('Failed to load image')

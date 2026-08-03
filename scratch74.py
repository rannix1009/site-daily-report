import base64
import re

html_content = """<USER_PROMPT_CONTENT>"""

# Since the user prompt is not fully in the python script context, I will read the prompt from transcript or I'll just write a regex to parse the user's message from the transcript.

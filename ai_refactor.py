import sys
import os
from google import genai

# 1. 檢查指令是否完整
if len(sys.argv) < 3:
    print("錯誤：請提供目標檔案與修改指令")
    sys.exit(1)

target_file = sys.argv[1]
instruction = sys.argv[2]

# 2. 確認檔案是否存在
if not os.path.exists(target_file):
    print(f"錯誤：找不到指定檔案 '{target_file}'")
    sys.exit(1)

# 3. 讀取檔案
with open(target_file, "r", encoding="utf-8") as f:
    original_code = f.read()

file_extension = os.path.splitext(target_file)[1][1:] or "text"

# 4. 準備給 AI 的提示詞（已避開排版干擾符號）
prompt = f"""
你是一位資深軟體工程師。請根據需求修改以下程式碼。

【檔案類型】：{file_extension}
【原本程式碼】：
---
{original_code}
---

【修改需求】：
{instruction}

【輸出嚴格限制】：
1. 僅輸出修改後的完整程式碼。
2. 禁止輸出任何解釋或說明文字。
"""

print(f"正在呼叫 Gemini 分析並修改 '{target_file}' ...")

# 5. 呼叫 API 進行修改
client = genai.Client()
response = client.models.generate_content(
    model="gemini-3.5-flash",
    contents=prompt,
)

new_code = response.text.strip()

# 6. 清理多餘的標記
if new_code.startswith("```"):
    lines = new_code.split("\n")
    if lines[0].startswith("```"):
        lines = lines[1:]
    if lines and lines[-1].strip() == "```":
        lines = lines[:-1]
    new_code = "\n".join(lines)

# 7. 寫回檔案（直接覆寫）
with open(target_file, "w", encoding="utf-8") as f:
    f.write(new_code)

print("修改完成！")
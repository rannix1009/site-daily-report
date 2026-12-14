import { fetchAiChat } from './aiProxy';

export type MaterialAiUnit = { id: string; num: string; direction: '東' | '南' | '西' | '北'; status: string };

export const extractUnitsByAI = async (base64ImageData: string, selectedModel: string) => {
  try {
    const prompt = `你是一個專業的帷幕牆識圖系統。請解析這張單元平面圖，萃取圖面上所有的帷幕單元編號。

【資料萃取規則】
1. 圖面上的文字格式為：DYT-XXXX(TC1-方位與樓層-序號)。例如：DYT-0381(TC1-N14-42)。
2. 請忽略括號外的 DYT-XXXX。
3. 我只需要括號內的完整字串，將其設為 \`id\`。例如：TC1-N14-42。
4. 請從 \`id\` 中判斷方位，並將其設為 \`direction\`：
   - 包含 N 轉換為「北」
   - 包含 S 轉換為「南」
   - 包含 E 轉換為「東」
   - 包含 W 轉換為「西」
5. 擷取 \`id\` 最後的兩位數字，將其設為 \`num\`。例如：42。
6. 每個單元預設加入一個 \`status\` 欄位，值固定為 "pending"。

【輸出格式要求】
請務必只回傳純 JSON 格式的陣列，絕對不要包含任何 Markdown 標記，格式必須嚴格如下：
{
  "units": [
    { "id": "TC1-N14-42", "num": "42", "direction": "北", "status": "pending" }
  ]
}`;
    const reqBody: any = {
        model: selectedModel,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: {
                  url: `data:image/jpeg;base64,${base64ImageData}`,
                },
              },
            ],
          }
        ],
      };
      if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
        (reqBody as any).temperature = 0.1;
        (reqBody as any).response_format = { type: 'json_object' };
      }

      const response = await fetchAiChat(reqBody);

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error?.message || `OpenAI API Error: ${response.status}`);
    }

    const jsonText = data.choices?.[0]?.message?.content || '{}';
    const cleanedText = jsonText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleanedText);
    if (!Array.isArray(parsed.units) || parsed.units.some((u: MaterialAiUnit) => !u || typeof u.id !== 'string' || typeof u.num !== 'string' || !['東','南','西','北'].includes(u.direction) || typeof u.status !== 'string')) throw new Error('AI 回傳的單元資料不完整');
    return parsed.units as MaterialAiUnit[];
  } catch (error) {
    console.error("AI 讀圖失敗:", error);
    throw error;
  }
};

export const fineTuneUnitsByAI = async (prompt: string, currentUnits: MaterialAiUnit[], selectedModel: string) => {
  try {
    const systemPrompt = `你是一個帷幕營造廠的 AI 助理。目前系統中有一組帷幕單元的資料陣列。
請根據使用者的指令，直接對這組資料進行修改（例如：新增單元、刪除單元、修改方位等）。

【資料格式參考】
{ "id": "TC1-N14-42", "num": "42", "direction": "北", "status": "pending" }
(確保 status 預設皆為 pending，direction 為 北/南/東/西，num 為兩位數字串)

【輸出格式要求】
請務必只回傳純 JSON 格式，包含修改後的完整單元陣列，絕對不要包含 Markdown 標記。格式如下：
{
  "units": [
    ...修改後的所有單元...
  ]
}

目前的單元資料為：
${JSON.stringify(currentUnits, null, 2)}`;

    const reqBody: any = {
      model: selectedModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ]
    };
    if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
      reqBody.temperature = 0.2;
      reqBody.response_format = { type: 'json_object' };
    }

    const response = await fetchAiChat(reqBody);

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error?.message || `OpenAI API Error: ${response.status}`);
    }

    const jsonText = data.choices?.[0]?.message?.content || '{}';
    const cleanedText = jsonText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleanedText);
    return parsed.units || currentUnits;
  } catch (error) {
    console.error("AI 微調失敗:", error);
    throw error;
  }
};

const normalizeAIGenericCodes = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter((code): code is string => typeof code === 'string')
    .map((code) => code.trim())
    .filter((code) => {
      if (!code) return false;
      const normalized = code.toLocaleUpperCase();
      if (seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    })
    .slice(0, 2000);
};

export const extractGenericMaterialCodesByAI = async (
  base64ImageData: string,
  materialLabel: string,
  floorLabel: string,
  selectedModel: string
) => {
  const prompt = `你是專業的營造材料圖面識別助理。請讀取這張「${materialLabel}」圖面，找出屬於「${floorLabel}」的所有材料編號。

規則：
1. 完整保留圖面上的英文字母、數字、連字號、空格與小數點，例如 GJ-L9-M01-KR-BL-CE 或 JTTT607 5.14。
2. 不要自行補上圖面沒有的編號，不要輸出重複編號。
3. 只回傳純 JSON，不要加入 Markdown 或說明文字。

輸出格式：
{ "codes": ["GJ-L9-M01-KR-BL-CE", "JTTT607 5.14"] }`;
  const reqBody: any = {
    model: selectedModel,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          {
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${base64ImageData}` },
          },
        ],
      },
    ],
  };
  if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
    reqBody.temperature = 0.1;
    reqBody.response_format = { type: 'json_object' };
  }

  const response = await fetchAiChat(reqBody);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || `OpenAI API Error: ${response.status}`);
  }
  const jsonText = data.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(jsonText.replace(/```json/gi, '').replace(/```/g, '').trim());
  if (!Array.isArray(parsed.codes)) throw new Error('AI 回傳格式不正確');
  return normalizeAIGenericCodes(parsed.codes);
};

export const fineTuneGenericMaterialCodesByAI = async (
  prompt: string,
  materialLabel: string,
  floorLabel: string,
  currentCodes: string[],
  selectedModel: string
) => {
  const systemPrompt = `你是營造材料管控助理。請依使用者指令修改「${materialLabel}／${floorLabel}」的完整編號清單。

規則：
1. 沒有被指令影響的編號必須原樣保留。
2. 可新增、刪除、更名或依區間批次建立編號。
3. 完整保留英文字母、數字、連字號、空格與小數點，並移除重複編號。
4. 只回傳修改後的完整清單，不要加入 Markdown 或說明文字。

目前編號：${JSON.stringify(currentCodes)}

輸出格式：
{ "codes": ["完整編號1", "完整編號2"] }`;
  const reqBody: any = {
    model: selectedModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: prompt },
    ],
  };
  if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
    reqBody.temperature = 0.1;
    reqBody.response_format = { type: 'json_object' };
  }

  const response = await fetchAiChat(reqBody);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || `OpenAI API Error: ${response.status}`);
  }
  const jsonText = data.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(jsonText.replace(/```json/gi, '').replace(/```/g, '').trim());
  if (!Array.isArray(parsed.codes)) throw new Error('AI 回傳格式不正確');
  return normalizeAIGenericCodes(parsed.codes);
};

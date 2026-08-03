# -*- coding: utf-8 -*-
"""Rewrite inspectionFormPrint.html control-panel layout for mobile comfort."""
from pathlib import Path

path = Path(r"C:\Users\USER\site-daily-report\assets\html\inspectionFormPrint.html")
html = path.read_text(encoding="utf-8")
if html.startswith("\ufeff"):
    html = html[1:]

NEW_STYLE = r"""
    <style>
    :root {
        --bg: #120e0b;
        --card: #231a15;
        --card-inner: #2e201a;
        --accent: #c47a3a;
        --accent-strong: #b45309;
        --accent-hover: #92400e;
        --border: #5c3d2e;
        --border-soft: #3d2a20;
        --text-main: #f5ede6;
        --text-muted: #c4a78e;
        --text-dim: #8b7355;
        --danger: #9f1239;
        --danger-hover: #e11d48;
        --success: #065f46;
        --panel-bg: #1c1511;
        --num-bg: #fff8f2;
        --num-text: #1a100c;
        --touch: 40px;
        --radius: 12px;
        --radius-sm: 8px;
        --ui-font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC",
                   "Noto Sans TC", "Microsoft JhengHei", sans-serif;
        --print-font: "BiauKai", "DFKai-SB", "KaiTi", "標楷體", serif;
    }

    /* ================= 核心列印與畫布 ================= */
    @page {
        size: A4;
        margin: 8mm 10mm 10mm 10mm;
        background-color: #f4ede8;
    }

    * { box-sizing: border-box; }

    html, body {
        margin: 0;
        padding: 0;
        background: var(--bg);
        color: #000;
        -webkit-text-size-adjust: 100%;
    }

    body {
        font-family: var(--print-font);
        font-size: 11pt;
        line-height: 1.25;
        padding: 12px 10px 28px;
    }

    .container {
        width: 100%;
        max-width: 190mm;
        margin: 0 auto;
        background: #fff;
        padding: 10mm 12mm;
        box-shadow: 0 10px 28px rgba(0,0,0,0.45);
        border-radius: 0 0 10px 10px;
    }

    /* ================= 控制面板（非列印） ================= */
    .control-panel {
        max-width: 560px;
        margin: 0 auto 14px;
        background: var(--card);
        padding: 12px;
        border-radius: var(--radius);
        color: var(--text-main);
        font-family: var(--ui-font);
        display: flex;
        flex-direction: column;
        gap: 12px;
        border: 1px solid var(--border-soft);
        box-shadow: 0 6px 18px rgba(0,0,0,0.35);
    }

    .panel-title {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 2px 2px 0;
    }
    .panel-title h2 {
        margin: 0;
        font-size: 15px;
        font-weight: 700;
        letter-spacing: 0.3px;
        color: var(--text-main);
        font-family: var(--ui-font);
    }
    .panel-hint {
        font-size: 11px;
        color: var(--text-dim);
        white-space: nowrap;
    }

    /* Tabs: 2x2 grid on phone */
    .tabs-nav {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
    }
    .tab-btn {
        font-family: var(--ui-font);
        padding: 12px 8px;
        min-height: 46px;
        background: var(--card-inner);
        color: var(--text-muted);
        border: 1px solid transparent;
        border-radius: var(--radius-sm);
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: background 0.15s, color 0.15s, border-color 0.15s, transform 0.1s;
        line-height: 1.25;
        -webkit-tap-highlight-color: transparent;
    }
    .tab-btn:active { transform: scale(0.98); }
    .tab-btn.active {
        background: linear-gradient(180deg, #c98545 0%, var(--accent-strong) 100%);
        color: #fff;
        border-color: #e0b27a;
        box-shadow: 0 2px 10px rgba(180, 83, 9, 0.35);
    }

    .input-group-container {
        background: var(--card-inner);
        padding: 12px;
        border-radius: var(--radius-sm);
        display: flex;
        flex-direction: column;
        gap: 12px;
        border: 1px solid var(--border-soft);
    }

    /* Floor row — single compact bar */
    .floor-row {
        display: grid;
        grid-template-columns: auto 1fr;
        align-items: center;
        gap: 10px 12px;
        background: var(--card);
        padding: 12px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
    }
    .floor-row .section-label {
        grid-column: 1 / -1;
        font-size: 12px;
        font-weight: 700;
        color: var(--text-muted);
        letter-spacing: 0.5px;
        text-transform: none;
    }
    .floor-prefix {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 700;
        font-size: 15px;
        color: var(--text-main);
    }
    .floor-controls {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
    }
    .floor-controls input[type=range] {
        flex: 1;
        min-width: 0;
    }

    .ranges-container {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .range-group {
        background: var(--panel-bg);
        padding: 12px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        display: flex;
        flex-direction: column;
        gap: 12px;
    }

    .range-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 28px;
    }
    .range-title {
        font-size: 13px;
        font-weight: 700;
        color: #e0b27a;
        letter-spacing: 0.4px;
    }

    .delete-range-btn {
        background: transparent;
        color: #f0a0b0;
        border: 1px solid rgba(225, 29, 72, 0.45);
        border-radius: 999px;
        padding: 6px 12px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 700;
        font-family: var(--ui-font);
        transition: background 0.15s, color 0.15s;
        -webkit-tap-highlight-color: transparent;
    }
    .delete-range-btn:active,
    .delete-range-btn:hover {
        background: var(--danger);
        color: #fff;
        border-color: var(--danger);
    }

    /* Axis blocks — stacked, phone-friendly */
    .axis-block {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px;
        background: rgba(255,255,255,0.03);
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-soft);
    }
    .axis-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
    }
    .axis-header .input-label {
        font-weight: 700;
        font-size: 13px;
        color: var(--text-main);
        margin: 0;
    }
    .checkbox-label {
        color: var(--text-muted);
        font-size: 12px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        user-select: none;
        padding: 4px 0;
        -webkit-tap-highlight-color: transparent;
    }
    .checkbox-label input {
        width: 16px;
        height: 16px;
        accent-color: var(--accent);
    }

    .axis-value-row {
        display: grid;
        grid-template-columns: 28px auto 1fr;
        align-items: center;
        gap: 8px;
    }
    .axis-prefix {
        font-size: 12px;
        font-weight: 700;
        color: var(--text-dim);
        text-align: center;
    }

    .number-control {
        display: inline-flex;
        align-items: center;
        background: var(--num-bg);
        border-radius: 10px;
        border: 1px solid #8a6348;
        overflow: hidden;
        height: var(--touch);
        flex-shrink: 0;
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.55);
    }
    .num-btn {
        background: #d4a574;
        border: none;
        color: #2a160c;
        font-weight: 800;
        font-size: 18px;
        width: var(--touch);
        height: 100%;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        user-select: none;
        font-family: var(--ui-font);
        -webkit-tap-highlight-color: transparent;
        line-height: 1;
    }
    .num-btn:active { background: #b8864e; }
    .num-input {
        width: 48px;
        border: none;
        border-left: 1px solid #c9a07a;
        border-right: 1px solid #c9a07a;
        text-align: center;
        font-family: var(--ui-font);
        font-size: 16px;
        font-weight: 700;
        height: 100%;
        outline: none;
        -moz-appearance: textfield;
        background: #fff;
        color: var(--num-text); /* was white on light — invisible */
    }
    .num-input::-webkit-outer-spin-button,
    .num-input::-webkit-inner-spin-button {
        -webkit-appearance: none;
        margin: 0;
    }

    input[type=range] {
        width: 100%;
        min-width: 0;
        height: 28px;
        accent-color: var(--accent);
        cursor: pointer;
    }

    .add-range-btn {
        background: transparent;
        color: var(--text-muted);
        border: 1.5px dashed var(--border);
        padding: 12px;
        border-radius: var(--radius-sm);
        cursor: pointer;
        font-weight: 700;
        font-size: 13px;
        font-family: var(--ui-font);
        transition: background 0.15s, color 0.15s, border-color 0.15s;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 46px;
        -webkit-tap-highlight-color: transparent;
    }
    .add-range-btn:active:not(:disabled),
    .add-range-btn:hover:not(:disabled) {
        background: rgba(196, 122, 58, 0.12);
        color: #e0b27a;
        border-color: var(--accent);
    }
    .add-range-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }

    /* Preview + print — stacked on mobile */
    .print-row {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }
    .preview-text {
        font-size: 14px;
        font-weight: 700;
        color: #f0d5b8;
        background: var(--bg);
        padding: 12px 14px;
        border-radius: var(--radius-sm);
        border: 1px dashed #8a5a38;
        word-break: break-word;
        line-height: 1.4;
        font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
        letter-spacing: 0.2px;
    }
    .preview-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--text-dim);
        margin-bottom: 4px;
        font-family: var(--ui-font);
        letter-spacing: 0.4px;
    }
    .print-btn {
        font-family: var(--ui-font);
        width: 100%;
        padding: 14px 16px;
        min-height: 48px;
        background: linear-gradient(180deg, #8a4e28 0%, #66361f 100%);
        color: #fff8f0;
        border: 1px solid #a86a3c;
        border-radius: var(--radius-sm);
        font-size: 15px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(0,0,0,0.35);
        transition: filter 0.15s, transform 0.1s;
        -webkit-tap-highlight-color: transparent;
    }
    .print-btn:active { transform: scale(0.99); filter: brightness(1.08); }

    .screen-scroll-hint {
        display: none;
        text-align: center;
        font-size: 11px;
        color: var(--text-dim);
        font-family: var(--ui-font);
        margin: 0 auto 8px;
        max-width: 560px;
    }

    .hidden { display: none !important; }

    /* Wider phones / tablets: slightly airier tabs */
    @media (min-width: 480px) {
        .control-panel { padding: 14px; gap: 14px; }
        .tabs-nav { gap: 10px; }
        .tab-btn { font-size: 14px; }
    }
    @media (min-width: 720px) {
        .tabs-nav { grid-template-columns: repeat(4, 1fr); }
        .print-row {
            flex-direction: row;
            align-items: stretch;
        }
        .preview-wrap { flex: 1; min-width: 0; }
        .print-btn {
            width: auto;
            align-self: flex-end;
            min-width: 180px;
            white-space: nowrap;
        }
    }

    /* Screen-only: make form preview scrollable on narrow devices */
    @media screen {
        .screen-scroll-hint { display: block; }
        .form-scroll {
            max-width: 190mm;
            margin: 0 auto;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            border-radius: 10px;
        }
        .container {
            min-width: 640px; /* keep table proportions; scroll instead of crush */
        }
    }

    /* ================= 表單內容（列印區） ================= */
    .tab-content { display: none; }
    .tab-content.active { display: block; }

    h1 {
        text-align: center;
        font-size: 16pt;
        margin: 0 0 8px 0;
        font-weight: bold;
        letter-spacing: 1px;
        color: #000;
        font-family: var(--print-font);
        line-height: 1.35;
    }
    .doc-number {
        text-align: right;
        font-size: 10.5pt;
        margin-bottom: 4px;
        color: #000;
    }

    table {
        width: 100%;
        border-collapse: collapse;
        border: 2px solid #000;
        table-layout: fixed;
    }
    th, td {
        border: 1px solid #000;
        padding: 3px 5px;
        text-align: center;
        vertical-align: middle;
        color: #000;
        font-family: var(--print-font);
    }

    col:nth-child(1) { width: 4.5%; }
    col:nth-child(2) { width: 19.5%; }
    col:nth-child(3) { width: 29%; }
    col:nth-child(4) { width: 29%; }
    col:nth-child(5) { width: 9%; }
    col:nth-child(6) { width: 9%; }

    .text-left { text-align: left; padding-left: 6px; }
    .text-top { vertical-align: top; text-align: left; padding: 6px 8px; }

    .vert-text {
        width: 1em;
        margin: 0 auto;
        line-height: 1.1;
    }

    .fill-row td { height: 18px; }

    .footer-signatures {
        display: flex;
        justify-content: space-between;
        margin-top: 10px;
        padding: 0 15px;
        font-size: 11pt;
        font-weight: bold;
        color: #000;
        font-family: var(--print-font);
        gap: 8px;
        flex-wrap: wrap;
    }

    .check-options {
        display: flex;
        justify-content: space-between;
        padding: 0 12px;
        gap: 8px;
    }
    .check-options span { flex: 1; text-align: left; }
    .check-options span:nth-child(2) { text-align: center; }
    .check-options span:nth-child(3) { text-align: right; padding-right: 12px; }

    .symbol-row {
        display: flex;
        justify-content: space-between;
        padding: 0 10px;
        text-align: left;
        gap: 8px;
        flex-wrap: wrap;
    }
    .symbol-row span { flex: 1; min-width: 100px; }

    .recheck-row {
        display: flex;
        justify-content: space-between;
        margin-top: 4px;
        padding-left: 2px;
        gap: 12px;
        flex-wrap: wrap;
    }
    .recheck-row .sign-slot {
        min-width: 160px;
        text-align: left;
        flex-shrink: 0;
    }

    .dynamic-location {
        font-weight: normal;
        font-size: 11pt;
        text-align: left;
        padding-left: 4px;
        white-space: nowrap;
        overflow: hidden;
    }

    @media print {
        body { background: #fff; padding: 0; }
        .control-panel,
        .screen-scroll-hint { display: none !important; }
        .form-scroll {
            overflow: visible !important;
            max-width: none;
        }
        .container {
            box-shadow: none;
            margin: 0;
            padding: 0;
            max-width: 100%;
            min-width: 0 !important;
            border-radius: 0;
        }
        .footer-signatures { flex-wrap: nowrap; }
    }
    </style>
"""

NEW_CONTROL = r"""
    <div class="control-panel">
        <div class="panel-title">
            <h2>檢查表設定</h2>
            <span class="panel-hint">設定後一鍵列印</span>
        </div>

        <div class="tabs-nav">
            <button class="tab-btn active" onclick="openTab(event, 'tab-form1')">預埋件檢查表</button>
            <button class="tab-btn" onclick="openTab(event, 'tab-form2')">一次鋁繫件</button>
            <button class="tab-btn" onclick="openTab(event, 'tab-form3')">單元吊裝</button>
            <button class="tab-btn" onclick="openTab(event, 'tab-form4')">試水檢查表</button>
        </div>

        <div class="input-group-container">
            <div class="floor-row">
                <div class="section-label">樓層設定</div>
                <div class="floor-prefix">C1 −</div>
                <div class="floor-controls">
                    <div class="number-control">
                        <button type="button" class="num-btn" onclick="adjustValue('floor', -1)" aria-label="樓層減一">−</button>
                        <input type="number" id="floor" class="num-input" value="12" min="1" max="53" oninput="syncSlider('floor')" inputmode="numeric">
                        <button type="button" class="num-btn" onclick="adjustValue('floor', 1)" aria-label="樓層加一">+</button>
                    </div>
                    <input type="range" id="floor-slider" min="1" max="53" value="12" oninput="syncInput('floor')" aria-label="樓層滑桿">
                    <span class="floor-prefix" style="min-width:1.2em">F</span>
                </div>
            </div>

            <div id="ranges-container" class="ranges-container">
                <div class="range-group" id="range-0">
                    <div class="range-header">
                        <span class="range-title">第 1 段</span>
                    </div>

                    <div class="axis-block">
                        <div class="axis-header">
                            <span class="input-label">X 軸</span>
                            <label class="checkbox-label">
                                <input type="checkbox" class="x-range-cb" checked onchange="toggleRangeUI(this, 'x', 0)">
                                啟用區間
                            </label>
                        </div>
                        <div class="axis-value-row">
                            <span class="axis-prefix">起</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('x-start-0', -1)">−</button>
                                <input type="number" id="x-start-0" class="num-input" value="18" min="18" max="37" oninput="syncSlider('x-start-0')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('x-start-0', 1)">+</button>
                            </div>
                            <input type="range" id="x-start-0-slider" min="18" max="37" value="18" oninput="syncInput('x-start-0')">
                        </div>
                        <div class="axis-value-row end-ui-x-0">
                            <span class="axis-prefix">迄</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('x-end-0', -1)">−</button>
                                <input type="number" id="x-end-0" class="num-input" value="23" min="18" max="37" oninput="syncSlider('x-end-0')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('x-end-0', 1)">+</button>
                            </div>
                            <input type="range" id="x-end-0-slider" min="18" max="37" value="23" oninput="syncInput('x-end-0')">
                        </div>
                    </div>

                    <div class="axis-block">
                        <div class="axis-header">
                            <span class="input-label">Y 軸</span>
                            <label class="checkbox-label">
                                <input type="checkbox" class="y-range-cb" checked onchange="toggleRangeUI(this, 'y', 0)">
                                啟用區間
                            </label>
                        </div>
                        <div class="axis-value-row">
                            <span class="axis-prefix">起</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('y-start-0', -1)">−</button>
                                <input type="number" id="y-start-0" class="num-input" value="0" min="0" max="6" oninput="syncSlider('y-start-0')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('y-start-0', 1)">+</button>
                            </div>
                            <input type="range" id="y-start-0-slider" min="0" max="6" value="0" oninput="syncInput('y-start-0')">
                        </div>
                        <div class="axis-value-row end-ui-y-0">
                            <span class="axis-prefix">迄</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('y-end-0', -1)">−</button>
                                <input type="number" id="y-end-0" class="num-input" value="3" min="0" max="6" oninput="syncSlider('y-end-0')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('y-end-0', 1)">+</button>
                            </div>
                            <input type="range" id="y-end-0-slider" min="0" max="6" value="3" oninput="syncInput('y-end-0')">
                        </div>
                    </div>
                </div>
            </div>

            <button type="button" id="add-range-btn" class="add-range-btn" onclick="addRange()">
                <span>＋</span> 新增 X/Y 區間（最多 5 段）
            </button>

            <div class="print-row">
                <div class="preview-wrap">
                    <div class="preview-label">檢查位置預覽</div>
                    <div id="preview-display" class="preview-text">C1-12F X18~X23/Y0~Y3</div>
                </div>
                <button type="button" class="print-btn" onclick="window.print()">列印當前表單</button>
            </div>
        </div>
    </div>

    <div class="screen-scroll-hint">↓ 下方為表單預覽，可左右滑動查看完整表格</div>
"""

NEW_ADD_RANGE = r"""
        function addRange() {
            if (rangeCount >= maxRanges) return;

            const container = document.getElementById('ranges-container');
            const newId = Date.now();

            const rangeHtml = `
                <div class="range-group" id="range-${newId}">
                    <div class="range-header">
                        <span class="range-title">第 ${rangeCount + 1} 段</span>
                        <button type="button" class="delete-range-btn" onclick="removeRange('${newId}')">刪除此段</button>
                    </div>

                    <div class="axis-block">
                        <div class="axis-header">
                            <span class="input-label">X 軸</span>
                            <label class="checkbox-label">
                                <input type="checkbox" class="x-range-cb" checked onchange="toggleRangeUI(this, 'x', '${newId}')">
                                啟用區間
                            </label>
                        </div>
                        <div class="axis-value-row">
                            <span class="axis-prefix">起</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('x-start-${newId}', -1)">−</button>
                                <input type="number" id="x-start-${newId}" class="num-input" value="18" min="18" max="37" oninput="syncSlider('x-start-${newId}')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('x-start-${newId}', 1)">+</button>
                            </div>
                            <input type="range" id="x-start-${newId}-slider" min="18" max="37" value="18" oninput="syncInput('x-start-${newId}')">
                        </div>
                        <div class="axis-value-row end-ui-x-${newId}">
                            <span class="axis-prefix">迄</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('x-end-${newId}', -1)">−</button>
                                <input type="number" id="x-end-${newId}" class="num-input" value="23" min="18" max="37" oninput="syncSlider('x-end-${newId}')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('x-end-${newId}', 1)">+</button>
                            </div>
                            <input type="range" id="x-end-${newId}-slider" min="18" max="37" value="23" oninput="syncInput('x-end-${newId}')">
                        </div>
                    </div>

                    <div class="axis-block">
                        <div class="axis-header">
                            <span class="input-label">Y 軸</span>
                            <label class="checkbox-label">
                                <input type="checkbox" class="y-range-cb" checked onchange="toggleRangeUI(this, 'y', '${newId}')">
                                啟用區間
                            </label>
                        </div>
                        <div class="axis-value-row">
                            <span class="axis-prefix">起</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('y-start-${newId}', -1)">−</button>
                                <input type="number" id="y-start-${newId}" class="num-input" value="0" min="0" max="6" oninput="syncSlider('y-start-${newId}')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('y-start-${newId}', 1)">+</button>
                            </div>
                            <input type="range" id="y-start-${newId}-slider" min="0" max="6" value="0" oninput="syncInput('y-start-${newId}')">
                        </div>
                        <div class="axis-value-row end-ui-y-${newId}">
                            <span class="axis-prefix">迄</span>
                            <div class="number-control">
                                <button type="button" class="num-btn" onclick="adjustValue('y-end-${newId}', -1)">−</button>
                                <input type="number" id="y-end-${newId}" class="num-input" value="3" min="0" max="6" oninput="syncSlider('y-end-${newId}')" inputmode="numeric">
                                <button type="button" class="num-btn" onclick="adjustValue('y-end-${newId}', 1)">+</button>
                            </div>
                            <input type="range" id="y-end-${newId}-slider" min="0" max="6" value="3" oninput="syncInput('y-end-${newId}')">
                        </div>
                    </div>
                </div>
            `;

            container.insertAdjacentHTML('beforeend', rangeHtml);
            rangeCount++;

            updateUIState();
            updateLocationString();
        }
"""

NEW_UPDATE_UI = r"""
        function updateUIState() {
            const addBtn = document.getElementById('add-range-btn');
            if (rangeCount >= maxRanges) {
                addBtn.disabled = true;
                addBtn.innerHTML = `<span>!</span> 已達上限（${maxRanges} 段）`;
            } else {
                addBtn.disabled = false;
                addBtn.innerHTML = `<span>＋</span> 新增 X/Y 區間（目前 ${rangeCount}/${maxRanges} 段）`;
            }

            const groups = document.querySelectorAll('.range-group');
            groups.forEach((group, index) => {
                const title = group.querySelector('.range-title');
                if (title) title.innerText = `第 ${index + 1} 段`;
            });
        }
"""

import re

# 1) Replace style block
html2, n = re.subn(
    r"<style>.*?</style>",
    NEW_STYLE.strip(),
    html,
    count=1,
    flags=re.DOTALL,
)
if n != 1:
    raise SystemExit(f"style replace failed: {n}")
html = html2

# 2) Replace control panel
html2, n = re.subn(
    r'<div class="control-panel">.*?</div>\s*\n\s*<!-- 表單容器 -->',
    NEW_CONTROL.strip() + "\n\n    <!-- 表單容器 -->",
    html,
    count=1,
    flags=re.DOTALL,
)
if n != 1:
    raise SystemExit(f"control panel replace failed: {n}")
html = html2

# 3) Wrap form container for horizontal scroll on screen
html = html.replace(
    '<!-- 表單容器 -->\n    <div class="container">',
    '<!-- 表單容器 -->\n    <div class="form-scroll">\n    <div class="container">',
    1,
)
# close form-scroll before script
if "form-scroll" in html and html.count("form-scroll") == 1:
    # insert closing after the container's closing that precedes script
    html = html.replace(
        "\n    </div>\n\n    <script>",
        "\n    </div>\n    </div>\n\n    <script>",
        1,
    )

# 4) Replace addRange function
html2, n = re.subn(
    r"function addRange\(\) \{.*?\n        \}\n\n        function removeRange",
    NEW_ADD_RANGE.strip() + "\n\n        function removeRange",
    html,
    count=1,
    flags=re.DOTALL,
)
if n != 1:
    raise SystemExit(f"addRange replace failed: {n}")
html = html2

# 5) Replace updateUIState
html2, n = re.subn(
    r"function updateUIState\(\) \{.*?\n        \}\n\n        function adjustValue",
    NEW_UPDATE_UI.strip() + "\n\n        function adjustValue",
    html,
    count=1,
    flags=re.DOTALL,
)
if n != 1:
    raise SystemExit(f"updateUIState replace failed: {n}")
html = html2

# 6) Tidy a few inline symbol rows to use classes (optional polish)
html = html.replace(
    '<div style="display: flex; justify-content: space-between; padding: 0 10px; text-align: left;">',
    '<div class="symbol-row">',
)
html = html.replace(
    '<div style="display: flex; justify-content: space-between; margin-top: 4px; padding-left: 2px;">',
    '<div class="recheck-row">',
)
html = html.replace(
    '<div style="width: 250px; text-align: left;">複查人簽名：</div>',
    '<div class="sign-slot">複查人簽名：</div>',
)
html = html.replace(
    '<div style="width: 250px; text-align: left;">複查日期：</div>',
    '<div class="sign-slot">複查日期：</div>',
)

path.write_text(html, encoding="utf-8")
print(f"Wrote {path} ({len(html)} chars)")
print("checks:", {
    "axis-block": html.count("axis-block"),
    "form-scroll": html.count("form-scroll"),
    "num-text": "var(--num-text)" in html,
    "tabs-grid": "grid-template-columns: 1fr 1fr" in html,
    "range-title": html.count("range-title"),
    "function addRange": "function addRange" in html,
    "function updateUIState": "function updateUIState" in html,
})

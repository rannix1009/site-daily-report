import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Dimensions,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
// 請確認安裝了 webview: npx expo install react-native-webview
import { WebView } from 'react-native-webview';

import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import {
  addDays,
  formatWeekRange,
  getLocalDateString,
  getMondayOfWeek,
  getMonthGrid,
  getWeekDays,
} from '@/lib/dateUtils';
import InspectionPhotoForm from '../../components/InspectionPhotoForm';

const SCREEN_W = Dimensions.get('window').width;
const FORM_DEFAULTS_KEY = 'elevatorFormDefaults';

// ==========================================
// 工作日誌 V15 HTML 樣板 (特別針對 React Native 改寫列印邏輯)
// ==========================================
const DAILY_REPORT_HTML = `<!DOCTYPE html>
<html lang="zh-TW">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        :root { --border-color: #000000; --bg-dark: #1e130c; --panel-bg: #2d1b11; --section-bg: #3d2618; --item-bg-alt: #362114; --primary-color: #8b5a2b; --primary-hover: #a06b35; --accent-color: #6b4423; --accent-hover: #80532d; --text-main: #e8dcc4; --text-muted: #bda892; --border-panel: #543621; --input-bg: #24150d; }
        body { font-family: '標楷體', 'DFKai-SB', 'MingLiU', serif; margin: 0; padding: 0; background-color: var(--bg-dark); color: var(--text-main); }
        .control-panel { background-color: var(--panel-bg); width: 100%; max-width: 1100px; margin: 20px auto; padding: 20px 25px; box-sizing: border-box; border-radius: 8px; box-shadow: 0 4px 20px rgba(0,0,0,0.6); font-family: '微軟正黑體', sans-serif; color: var(--text-main); border: 1px solid var(--border-panel); }
        .panel-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--primary-color); padding-bottom: 12px; margin-bottom: 20px; }
        .panel-title { font-size: 20px; font-weight: bold; color: var(--primary-color); display: flex; align-items: center; gap: 8px; }
        .header-actions { display: flex; gap: 15px; align-items: center; }
        .panel-section { background-color: var(--section-bg); border: 1px solid var(--border-panel); border-radius: 6px; padding: 15px; margin-bottom: 18px; }
        .section-title { font-size: 15px; font-weight: bold; color: var(--text-main); margin-bottom: 12px; display: flex; align-items: center; gap: 6px; }
        .form-row { display: flex; flex-wrap: wrap; gap: 15px; align-items: flex-end; margin-bottom: 10px; }
        .form-group { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 150px; }
        .form-group.small { flex: 0 0 80px; min-width: 80px; }
        .form-group.large { flex: 2; min-width: 250px; }
        .form-group label { font-size: 13px; font-weight: 600; color: var(--text-muted); }
        .textarea-wrapper { display: flex; align-items: center; min-height: 40px; background-color: var(--input-bg); border: 1px solid var(--border-panel); border-radius: 4px; padding: 6px 10px; box-sizing: border-box; transition: all 0.2s; }
        .textarea-wrapper.small-wrapper { min-height: 38px; }
        .textarea-wrapper:focus-within { border-color: var(--primary-color); box-shadow: 0 0 0 2px rgba(139, 90, 43, 0.3); }
        .textarea-wrapper textarea { width: 100%; border: none; background: transparent; color: var(--text-main); font-family: inherit; font-size: 14px; resize: none; outline: none; padding: 0; margin: 0; line-height: 1.4; overflow: hidden; text-align: left; }
        .textarea-wrapper textarea::placeholder { color: #665040; }
        .clear-btn { background: transparent; border: none; color: #a06b35; font-size: 18px; cursor: pointer; padding: 0 4px; margin-left: 4px; display: flex; align-items: center; justify-content: center; height: 100%; }
        .clear-btn:active { opacity: 0.5; }
        .btn { padding: 8px 16px; border: none; border-radius: 4px; font-size: 14px; font-weight: bold; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: all 0.2s; height: 38px; }
        .btn-primary { background-color: var(--primary-color); color: #fff; height: 50px; }
        .btn-success { background-color: var(--accent-color); color: #fff; height: 38px; }
        .btn-warning { background-color: #e66a15; color: white; height: 38px; }
        .btn-danger { background-color: #9c3328; color: white; padding: 5px 10px; font-size: 12px; height: auto; margin-top: 0; }
        .pdf-filename-hint { font-size: 13px; color: var(--text-muted); background: var(--input-bg); padding: 8px 12px; border-radius: 4px; border: 1px solid var(--border-panel); display: flex; align-items: center; height: 38px; box-sizing: border-box; }
        .items-list { max-height: 400px; overflow-y: auto; border: 1px solid var(--border-panel); border-radius: 4px; background: var(--section-bg); }
        .item-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-bottom: 1px solid var(--border-panel); }
        .item-row:last-child { border-bottom: none; }
        .item-row:nth-child(even) { background-color: var(--item-bg-alt); }
        .preview-container { display: flex; justify-content: center; padding-bottom: 40px; }
        .page { width: 210mm; height: 296mm; max-height: 296mm; background: white; color: black; padding: 10mm 15mm; box-sizing: border-box; box-shadow: 0 0 20px rgba(0,0,0,0.8); position: relative; overflow: hidden; display: flex; flex-direction: column; }
        .header-container { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; flex-shrink: 0; }
        .logo-area { display: flex; align-items: center; width: 220px; cursor: pointer; position: relative; }
        .logo-area:hover::after { content: '點擊更換Logo'; position: absolute; background: rgba(0,0,0,0.7); color: white; padding: 2px 5px; font-size: 12px; left: 0; top: 0; border-radius: 3px; }
        .logo-img { max-width: 100%; height: auto; max-height: 45px; display: none; }
        .default-logo { display: flex; align-items: center; }
        .logo-icon { display: flex; align-items: center; }
        .logo-h-left { width: 7px; height: 30px; background-color: #1a3c7b; }
        .logo-h-mid { width: 10px; height: 7px; background-color: #1a3c7b; }
        .logo-h-right { width: 7px; height: 30px; background-color: #1a3c7b; }
        .logo-square { width: 12px; height: 12px; background-color: #e66a15; margin-left: -7px; margin-top: -12px; }
        .logo-text { margin-left: 8px; }
        .logo-title-zh { font-size: 15px; font-weight: bold; letter-spacing: 2px; font-family: '微軟正黑體', sans-serif;}
        .logo-title-en { font-size: 7px; letter-spacing: 1px; color: #555; font-family: Arial, sans-serif;}
        .title-area { text-align: center; font-size: 20px; letter-spacing: 4px; flex-grow: 1; margin-top: 20px; }
        .company-info { font-size: 9px; line-height: 1.3; text-align: left; font-family: '微軟正黑體', 'MingLiU', sans-serif; color: #333; }
        .meta-container { display: flex; justify-content: space-between; margin-bottom: 8px; padding: 0 10px; flex-shrink: 0; }
        .meta-group { display: flex; align-items: center; }
        .meta-label { display: flex; flex-direction: column; text-align: center; font-size: 13px; line-height: 1.2; margin-right: 12px; }
        .meta-label span:nth-child(2) { font-size: 10px; font-family: Arial, sans-serif; }
        .meta-input-display { font-family: inherit; font-size: 15px; min-width: 120px; display: inline-block; }
        .table-wrapper { position: relative; flex-grow: 1; width: 100%; display: flex; flex-direction: column; }
        table { width: 100%; height: 100%; border-collapse: collapse; border: 1.5px solid var(--border-color); table-layout: fixed; }
        th, td { border: 1px solid var(--border-color); padding: 8px; vertical-align: middle; text-align: left; word-wrap: break-word; position: relative; }
        td { height: auto; }
        th { text-align: center; font-weight: normal; line-height: 1.2; font-size: 13px; background-color: #ffffff; padding: 6px; }
        th span.en { font-size: 10px; font-family: Arial, sans-serif; display: block; }
        thead tr { height: 45px; }
        .col-no { width: 6%; font-size: 14px; text-align: center; font-weight: bold; }
        .col-work { width: 22%; font-size: 14px; line-height: 1.4; white-space: pre-wrap; }
        .col-desc { width: 37%; font-size: 14px; line-height: 1.4; white-space: pre-wrap; }
        .col-remark { width: 35%; padding: 0; vertical-align: middle; }
        .row-green td { background-color: #e0eed3; }
        .resizer-col { position: absolute; top: 0; right: -3px; width: 6px; height: 100%; cursor: col-resize; z-index: 100; user-select: none; }
        .resizer-row { position: absolute; bottom: -3px; left: 0; width: 100%; height: 6px; cursor: row-resize; z-index: 100; user-select: none; }
        .is-resizing * { cursor: grabbing !important; user-select: none !important; }
        .remark-overlay-container { position: absolute; right: 0; bottom: 0; display: flex; flex-direction: column; pointer-events: none; z-index: 5; }
        .remark-photo-grid { display: flex; flex-direction: column; width: 100%; height: 100%; padding: 4px; box-sizing: border-box; gap: 4px; pointer-events: auto; }
        .remark-photo-slot { flex: 1; position: relative; width: 100%; background-color: rgba(255,255,255,0.7); cursor: pointer; display: flex; align-items: center; justify-content: center; overflow: hidden; box-sizing: border-box; border: 1px dashed rgba(0,0,0,0.2); }
        .remark-photo-slot img { width: 100%; height: 100%; object-fit: contain; display: none; }
        .remark-photo-slot input[type="file"] { display: none; }
        @media print {
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            body { background: none; padding: 0; }
            .no-print, .resizer-col, .resizer-row { display: none !important; }
            .preview-container { padding: 0; }
            @page { size: A4; margin: 0; }
            .page { box-shadow: none; width: 100%; height: 297mm; max-height: 297mm; padding: 10mm 15mm; page-break-after: avoid; page-break-inside: avoid; }
            .remark-photo-slot:hover::after { display: none; }
            .logo-area:hover::after { display: none; }
            .remark-photo-slot { border: none !important; background-color: transparent !important; }
        }

        @media screen and (max-width: 768px) {
            body { padding-bottom: 30px; }
            .control-panel { margin: 10px; padding: 15px 12px; width: calc(100% - 20px); border-radius: 12px; }
            .panel-header { flex-direction: column; align-items: flex-start; gap: 12px; }
            .header-actions { flex-wrap: wrap; justify-content: flex-start; gap: 8px; width: 100%; }
            .header-actions .btn { font-size: 13px; padding: 6px 12px; height: 34px !important; margin-top: 0 !important; flex: 1; min-width: 100px; text-align: center; }
            .form-row { flex-direction: column; align-items: stretch; gap: 12px; }
            .form-group, .form-group.small, .form-group.large { flex: none; width: 100%; min-width: unset; }
            .form-group label { font-size: 14px; margin-bottom: 4px; }
            .btn-primary { height: 44px; margin-top: 5px; }
            .item-row { flex-direction: column; align-items: stretch; gap: 10px; padding: 12px 10px; position: relative; }
            .item-row > div:first-child { position: absolute; top: 12px; left: 10px; width: auto !important; font-size: 16px !important; }
            .item-row > div:nth-child(2), .item-row > div:nth-child(3) { margin-left: 25px; }
            .item-row > div:last-child { display: flex; justify-content: flex-end; margin-top: 5px; }
            .item-row > div[style*="flex: 1"], .item-row > div[style*="flex: 2"] { flex: none !important; width: auto !important; }
            .preview-container { overflow: hidden; padding: 10px; display: block; position: relative; }
            .page { transform-origin: top left; box-shadow: 0 0 10px rgba(0,0,0,0.3); }
        }
    </style>

</head>
<body>
    <div class="control-panel no-print">
        <div class="panel-header">
            <div class="panel-title">📝 工作日誌即時編輯器</div>
            <div class="header-actions">
                <button class="btn btn-danger" onclick="clearAllInputs()" style="height: 38px; font-size: 14px; margin-top: 0; padding: 8px 16px;">清除全部</button>
                <button class="btn btn-warning" onclick="document.getElementById('batch-upload').click()">📁 批次匯入相片</button>
                <input type="file" id="batch-upload" accept="image/*" multiple style="display:none;" onchange="handleBatchUpload(event)">
                <button class="btn btn-success" onclick="exportPDF()">🖨️ 輸出成 PDF</button>
            </div>
        </div>
        <div class="panel-section">
            <div class="form-row">
                <div class="form-group"><label>填表人</label><div class="textarea-wrapper small-wrapper"><textarea id="control-reporter" rows="1" oninput="autoExpand(this); updateHeaderMeta()">未填寫</textarea><button class="clear-btn" onclick="clearInput('control-reporter')">×</button></div></div>
                <div class="form-group"><label>日期</label><div class="textarea-wrapper small-wrapper"><textarea id="control-date" rows="1" oninput="autoExpand(this); updateHeaderMeta()">2026 年 08 月 02 日</textarea><button class="clear-btn" onclick="clearInput('control-date')">×</button></div></div>
            </div>
        </div>
        <div class="panel-section">
            <div class="form-row">
                <div class="form-group"><label>工作內容</label><div class="textarea-wrapper"><textarea id="new-work" rows="1" oninput="autoExpand(this)"></textarea><button class="clear-btn" onclick="clearInput('new-work')">×</button></div></div>
                <div class="form-group large"><label>說明</label><div class="textarea-wrapper"><textarea id="new-desc" rows="1" oninput="autoExpand(this)"></textarea><button class="clear-btn" onclick="clearInput('new-desc')">×</button></div></div>
                <button class="btn btn-primary" onclick="addNewRowFromTop()">＋ 新增<br>至表格</button>
            </div>
        </div>
        <div class="panel-section">
            <div class="section-title">📋 項目管理 (左右/上下格線可拖曳調整)</div>
            <div class="items-list" id="items-list-container"></div>
        </div>
    </div>

    <div class="preview-container">
        <div class="page" id="print-page">
            <div class="header-container">
                <div class="logo-area" onclick="document.getElementById('logo-upload').click()">
                    <input type="file" id="logo-upload" accept="image/*" style="display:none;" onchange="loadLogo(event)">
                    <img id="logo-img" class="logo-img" src="">
                    <div class="default-logo" id="default-logo">
                        <div class="logo-icon"><div class="logo-h-left"></div><div class="logo-h-mid"></div><div class="logo-h-right"></div><div class="logo-square"></div></div>
                        <div class="logo-text"><div class="logo-title-zh">閣洛<br>帷幕牆營造</div><div class="logo-title-en">GLOS.HOLO</div></div>
                    </div>
                </div>
                <div class="title-area">每日日誌填寫表</div>
                <div class="company-info">閣洛帷幕牆營造有限公司<br>台北市中山區植福路308號3樓之8<br>TEL : 02-8502-6328  FAX : 02-8502-0172</div>
            </div>
            <div class="meta-container">
                <div class="meta-group"><div class="meta-label"><span>填表人</span><span>Reported By</span></div><span class="meta-input-display" id="display-reporter">闕玄修</span></div>
                <div class="meta-group" style="justify-content: flex-end; width: 350px;"><div class="meta-label"><span>日期</span><span>Date</span></div><span class="meta-input-display" id="display-date">2026 年 08 月 02 日</span></div>
            </div>
            <div class="table-wrapper" id="main-table-wrapper">
                <table id="main-table">
                    <thead id="table-head">
                        <tr>
                            <th class="col-no">項次<span class="en">NO.</span></th>
                            <th class="col-work">工作內容<span class="en">Work Content</span></th>
                            <th class="col-desc">說明<span class="en">Description</span></th>
                            <th class="col-remark" id="th-remark">備註<span class="en">Remark</span></th>
                        </tr>
                    </thead>
                    <tbody id="table-body"></tbody>
                </table>
                <div class="remark-overlay-container" id="photo-overlay">
                    <div class="remark-photo-grid">
                        <div class="remark-photo-slot" onclick="document.getElementById('remark-appx-1').click()"><input type="file" id="remark-appx-1" accept="image/*" onchange="loadAppxImage(event, 1)"><img id="remark-appx-img-1"></div>
                        <div class="remark-photo-slot" onclick="document.getElementById('remark-appx-2').click()"><input type="file" id="remark-appx-2" accept="image/*" onchange="loadAppxImage(event, 2)"><img id="remark-appx-img-2"></div>
                        <div class="remark-photo-slot" onclick="document.getElementById('remark-appx-3').click()"><input type="file" id="remark-appx-3" accept="image/*" onchange="loadAppxImage(event, 3)"><img id="remark-appx-img-3"></div>
                        <div class="remark-photo-slot" onclick="document.getElementById('remark-appx-4').click()"><input type="file" id="remark-appx-4" accept="image/*" onchange="loadAppxImage(event, 4)"><img id="remark-appx-img-4"></div>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <script>
        function clearInput(id) {
            const el = document.getElementById(id);
            if (el) {
                el.value = '';
                autoExpand(el);
                if (id === 'control-reporter' || id === 'control-date') {
                    updateHeaderMeta();
                }
            }
        }
        function clearAllInputs() {
            clearInput('control-reporter');
            clearInput('control-date');
            clearInput('new-work');
            clearInput('new-desc');
            reportData.rows.forEach(row => {
                clearRowInput(row.id, 'work');
                clearRowInput(row.id, 'desc');
            });
        }

        function adjustPreviewScale() {
            const page = document.getElementById('print-page');
            const container = document.querySelector('.preview-container');
            if (page && container && window.innerWidth <= 768) {
                const containerWidth = window.innerWidth - 20;
                const scale = containerWidth / 794; // 210mm ~ 794px
                page.style.transform = 'scale(' + scale + ')';
                const scaledHeight = 1122 * scale; // 297mm ~ 1122px
                container.style.height = scaledHeight + 20 + 'px';
            } else if (page && container) {
                page.style.transform = 'none';
                container.style.height = 'auto';
            }
        }
        window.addEventListener('resize', adjustPreviewScale);
        window.addEventListener('DOMContentLoaded', adjustPreviewScale);
        // Also call it initially in case DOMContentLoaded already fired
        setTimeout(adjustPreviewScale, 100);
        let reportData = {
            reporter: "闕玄修", date: "2026 年 08 月 02 日",
            rows: [
                { id: 1, work: "開工會議", desc: "1. C1-15F單元吊裝\\n2. C1-15F單元打膠\\n3. C1-30F T1區預埋件施作\\n4. C1-8F裙樓預埋件修改", isGreen: false },
                { id: 2, work: "1. C1-15F單元吊裝", desc: "今日吊裝33樘，136/144完成90%", isGreen: false },
                { id: 3, work: "2. C1-15F單元打膠", desc: "會繼續進行打膠作業", isGreen: false },
                { id: 4, work: "3. C1-30F T1區預埋件施作", desc: "今日做了兩個柱間，17顆", isGreen: false },
                { id: 5, work: "4. C1-8F裙樓預埋件修改", desc: "之前分割有誤,改了17顆,還有三個預焊件", isGreen: false },
                { id: 6, work: "C1-15F南向單元一級查驗", desc: "查驗成功，明日進行二級查驗", isGreen: false },
                { id: 7, work: "C1-15F單元垂直運輸", desc: "今日到10.00", isGreen: false },
                { id: 8, work: "收工會議", desc: "", isGreen: false },
                { id: 9, work: "代辦事項", desc: "", isGreen: true }
            ], remarkPhotos: ["", "", "", ""]
        };
        let nextId = 10;

        function autoExpand(field) { field.style.height = '1px'; field.style.height = field.scrollHeight + 'px'; }
        function triggerAutoExpandAll() { setTimeout(() => { document.querySelectorAll('.textarea-wrapper textarea').forEach(el => autoExpand(el)); }, 50); }

        function updateHeaderMeta() {
            reportData.reporter = document.getElementById('control-reporter').value;
            reportData.date = document.getElementById('control-date').value;
            document.getElementById('display-reporter').innerText = reportData.reporter;
            document.getElementById('display-date').innerText = reportData.date;
        }

        function calculateFilename() {
            const reporter = reportData.reporter.trim() || '玄修';
            let ymd = reportData.date.trim().replace(/[^0-9]/g, '');
            if (ymd.length < 8) {
                const today = new Date(); ymd = '' + today.getFullYear() + String(today.getMonth()+1).padStart(2,'0') + String(today.getDate()).padStart(2,'0');
            } else { ymd = ymd.substring(0, 8); }
            return '工作日誌-' + (reporter.includes('玄修') ? '玄修' : reporter) + ymd;
        }

        function clearRowInput(id, field) {
            const elId = 'row-' + id + '-' + field;
            const el = document.getElementById(elId);
            if (el) {
                el.value = '';
                autoExpand(el);
                updateRowField(id, field, '');
            }
        }
        function renderEditorList() {
            const container = document.getElementById('items-list-container');
            container.innerHTML = '';
            reportData.rows.forEach((row, index) => {
                const rowDiv = document.createElement('div');
                rowDiv.className = 'item-row';
                rowDiv.innerHTML = '<div style="width: 40px; font-weight: bold; text-align: center; font-size: 18px; color: var(--primary-color);">' + (index + 1) + '</div><div style="flex: 1;"><div class="textarea-wrapper"><textarea id="row-' + row.id + '-work" rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'work\\', this.value)" placeholder="工作內容">' + escapeHtml(row.work) + '</textarea><button class="clear-btn" onclick="clearRowInput(' + row.id + ', \\'work\\')">×</button></div></div><div style="flex: 2;"><div class="textarea-wrapper"><textarea id="row-' + row.id + '-desc" rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'desc\\', this.value)" placeholder="說明">' + escapeHtml(row.desc) + '</textarea><button class="clear-btn" onclick="clearRowInput(' + row.id + ', \\'desc\\')">×</button></div></div><div><button class="btn btn-danger" onclick="deleteRow(' + row.id + ')">🗑️ 刪除</button></div>';
                container.appendChild(rowDiv);
            });
            triggerAutoExpandAll();
        }

        function adjustOverlayPosition() {
            const wrapper = document.getElementById('main-table-wrapper');
            const thead = document.getElementById('table-head');
            const tbody = document.getElementById('table-body');
            const thRemark = document.getElementById('th-remark');
            const overlay = document.getElementById('photo-overlay');
            if (thead && tbody && thRemark && overlay && wrapper) {
                overlay.style.top = thead.offsetHeight + 'px';
                overlay.style.width = thRemark.offsetWidth + 'px';
                overlay.style.height = tbody.offsetHeight + 'px';
            }
        }

        function renderTable() {
            const tbody = document.getElementById('table-body');
            tbody.innerHTML = '';
            reportData.rows.forEach((row, index) => {
                const tr = document.createElement('tr');
                if (row.isGreen) tr.className = 'row-green';
                const tdNo = document.createElement('td'); tdNo.className = 'col-no'; tdNo.innerText = index + 1; tr.appendChild(tdNo);
                const tdWork = document.createElement('td'); tdWork.className = 'col-work'; tdWork.innerText = row.work; tr.appendChild(tdWork);
                const tdDesc = document.createElement('td'); tdDesc.className = 'col-desc'; tdDesc.innerText = row.desc; tr.appendChild(tdDesc);
                const tdRemark = document.createElement('td'); tdRemark.className = 'col-remark'; tr.appendChild(tdRemark);
                tbody.appendChild(tr);
            });
            setTimeout(() => { adjustOverlayPosition(); initResizers(); }, 50);
        }

        function initResizers() {
            document.querySelectorAll('.resizer-col, .resizer-row').forEach(e => e.remove());
            const table = document.getElementById('main-table');
            const ths = table.querySelectorAll('thead th');
            for (let i = 0; i < ths.length - 1; i++) {
                const th = ths[i]; th.style.width = th.offsetWidth + 'px';
                const resizer = document.createElement('div'); resizer.className = 'resizer-col'; th.appendChild(resizer);
                let startX, startWidth;
                resizer.addEventListener('mousedown', function(e) {
                    e.stopPropagation(); startX = e.pageX; startWidth = th.offsetWidth; document.body.classList.add('is-resizing');
                    const mouseMoveHandler = function(e) { const newWidth = startWidth + (e.pageX - startX); if (newWidth > 30) { th.style.width = newWidth + 'px'; adjustOverlayPosition(); } };
                    const mouseUpHandler = function() { document.body.classList.remove('is-resizing'); document.removeEventListener('mousemove', mouseMoveHandler); document.removeEventListener('mouseup', mouseUpHandler); };
                    document.addEventListener('mousemove', mouseMoveHandler); document.addEventListener('mouseup', mouseUpHandler);
                });
            }
            const trs = table.querySelectorAll('tbody tr');
            trs.forEach(tr => {
                const td = tr.querySelector('td'); if (!td) return;
                const resizer = document.createElement('div'); resizer.className = 'resizer-row'; td.appendChild(resizer);
                let startY, startHeight;
                resizer.addEventListener('mousedown', function(e) {
                    e.stopPropagation(); startY = e.pageY; startHeight = tr.offsetHeight; document.body.classList.add('is-resizing');
                    const mouseMoveHandler = function(e) { const newHeight = startHeight + (e.pageY - startY); if (newHeight > 30) { tr.style.height = newHeight + 'px'; adjustOverlayPosition(); } };
                    const mouseUpHandler = function() { document.body.classList.remove('is-resizing'); document.removeEventListener('mousemove', mouseMoveHandler); document.removeEventListener('mouseup', mouseUpHandler); };
                    document.addEventListener('mousemove', mouseMoveHandler); document.addEventListener('mouseup', mouseUpHandler);
                });
            });
        }

        function renderPhotos() {
            for (let i = 0; i < 4; i++) {
                const src = reportData.remarkPhotos[i];
                const img = document.getElementById('remark-appx-img-' + (i+1));
                const slot = img.parentElement;
                if (src) { img.src = src; img.style.display = 'block'; slot.style.border = 'none'; slot.style.backgroundColor = 'transparent'; } 
                else { img.src = ''; img.style.display = 'none'; slot.style.border = '1px dashed rgba(0,0,0,0.15)'; slot.style.backgroundColor = 'rgba(255,255,255,0.6)'; }
            }
        }

        function loadAppxImage(event, slotNum) {
            const file = event.target.files[0];
            if (file) { const reader = new FileReader(); reader.onload = function(e) { reportData.remarkPhotos[slotNum - 1] = e.target.result; renderPhotos(); }; reader.readAsDataURL(file); }
        }

        function handleBatchUpload(event) {
            const files = event.target.files; if (!files || files.length === 0) return;
            const limit = Math.min(files.length, 4); let loadedCount = 0;
            for (let i = 0; i < limit; i++) {
                const reader = new FileReader();
                reader.onload = function(e) { reportData.remarkPhotos[i] = e.target.result; loadedCount++; if (loadedCount === limit) renderPhotos(); };
                reader.readAsDataURL(files[i]);
            }
            event.target.value = '';
        }

        function updateRowField(id, field, value) { const row = reportData.rows.find(r => r.id === id); if (row) { row[field] = value; renderTable(); } }
        function deleteRow(id) { reportData.rows = reportData.rows.filter(r => r.id !== id); renderEditorList(); renderTable(); }
        function addNewRowFromTop() {
            const workVal = document.getElementById('new-work').value.trim(); const descVal = document.getElementById('new-desc').value.trim();
            if (!workVal && !descVal) { alert('請至少輸入內容'); return; }
            reportData.rows.push({ id: nextId++, work: workVal, desc: descVal, isGreen: false });
            document.getElementById('new-work').value = ''; document.getElementById('new-desc').value = '';
            triggerAutoExpandAll(); renderEditorList(); renderTable();
        }

        function loadLogo(event) {
            const file = event.target.files[0];
            if (file) { const reader = new FileReader(); reader.onload = function(e) { document.getElementById('default-logo').style.display = 'none'; const img = document.getElementById('logo-img'); img.src = e.target.result; img.style.display = 'block'; }; reader.readAsDataURL(file); }
        }

        // ==========================================
        // 原生 App 列印通訊邏輯
        // ==========================================
        function exportPDF() {
            const filename = calculateFilename();
            // 必須把 textarea 的 value 同步到 DOM 的 textContent，否則 WebView 轉出 HTML 時文字會空白
            document.querySelectorAll('textarea').forEach(ta => { ta.textContent = ta.value; });
            
            const payload = JSON.stringify({
                type: 'print',
                html: document.documentElement.outerHTML,
                filename: filename
            });
            // 呼叫 React Native WebView
            window.ReactNativeWebView.postMessage(payload);
        }

        function escapeHtml(text) { return (!text) ? '' : text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;"); }

        window.onload = function() {
            updateHeaderMeta(); renderEditorList(); renderTable(); renderPhotos();
            window.addEventListener('resize', () => { triggerAutoExpandAll(); adjustOverlayPosition(); });
            setTimeout(adjustOverlayPosition, 100);
        };
    </script>
</body>
</html>`;

// ==========================================
// 共用工具函式 (來自原本檔案)
// ==========================================
const formatChineseDate = (dateStr: string) => {
  const [y, m, d] = dateStr.split('-');
  return `${y}年${Number(m)}月${Number(d)}日`;
};

const escapeHtml = (str: string) =>
  (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\n/g, '<br>');

// ... 這裡省略原本檔案的 buildElevatorFormHtml, buildEntryExitFormHtml, CalendarModal, DateTimePickerBlock, GateSelector 等元件，因為你只需要把下方的主體替換即可

type ElevatorFormData = {
  fillDate: string;
  company: string;
  elevatorLocation: string;
  floor: string;
  useDateRange: string;
  items: string;
  applicant: string;
};

const buildElevatorFormHtml = (data: ElevatorFormData) => {
  const copyBlock = `
    <div class="copy">
      <p class="org1">臺北市西區門戶計畫臺北車站特定專用區</p>
      <p class="org2">C1/D1(東半街廓)土地開發案新建工程</p>
      <p class="title">施工電梯（載貨）使用申請單</p>

      <div class="headline">
        <span>填單日期：${escapeHtml(data.fillDate)}</span>
        <span>申請廠商：${escapeHtml(data.company)}</span>
      </div>

      <table>
        <tr>
          <td class="label-cell">電梯位置</td>
          <td class="value-cell">${escapeHtml(data.elevatorLocation)}</td>
          <td class="label-cell">載運樓層</td>
          <td class="value-cell">${escapeHtml(data.floor)}</td>
        </tr>
        <tr>
          <td class="label-cell">申請使用日期</td>
          <td colspan="3">${escapeHtml(data.useDateRange)}</td>
        </tr>
        <tr>
          <td class="label-cell tall">載運物品<br>及數量</td>
          <td colspan="3" class="tall">${escapeHtml(data.items)}</td>
        </tr>
        <tr>
          <td class="label-cell tall">注意事項</td>
          <td colspan="3" class="notice-cell tall">
            電梯車廂尺寸：長 6.3M，寬 2.1M，高 2.6M。<br>
            載重(人數)(T)：20 人，2T<br>
            每月排程 1 天電梯保養，無法載運<br>
            4. 請於預定使用電梯日期前三天（不含例假日），逕向 C 所主辦提出申請。每日申請時間為 09：00〜11：00，14：00〜16：00
          </td>
        </tr>
        <tr>
          <td class="label-cell">申請電梯結果</td>
          <td colspan="3">□同意 □不同意</td>
        </tr>
      </table>

      <div class="footer-row">
        <span>一式二聯 第一聯 C 所主辦存查</span>
      </div>
      <div class="sign-row">
        <span>C 所主辦：＿＿＿＿＿＿＿＿＿＿</span>
        <span>申請人姓名及電話：${escapeHtml(data.applicant)}</span>
      </div>
    </div>
  `;

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        @page { size: A4; margin: 24px; }
        * { box-sizing: border-box; }
        body { font-family: "Noto Sans CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif; font-size: 12px; color: #111; margin: 0;   background-color: #fff;
          }
        .copy { padding: 6px 4px 14px; }
        .org1, .org2 { text-align: center; font-size: 12px; margin: 0; }
        .org2 { margin-bottom: 4px; }
        .title { text-align: center; font-size: 18px; font-weight: bold; margin: 2px 0 10px; letter-spacing: 2px; }
        .headline { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 6px; }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        td { border: 1px solid #000; padding: 6px 8px; vertical-align: middle; font-size: 13px; }
        .label-cell { background: #f2f2f2; font-weight: bold; text-align: center; width: 15%; white-space: nowrap; }
        .value-cell { width: 35%; }
        .tall { height: 56px; vertical-align: top; }
        .notice-cell { font-size: 11.5px; line-height: 1.65; vertical-align: top; }
        .footer-row { display: flex; justify-content: space-between; font-size: 12.5px; margin-top: 8px; }
        .sign-row { display: flex; font-size: 13px; margin-top: 10px; gap: 40px; }
        .cut-line { text-align: center; border-top: 1px dashed #000; margin: 4px 0; position: relative; height: 1px; }
        .cut-line span { position: relative; top: -9px; background: #fff; padding: 0 10px; font-size: 11px; color: #555; }
  
        @media screen and (max-width: 768px) {
            body { padding-bottom: 30px; }
            .control-panel { margin: 10px; padding: 15px 12px; width: calc(100% - 20px); border-radius: 12px; }
            .panel-header { flex-direction: column; align-items: flex-start; gap: 12px; }
            .header-actions { flex-wrap: wrap; justify-content: flex-start; gap: 8px; width: 100%; }
            .header-actions .btn { font-size: 13px; padding: 6px 12px; height: 34px !important; margin-top: 0 !important; flex: 1; min-width: 100px; text-align: center; }
            .form-row { flex-direction: column; align-items: stretch; gap: 12px; }
            .form-group, .form-group.small, .form-group.large { flex: none; width: 100%; min-width: unset; }
            .form-group label { font-size: 14px; margin-bottom: 4px; }
            .btn-primary { height: 44px; margin-top: 5px; }
            .item-row { flex-direction: column; align-items: stretch; gap: 10px; padding: 12px 10px; position: relative; }
            .item-row > div:first-child { position: absolute; top: 12px; left: 10px; width: auto !important; font-size: 16px !important; }
            .item-row > div:nth-child(2), .item-row > div:nth-child(3) { margin-left: 25px; }
            .item-row > div:last-child { display: flex; justify-content: flex-end; margin-top: 5px; }
            .item-row > div[style*="flex: 1"], .item-row > div[style*="flex: 2"] { flex: none !important; width: auto !important; }
            .preview-container { overflow: hidden; padding: 10px; display: block; position: relative; }
            .page { transform-origin: top left; box-shadow: 0 0 10px rgba(0,0,0,0.3); }
        }
    </style>

    </head>
    <body>
      ${copyBlock}
      <div class="cut-line"><span>✂ 剪下線 ✂</span></div>
      ${copyBlock}
    </body>
    </html>
  `;
};

const ENTRY_EXIT_GATE_PRESETS = ['C1', 'D1', '大車', '小車'];

type EntryExitFormData = {
  unit: string;
  vehicleNo: string;
  dateTimeRange: string;
  itemName: string;
  inGate: string;
  outGate: string;
  quantity: string;
  applicant: string;
  storageLocation: string;
};

const ENTRY_EXIT_LOGO_BASE64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAT4AAAAfCAYAAAB+v6EXAAASyElEQVR4nO2d2W8cV3bGf/fW0itJkRS1WItlLdZiWZYFLxN7JomNyRjIIAmyPgRI3vKQp/wV+QOSx3kIgmCegpkEgRMn41kyicdjy8tYshWNPJZoWzslcW2yl6q69wbnVhXdlryODYMi6xMa7G511a0qor7+zjnfOVRLf/zXjg0KOXHnQBcPJa+V8w+w/v+tkne1/5yHlofCyhs2QGEJ5KmSbSG0+b7ktd+NUxhAKYdxGSpQGNk+jklqNWjWsBG41BB2M6Jehk4yAtnKWb+kVZrQyTq2OBbt17La4TBo69BoukFA4BQLTcvb2y1XJx2dBqQ6/4xVEXuW6jy+MsGmJCYyEMj72vh9GYXfXt43SpNqOVl57cAZjDKoQUaaJphen7ibyqWgHzgCq/x18NdVLpm/mPkPfyH9k68O37l4jr89f+qrXbTCXYOQjQznCPxdqcm08oQnZGWF/LT1BBZZjcWSKEUQ12iNjKHikNSkDBaX0D3ryc5qIRi5x4Wcchb0RILz5NANHCtxTHTPFKNHj9DYv5doyxSqHgsr4oQpuwPSm3Msn3uHxbfOEl67Sc0avztlc/4wOt+/k4dSxJn2x2u1JjIZ1ybhZwcdr9yXcHk0pRdZTBAwCAI0hieuBBy61WC008KawG8j520DWUThjEJ4TgnhCbn6c5FztCitiC3UsJhBj/TKLZKlTn5gyBfGELsNf51+xaRXocKnYUMT35AwIRNxgyIspJ1oKGwu3UTXEQC1Gq7RIAsUgQqJez1ML815rthK+EtUlEaRaEcSOGyrjt13L1sfP0HzwQdQYyMQh/6zsoQWiaREZSnU/p1seuwIm27+FoPXzrD42mmid69At4tVNhecxpGKavSEIitBhqPTMvz0sOHHh1Ouj2YkWjNKk81qFBsI7VlaCKEbT51CodaFmDDAtlq4WoS1FrPcIxokBMYQKOvXEQVoZI1YQxgShIrazq24yxbb6aJcrpSVkF+p9CpUWKPY0MTniaMgHQlFRVWFVpEFESaShyI1hkaSEuLIAnnkoaonHBV4ledDWR/OSUjoPJEp6zChpr9jivEnH6P56HH01s0QBCKjcMt9TG8Z0+uhUosKQnSjQTjSxDUi1LZR6s88SfTgAfo/f4OVF18lnLlJ3bOKEIxoPqEvIVpFL7Rc2CJKz3JpTBRajXvZxtM7vsbBsZ1EYUhiBiguUV+aQy8Zf74rI3Xiw/to7t6JatRwWUZ6bYbe29NEN+eoGVNcq5B+qIkO7PYKNzv/Pq5WozYxTne558+7TAdUpFdhrWNDE195i0r+S6SU0bAShERHDtB89Bi6ViO9eBX7wmvoxXmf58pjzqAI60QhCvHIXiTbJsoIUhE9UUC2dZyJP/t9Gg8cQjVisBY7u8DK6bP0zk3DwgK2u4IyGSoMcfU6wZZJmof20zh2CDfWxuzeQjz+BOyYYP57z6FnZomFWEWTulL1OdLAMr1VcXNEM9Ahk26cv9z3bR7ZfIwr/TludGY5smkf248eIUvOYRfPkJmM+Ohemo88gEos/euz1CY3ET58EFoR3RdeJ+waryYTFaD37qD10BG6vzjryVbC4LBVx8UhLkm96vOX1EruUb5MKgqssDaxoYnP1x5QaMn1SS4t0PRrEfVHH6T29KOYMKJ5eReL56aJFuaJnCO0sgUonYfHZYgbFIpH1KALNAnQOHKQ5qEDmEaNYDBgcPoMN/7jxwTvXSNKIYs1WS3CRSE2TYj6Cfr/pln8+Wlm9+9myx/+DuHBvTA6QvOhIyyfPIWbmcPJQkK4UoCRMFSicu2YbUISKB8K75rYzL7NW5heuch33vweV3s3+O3Rx/mbR/6c2tZtdJvTpIMeo/cfhMQy98KrJBeu4bZNsO13v05j+1b6rTZ0Bj7/p7ZPMvrEcWyS0b82y4iV0NfgQoUKA1ya4ax8KYgazcPvChXWKtY18Xnd4aVHUXCwQnJe4mEIyCS8DFROWDYhzGyuWqI6SseYIETV65h6hOT+A6t9NKv9/vJdpxK5StqrKD6IChPiqeFYeuUUbstmRo4cZvHkSRZfeInYQbx7O7UD91E7ehC1ZQqiCAYp7voNeud+hT03TTB9mSt//49MPf0krRMPsfTam5i3LhDbwFdhJZ/mK9FCNLKmc3QDycJZYuV4f/ESf/f6P9Exjmv2BnEjIiXBWYPtJyhjiKVo88YpMpMSXLpGK4NeP8UW6k32lqkAtXmc9uMPEUxuovv6BR/bp7WIwFhcoj1xx/WG33eysJQr6LK66y9/nk6o2LDCWsG6Jj6fb5MfEnr5/JsUFBxKWwZoag8dIdqz3Yds5t13SU//0hOZ03lVM/Q1DQnpnFdVYvUwSsJc2UduIZGcYF4XkS0K+O0d7eUug//6HxZfOU1y/QbxaJvmU79B6/hRwm1TmFj7iq/nBBvgdm4nePgB6leu0nv5FPz8JCvP/5Tk9FnSG3O0+kmuqDyp5MclFhI5AuGWLJTjFNsJzJounbRPW0U8tesE+8M9PDx+lOXLM5i336HdXSZKB6Rn3/H7lHPtNds0Du8nbLfpn58mXurhWk3i44eJ7t2JCwLi8THU146hul3M6XMEySCvNrfqNGp10pUuyHF+SPLl12bD+qYqrDmsW+LLbzIpMsjPvCKpdYCRyqiomXZM6/eeRh/YiTKO+pnzLJx9N6+wemIRWrktYJP4tlQupZq5Tcj458UbUghuzs/D3Dyu1WL0j75N9OhRqDW9CgqSFHtrFvoDVL2Gmhzz9pZwz72MTkxSm5pi6bvfJ3vvMnWb++ukqJEVnkFfTZY8X5FbjIycrwTAxqvaVIv60+wb3czB+i7GG21MuAA1R6AdkVwXq30FO6nXaBx/kObRg5iZObI33yMcZISH7iW+b5cnV1lTH9hKPRmnd+adXHVmFu2Xcygp3AxdEP87qJRehTWIdUt8AiG7NArpt+tkzTo6cYSdZdqDAakUEyYmsGEdHSnU2DiOMNcmot6ESFZdy1/kGMSMrDDJgHS5Qyw5wG6P5O33uPj8TzBXbxIlFiII9m5l67eeonZgH0QhZuYGwSCjLsUMk4fhnseVkFWuo7yRWY688BwaMSIHikYmRmfLrEv57pnnqaUv8sTYMf7q+B8w8vBhBjOL6CtzXjn2mjXCR4/SOnEIt7hC9+VT2OvXsSqjd/0S6Q+W6NXrbP3agzSnJkgv3SA99Q5xb+BVsKQLhORdr4fNxAIj6QPrr6NHlfCrsMawrolPQjOzdxdb/uQZot3bMCsJK8/+BPOzV8l06BWKlpDRO5UVWUiuprTyebOiZDoUpA0R4WfkRFGZ4ggeSxxz//I8dmUJ0+mx/NIpxrIU12qQ1WNUmmHOXGD2V1dpfeMENnAMfvgi7SzNq6NKbDQ+wZiT39AxSKgtxRV5RJJfc3D/pl0cbe/lUmeJN+fPslRf4o3581xOFzk0Mo4ZG8dcWSJrRgQn9tE8tg+z0GHxRy+jZm6iVerNymquw2CuR7hnJ/VGHTszR++lN1Fzi14990NLZg26s0KSiPcvtwV50itkaW71+dJ+rRUqfGGsb+KT/NzmSdSOHbiJTahNjnD3Lvr6Dazk6vzdKIUC4ZOMUAy7ol2k2CH2jeG7taiTCPJ8lVRxc9vGJ0FCT19XcdBaXmHwbz9BO01zapLa148THdlD2G6Rzq+QvDVN+vJpsuf+14eqoRQPtK/d5u1z0kJWmKXzwkZBKpKDVJqascRSWMkc24JN/OmOb7LUt/xnMMWcmefw1t3sjCdhPiHrZaSNmPj4AdonjqB0ne6Va4STE+ipMVSa4C7fwM2voOsR7Z1bUN0Byy+/iZqZ9Z0cmbb+S0Nlhkxye9Ld4p1B6o7rtUrWFSqsAaxb4hNCEBOxErIQdeekGuqwkeT5PG15NpLPSL5LIjNdtpj5m1Z2sOpXKajnTqH3aUKmFI0+H2ahkUhfrIaD+2k/803MSI1MOYLdjvbOHXSuz6JvzKKcJfGVmbzYIuS82i6ce5jz7oviffHV3TOvGOkrFmqaM7cu8tOR0zy95XH+Yt8zZC6hHsYEy326586jZudwcURr/wF03PYZyYZYZw7uzg3Sg4S5/z5JvJCg2y2CsRGWXnsLpi8TZanvcInk/AaGQWq8l9Er5+KcPyDloVxfhQprBOuW+ARyc3qvWSB5r6IDTRuUMkRl21aQV2mddqShDB+QO9cWPbzCOr5b1efTPNkUYdtnz/7lww5C0UG+A07ydRlzr51C37+H5jceQ0l1N0no/OwVemffoYUilUKBH1RgPIl4v2FJ6H6/H5CevBdlAXtn4J45xc1Wyky8wD9c+Hdev/gWRyf2M9Joc3WwRHTuKt+6GLOjF6B1RO+lN0hqEYmypMoQG+VJVIoV7tockbL0Biukp86gbi0SSudyiBhjqKUGtbTiuz1yYpbqea60y5qGHHNhJqpQYc1gXROfV2+9Pq67As06QT8lmOsQZ46wn2Bnb6E3NfOiwWwHUkMkN+1CB5ZXvCJiaRl6g9zfZ6TNKw+N82LDpwdwUkEuLIT5Qxtvgh7pdbj5z99ne5oSH3uAlZMnWXr2hzR7CcpJ2Cr2FOuJRmw4qxNfPNEJ6eX7LU3YYqu572bAI+8rFlqW6c0pK40Or6Zn+cW1X/pBBc5qfrM3iuEeCJuekey7F6lnlkhyiqGoUulGkWkw4g2UPt2U+go+P4qxBKG0uBgx0JAtd0luzWPEYqNvG1RQ+FeqELfCWsS6Jj5hKDV9mc6zP0JPTaI7fdypt32rQ2NgWP7X53D37yWQVrK3zxOkmc+/ZS+/zmJ3GVsP4dI1lHjwxLzcT8ikzSwKcNLD2u0X3bKfBM8IRQuXFCEk5+cIjWLT0oDlZ39AdPotuu9fpNnPcktKSSBOkelgNWQs91OSizdTy4ACPw7L0U4cj12w1BLN2Z0NLk9aujXjDdp9WdYGbOk46n3jR0pJjdgPPpCmlcwRJasmoNXVRHfmT4WQJQS2vkvD9Lr05xdRSZoPcSiUcBHtVqiwpqHW6zw+b6qVG1uL/0ysxoHPQ0m3gYSPfpRTIOOoIp+kx0lxwxL5pJzGSFN/INtm1FJLnEjIKyGo8mGzkE4+heWLxXGp9+VJRVb5Y1sNicvpK8Vcv49bwjtuiplVeSFalJtluQ6LLcdSTcJ8QxJIeKrZ3IvY223QHkihRHSbKLvbq9fDr4sRWN5FI6rX4UwGmfHdH1rGVRWqs+D4NYFqHl+FDar4ZHSTH7xEMws8qQiZSGeGEKIoJHlILkvCvLz4YAi8SVgacS01UV+irnx1VaGV0KdD+RF5+eipT6/rfjLCYhhoIBaaQl+VxYzPQqiepgt/n4TIkglsJQHNRLF5Ofcyihk7r/wWHSZuIKfkvwjiwqsoI7E+NE9vCPmg1nz4qvwr+U0PjaCStr11+Q1aYV1i/RKfg4b0mYmyk57TML85jZBbkSvzYZmQhjfbQiDN9f4GFvoQgnC+71Y2SJ3F+CnIYtkoKrx+eOlwaPj5IVTnO0ok3M6dNJ6AvHXvM4558r26RTW1zPnJgQVZ3naXebJz1IXg5HzL37pMhS4KEuXrj7yUZa5OyLkgOz8cwY+vLo63msFX4S7CuiU+IaN8WHE+PskP8MykQSL31eVD23PPmRarS0ECZc+tz5/58U+QeUtJUUu1hbnZE00xePMLwBc8JNsWFtnCsue3GGHv1/wU9SelhryDozx36605npwKAi2cMf4XrrK8uiyPwgaYB7QfI9lyD2FR5V6dMlrMMSw/UKHCXYR1S3y+klqQVTG780NeuHx0+weVUj923cus3PZS5tb8/e7TV2UP7+rt/0FL1heArFmS1mpm7XOop5zc8uOWrgmpxEpDW+FUXDU6+zBfLI0uH7bqg19RuLnY9Sf7cfwlmnn1eIqx9CX5l++X+cgKFe4GrF/i487CgBmyWXzoD+OURYJym6JeICrJR8v5JKvV/5ccnH/6ZYV3hSL70LCDsuPrMyDv3M2PyxNaIRHL0Lf8A0jlOUvInxOfRXtp+GlrScElz+0Nh9+rXwAVKtxlWLfEl9+UBXsVis830hetVEJoZQupT97ng4NXUYaG3ozr83ofkOdq6+ntRdBfAyV53mFZua1C+nFL5NvaD4i77JwojlseovSE6mSQQV6Oycdq5dfFf/ITCWy4xusJslTPQ1NYSrNyhQp3A9Yt8d1BF0UIe/sIqTJdNRxert7gQ562j+K44RFUXxQlodyxyGda4qPKK2UoWrTglfm82wm3eK0/7/GtFkS+ROVbocJXhHVLfGWb2e1/5nD4z+PescHw0+J16dMbDgVXn34Zd/sdTPpr7Pq2XOOHjm/YXjd0Yp/3HG4n+VXuq2LdCnchquikQoUKGw4V8VWoUGHDoSK+ChUqbDhUxFehQoUNh4r4KlSosOFQEV+FChXYaPh/AAjbcR+3yhAAAAAASUVORK5CYII=';

const buildEntryExitFormHtml = (data: EntryExitFormData) => {
  const tableBlock = `
    <table>
      <tr>
        <td class="label-cell">申請單位</td>
        <td class="value-cell">${escapeHtml(data.unit)}</td>
        <td class="label-cell">車號</td>
        <td class="value-cell">${escapeHtml(data.vehicleNo)}</td>
      </tr>
      <tr>
        <td class="label-cell">日期、時間</td>
        <td colspan="3" class="value-cell">${escapeHtml(data.dateTimeRange)}</td>
      </tr>
      <tr>
        <td class="label-cell tall vtop" rowspan="2">名稱</td>
        <td class="value-cell tall vtop" rowspan="2">${escapeHtml(data.itemName)}</td>
        <td class="label-cell">進場大門</td>
        <td class="value-cell">${escapeHtml(data.inGate)}</td>
      </tr>
      <tr>
        <td class="label-cell">出場大門</td>
        <td class="value-cell">${escapeHtml(data.outGate)}</td>
      </tr>
      <tr>
        <td class="label-cell">數量</td>
        <td class="value-cell">${escapeHtml(data.quantity)}</td>
        <td class="label-cell" rowspan="2">申請人簽名</td>
        <td class="value-cell sign-cell" rowspan="2">${escapeHtml(data.applicant)}</td>
      </tr>
      <tr>
        <td class="notice-cell" colspan="2">下至 B3F 以下樓層，車輛限高 2.1M</td>
      </tr>
      <tr>
        <td class="label-cell">存放位置</td>
        <td class="value-cell">${escapeHtml(data.storageLocation)}</td>
        <td class="label-cell">TBJ工程師簽核</td>
        <td class="value-cell sign-cell">&nbsp;</td>
      </tr>
      <tr>
        <td class="notice-cell" colspan="3">
          一、夜間進、出場請先知會警衛人員以免造成不便。<br>
          二、物料進、出場時請遵守安全衛生事項。<br>
          三、進、出場物料請依規定位置，否則依規定逕行代工清理。<br>
          四、出場時請務必清洗輪胎以免造成路面污染。
        </td>
        <td class="label-cell vtop">安品環部：</td>
      </tr>
    </table>
  `;

  const copyBlock = (copyLabel: string) => `
    <div class="copy">
      <p class="title">【材料】【機具】進、出場申請單</p>
      ${tableBlock}
      <p class="copy-label">${escapeHtml(copyLabel)}</p>
    </div>
  `;

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        @page { size: A4; margin: 10mm; }
        * { box-sizing: border-box; }
        body {
          font-family: "DFKai-SB", "BiauKai", "標楷體", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif;
          font-size: 12px;
          color: #111;
          margin: 0;
          background: #fff;
        }
        .copy { padding: 0 0 2px; page-break-inside: avoid; }
        .title {
          text-align: center;
          font-size: 15px;
          font-weight: bold;
          letter-spacing: 1px;
          margin: 0 0 4px;
        }
        table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        td {
          border: 1px solid #000;
          padding: 3px 5px;
          vertical-align: middle;
          font-size: 12px;
          line-height: 1.3;
        }
        .label-cell { background: #f2f2f2; font-weight: bold; text-align: center; width: 18%; white-space: nowrap; }
        .value-cell { width: 32%; }
        .tall { height: 26px; }
        .vtop { vertical-align: middle; }
        .notice-cell { font-size: 10.5px; line-height: 1.45; text-align: left; padding: 4px 6px; }
        .sign-cell { height: 36px; }
        .cut-line {
          border-top: 1px dashed #000;
          margin: 4px 0;
          position: relative;
          height: 1px;
        }
        .cut-line span {
          position: relative;
          top: -9px;
          background: #fff;
          padding: 0 10px;
          font-size: 10px;
          color: #555;
        }
        .copy-label {
          text-align: right;
          font-size: 10.5px;
          color: #444;
          margin: 2px 0 0;
        }
  
        @media screen and (max-width: 768px) {
            body { padding-bottom: 30px; }
            .control-panel { margin: 10px; padding: 15px 12px; width: calc(100% - 20px); border-radius: 12px; }
            .panel-header { flex-direction: column; align-items: flex-start; gap: 12px; }
            .header-actions { flex-wrap: wrap; justify-content: flex-start; gap: 8px; width: 100%; }
            .header-actions .btn { font-size: 13px; padding: 6px 12px; height: 34px !important; margin-top: 0 !important; flex: 1; min-width: 100px; text-align: center; }
            .form-row { flex-direction: column; align-items: stretch; gap: 12px; }
            .form-group, .form-group.small, .form-group.large { flex: none; width: 100%; min-width: unset; }
            .form-group label { font-size: 14px; margin-bottom: 4px; }
            .btn-primary { height: 44px; margin-top: 5px; }
            .item-row { flex-direction: column; align-items: stretch; gap: 10px; padding: 12px 10px; position: relative; }
            .item-row > div:first-child { position: absolute; top: 12px; left: 10px; width: auto !important; font-size: 16px !important; }
            .item-row > div:nth-child(2), .item-row > div:nth-child(3) { margin-left: 25px; }
            .item-row > div:last-child { display: flex; justify-content: flex-end; margin-top: 5px; }
            .item-row > div[style*="flex: 1"], .item-row > div[style*="flex: 2"] { flex: none !important; width: auto !important; }
            .preview-container { overflow: hidden; padding: 10px; display: block; position: relative; }
            .page { transform-origin: top left; box-shadow: 0 0 10px rgba(0,0,0,0.3); }
        }
    </style>

    </head>
    <body>
      ${copyBlock('第一聯: 警衛室存查')}
      <div class="cut-line"><span>✂ 剪下線 ✂</span></div>
      ${copyBlock('第二聯: 承包商存查')}
      <div class="cut-line"><span>✂ 剪下線 ✂</span></div>
      ${copyBlock('第三聯: 安品環部存查')}
    </body>
    </html>
  `;
};

const CalendarModal = ({ visible, year, month, selectedDate, onSelect, onClose, onChangeMonth }: any) => {
  const today = new Date();
  const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
  const grid = getMonthGrid(year, month);

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { maxWidth: 380 }]}>
          <Text style={styles.modalTitle}>選擇日期</Text>

          <View style={styles.monthNavRow}>
            <TouchableOpacity onPress={() => onChangeMonth(-1)}>
              <Text style={styles.monthNavButton}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.monthTitle}>{year} 年 {month + 1} 月</Text>
            <TouchableOpacity onPress={() => onChangeMonth(1)}>
              <Text style={styles.monthNavButton}>›</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.weekdayHeaderRow}>
            {weekdays.map((w) => (
              <Text key={w} style={styles.weekdayHeaderText}>{w}</Text>
            ))}
          </View>

          <View style={styles.calendarGrid}>
            {grid.map((d, i) => {
              const dateStr = getLocalDateString(d);
              const isCurrentMonth = d.getMonth() === month;
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === getLocalDateString(today);
              return (
                <TouchableOpacity
                  key={i}
                  style={[styles.calendarDay, isSelected && styles.calendarDaySelected]}
                  onPress={() => onSelect(dateStr)}
                >
                  <Text style={[
                    styles.calendarDayText,
                    !isCurrentMonth && { color: '#6b5744' },
                    isToday && !isSelected && { color: '#c9955a', fontWeight: '700' },
                    isSelected && { color: '#ffffff', fontWeight: '700' },
                  ]}>
                    {d.getDate()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity style={styles.modalCloseButton} onPress={onClose}>
            <Text style={styles.modalCloseButtonText}>完成</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const DateTimePickerBlock = ({
  useDate,
  setUseDate,
  startTime,
  setStartTime,
  endTime,
  setEndTime,
}: {
  useDate: string;
  setUseDate: (s: string) => void;
  startTime: string;
  setStartTime: (s: string) => void;
  endTime: string;
  setEndTime: (s: string) => void;
}) => {
  const today = new Date();
  const baseMonday = useMemo(() => getMondayOfWeek(new Date()), []);
  const [currentMonday, setCurrentMonday] = useState<Date>(baseMonday);
  const initialPageIndex = 3;
  const weekPages = [-3, -2, -1, 0, 1, 2, 3];
  const weekListRef = useRef<FlatList<number>>(null);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
  const [datePickerWidth, setDatePickerWidth] = useState(SCREEN_W - 40);

  const getDayOfWeekStr = (date: Date) => {
    const days = ['日', '一', '二', '三', '四', '五', '六'];
    return days[date.getDay()];
  };

  const formatSelectedDateFull = (dateStr: string) => {
    const [y, m, d] = dateStr.split('-');
    const dateObj = new Date(Number(y), Number(m) - 1, Number(d));
    const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    const wd = weekdays[dateObj.getDay()];
    return `${y}年${Number(m)}月${Number(d)}日 ${wd}`;
  };

  const onWeekScrollEnd = (e: any) => {
    const positionIndex = Math.round(e.nativeEvent.contentOffset.x / datePickerWidth);
    const weekOffset = weekPages[positionIndex] ?? (positionIndex - initialPageIndex);
    const newMonday = addDays(baseMonday, weekOffset * 7);
    setCurrentMonday(newMonday);
  };

  const changeMonth = (delta: number) => {
    let newMonth = calendarMonth + delta;
    let newYear = calendarYear;
    if (newMonth < 0) {
      newMonth = 11;
      newYear -= 1;
    } else if (newMonth > 11) {
      newMonth = 0;
      newYear += 1;
    }
    setCalendarMonth(newMonth);
    setCalendarYear(newYear);
  };

  const handleCalendarSelect = (dateStr: string) => {
    setUseDate(dateStr);
    const [y, m, d] = dateStr.split('-').map(Number);
    setCurrentMonday(getMondayOfWeek(new Date(y, m - 1, d)));
    setShowCalendarModal(false);
  };

  return (
    <View>
      <Text style={styles.label}>申請使用日期</Text>
      <View style={styles.dateSelectorContainer}>
        <View style={styles.dateHeaderRow}>
          <Text style={styles.dateRangeLabel}>{formatWeekRange(currentMonday)}</Text>
          <TouchableOpacity
            onPress={() => {
              const t = new Date();
              setCalendarYear(t.getFullYear());
              setCalendarMonth(t.getMonth());
              setShowCalendarModal(true);
            }}
          >
            <Text style={styles.calendarButtonText}>📅</Text>
          </TouchableOpacity>
        </View>

        <FlatList
          ref={weekListRef}
          data={weekPages}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={initialPageIndex}
          onLayout={(e) => setDatePickerWidth(e.nativeEvent.layout.width)}
          getItemLayout={(_, i) => ({ length: datePickerWidth, offset: datePickerWidth * i, index: i })}
          onMomentumScrollEnd={onWeekScrollEnd}
          keyExtractor={(item) => String(item)}
          renderItem={({ item }) => {
            const weekStart = addDays(baseMonday, item * 7);
            const days = getWeekDays(weekStart);
            return (
              <View style={[styles.weekPage, { width: datePickerWidth }]}>
                {days.map((d) => {
                  const dateStr = getLocalDateString(d);
                  const isSelected = dateStr === useDate;
                  const isToday = dateStr === getLocalDateString(today);
                  return (
                    <TouchableOpacity
                      key={dateStr}
                      style={styles.dateItem}
                      onPress={() => setUseDate(dateStr)}
                    >
                      <Text style={styles.dayOfWeekText}>{getDayOfWeekStr(d)}</Text>
                      <View style={[styles.dayCircle, isSelected && styles.dayCircleSelected]}>
                        <Text
                          style={[
                            styles.dayNumberText,
                            isSelected && styles.dayNumberTextSelected,
                            (!isSelected && isToday) && { color: '#c9955a' },
                          ]}
                        >
                          {d.getDate()}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          }}
        />
        <Text style={styles.fullDateDisplay}>{formatSelectedDateFull(useDate)}</Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>開始時間</Text>
          <TextInput
            style={styles.input}
            placeholder="09:00"
            placeholderTextColor="#9a8778"
            value={startTime}
            onChangeText={setStartTime}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>結束時間</Text>
          <TextInput
            style={styles.input}
            placeholder="11:00"
            placeholderTextColor="#9a8778"
            value={endTime}
            onChangeText={setEndTime}
          />
        </View>
      </View>

      <CalendarModal
        visible={showCalendarModal}
        year={calendarYear}
        month={calendarMonth}
        selectedDate={useDate}
        onSelect={handleCalendarSelect}
        onClose={() => setShowCalendarModal(false)}
        onChangeMonth={changeMonth}
      />
    </View>
  );
};

const GateSelector = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) => {
  const isPreset = ENTRY_EXIT_GATE_PRESETS.includes(value);
  return (
    <View style={{ marginTop: 12 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.gateChipRow}>
        {ENTRY_EXIT_GATE_PRESETS.map((opt) => {
          const active = value === opt;
          return (
            <TouchableOpacity
              key={opt}
              style={[styles.gateChip, active && styles.gateChipActive]}
              onPress={() => onChange(opt)}
            >
              <Text style={[styles.gateChipText, active && styles.gateChipTextActive]}>{opt}</Text>
            </TouchableOpacity>
          );
        })}
        {!isPreset && value ? (
          <View style={[styles.gateChip, styles.gateChipActive]}>
            <Text style={[styles.gateChipText, styles.gateChipTextActive]}>{value}</Text>
          </View>
        ) : null}
      </View>
      <TextInput
        style={[styles.input, { marginTop: 8 }]}
        placeholder="或輸入自訂大門（例：A2）"
        placeholderTextColor="#9a8778"
        value={isPreset ? '' : value}
        onChangeText={onChange}
      />
    </View>
  );
};

const FormListCard = ({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: any;
  title: string;
  subtitle: string;
  onPress: () => void;
}) => (
  <TouchableOpacity style={styles.listCard} onPress={onPress} activeOpacity={0.65}>
    <View style={styles.listCardIcon}>
      <Ionicons name={icon} size={22} color="#e0b27a" />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.listCardTitle}>{title}</Text>
      <Text style={styles.listCardSubtitle}>{subtitle}</Text>
    </View>
    <Ionicons name="chevron-forward" size={20} color="#9a8778" />
  </TouchableOpacity>
);

export default function FormsScreen() {
  const bottomInset = useIosBottomInset(24);
  // 新增 dailyReport 的狀態
  const [activeView, setActiveView] = useState<'list' | 'elevator' | 'inspection' | 'entryExit' | 'dailyReport'>('list');

  const [company, setCompany] = useState('');
  const [elevatorLocation, setElevatorLocation] = useState('C棟EC-2');
  const [applicant, setApplicant] = useState('');

  const [entryUnit, setEntryUnit] = useState('思源帷幕');
  const [entryInGate, setEntryInGate] = useState('C1');
  const [entryOutGate, setEntryOutGate] = useState('C1');

  const [floor, setFloor] = useState('');
  const [entryVehicleNo, setEntryVehicleNo] = useState('');
  const [entryItemName, setEntryItemName] = useState('');
  const [entryQuantity, setEntryQuantity] = useState('');
  const [entryStorageLocation, setEntryStorageLocation] = useState('');

  const today = new Date();
  const [useDate, setUseDate] = useState(getLocalDateString(today));

  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [items, setItems] = useState('');
  const [generating, setGenerating] = useState(false);
  const [previewEntryExitVisible, setPreviewEntryExitVisible] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const saved = await AsyncStorage.getItem(FORM_DEFAULTS_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.company) setCompany(parsed.company);
          if (parsed.elevatorLocation) setElevatorLocation(parsed.elevatorLocation);
          if (parsed.applicant) setApplicant(parsed.applicant);
          if (parsed.entryUnit) setEntryUnit(parsed.entryUnit);
          if (parsed.entryInGate) setEntryInGate(parsed.entryInGate);
          if (parsed.entryOutGate) setEntryOutGate(parsed.entryOutGate);
        }
      } catch (e) {
        console.log('載入表單預設值失敗', e);
      }
    };
    load();
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(
      FORM_DEFAULTS_KEY,
      JSON.stringify({
        company,
        elevatorLocation,
        applicant,
        entryUnit,
        entryInGate,
        entryOutGate,
      })
    ).catch((e) => console.log('儲存表單預設值失敗', e));
  }, [company, elevatorLocation, applicant, entryUnit, entryInGate, entryOutGate]);

  const handleGenerateElevatorPdf = async () => {
    if (!floor.trim()) {
      Alert.alert('請填寫載運樓層', '至少要填寫這次要載運到哪個樓層');
      return;
    }

    const useDateRange = `${formatChineseDate(useDate)} ${startTime}〜${endTime}`;
    const fillDate = formatChineseDate(getLocalDateString(new Date()));

    const html = buildElevatorFormHtml({
      fillDate,
      company,
      elevatorLocation,
      floor,
      useDateRange,
      items,
      applicant,
    });

    setGenerating(true);
    try {
      const { uri } = await Print.printToFileAsync({ html, base64: false, width: 595, height: 842 });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: '施工電梯使用申請單',
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('已產生 PDF', `檔案已儲存於：\n${uri}`);
      }
    } catch (error) {
      console.log('產生 PDF 失敗', error);
      Alert.alert('發生錯誤', '產生 PDF 失敗，請稍後再試');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateEntryExitPdf = async () => {
    if (!entryVehicleNo.trim()) {
      Alert.alert('請填寫車號', '至少要填寫車輛車號');
      return;
    }
    if (!entryItemName.trim()) {
      Alert.alert('請填寫名稱', '至少要填寫材料/機具名稱');
      return;
    }
    if (!applicant.trim()) {
      Alert.alert('請填寫申請人簽名', '請填寫申請人姓名（簽名欄）');
      return;
    }

    const [y, m, d] = useDate.split('-').map(Number);
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const dateTimeRange = ` ${m} 月 ${d} 日 ${String(sh).padStart(2, '0')}時 ${String(sm).padStart(2, '0')} 分  ～ ${m} 月 ${d} 日 ${String(eh).padStart(2, '0')} 時 ${String(em).padStart(2, '0')} 分`;

    const html = buildEntryExitFormHtml({
      unit: entryUnit,
      vehicleNo: entryVehicleNo,
      dateTimeRange,
      itemName: entryItemName,
      inGate: entryInGate,
      outGate: entryOutGate,
      quantity: entryQuantity,
      applicant,
      storageLocation: entryStorageLocation,
    });

    setGenerating(true);
    try {
      const { uri } = await Print.printToFileAsync({ html, base64: false, width: 595, height: 842 });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: '材料/機具進出場申請單',
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('已產生 PDF', `檔案已儲存於：\n${uri}`);
      }
    } catch (error) {
      console.log('產生 PDF 失敗', error);
      Alert.alert('發生錯誤', '產生 PDF 失敗，請稍後再試');
    } finally {
      setGenerating(false);
    }
  };

  if (activeView === 'list') {
    return (
      <IosScreen>
        <IosNavBar
          mode="large"
          title="各項表單"
          subtitle="工地常用申請表單，填一次快速產生 PDF"
        />
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: bottomInset }}
          contentInsetAdjustmentBehavior="automatic"
        >
          {/* 新增的工作日誌入口 */}
          <FormListCard
            icon="document-text-outline"
            title="工作日誌"
            subtitle="每日日誌填寫表（完美對齊版）"
            onPress={() => setActiveView('dailyReport')}
          />
          <FormListCard
            icon="swap-vertical"
            title="施工電梯（載貨）使用申請單"
            subtitle="電梯進料 / 清運申請"
            onPress={() => setActiveView('elevator')}
          />
          <FormListCard
            icon="car-sport-outline"
            title="材料/機具 進、出場申請單"
            subtitle="材料或機具車輛進出場申請（三聯式）"
            onPress={() => setActiveView('entryExit')}
          />
          <FormListCard
            icon="images"
            title="預埋件查驗照片表"
            subtitle="拍照依序排版，自動產生查驗紀錄 PDF"
            onPress={() => setActiveView('inspection')}
          />
        </ScrollView>
      </IosScreen>
    );
  }

  // ==========================================
  // 工作日誌 (WebView 實作區塊)
  // ==========================================
  if (activeView === 'dailyReport') {
    return (
      <IosScreen>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <IosNavBar
            title="工作日誌填寫"
            leftExtra={
              <IosNavIconButton accessibilityLabel="返回表單列表" onPress={() => setActiveView('list')}>
                <Ionicons name="chevron-back" size={28} color="#f7f0e8" />
              </IosNavIconButton>
            }
          />
          <WebView
            originWhitelist={['*']}
            source={{ html: DAILY_REPORT_HTML }}
            style={{ flex: 1, backgroundColor: '#1e130c' }}
            // 接收來自 WebView 的 JS PostMessage
            onMessage={async (event) => {
              try {
                const data = JSON.parse(event.nativeEvent.data);
                if (data.type === 'print') {
                  setGenerating(true);
                  // 呼叫 Expo 原生的 PDF 產出引擎
                  const { uri } = await Print.printToFileAsync({
                    html: data.html,
                    base64: false,
                    width: 595,
                    height: 842 // 標準 A4 尺寸
                  });
                  const canShare = await Sharing.isAvailableAsync();
                  if (canShare) {
                    await Sharing.shareAsync(uri, {
                      mimeType: 'application/pdf',
                      dialogTitle: data.filename,
                      UTI: 'com.adobe.pdf',
                    });
                  } else {
                    Alert.alert('已產生 PDF', `檔案已儲存於：\n${uri}`);
                  }
                }
              } catch (error) {
                console.log('產生工作日誌 PDF 失敗', error);
                Alert.alert('發生錯誤', '產生 PDF 失敗，請稍後再試');
              } finally {
                setGenerating(false);
              }
            }}
          />
        </KeyboardAvoidingView>
      </IosScreen>
    );
  }

  if (activeView === 'inspection') {
    return <InspectionPhotoForm onBack={() => setActiveView('list')} />;
  }

  if (activeView === 'entryExit') {
    return (
      <IosScreen>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <IosNavBar
          title="進出場申請單"
          leftExtra={
            <IosNavIconButton
              accessibilityLabel="返回表單列表"
              onPress={() => setActiveView('list')}
            >
              <Ionicons name="chevron-back" size={28} color="#f7f0e8" />
            </IosNavIconButton>
          }
        />

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: bottomInset }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
          <Text style={styles.label}>申請單位</Text>
          <TextInput
            style={styles.input}
            placeholder="例如：思源帷幕"
            placeholderTextColor="#9a8778"
            value={entryUnit}
            onChangeText={setEntryUnit}
          />

          <Text style={styles.label}>車號</Text>
          <TextInput
            style={styles.input}
            placeholder="例如：ABC-1234"
            placeholderTextColor="#9a8778"
            value={entryVehicleNo}
            onChangeText={setEntryVehicleNo}
          />

          <DateTimePickerBlock
            useDate={useDate}
            setUseDate={setUseDate}
            startTime={startTime}
            setStartTime={setStartTime}
            endTime={endTime}
            setEndTime={setEndTime}
          />

          <Text style={styles.label}>名稱（材料/機具）</Text>
          <TextInput
            style={styles.input}
            placeholder="例如：保養堆高機、鋼筋、模板"
            placeholderTextColor="#9a8778"
            value={entryItemName}
            onChangeText={setEntryItemName}
          />

          <GateSelector label="進場大門" value={entryInGate} onChange={setEntryInGate} />
          <GateSelector label="出場大門" value={entryOutGate} onChange={setEntryOutGate} />

          <Text style={styles.label}>數量</Text>
          <TextInput
            style={styles.input}
            placeholder="例如：1"
            placeholderTextColor="#9a8778"
            value={entryQuantity}
            onChangeText={setEntryQuantity}
            keyboardType="number-pad"
          />

          <Text style={styles.label}>申請人簽名（姓名）</Text>
          <TextInput
            style={styles.input}
            placeholder="例如：王小明"
            placeholderTextColor="#9a8778"
            value={applicant}
            onChangeText={setApplicant}
          />

          <Text style={styles.label}>存放位置</Text>
          <TextInput
            style={styles.input}
            placeholder="例如：1F、B2F 物料堆置區"
            placeholderTextColor="#9a8778"
            value={entryStorageLocation}
            onChangeText={setEntryStorageLocation}
          />

          <TouchableOpacity
            style={[styles.generateButton, { backgroundColor: '#4a6b5d', marginBottom: 12 }]}
            onPress={() => setPreviewEntryExitVisible(true)}
          >
            <Ionicons name="eye-outline" size={20} color="#fff" />
            <Text style={styles.generateButtonText}>預覽報表</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.generateButton, generating && { opacity: 0.6 }]}
            onPress={handleGenerateEntryExitPdf}
            disabled={generating}
          >
            <Ionicons name="document-text-outline" size={20} color="#fff" />
            <Text style={styles.generateButtonText}>{generating ? '產生中...' : '產生 PDF（三聯）'}</Text>
          </TouchableOpacity>
          <Text style={styles.hintText}>
            會產生一頁 A4，內含三份同樣的申請單（警衛室 / 承包商 / 安品環部），列印後可沿虛線剪開分送。
          </Text>
        </ScrollView>

        <Modal visible={previewEntryExitVisible} animationType="slide" onRequestClose={() => setPreviewEntryExitVisible(false)}>
          <IosScreen>
            <IosNavBar
              title="預覽報表"
              leftExtra={
                <IosNavIconButton accessibilityLabel="關閉預覽" onPress={() => setPreviewEntryExitVisible(false)}>
                  <Ionicons name="close" size={28} color="#f7f0e8" />
                </IosNavIconButton>
              }
            />
            <View style={{ flex: 1 }}>
              <WebView
                originWhitelist={['*']}
                source={{ html: buildEntryExitFormHtml({
                  unit: entryUnit,
                  vehicleNo: entryVehicleNo,
                  dateTimeRange: ` ${useDate.split('-')[1]} 月 ${useDate.split('-')[2]} 日 ${startTime.split(':')[0]}時 ${startTime.split(':')[1]} 分 至 ${useDate.split('-')[1]} 月 ${useDate.split('-')[2]} 日 ${endTime.split(':')[0]} 時 ${endTime.split(':')[1]} 分`,
                  itemName: entryItemName,
                  inGate: entryInGate,
                  outGate: entryOutGate,
                  quantity: entryQuantity,
                  applicant,
                  storageLocation: entryStorageLocation,
                }) }}
                scalesPageToFit={true}
                style={{ flex: 1, backgroundColor: '#1e130c' }}
              />
            </View>
          </IosScreen>
        </Modal>
      </KeyboardAvoidingView>
      </IosScreen>
    );
  }

  return (
    <IosScreen>
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <IosNavBar
        title="電梯申請表格"
        leftExtra={
          <IosNavIconButton
            accessibilityLabel="返回表單列表"
            onPress={() => setActiveView('list')}
          >
            <Ionicons name="chevron-back" size={28} color="#f7f0e8" />
          </IosNavIconButton>
        }
      />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: bottomInset }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Text style={styles.label}>申請廠商</Text>
        <TextInput
          style={styles.input}
          placeholder="例如：測試營造有限公司"
          placeholderTextColor="#9a8778"
          value={company}
          onChangeText={setCompany}
        />

        <Text style={styles.label}>電梯位置</Text>
        <TextInput
          style={styles.input}
          placeholder="例如：C棟EC-2"
          placeholderTextColor="#9a8778"
          value={elevatorLocation}
          onChangeText={setElevatorLocation}
        />

        <Text style={styles.label}>載運樓層</Text>
        <TextInput
          style={styles.input}
          placeholder="例如：5F 或 5F〜8F"
          placeholderTextColor="#9a8778"
          value={floor}
          onChangeText={setFloor}
        />

        <DateTimePickerBlock
          useDate={useDate}
          setUseDate={setUseDate}
          startTime={startTime}
          setStartTime={setStartTime}
          endTime={endTime}
          setEndTime={setEndTime}
        />

        <Text style={styles.label}>載運物品及數量</Text>
        <TextInput
          style={[styles.input, styles.multilineInput]}
          placeholder="例如：鋼筋、模板材料，共 3 車次"
          placeholderTextColor="#9a8778"
          value={items}
          onChangeText={setItems}
          multiline
        />

        <Text style={styles.label}>申請人姓名及電話</Text>
        <TextInput
          style={styles.input}
          placeholder="例如：王小明 0912-345-678"
          placeholderTextColor="#9a8778"
          value={applicant}
          onChangeText={setApplicant}
        />

        <TouchableOpacity
          style={[styles.generateButton, generating && { opacity: 0.6 }]}
          onPress={handleGenerateElevatorPdf}
          disabled={generating}
        >
          <Ionicons name="document-text-outline" size={20} color="#fff" />
          <Text style={styles.generateButtonText}>{generating ? '產生中...' : '產生 PDF'}</Text>
        </TouchableOpacity>
        <Text style={styles.hintText}>
          會產生一頁 A4，內含兩份同樣的申請單（符合「一式二聯」格式），可直接列印、剪開後一份自留、一份交給 C 所主辦。
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#2a1f18',
    borderRadius: 12,
    padding: 16,
    minHeight: 72,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(84, 84, 88, 0.45)',
  },
  listCardIcon: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#4a382c',
    justifyContent: 'center',
    alignItems: 'center',
  },
  listCardTitle: { color: '#f7f0e8', fontSize: 16, fontWeight: '600', letterSpacing: -0.3 },
  listCardSubtitle: { color: '#c4b0a0', fontSize: 13, marginTop: 3 },

  label: { fontSize: 13, fontWeight: '600', color: '#c4b0a0', marginBottom: 8, marginTop: 16, letterSpacing: -0.08 },
  input: {
    backgroundColor: '#2a1f18',
    color: '#f7f0e8',
    borderRadius: 10,
    padding: 14,
    fontSize: 17,
    minHeight: 48,
  },
  multilineInput: { minHeight: 80, textAlignVertical: 'top' },

  gateChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gateChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#2a1f18',
    borderWidth: 1,
    borderColor: '#4a382c',
  },
  gateChipActive: {
    backgroundColor: '#a8733d',
    borderColor: '#a8733d',
  },
  gateChipText: { color: '#c4b0a0', fontSize: 14, fontWeight: '600' },
  gateChipTextActive: { color: '#fff' },

  dateSelectorContainer: { backgroundColor: '#2a1f18', borderRadius: 12, paddingVertical: 12, paddingBottom: 4 },
  dateHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, marginBottom: 4 },
  dateRangeLabel: { fontSize: 14, fontWeight: '600', color: '#c4b0a0' },
  calendarButtonText: { fontSize: 20, padding: 4 },
  weekPage: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 4 },
  dateItem: { alignItems: 'center', width: 44 },
  dayOfWeekText: { fontSize: 12, color: '#9a8778', fontWeight: '600', marginBottom: 6 },
  dayCircle: { width: 34, height: 34, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  dayCircleSelected: { backgroundColor: '#c9955a' },
  dayNumberText: { fontSize: 15, fontWeight: '600', color: '#c4b0a0' },
  dayNumberTextSelected: { color: '#ffffff' },
  fullDateDisplay: { fontSize: 14, fontWeight: '500', color: '#c4b0a0', paddingHorizontal: 14, marginTop: 8, paddingBottom: 4 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { backgroundColor: '#2a1f18', borderRadius: 16, padding: 20, width: '100%', maxWidth: 400 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#f7f0e8', marginBottom: 16, textAlign: 'center' },
  monthNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  monthTitle: { fontSize: 18, fontWeight: '700', color: '#f7f0e8' },
  monthNavButton: { fontSize: 28, color: '#e0b27a', paddingHorizontal: 16 },
  weekdayHeaderRow: { flexDirection: 'row', marginBottom: 8 },
  weekdayHeaderText: { flex: 1, textAlign: 'center', color: '#9a8778', fontSize: 12, fontWeight: '600' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarDay: { width: '14.28%', aspectRatio: 1, justifyContent: 'center', alignItems: 'center', borderRadius: 8 },
  calendarDaySelected: { backgroundColor: '#c9955a' },
  calendarDayText: { color: '#f7f0e8', fontSize: 15, fontWeight: '500' },
  modalCloseButton: { backgroundColor: '#a8733d', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  modalCloseButtonText: { color: 'white', fontSize: 16, fontWeight: '700' },

  generateButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#a8733d',
    paddingVertical: 15,
    borderRadius: 12,
    marginTop: 28,
  },
  generateButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  hintText: { color: '#9a8778', fontSize: 12, marginTop: 10, lineHeight: 18 },
});
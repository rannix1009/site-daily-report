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
import Slider from '@react-native-community/slider';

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
import HtmlWebViewForm from '../../components/HtmlWebViewForm';
import { AppTheme } from '@/constants/app-theme';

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
        .title-area { text-align: center; font-size: 20px; letter-spacing: 4px; flex-grow: 1; margin-top: 10px; }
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

const ENTRY_EXIT_LOGO_BASE64 = 'data:image/png;base64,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';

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
          <td class="label-cell" rowspan="2">名稱</td>
          <td class="value-cell" rowspan="2">${escapeHtml(data.itemName)}</td>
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
          <td colspan="2" class="center-text">□ 下至 B3F 以下樓層，車輛限高 2.1M</td>
        </tr>
        <tr>
          <td class="label-cell">存放位置</td>
          <td class="value-cell">${escapeHtml(data.storageLocation)}</td>
          <td class="label-cell">TBJ 工程師簽核</td>
          <td class="value-cell sign-cell">&nbsp;</td>
        </tr>
        <tr>
          <td class="notice-cell" colspan="3">
            夜間進、出場請先知會警衛人員以免造成不便。<br>
            物料進、出場時請遵守安全衛生事項。<br>
            進、出場物料請依規定位置，否則依規定逕行代工清理。<br>
            出場時請務必清洗輪胎以免造成路面污染。
          </td>
          <td class="vtop">安品環部：</td>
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
          @page { size: A4; margin: 8mm; }
          * { box-sizing: border-box; }
          body {
            font-family: "DFKai-SB", "BiauKai", "標楷體", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif;
            font-size: 13px;
            color: #000;
            margin: 0;
            background: #fff;
          }
          .header-container {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            margin-bottom: 2px;
          }
          .header-left {
            font-size: 13px;
            line-height: 1.3;
            border-bottom: 1px solid #000;
            padding-bottom: 2px;
            margin-bottom: 5px;
          }
          .header-left div {
            letter-spacing: 1px;
          }
          .copy { padding: 0 0 2px; page-break-inside: avoid; }
          .title {
            text-align: left;
            font-size: 16px;
            font-weight: bold;
            letter-spacing: 1px;
            margin: 0 0 4px 5px;
          }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          td {
            border: 1px solid #000;
            padding: 2px 4px;
            vertical-align: middle;
            font-size: 13px;
            line-height: 1.3;
          }
          .label-cell { text-align: left; width: 18%; }
          .value-cell { text-align: center; width: 32%; }
          .center-text { text-align: center; }
          .vtop { vertical-align: top; }
          .notice-cell { font-size: 12px; line-height: 1.5; text-align: left; padding: 2px 4px; vertical-align: top; }
          .sign-cell { height: 26px; }
          .cut-line {
            border-top: 1px dashed #000;
            margin: 5px 0;
            text-align: center;
            position: relative;
            height: 1px;
          }
          .cut-line span {
            position: relative;
            top: -9px;
            background: #fff;
            padding: 0 10px;
            font-size: 11px;
            color: #555;
          }
          .copy-label {
            text-align: left;
            font-size: 13px;
            margin: 4px 0 0 5px;
          }
          .footer-text {
            text-align: center;
            font-size: 15px;
            font-weight: bold;
            margin-top: 10px;
          }
    
          @media screen and (max-width: 768px) {
              body { padding: 10mm; padding-bottom: 30px; }
              .preview-container { overflow: hidden; padding: 10px; display: block; position: relative; }
              .page { transform-origin: top left; box-shadow: 0 0 10px rgba(0,0,0,0.3); }
          }
        </style>
      </head>
      <body>
        <div class="header-container">
          <div class="header-left">
            <div>臺北市西區門戶計畫臺北車站特定專用區</div>
            <div>C1/D1(東半街廓)土地開發案新建工程</div>
          </div>
          <div>
            <img src="${ENTRY_EXIT_LOGO_BASE64}" style="height: 32px; width: auto;" />
          </div>
        </div>
        
        ${copyBlock('第一聯：警衛室存查')}
        <div class="cut-line"><span>✂ 剪下線 ✂</span></div>
        ${copyBlock('第二聯：承包商存查')}
        <div class="cut-line"><span>✂ 剪下線 ✂</span></div>
        ${copyBlock('第三聯：安品環部存查')}
        
        <div class="footer-text">表2-14 【材料】【機具】進、出場申請單</div>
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
                    !isCurrentMonth && { color: AppTheme.textDim },
                    isToday && !isSelected && { color: AppTheme.accent, fontWeight: '700' },
                    isSelected && { color: AppTheme.white, fontWeight: '700' },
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


const WheelPicker = ({ data, value, onChange }: { data: string[], value: string, onChange: (v: string) => void }) => {
  const itemHeight = 44;
  const listRef = React.useRef<FlatList<string>>(null);
  const paddedData = ['', '', ...data, '', ''];
  
  React.useEffect(() => {
    const idx = data.indexOf(value);
    if (idx !== -1 && listRef.current) {
      setTimeout(() => {
        listRef.current?.scrollToOffset({ offset: idx * itemHeight, animated: false });
      }, 100);
    }
  }, [value, data]);

  const handleScroll = (e: any) => {
    const y = e.nativeEvent.contentOffset.y;
    const index = Math.round(y / itemHeight);
    if (data[index] && data[index] !== value) {
      onChange(data[index]);
    }
  };
  
  return (
    <View style={{ height: itemHeight * 5, width: 80, overflow: 'hidden', position: 'relative' }}>
      <FlatList
        ref={listRef}
        data={paddedData}
        keyExtractor={(item, index) => String(index)}
        showsVerticalScrollIndicator={false}
        snapToInterval={itemHeight}
        decelerationRate="fast"
        onMomentumScrollEnd={handleScroll}
        getItemLayout={(_, index) => ({ length: itemHeight, offset: itemHeight * index, index })}
        renderItem={({ item }) => (
          <View style={{ height: itemHeight, justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ fontSize: 22, color: item === value ? AppTheme.white : '#888', fontWeight: item === value ? 'bold' : 'normal' }}>{item}</Text>
          </View>
        )}
      />
      <View style={{ position: 'absolute', top: itemHeight * 2, width: '100%', height: itemHeight, borderTopWidth: 1, borderBottomWidth: 1, borderColor: AppTheme.accent, zIndex: -1 }} />
    </View>
  );
};

const TimePickerModal = ({
  visible,
  onClose,
  onSelect,
  initialTime = '09:00',
  title = '選擇時間'
}: {
  visible: boolean;
  onClose: () => void;
  onSelect: (time: string) => void;
  initialTime?: string;
  title?: string;
}) => {
  const [tempHour, setTempHour] = React.useState(initialTime.split(':')[0]);
  const [tempMinute, setTempMinute] = React.useState(initialTime.split(':')[1]);
  
  React.useEffect(() => {
    if (visible) {
      setTempHour(initialTime.split(':')[0]);
      setTempMinute(initialTime.split(':')[1]);
    }
  }, [visible, initialTime]);

  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const minutes = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>{title}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginVertical: 20 }}>
            <WheelPicker data={hours} value={tempHour} onChange={setTempHour} />
            <Text style={{ fontSize: 24, color: AppTheme.white, marginHorizontal: 10, fontWeight: 'bold' }}>:</Text>
            <WheelPicker data={minutes} value={tempMinute} onChange={setTempMinute} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
            <TouchableOpacity onPress={onClose} style={{ flex: 1, padding: 12, alignItems: 'center', borderRadius: 8, backgroundColor: AppTheme.elevated, marginRight: 8 }}>
              <Text style={{ color: AppTheme.white, fontSize: 16 }}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { onSelect(`${tempHour}:${tempMinute}`); onClose(); }} style={{ flex: 1, padding: 12, alignItems: 'center', borderRadius: 8, backgroundColor: AppTheme.accent, marginLeft: 8 }}>
              <Text style={{ color: AppTheme.white, fontSize: 16, fontWeight: 'bold' }}>確定</Text>
            </TouchableOpacity>
          </View>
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
  const [pickerTarget, setPickerTarget] = useState<'start' | 'end' | null>(null);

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
                            (!isSelected && isToday) && { color: AppTheme.accent },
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
          <TouchableOpacity style={[styles.input, { justifyContent: 'center' }]} onPress={() => setPickerTarget('start')}>
            <Text style={{ color: AppTheme.white, fontSize: 16 }}>{startTime}</Text>
          </TouchableOpacity>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>結束時間</Text>
          <TouchableOpacity style={[styles.input, { justifyContent: 'center' }]} onPress={() => setPickerTarget('end')}>
            <Text style={{ color: AppTheme.white, fontSize: 16 }}>{endTime}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <TimePickerModal
        visible={pickerTarget !== null}
        title={pickerTarget === 'start' ? '選擇開始時間' : '選擇結束時間'}
        initialTime={pickerTarget === 'start' ? startTime : endTime}
        onClose={() => setPickerTarget(null)}
        onSelect={(t) => {
          if (pickerTarget === 'start') setStartTime(t);
          else setEndTime(t);
        }}
      />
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



const QuantitySlider = ({ value, onChange }: { value: string, onChange: (v: string) => void }) => {
  const numValue = parseInt(value, 10) || 1;
  const updateValue = (newVal: number) => {
    let v = Math.max(1, Math.min(30, newVal));
    onChange(String(v));
  };
  return (
    <View style={{ marginTop: 12 }}>
      <Text style={styles.label}>數量</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: AppTheme.card, borderRadius: 8, padding: 12, marginTop: 8 }}>
        <TouchableOpacity onPress={() => updateValue(numValue - 1)} style={{ backgroundColor: AppTheme.elevated, width: 40, height: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 20 }}>
          <Text style={{ color: AppTheme.white, fontSize: 24, fontWeight: 'bold', lineHeight: 28 }}>-</Text>
        </TouchableOpacity>
        <Slider
          style={{ flex: 1, height: 40, marginHorizontal: 10 }}
          minimumValue={1}
          maximumValue={30}
          step={1}
          value={numValue}
          onValueChange={updateValue}
          minimumTrackTintColor={AppTheme.accent}
          maximumTrackTintColor={AppTheme.elevated}
          thumbTintColor={AppTheme.accentSoft}
        />
        <TouchableOpacity onPress={() => updateValue(numValue + 1)} style={{ backgroundColor: AppTheme.elevated, width: 40, height: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 20 }}>
          <Text style={{ color: AppTheme.white, fontSize: 24, fontWeight: 'bold', lineHeight: 28 }}>+</Text>
        </TouchableOpacity>
      </View>
      <View style={{ alignItems: 'center', marginTop: 4 }}>
        <Text style={{ color: AppTheme.accent, fontSize: 18, fontWeight: 'bold' }}>{numValue}</Text>
      </View>
    </View>
  );
};
const PresetInput = ({
  label,
  value,
  onChange,
  placeholder,
  presetKey,
  multiline = false,
  keyboardType = 'default'
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  presetKey: string;
  multiline?: boolean;
  keyboardType?: any;
}) => {
  const [presets, setPresets] = React.useState<string[]>([]);
  
  React.useEffect(() => {
    AsyncStorage.getItem(presetKey).then(str => {
      if (str) setPresets(JSON.parse(str));
    });
  }, [presetKey]);

  const addPreset = async () => {
    if (!value.trim()) return;
    const newPresets = Array.from(new Set([value.trim(), ...presets])).slice(0, 10);
    setPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };

  const removePreset = async (pt: string) => {
    const newPresets = presets.filter(p => p !== pt);
    setPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };

  return (
    <View style={{ marginTop: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 }}>
        <Text style={styles.label}>{label}</Text>
        <TouchableOpacity onPress={addPreset}>
          <Ionicons name="add-circle" size={24} color={AppTheme.accent} />
        </TouchableOpacity>
      </View>
      {presets.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {presets.map(p => (
            <TouchableOpacity 
              key={p} 
              onPress={() => onChange(p)} 
              onLongPress={() => removePreset(p)} 
              style={{ backgroundColor: AppTheme.card, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.success }}
            >
              <Text style={{ color: AppTheme.text, fontSize: 12 }}>{p}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <View style={{ position: 'relative', justifyContent: 'center' }}>
        <TextInput
          style={[styles.input, multiline && styles.multilineInput, { paddingRight: 40 }]}
          placeholder={placeholder}
          placeholderTextColor={AppTheme.textMuted}
          value={value}
          onChangeText={onChange}
          multiline={multiline}
          keyboardType={keyboardType}
        />
        {value ? (
          <TouchableOpacity onPress={() => onChange('')} style={{ position: 'absolute', right: 12 }}>
            <Ionicons name="close-circle" size={20} color={AppTheme.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
};


const GateSelector = ({
  label,
  value,
  onChange,
  presetKey,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  presetKey: string;
}) => {
  const [customPresets, setCustomPresets] = React.useState<string[]>([]);
  
  React.useEffect(() => {
    AsyncStorage.getItem(presetKey).then(str => {
      if (str) setCustomPresets(JSON.parse(str));
    });
  }, [presetKey]);

  const addPreset = async () => {
    if (!value.trim() || ENTRY_EXIT_GATE_PRESETS.includes(value.trim())) return;
    const newPresets = Array.from(new Set([value.trim(), ...customPresets])).slice(0, 10);
    setCustomPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };
  
  const removePreset = async (pt: string) => {
    const newPresets = customPresets.filter(p => p !== pt);
    setCustomPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };

  const allPresets = [...ENTRY_EXIT_GATE_PRESETS, ...customPresets];
  const isPreset = allPresets.includes(value);

  return (
    <View style={{ marginTop: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 }}>
        <Text style={styles.label}>{label}</Text>
        <TouchableOpacity onPress={addPreset}>
          <Ionicons name="add-circle" size={24} color={AppTheme.accent} />
        </TouchableOpacity>
      </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        {allPresets.map((opt) => {
          const active = value === opt;
          return (
            <TouchableOpacity
              key={opt}
              style={{ backgroundColor: active ? AppTheme.success : AppTheme.card, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.success }}
              onPress={() => onChange(opt)}
              onLongPress={() => {
                if (!ENTRY_EXIT_GATE_PRESETS.includes(opt)) removePreset(opt);
              }}
            >
              <Text style={{ color: active ? AppTheme.white : AppTheme.text, fontSize: 12 }}>{opt}</Text>
            </TouchableOpacity>
          );
        })}
        {!isPreset && value ? (
          <View style={{ backgroundColor: AppTheme.success, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.success }}>
            <Text style={{ color: AppTheme.white, fontSize: 12 }}>{value}</Text>
          </View>
        ) : null}
      </View>
      <View style={{ position: 'relative', justifyContent: 'center', marginTop: 8 }}>
        <TextInput
          style={[styles.input, { paddingRight: 40 }]}
          placeholder="或輸入自訂大門（如：A2）"
          placeholderTextColor={AppTheme.textMuted}
          value={isPreset ? '' : value}
          onChangeText={onChange}
        />
        {(!isPreset && value) ? (
          <TouchableOpacity onPress={() => onChange('')} style={{ position: 'absolute', right: 12 }}>
            <Ionicons name="close-circle" size={20} color={AppTheme.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>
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
      <Ionicons name={icon} size={22} color={AppTheme.accentSoft} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.listCardTitle}>{title}</Text>
      <Text style={styles.listCardSubtitle}>{subtitle}</Text>
    </View>
    <Ionicons name="chevron-forward" size={20} color={AppTheme.textMuted} />
  </TouchableOpacity>
);

export default function FormsScreen() {
  const bottomInset = useIosBottomInset(24);
  // 新增 dailyReport 的狀態
  const [activeView, setActiveView] = useState<'list' | 'elevator' | 'inspection' | 'entryExit' | 'dailyReport' | 'inspectionFormPrint' | 'measurementPhotoLayout' | 'coordElevTableGen'>('list');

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
          if (parsed.entryVehicleNo) setEntryVehicleNo(parsed.entryVehicleNo);
          if (parsed.entryItemName) setEntryItemName(parsed.entryItemName);
          if (parsed.entryQuantity) setEntryQuantity(parsed.entryQuantity);
          if (parsed.entryStorageLocation) setEntryStorageLocation(parsed.entryStorageLocation);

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
        entryVehicleNo,
        entryItemName,
        entryQuantity,
        entryStorageLocation,
      })
    ).catch((e) => console.log('儲存表單預設值失敗', e));
  }, [company, elevatorLocation, floor, items, applicant, entryUnit, entryInGate, entryOutGate, entryVehicleNo, entryItemName, entryQuantity, entryStorageLocation]);

  const handleGenerateElevatorPdf = async () => {
    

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

          <FormListCard
            icon="print"
            title="各項查驗表格列印"
            subtitle="產生表單供列印"
            onPress={() => setActiveView('inspectionFormPrint')}
          />
          <FormListCard
            icon="images-outline"
            title="測量查驗照片排版"
            subtitle="查驗照片快速排版生成"
            onPress={() => setActiveView('measurementPhotoLayout')}
          />
          <FormListCard
            icon="grid-outline"
            title="座標/高程表格生成"
            subtitle="座標與高程查驗表生成"
            onPress={() => setActiveView('coordElevTableGen')}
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
                <Ionicons name="chevron-back" size={28} color={AppTheme.text} />
              </IosNavIconButton>
            }
          />
          <WebView
            originWhitelist={['*']}
            source={{ html: DAILY_REPORT_HTML }}
            style={{ flex: 1, backgroundColor: AppTheme.panel }}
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

  if (activeView === 'inspectionFormPrint') {
    return <HtmlWebViewForm title="各項查驗表格列印" assetModule={require('../../assets/html/inspectionFormPrint.html')} onBack={() => setActiveView('list')} />;
  }
  if (activeView === 'measurementPhotoLayout') {
    return <HtmlWebViewForm title="測量查驗照片排版" assetModule={require('../../assets/html/measurementPhotoLayout.html')} onBack={() => setActiveView('list')} />;
  }
  if (activeView === 'coordElevTableGen') {
    return <HtmlWebViewForm title="座標/高程表格生成" assetModule={require('../../assets/html/coordElevTableGen.html')} onBack={() => setActiveView('list')} />;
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
              <Ionicons name="chevron-back" size={28} color={AppTheme.text} />
            </IosNavIconButton>
          }
        />

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: bottomInset }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
          <PresetInput label="申請單位" placeholder="例如：思源營造" value={entryUnit} onChange={setEntryUnit} presetKey="@preset_entry_unit" />

          <PresetInput label="車號" placeholder="例如：ABC-1234" value={entryVehicleNo} onChange={setEntryVehicleNo} presetKey="@preset_entry_vehicle" />

          <DateTimePickerBlock
            useDate={useDate}
            setUseDate={setUseDate}
            startTime={startTime}
            setStartTime={setStartTime}
            endTime={endTime}
            setEndTime={setEndTime}
          />

          <PresetInput label="名稱（材料/機具）" placeholder="例如：保養高空車、鋼筋、模板" value={entryItemName} onChange={setEntryItemName} presetKey="@preset_entry_item" />

          <GateSelector label="進場大門" value={entryInGate} onChange={setEntryInGate} presetKey="@preset_entry_gate" />
          <GateSelector label="出場大門" value={entryOutGate} onChange={setEntryOutGate} presetKey="@preset_entry_gate" />

          <QuantitySlider value={entryQuantity} onChange={setEntryQuantity} />

          <PresetInput label="申請人簽名（姓名）" placeholder="例如：陳小明" value={applicant} onChange={setApplicant} presetKey="@preset_applicant" />

          <PresetInput label="存放位置" placeholder="例如：3F、B2F 鋼筋置放區" value={entryStorageLocation} onChange={setEntryStorageLocation} presetKey="@preset_entry_storage" />

          <TouchableOpacity
            style={[styles.generateButton, { backgroundColor: AppTheme.success, marginBottom: 12 }]}
            onPress={() => setPreviewEntryExitVisible(true)}
          >
            <Ionicons name="eye-outline" size={20} color={AppTheme.white} />
            <Text style={styles.generateButtonText}>預覽報表</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.generateButton, generating && { opacity: 0.6 }]}
            onPress={handleGenerateEntryExitPdf}
            disabled={generating}
          >
            <Ionicons name="document-text-outline" size={20} color={AppTheme.white} />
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
                  <Ionicons name="close" size={28} color={AppTheme.text} />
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
                style={{ flex: 1, backgroundColor: AppTheme.panel }}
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
            <Ionicons name="chevron-back" size={28} color={AppTheme.text} />
          </IosNavIconButton>
        }
      />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: bottomInset }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <PresetInput label="申請廠商" placeholder="例如：測試營造有限公司" value={company} onChange={setCompany} presetKey="@preset_elevator_company" />

        <PresetInput label="電梯位置" placeholder="例如：C棟EC-2" value={elevatorLocation} onChange={setElevatorLocation} presetKey="@preset_elevator_location" />

        <PresetInput label="載運樓層" placeholder="例如：5F 或 5F〜8F" value={floor} onChange={setFloor} presetKey="@preset_elevator_floor" />

        <DateTimePickerBlock
          useDate={useDate}
          setUseDate={setUseDate}
          startTime={startTime}
          setStartTime={setStartTime}
          endTime={endTime}
          setEndTime={setEndTime}
        />

        <PresetInput label="載運物品及數量" placeholder="例如：鋼筋、模板材料，共 3 車次" value={items} onChange={setItems} presetKey="@preset_elevator_items" multiline={true} />

        <PresetInput label="申請人姓名及電話" placeholder="例如：王小明 0912-345-678" value={applicant} onChange={setApplicant} presetKey="@preset_applicant" />

        <TouchableOpacity
          style={[styles.generateButton, generating && { opacity: 0.6 }]}
          onPress={handleGenerateElevatorPdf}
          disabled={generating}
        >
          <Ionicons name="document-text-outline" size={20} color={AppTheme.white} />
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
    backgroundColor: AppTheme.card,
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
    backgroundColor: AppTheme.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listCardTitle: { color: AppTheme.text, fontSize: 16, fontWeight: '600', letterSpacing: -0.3 },
  listCardSubtitle: { color: AppTheme.textSecondary, fontSize: 13, marginTop: 3 },

  label: { fontSize: 13, fontWeight: '600', color: AppTheme.textSecondary, marginBottom: 8, marginTop: 16, letterSpacing: -0.08 },
  input: {
    backgroundColor: AppTheme.card,
    color: AppTheme.text,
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
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  gateChipActive: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accentStrong,
  },
  gateChipText: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '600' },
  gateChipTextActive: { color: AppTheme.white },

  dateSelectorContainer: { backgroundColor: AppTheme.card, borderRadius: 12, paddingVertical: 12, paddingBottom: 4 },
  dateHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, marginBottom: 4 },
  dateRangeLabel: { fontSize: 14, fontWeight: '600', color: AppTheme.textSecondary },
  calendarButtonText: { fontSize: 20, padding: 4 },
  weekPage: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 4 },
  dateItem: { alignItems: 'center', width: 44 },
  dayOfWeekText: { fontSize: 12, color: AppTheme.textMuted, fontWeight: '600', marginBottom: 6 },
  dayCircle: { width: 34, height: 34, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  dayCircleSelected: { backgroundColor: AppTheme.accent },
  dayNumberText: { fontSize: 15, fontWeight: '600', color: AppTheme.textSecondary },
  dayNumberTextSelected: { color: AppTheme.white },
  fullDateDisplay: { fontSize: 14, fontWeight: '500', color: AppTheme.textSecondary, paddingHorizontal: 14, marginTop: 8, paddingBottom: 4 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { backgroundColor: AppTheme.card, borderRadius: 16, padding: 20, width: '100%', maxWidth: 400 },
  modalTitle: { fontSize: 18, fontWeight: '700', color: AppTheme.text, marginBottom: 16, textAlign: 'center' },
  monthNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  monthTitle: { fontSize: 18, fontWeight: '700', color: AppTheme.text },
  monthNavButton: { fontSize: 28, color: AppTheme.accentSoft, paddingHorizontal: 16 },
  weekdayHeaderRow: { flexDirection: 'row', marginBottom: 8 },
  weekdayHeaderText: { flex: 1, textAlign: 'center', color: AppTheme.textMuted, fontSize: 12, fontWeight: '600' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarDay: { width: '14.28%', aspectRatio: 1, justifyContent: 'center', alignItems: 'center', borderRadius: 8 },
  calendarDaySelected: { backgroundColor: AppTheme.accent },
  calendarDayText: { color: AppTheme.text, fontSize: 15, fontWeight: '500' },
  modalCloseButton: { backgroundColor: AppTheme.accentStrong, paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  modalCloseButtonText: { color: 'white', fontSize: 16, fontWeight: '700' },

  generateButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: AppTheme.accentStrong,
    paddingVertical: 15,
    borderRadius: 12,
    marginTop: 28,
  },
  generateButtonText: { color: AppTheme.white, fontSize: 16, fontWeight: '700' },
  hintText: { color: AppTheme.textMuted, fontSize: 12, marginTop: 10, lineHeight: 18 },
});
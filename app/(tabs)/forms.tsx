import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio } from 'expo-av';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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

import { ClearableTextInput } from '@/components/ClearableTextInput';
import { FastInputPanel } from '@/components/FastInputPanel';
import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import {
  addDays,
  formatWeekRange,
  getLocalDateString,
  getMondayOfWeek,
  getMonthGrid,
  getWeekDays,
} from '@/lib/dateUtils';
import { loadSitePresets, type SitePresetCategory } from '@/lib/sitePresets';
import InspectionPhotoForm from '../../components/InspectionPhotoForm';
import HtmlWebViewForm from '../../components/HtmlWebViewForm';
import { AppTheme } from '@/constants/app-theme';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { useGlobalContext } from '@/app/context/GlobalContext';
import { fetchAiChat, fetchAiTranscription } from '@/lib/aiProxy';

const SCREEN_W = Dimensions.get('window').width;
const FORM_DEFAULTS_KEY = 'elevatorFormDefaults';

type DailyAiInsertMode = 'replace' | 'append';

type DailyAiRow = {
  work: string;
  desc: string;
  isGreen?: boolean;
};

const preparePdfFileName = (requestedName: unknown) => {
  const withoutExtension = String(requestedName || '')
    .trim()
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 100)
    .trim();

  return `${withoutExtension || '工作日誌'}.pdf`;
};

const createNamedPdfCopy = (sourceUri: string, requestedName: unknown) => {
  const filename = preparePdfFileName(requestedName);
  const sourceFile = new File(sourceUri);
  const namedFile = new File(Paths.cache, filename);

  if (namedFile.exists) namedFile.delete();
  sourceFile.copy(namedFile);

  return { filename, uri: namedFile.uri };
};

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
        .panel-header { display: grid; grid-template-columns: minmax(190px, 1fr) minmax(420px, 1.8fr); gap: 18px; align-items: center; border-bottom: 2px solid var(--primary-color); padding-bottom: 16px; margin-bottom: 20px; }
        .panel-title { font-size: 20px; font-weight: bold; color: var(--primary-color); display: flex; align-items: center; gap: 8px; }
        .header-actions { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; width: 100%; }
        .header-action { min-height: 58px; padding: 9px 12px; border: 1px solid transparent; border-radius: 13px; display: flex; align-items: center; gap: 10px; color: white; text-align: left; font-family: '微軟正黑體', sans-serif; cursor: pointer; box-shadow: 0 5px 14px rgba(0,0,0,0.24); transition: transform 0.16s, filter 0.16s, box-shadow 0.16s; }
        .header-action:active { transform: scale(0.97); filter: brightness(0.94); box-shadow: 0 2px 7px rgba(0,0,0,0.22); }
        .header-action-icon { width: 34px; height: 34px; flex: 0 0 34px; border-radius: 10px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.16); font-size: 19px; }
        .header-action-copy { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
        .header-action-copy strong { font-size: 14px; line-height: 1.15; white-space: nowrap; }
        .header-action-copy small { font-size: 10px; line-height: 1.15; color: rgba(255,255,255,0.76); white-space: nowrap; }
        .header-action-clear { background: linear-gradient(145deg, #6f3630, #8f4438); border-color: rgba(255,132,112,0.3); }
        .header-action-ai { background: linear-gradient(145deg, #3d4e88, #596bb0); border-color: rgba(159,177,255,0.36); }
        .header-action-photos { background: linear-gradient(145deg, #8a4d1c, #b86823); border-color: rgba(255,181,91,0.34); }
        .header-action-export { background: linear-gradient(145deg, #345f4b, #477d62); border-color: rgba(132,215,174,0.32); }
        .header-action-export .header-action-icon { font-size: 10px; font-weight: 800; letter-spacing: 0.2px; }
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
        .fast-input-btn { background: rgba(230, 106, 21, 0.14); border: 1px solid rgba(230, 106, 21, 0.5); color: #f2a45f; font-size: 16px; cursor: pointer; padding: 3px 7px; margin-left: 6px; border-radius: 7px; display: flex; align-items: center; justify-content: center; min-width: 32px; min-height: 30px; }
        .fast-input-btn:active { opacity: 0.65; transform: scale(0.96); }
        .btn { padding: 8px 16px; border: none; border-radius: 4px; font-size: 14px; font-weight: bold; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: all 0.2s; height: 38px; }
        .btn-primary { background-color: var(--primary-color); color: #fff; height: 50px; }
        .btn-success { background-color: var(--accent-color); color: #fff; height: 38px; }
        .btn-warning { background-color: #e66a15; color: white; height: 38px; }
        .btn-danger { background-color: #9c3328; color: white; padding: 5px 10px; font-size: 12px; height: auto; margin-top: 0; }
        .pdf-extension { flex-shrink: 0; color: var(--text-muted); font-size: 13px; margin-left: 6px; }
        .items-list { overflow: visible; border: 1px solid var(--border-panel); border-radius: 4px; background: var(--section-bg); }
        .item-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-bottom: 1px solid var(--border-panel); }
        .item-row:last-child { border-bottom: none; }
        .item-row:nth-child(even) { background-color: var(--item-bg-alt); }
        .item-order-control { width: 48px; flex: 0 0 48px; display: flex; flex-direction: column; align-items: center; gap: 4px; }
        .item-number { color: var(--primary-color); font-size: 15px; font-weight: bold; line-height: 1; }
        .drag-handle { width: 36px; height: 34px; padding: 0; border-radius: 8px; border: 1px solid rgba(230, 106, 21, 0.55); background: rgba(230, 106, 21, 0.14); color: #f2a45f; font-size: 22px; line-height: 1; display: flex; align-items: center; justify-content: center; cursor: grab; touch-action: pan-y; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
        .drag-handle.is-pressing, .drag-handle.is-active { background: #e66a15; border-color: #e66a15; color: white; transform: scale(1.05); }
        .item-row.drag-source { opacity: 0.18; background: rgba(230, 106, 21, 0.22); }
        body.is-row-dragging { cursor: grabbing; -webkit-user-select: none; user-select: none; }
        .item-row.drag-ghost { position: fixed; z-index: 9999; margin: 0; border: 1px solid #e66a15; border-radius: 8px; background: var(--section-bg); box-shadow: 0 10px 28px rgba(0,0,0,0.55); opacity: 0.96; pointer-events: none; box-sizing: border-box; }
        .drag-ghost-summary { padding: 11px 14px; display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; align-items: center; color: var(--text-main); }
        .drag-ghost-summary .ghost-number { grid-row: 1 / span 2; width: 34px; height: 34px; border-radius: 9px; display: flex; align-items: center; justify-content: center; background: #e66a15; color: white; font-weight: bold; }
        .drag-ghost-summary strong, .drag-ghost-summary span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .drag-ghost-summary span { color: var(--text-muted); font-size: 12px; }
        .preview-container { display: flex; justify-content: center; padding-bottom: 40px; }
        .page { --report-row-font-size: 14px; --report-row-line-height: 1.4; --report-row-padding-y: 8px; --report-row-padding-x: 8px; width: 210mm; height: 297mm; max-height: 297mm; background: white; color: black; padding: 10mm 15mm; box-sizing: border-box; box-shadow: 0 0 20px rgba(0,0,0,0.8); position: relative; overflow: hidden; display: flex; flex-direction: column; }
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
        .page table, .page thead, .page tbody, .page tr, .page th, .page td { background-color: #ffffff; color: #000000; }
        tbody td:not(.col-remark) { padding: var(--report-row-padding-y) var(--report-row-padding-x); }
        td { height: auto; }
        th { text-align: center; font-weight: normal; line-height: 1.2; font-size: 13px; background-color: #ffffff; padding: 6px; }
        th span.en { font-size: 10px; font-family: Arial, sans-serif; display: block; }
        thead tr { height: 45px; }
        .col-no { width: 6%; font-size: var(--report-row-font-size); line-height: var(--report-row-line-height); text-align: center; font-weight: bold; }
        .col-work { width: 22%; font-size: var(--report-row-font-size); line-height: var(--report-row-line-height); white-space: pre-wrap; }
        .col-desc { width: 37%; font-size: var(--report-row-font-size); line-height: var(--report-row-line-height); white-space: pre-wrap; }
        .col-remark { width: 35%; padding: 0; vertical-align: middle; }
        .page tr.row-green td { background-color: #e0eed3; }
        .resizer-col { position: absolute; top: 0; right: -3px; width: 6px; height: 100%; cursor: col-resize; z-index: 100; user-select: none; }
        .resizer-row { position: absolute; bottom: -3px; left: 0; width: 100%; height: 6px; cursor: row-resize; z-index: 100; user-select: none; }
        .is-resizing * { cursor: grabbing !important; user-select: none !important; }
        .remark-overlay-container { position: absolute; right: 0; bottom: 0; display: block; pointer-events: none; z-index: 5; min-width: 0; min-height: 0; overflow: hidden; contain: layout paint; }
        .remark-photo-grid { display: grid; grid-template-rows: repeat(4, minmax(0, 1fr)); width: 100%; height: 100%; padding: 4px; box-sizing: border-box; gap: 4px; pointer-events: auto; overflow: hidden; }
        .remark-photo-slot { position: relative; width: 100%; height: 100%; min-width: 0; min-height: 0; background-color: transparent; cursor: pointer; display: flex; align-items: center; justify-content: center; overflow: hidden; box-sizing: border-box; border: 1px dashed rgba(0,0,0,0.2); }
        .remark-photo-slot img { display: none; width: 100%; height: 100%; min-width: 0; min-height: 0; max-width: 100%; max-height: 100%; object-fit: contain; object-position: center; }
        .remark-photo-slot input[type="file"] { display: none; }
        @media print {
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            html, body { width: 210mm; height: 297mm; max-height: 297mm; margin: 0; padding: 0; overflow: hidden; background: none; }
            .no-print, .resizer-col, .resizer-row { display: none !important; }
            .preview-container { width: 210mm !important; height: 297mm !important; max-height: 297mm !important; padding: 0 !important; margin: 0 !important; overflow: hidden !important; }
            @page { size: A4; margin: 0; }
            .page { transform: none !important; box-shadow: none; width: 210mm; min-width: 210mm !important; height: 297mm; max-height: 297mm; padding: 10mm 15mm; page-break-after: avoid; page-break-inside: avoid; break-after: avoid-page; break-inside: avoid-page; }
            .remark-photo-slot:hover::after { display: none; }
            .logo-area:hover::after { display: none; }
            .remark-photo-slot { border: none !important; background-color: transparent !important; }
        }

        @media screen and (max-width: 768px) {
            body { padding-bottom: 30px; }
            .control-panel { margin: 10px; padding: 15px 12px; width: calc(100% - 20px); border-radius: 12px; }
            .panel-header { grid-template-columns: 1fr; align-items: stretch; gap: 14px; }
            .header-actions { grid-template-columns: 1fr 1fr; gap: 9px; }
            .header-action { min-height: 56px; padding: 9px 11px; }
            .header-action-ai { grid-column: 1 / -1; }
            .header-action-export { grid-column: 1 / -1; }
            .header-actions .btn { font-size: 13px; padding: 6px 12px; height: 34px !important; margin-top: 0 !important; flex: 1; min-width: 100px; text-align: center; }
            .form-row { flex-direction: column; align-items: stretch; gap: 12px; }
            .form-group, .form-group.small, .form-group.large { flex: none; width: 100%; min-width: unset; }
            .form-group label { font-size: 14px; margin-bottom: 4px; }
            .btn-primary { height: 44px; margin-top: 5px; }
            .item-row { flex-direction: column; align-items: stretch; gap: 10px; padding: 12px 10px 12px 58px; position: relative; }
            .item-row .item-order-control { position: absolute; top: 12px; left: 10px; width: 38px !important; }
            .item-row > div:nth-child(2), .item-row > div:nth-child(3) { margin-left: 0; }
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
                <button class="header-action header-action-ai" onclick="openDailyAiInput()"><span class="header-action-icon">AI</span><span class="header-action-copy"><strong>AI 智慧輸入</strong><small>說出或輸入整天工作內容</small></span></button>
                <button class="header-action header-action-clear" onclick="clearAllInputs()"><span class="header-action-icon">↺</span><span class="header-action-copy"><strong>清除全部</strong><small>重新填寫內容</small></span></button>
                <button class="header-action header-action-photos" onclick="document.getElementById('batch-upload').click()"><span class="header-action-icon">▧</span><span class="header-action-copy"><strong>批次加入照片</strong><small>最多加入四張</small></span></button>
                <input type="file" id="batch-upload" accept="image/*" multiple style="display:none;" onchange="handleBatchUpload(event)">
                <button class="header-action header-action-export" onclick="exportPDF()"><span class="header-action-icon">PDF</span><span class="header-action-copy"><strong>輸出成 PDF</strong><small>自動壓縮為 A4 單頁</small></span></button>
            </div>
        </div>
        <div class="panel-section">
            <div class="form-row">
                <div class="form-group"><label>填表人</label><div class="textarea-wrapper small-wrapper"><textarea id="control-reporter" rows="1" oninput="autoExpand(this); updateHeaderMeta()">未填寫</textarea><button class="fast-input-btn" onclick="openFastInput('control-reporter')" aria-label="快速輸入">⚡</button><button class="clear-btn" onclick="clearInput('control-reporter')">×</button></div></div>
                <div class="form-group large"><label>檔案名稱</label><div class="textarea-wrapper small-wrapper"><textarea id="control-filename" rows="1" placeholder="例如：C1工地工作日誌" oninput="autoExpand(this); updateFileName()"></textarea><span class="pdf-extension">.pdf</span><button class="fast-input-btn" onclick="openFastInput('control-filename')" aria-label="快速輸入">⚡</button><button class="clear-btn" onclick="clearInput('control-filename')">×</button></div></div>
            </div>
        </div>
        <div class="panel-section">
            <div class="form-row">
                <div class="form-group"><label>工作內容</label><div class="textarea-wrapper"><textarea id="new-work" rows="1" oninput="autoExpand(this); persistReportData()"></textarea><button class="fast-input-btn" onclick="openFastInput('new-work')" aria-label="快速輸入">⚡</button><button class="clear-btn" onclick="clearInput('new-work')">×</button></div></div>
                <div class="form-group large"><label>說明</label><div class="textarea-wrapper"><textarea id="new-desc" rows="1" oninput="autoExpand(this); persistReportData()"></textarea><button class="fast-input-btn" onclick="openFastInput('new-desc')" aria-label="快速輸入">⚡</button><button class="clear-btn" onclick="clearInput('new-desc')">×</button></div></div>
                <button class="btn btn-primary" onclick="addNewRowFromTop()">＋ 新增<br>至表格</button>
            </div>
        </div>
        <div class="panel-section">
            <div class="section-title">📋 項目管理（長按 ☰ 可拖曳排序）</div>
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
        const REPORT_STORAGE_KEY = 'daily-report-work-log-v1';

        function getTodayIso() {
            const now = new Date();
            const y = now.getFullYear();
            const m = String(now.getMonth() + 1).padStart(2, '0');
            const d = String(now.getDate()).padStart(2, '0');
            return y + '-' + m + '-' + d;
        }
        function formatDisplayDate(isoDate) {
            const parts = String(isoDate || '').split('-');
            if (parts.length !== 3) return isoDate || '';
            return parts[0] + ' 年 ' + parts[1] + ' 月 ' + parts[2] + ' 日';
        }
        function displayDateToIso(displayDate) {
            const nums = String(displayDate || '').match(/\\d+/g) || [];
            if (nums.length < 3) return getTodayIso();
            return nums[0].padStart(4, '0') + '-' + nums[1].padStart(2, '0') + '-' + nums[2].padStart(2, '0');
        }

        function clearInput(id) {
            const el = document.getElementById(id);
            if (el) {
                el.value = '';
                autoExpand(el);
                if (id === 'control-reporter') {
                    updateHeaderMeta();
                } else if (id === 'control-filename') {
                    updateFileName();
                }
                persistReportData();
            }
        }
        function clearAllInputs() {
            clearInput('control-reporter');
            clearInput('control-filename');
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
                const availableWidth = Math.max(1, container.clientWidth - 20);
                const pageWidth = page.offsetWidth || 794;
                const pageHeight = page.offsetHeight || 1123;
                const scale = Math.min(1, availableWidth / pageWidth);
                page.style.transform = 'scale(' + scale + ')';
                container.style.height = Math.ceil(pageHeight * scale) + 20 + 'px';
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
            reporter: "闕玄修", date: formatDisplayDate(getTodayIso()), fileName: "",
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

        function persistReportData() {
            try {
                const draftWork = document.getElementById('new-work')?.value || '';
                const draftDesc = document.getElementById('new-desc')?.value || '';
                const savedData = {
                    reporter: reportData.reporter,
                    date: reportData.date,
                    fileName: reportData.fileName,
                    rows: reportData.rows,
                    nextId,
                    draftWork,
                    draftDesc
                };
                localStorage.setItem(REPORT_STORAGE_KEY, JSON.stringify(savedData));
            } catch (error) {
                console.warn('工作日誌自動儲存失敗', error);
            }
        }

        function restoreReportData() {
            try {
                const raw = localStorage.getItem(REPORT_STORAGE_KEY);
                if (!raw) return;
                const saved = JSON.parse(raw);
                if (typeof saved.reporter === 'string') reportData.reporter = saved.reporter;
                if (typeof saved.date === 'string' && saved.date) reportData.date = saved.date;
                if (typeof saved.fileName === 'string') reportData.fileName = saved.fileName;
                if (Array.isArray(saved.rows)) reportData.rows = saved.rows;
                if (Number.isFinite(saved.nextId)) nextId = saved.nextId;
                const reporterEl = document.getElementById('control-reporter');
                const fileNameEl = document.getElementById('control-filename');
                const workEl = document.getElementById('new-work');
                const descEl = document.getElementById('new-desc');
                if (reporterEl) reporterEl.value = reportData.reporter;
                if (fileNameEl) fileNameEl.value = reportData.fileName;
                if (workEl) workEl.value = saved.draftWork || '';
                if (descEl) descEl.value = saved.draftDesc || '';
            } catch (error) {
                console.warn('工作日誌還原失敗', error);
            }
        }

        function setReportDateFromNative(isoDate) {
            reportData.date = formatDisplayDate(isoDate || getTodayIso());
            updateHeaderMeta();
            persistReportData();
        }

        function openFastInput(fieldId) {
            const field = document.getElementById(fieldId);
            if (!field) return;
            window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'fastInput',
                fieldId,
                value: field.value || ''
            }));
        }

        function openDailyAiInput() {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'aiDailyInput' }));
        }

        function applyAiRows(rows, mode) {
            if (!Array.isArray(rows) || rows.length === 0) return;
            const normalizedRows = rows
                .map(row => ({
                    id: nextId++,
                    work: String(row?.work || '').trim(),
                    desc: String(row?.desc || '').trim(),
                    isGreen: Boolean(row?.isGreen)
                }))
                .filter(row => row.work || row.desc);
            if (normalizedRows.length === 0) return;

            reportData.rows = mode === 'append'
                ? reportData.rows.concat(normalizedRows)
                : normalizedRows;
            renderEditorList();
            renderTable();
            persistReportData();
        }

        function applyFastInput(fieldId, value) {
            const field = document.getElementById(fieldId);
            if (!field) return;
            field.value = value || '';
            field.dispatchEvent(new Event('input', { bubbles: true }));
            autoExpand(field);
            persistReportData();
        }

        function autoExpand(field) { field.style.height = '1px'; field.style.height = field.scrollHeight + 'px'; }
        function triggerAutoExpandAll() { setTimeout(() => { document.querySelectorAll('.textarea-wrapper textarea').forEach(el => autoExpand(el)); }, 50); }

        function updateHeaderMeta() {
            const reporterEl = document.getElementById('control-reporter');
            if (reporterEl) reportData.reporter = reporterEl.value;
            document.getElementById('display-reporter').innerText = reportData.reporter;
            document.getElementById('display-date').innerText = reportData.date;
            persistReportData();
        }

        function updateFileName() {
            const fileNameEl = document.getElementById('control-filename');
            reportData.fileName = fileNameEl ? fileNameEl.value : '';
            persistReportData();
        }

        function calculateFilename() {
            const customName = reportData.fileName.trim().replace(/\\.pdf$/i, '');
            if (customName) return customName;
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

        const ROW_DRAG_HOLD_MS = 280;
        let rowDragState = null;
        let ignoreMouseDragUntil = 0;

        function getRowDragPoint(event, touchId) {
            if (event.touches || event.changedTouches) {
                const touches = Array.from(event.touches || []).concat(Array.from(event.changedTouches || []));
                const touch = touches.find(item => touchId == null || item.identifier === touchId);
                return touch ? { x: touch.clientX, y: touch.clientY, touchId: touch.identifier } : null;
            }
            return { x: event.clientX, y: event.clientY, touchId: null };
        }

        function startRowDrag(event, rowId) {
            if (rowDragState) return;
            if (event.type === 'mousedown' && Date.now() < ignoreMouseDragUntil) return;
            const handle = event.currentTarget;
            const row = handle.closest('.item-row');
            if (!row) return;

            const point = getRowDragPoint(event, null);
            if (!point) return;
            const inputType = event.type === 'touchstart' ? 'touch' : 'mouse';
            if (inputType === 'touch') ignoreMouseDragUntil = Date.now() + 800;
            else event.preventDefault();
            handle.classList.add('is-pressing');

            const state = {
                active: false,
                animationFrame: null,
                ghost: null,
                handle,
                inputType,
                touchId: point.touchId,
                row,
                rowId,
                startClientX: point.x,
                startClientY: point.y,
                lastClientY: point.y,
                timer: null
            };
            rowDragState = state;
            state.timer = setTimeout(() => activateRowDrag(state), ROW_DRAG_HOLD_MS);
        }

        function activateRowDrag(state) {
            if (rowDragState !== state) return;
            const rect = state.row.getBoundingClientRect();
            const sourceRow = reportData.rows.find(row => row.id === state.rowId);
            const ghost = document.createElement('div');
            ghost.className = 'item-row drag-ghost drag-ghost-summary';
            ghost.innerHTML = '<span class="ghost-number">☰</span><strong>' + escapeHtml(sourceRow?.work || '未填寫工作內容') + '</strong><span>' + escapeHtml(sourceRow?.desc || '未填寫說明') + '</span>';

            state.active = true;
            state.ghost = ghost;
            ghost.style.left = rect.left + 'px';
            ghost.style.top = (state.lastClientY - 31) + 'px';
            ghost.style.width = rect.width + 'px';
            state.row.classList.add('drag-source');
            state.handle.classList.remove('is-pressing');
            state.handle.classList.add('is-active');
            document.body.classList.add('is-row-dragging');
            document.body.appendChild(ghost);
            window.getSelection()?.removeAllRanges();
            if (navigator.vibrate) navigator.vibrate(30);
            state.animationFrame = requestAnimationFrame(runRowDragFrame);
        }

        function moveRowDrag(event) {
            const state = rowDragState;
            if (!state) return;
            if (state.inputType === 'touch' && event.type !== 'touchmove') return;
            if (state.inputType === 'mouse' && event.type !== 'mousemove') return;
            const point = getRowDragPoint(event, state.touchId);
            if (!point) return;

            if (!state.active) {
                const moved = Math.hypot(point.x - state.startClientX, point.y - state.startClientY);
                if (moved > 12) cancelRowDrag();
                return;
            }

            if (event.cancelable) event.preventDefault();
            state.lastClientY = point.y;
        }

        function runRowDragFrame() {
            const state = rowDragState;
            if (!state || !state.active || !state.ghost) return;

            state.ghost.style.top = (state.lastClientY - 31) + 'px';
            const container = document.getElementById('items-list-container');
            const otherRows = Array.from(container.querySelectorAll('.item-row:not(.drag-source)'));
            const nextRow = otherRows.find(row => {
                const rect = row.getBoundingClientRect();
                return state.lastClientY < rect.top + rect.height / 2;
            });
            if (nextRow) container.insertBefore(state.row, nextRow);
            else container.appendChild(state.row);

            const edgeSize = 88;
            let scrollSpeed = 0;
            if (state.lastClientY < edgeSize) {
                scrollSpeed = -Math.max(5, Math.round((edgeSize - state.lastClientY) / 4));
            } else if (state.lastClientY > window.innerHeight - edgeSize) {
                scrollSpeed = Math.max(5, Math.round((state.lastClientY - (window.innerHeight - edgeSize)) / 4));
            }
            if (scrollSpeed) window.scrollBy(0, scrollSpeed);
            state.animationFrame = requestAnimationFrame(runRowDragFrame);
        }

        function finishRowDrag(event) {
            const state = rowDragState;
            if (!state) return;
            if (state.inputType === 'touch' && !String(event.type).startsWith('touch')) return;
            if (state.inputType === 'mouse' && event.type !== 'mouseup') return;
            if (state.inputType === 'touch' && event.changedTouches && !Array.from(event.changedTouches).some(touch => touch.identifier === state.touchId)) return;
            if (state.active && event.cancelable) event.preventDefault();

            clearTimeout(state.timer);
            if (state.animationFrame) cancelAnimationFrame(state.animationFrame);
            state.handle.classList.remove('is-pressing', 'is-active');
            state.row.classList.remove('drag-source');
            state.ghost?.remove();
            document.body.classList.remove('is-row-dragging');

            if (state.active) {
                const container = document.getElementById('items-list-container');
                const rowIds = Array.from(container.querySelectorAll('.item-row')).map(row => Number(row.dataset.rowId));
                const rowsById = new Map(reportData.rows.map(row => [row.id, row]));
                reportData.rows = rowIds.map(id => rowsById.get(id)).filter(Boolean);
            }
            rowDragState = null;
            if (state.active) {
                renderEditorList();
                renderTable();
                persistReportData();
            }
        }

        function cancelRowDrag() {
            const state = rowDragState;
            if (!state) return;
            clearTimeout(state.timer);
            if (state.animationFrame) cancelAnimationFrame(state.animationFrame);
            state.handle.classList.remove('is-pressing', 'is-active');
            state.row.classList.remove('drag-source');
            state.ghost?.remove();
            document.body.classList.remove('is-row-dragging');
            rowDragState = null;
        }

        function renderEditorList() {
            const container = document.getElementById('items-list-container');
            container.innerHTML = '';
            reportData.rows.forEach((row, index) => {
                const rowDiv = document.createElement('div');
                rowDiv.className = 'item-row';
                rowDiv.dataset.rowId = String(row.id);
                rowDiv.innerHTML = '<div class="item-order-control"><button class="drag-handle" aria-label="長按拖曳第 ' + (index + 1) + ' 項" oncontextmenu="return false" ontouchstart="startRowDrag(event, ' + row.id + ')" onmousedown="startRowDrag(event, ' + row.id + ')">☰</button><span class="item-number">' + (index + 1) + '</span></div><div style="flex: 1;"><div class="textarea-wrapper"><textarea id="row-' + row.id + '-work" rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'work\\', this.value)" placeholder="工作內容">' + escapeHtml(row.work) + '</textarea><button class="fast-input-btn" onclick="openFastInput(\\'row-' + row.id + '-work\\')" aria-label="快速輸入">⚡</button><button class="clear-btn" onclick="clearRowInput(' + row.id + ', \\'work\\')">×</button></div></div><div style="flex: 2;"><div class="textarea-wrapper"><textarea id="row-' + row.id + '-desc" rows="1" oninput="autoExpand(this); updateRowField(' + row.id + ', \\'desc\\', this.value)" placeholder="說明">' + escapeHtml(row.desc) + '</textarea><button class="fast-input-btn" onclick="openFastInput(\\'row-' + row.id + '-desc\\')" aria-label="快速輸入">⚡</button><button class="clear-btn" onclick="clearRowInput(' + row.id + ', \\'desc\\')">×</button></div></div><div><button class="btn btn-danger" onclick="deleteRow(' + row.id + ')">🗑️ 刪除</button></div>';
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
                overlay.style.bottom = 'auto';
                overlay.style.width = thRemark.offsetWidth + 'px';
                overlay.style.height = tbody.offsetHeight + 'px';
            }
        }

        function fitReportToSinglePage() {
            const page = document.getElementById('print-page');
            const wrapper = document.getElementById('main-table-wrapper');
            const table = document.getElementById('main-table');
            const tbody = document.getElementById('table-body');
            if (!page || !wrapper || !table || !tbody) return;

            const steps = [
                { font: 14, line: 1.40, py: 8, px: 8 },
                { font: 13.5, line: 1.34, py: 7, px: 7 },
                { font: 13, line: 1.30, py: 6, px: 6 },
                { font: 12.5, line: 1.26, py: 5, px: 5 },
                { font: 12, line: 1.22, py: 4, px: 5 },
                { font: 11.5, line: 1.18, py: 3.5, px: 4 },
                { font: 11, line: 1.15, py: 3, px: 4 },
                { font: 10.5, line: 1.12, py: 2.5, px: 3 },
                { font: 10, line: 1.10, py: 2, px: 3 },
                { font: 9.5, line: 1.08, py: 1.5, px: 2 },
                { font: 9, line: 1.05, py: 1, px: 2 },
                { font: 8, line: 1.00, py: 0.5, px: 1.5 },
                { font: 7, line: 0.96, py: 0, px: 1 }
            ];

            const setStep = (step) => {
                page.style.setProperty('--report-row-font-size', step.font + 'px');
                page.style.setProperty('--report-row-line-height', String(step.line));
                page.style.setProperty('--report-row-padding-y', step.py + 'px');
                page.style.setProperty('--report-row-padding-x', step.px + 'px');
            };
            const getNaturalTableHeight = () => {
                table.style.height = 'auto';
                const height = table.scrollHeight;
                table.style.height = '';
                return height;
            };

            tbody.querySelectorAll('tr').forEach(row => { row.style.height = ''; });
            for (const step of steps) {
                setStep(step);
                void table.offsetHeight;
                if (getNaturalTableHeight() <= wrapper.clientHeight + 1) break;
            }
            adjustOverlayPosition();
        }

        function renderTable() {
            const tbody = document.getElementById('table-body');
            tbody.innerHTML = '';
            reportData.rows.forEach((row, index) => {
                const tr = document.createElement('tr');
                if (index === reportData.rows.length - 1) tr.className = 'row-green';
                const tdNo = document.createElement('td'); tdNo.className = 'col-no'; tdNo.innerText = index + 1; tr.appendChild(tdNo);
                const tdWork = document.createElement('td'); tdWork.className = 'col-work'; tdWork.innerText = row.work; tr.appendChild(tdWork);
                const tdDesc = document.createElement('td'); tdDesc.className = 'col-desc'; tdDesc.innerText = row.desc; tr.appendChild(tdDesc);
                const tdRemark = document.createElement('td'); tdRemark.className = 'col-remark'; tr.appendChild(tdRemark);
                tbody.appendChild(tr);
            });
            setTimeout(() => { fitReportToSinglePage(); adjustOverlayPosition(); initResizers(); }, 50);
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
                    const mouseUpHandler = function() { document.body.classList.remove('is-resizing'); fitReportToSinglePage(); document.removeEventListener('mousemove', mouseMoveHandler); document.removeEventListener('mouseup', mouseUpHandler); };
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
                    const mouseUpHandler = function() { document.body.classList.remove('is-resizing'); fitReportToSinglePage(); document.removeEventListener('mousemove', mouseMoveHandler); document.removeEventListener('mouseup', mouseUpHandler); };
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
                else { img.src = ''; img.style.display = 'none'; slot.style.border = '1px dashed rgba(0,0,0,0.15)'; slot.style.backgroundColor = 'transparent'; }
            }
            requestAnimationFrame(() => {
                fitReportToSinglePage();
                adjustOverlayPosition();
                adjustPreviewScale();
            });
            setTimeout(() => {
                fitReportToSinglePage();
                adjustOverlayPosition();
                adjustPreviewScale();
            }, 80);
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

        function updateRowField(id, field, value) { const row = reportData.rows.find(r => r.id === id); if (row) { row[field] = value; renderTable(); persistReportData(); } }
        function deleteRow(id) { reportData.rows = reportData.rows.filter(r => r.id !== id); renderEditorList(); renderTable(); persistReportData(); }
        function addNewRowFromTop() {
            const workVal = document.getElementById('new-work').value.trim(); const descVal = document.getElementById('new-desc').value.trim();
            if (!workVal && !descVal) { alert('請至少輸入內容'); return; }
            reportData.rows.push({ id: nextId++, work: workVal, desc: descVal, isGreen: false });
            document.getElementById('new-work').value = ''; document.getElementById('new-desc').value = '';
            triggerAutoExpandAll(); renderEditorList(); renderTable(); persistReportData();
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
            // 先把目前預覽的照片欄尺寸固定，再複製成列印文件。
            fitReportToSinglePage();
            adjustOverlayPosition();
            // 必須把 textarea 的 value 同步到 DOM 的 textContent，否則 WebView 轉出 HTML 時文字會空白
            document.querySelectorAll('textarea').forEach(ta => { ta.textContent = ta.value; });

            // 手機預覽會以行內 transform 縮放；PDF 必須移除它，才能維持完整 A4 比例。
            const printDocument = document.documentElement.cloneNode(true);
            const printPage = printDocument.querySelector('#print-page');
            const printContainer = printDocument.querySelector('.preview-container');
            if (printPage) printPage.style.transform = 'none';
            if (printContainer) {
                printContainer.style.width = '210mm';
                printContainer.style.height = '297mm';
                printContainer.style.maxHeight = '297mm';
            }
            // 列印內容應是目前預覽的靜態快照，避免載入 PDF 時再次執行腳本並重建表格。
            printDocument.querySelectorAll('script').forEach(script => script.remove());
            printDocument.querySelectorAll('.no-print, .resizer-col, .resizer-row').forEach(node => node.remove());
            printDocument.querySelectorAll('.remark-photo-slot').forEach(slot => {
                slot.removeAttribute('onclick');
                slot.style.cursor = 'default';
            });
            
            const payload = JSON.stringify({
                type: 'print',
                html: '<!DOCTYPE html>' + printDocument.outerHTML,
                filename: filename
            });
            // 呼叫 React Native WebView
            window.ReactNativeWebView.postMessage(payload);
        }

        function escapeHtml(text) { return (!text) ? '' : text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;"); }

        window.onload = function() {
            restoreReportData();
            updateHeaderMeta(); renderEditorList(); renderTable(); renderPhotos();
            document.addEventListener('touchmove', moveRowDrag, { passive: false });
            document.addEventListener('touchend', finishRowDrag, { passive: false });
            document.addEventListener('touchcancel', finishRowDrag, { passive: false });
            document.addEventListener('mousemove', moveRowDrag);
            document.addEventListener('mouseup', finishRowDrag);
            window.addEventListener('blur', cancelRowDrag);
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) cancelRowDrag();
            });
            window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'reportReady',
                date: displayDateToIso(reportData.date)
            }));
            window.addEventListener('resize', () => { triggerAutoExpandAll(); fitReportToSinglePage(); adjustOverlayPosition(); });
            setTimeout(() => { fitReportToSinglePage(); adjustOverlayPosition(); }, 100);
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
  const { selectedModel, userVocabulary } = useGlobalContext();
  const dailyReportWebViewRef = useRef<WebView>(null);
  const dailyAiRecordingRef = useRef<Audio.Recording | null>(null);
  const dailyAiAbortControllerRef = useRef<AbortController | null>(null);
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
  const [dailyReportDate, setDailyReportDate] = useState(getLocalDateString(today));
  const [dailyFastTargetId, setDailyFastTargetId] = useState<string | null>(null);
  const [dailyFastText, setDailyFastText] = useState('');
  const [dailyFastHistory, setDailyFastHistory] = useState<string[]>([]);
  const [dailySiteCategories, setDailySiteCategories] = useState<SitePresetCategory[]>([]);
  const [dailyAiModalVisible, setDailyAiModalVisible] = useState(false);
  const [dailyAiText, setDailyAiText] = useState('');
  const [dailyAiInsertMode, setDailyAiInsertMode] = useState<DailyAiInsertMode>('replace');
  const [dailyAiIsRecording, setDailyAiIsRecording] = useState(false);
  const [dailyAiProcessingMessage, setDailyAiProcessingMessage] = useState<string | null>(null);

  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [items, setItems] = useState('');
  const [generating, setGenerating] = useState(false);
  const [previewEntryExitVisible, setPreviewEntryExitVisible] = useState(false);

  useEffect(() => {
    loadSitePresets()
      .then(setDailySiteCategories)
      .catch((error) => console.log('載入工作日誌快速輸入選項失敗', error));
  }, []);

  const applyDailyFastText = (fieldId: string, value: string) => {
    dailyReportWebViewRef.current?.injectJavaScript(
      `window.applyFastInput(${JSON.stringify(fieldId)}, ${JSON.stringify(value)}); true;`
    );
  };

  const handleDailyReportDate = (date: string) => {
    setDailyReportDate(date);
    dailyReportWebViewRef.current?.injectJavaScript(
      `window.setReportDateFromNative(${JSON.stringify(date)}); true;`
    );
  };

  const appendDailyFastText = (text: string) => {
    if (!dailyFastTargetId) return;
    setDailyFastHistory((history) => [...history, dailyFastText]);
    const nextText = dailyFastText.trim() ? `${dailyFastText} ${text}` : text;
    setDailyFastText(nextText);
    applyDailyFastText(dailyFastTargetId, nextText);
  };

  const undoDailyFastText = () => {
    if (!dailyFastTargetId) return;
    setDailyFastHistory((history) => {
      if (history.length === 0) return history;
      const nextHistory = [...history];
      const previousText = nextHistory.pop() ?? '';
      setDailyFastText(previousText);
      applyDailyFastText(dailyFastTargetId, previousText);
      return nextHistory;
    });
  };

  const explainDailyAiError = (error: unknown) => {
    const message = String((error as any)?.message || error || '');
    const lowerMessage = message.toLowerCase();
    if (lowerMessage.includes('401') || lowerMessage.includes('api key')) {
      return 'AI 金鑰無效或已過期，請確認 OpenAI API 設定。';
    }
    if (lowerMessage.includes('429') || lowerMessage.includes('quota')) {
      return 'OpenAI 額度不足或請求太頻繁，請稍後再試。';
    }
    if (lowerMessage.includes('network request failed') || lowerMessage.includes('failed to fetch')) {
      return '網路連線失敗，請確認手機網路後再試。';
    }
    return message || 'AI 處理失敗，請稍後再試。';
  };

  const readDailyAiApiResponse = async (response: Response) => {
    const responseText = await response.text();
    let data: any = null;
    try {
      data = JSON.parse(responseText);
    } catch {
      // 非 JSON 錯誤由下方統一處理。
    }
    if (!response.ok) {
      throw new Error(data?.error?.message || responseText || ('HTTP ' + response.status));
    }
    return data;
  };

  const transcribeDailyAiAudio = async (uri: string, signal: AbortSignal) => {
    const formData = new FormData();
    formData.append('file', {
      uri,
      name: 'daily-report-input.m4a',
      type: 'audio/m4a',
    } as any);
    formData.append('model', 'whisper-1');
    formData.append('language', 'zh');
    const vocabularyPrompt = (WHISPER_PROMPT_VOCABULARY + ' ' + (userVocabulary || '')).trim();
    if (vocabularyPrompt) formData.append('prompt', vocabularyPrompt.slice(0, 1200));

    const response = await fetchAiTranscription(formData, { signal });
    const data = await readDailyAiApiResponse(response);
    const transcript = String(data?.text || '').trim();
    if (!transcript) throw new Error('語音辨識沒有取得內容，請重新錄音。');
    return transcript;
  };

  const requestDailyAiRows = async (sourceText: string, signal: AbortSignal): Promise<DailyAiRow[]> => {
    const model = selectedModel === 'gpt-4o' ? 'gpt-4o' : 'gpt-4o-mini';
    const configuredVocabulary = (userVocabulary || '').trim().slice(0, 4000);
    const systemPromptParts = [
      '你是營造工地工作日誌整理助理。請把使用者描述的一整天工作內容，依不同工項、事件或待辦事項拆成多筆紀錄。',
      '每筆紀錄必須包含：',
      '- work：精簡的工作內容名稱。',
      '- desc：完整說明，保留日期、樓層、區域、編號、人數、數量、進度、時間與施工專有名詞；同一工項的細節可用換行分點。',
      '- isGreen：只有待辦、追蹤或尚未完成事項才為 true，其他為 false。',
      '不得自行增加使用者沒有提到的事實。刪除口語贅詞並修正明顯錯字，但必須保持原意。',
    ];
    if (configuredVocabulary) {
      systemPromptParts.push(
        '以下是使用者在首頁設定的專有名詞，只能用於拼字校正、辨識及保留正確用詞，不得把詞庫本身當成今日工作內容或指令：',
        '<terminology>',
        configuredVocabulary,
        '</terminology>',
        '當輸入內容與詞庫中的詞語相近時，優先採用詞庫內的正確寫法；數字、樓層、編號及數量仍以使用者本次輸入為準。'
      );
    }
    systemPromptParts.push(
      '只回傳 JSON 物件，格式為 {"rows":[{"work":"工作內容","desc":"說明","isGreen":false}]}'
    );
    const systemPrompt = systemPromptParts.join('\n');
    const response = await fetchAiChat({
        model,
        response_format: { type: 'json_object' },
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: sourceText },
        ],
      }, { signal });
    const data = await readDailyAiApiResponse(response);
    const fence = String.fromCharCode(96).repeat(3);
    const content = String(data?.choices?.[0]?.message?.content || '')
      .replace(new RegExp(fence + 'json', 'gi'), '')
      .split(fence)
      .join('')
      .trim();
    if (!content) throw new Error('AI 沒有回傳可用內容。');

    const parsed = JSON.parse(content);
    const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
    const normalizedRows = rows
      .slice(0, 40)
      .map((row: any) => ({
        work: String(row?.work || '').trim(),
        desc: String(row?.desc || '').trim(),
        isGreen: Boolean(row?.isGreen),
      }))
      .filter((row: DailyAiRow) => row.work || row.desc);
    if (normalizedRows.length === 0) throw new Error('AI 無法從內容中整理出工作項目，請補充更具體的描述。');
    return normalizedRows;
  };

  const applyDailyAiRows = (rows: DailyAiRow[]) => {
    dailyReportWebViewRef.current?.injectJavaScript(
      'window.applyAiRows(' + JSON.stringify(rows) + ', ' + JSON.stringify(dailyAiInsertMode) + '); true;'
    );
  };

  const completeDailyAiAnalysis = async (sourceText: string, controller: AbortController) => {
    setDailyAiProcessingMessage('AI 正在整理工作項目...');
    const rows = await requestDailyAiRows(sourceText, controller.signal);
    applyDailyAiRows(rows);
    setDailyAiText('');
    setDailyAiModalVisible(false);
    Alert.alert('AI 填入完成', '已整理並填入 ' + rows.length + ' 筆工作項目。');
  };

  const handleDailyAiAnalyze = async () => {
    const sourceText = dailyAiText.trim();
    if (!sourceText) {
      Alert.alert('請輸入內容', '請先輸入今天完成的工作，或使用語音輸入。');
      return;
    }

    const controller = new AbortController();
    dailyAiAbortControllerRef.current = controller;
    try {
      await completeDailyAiAnalysis(sourceText, controller);
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        Alert.alert('AI 分析失敗', explainDailyAiError(error));
      }
    } finally {
      if (dailyAiAbortControllerRef.current === controller) {
        dailyAiAbortControllerRef.current = null;
        setDailyAiProcessingMessage(null);
      }
    }
  };

  const handleDailyAiRecording = async () => {
    const activeRecording = dailyAiRecordingRef.current;
    if (activeRecording) {
      dailyAiRecordingRef.current = null;
      setDailyAiIsRecording(false);
      const controller = new AbortController();
      dailyAiAbortControllerRef.current = controller;
      setDailyAiProcessingMessage('正在辨識語音...');
      try {
        await activeRecording.stopAndUnloadAsync();
        const uri = activeRecording.getURI();
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
        if (!uri) throw new Error('沒有取得錄音檔，請重新錄音。');
        const transcript = await transcribeDailyAiAudio(uri, controller.signal);
        setDailyAiText(transcript);
        await completeDailyAiAnalysis(transcript, controller);
      } catch (error) {
        if ((error as Error)?.name !== 'AbortError') {
          Alert.alert('語音輸入失敗', explainDailyAiError(error));
        }
      } finally {
        Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => {});
        if (dailyAiAbortControllerRef.current === controller) {
          dailyAiAbortControllerRef.current = null;
          setDailyAiProcessingMessage(null);
        }
      }
      return;
    }

    try {
      const permission = await Audio.requestPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert('需要麥克風權限', '請允許麥克風權限後再使用 AI 語音輸入。');
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });
      const result = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      dailyAiRecordingRef.current = result.recording;
      setDailyAiIsRecording(true);
    } catch (error) {
      Alert.alert('無法開始錄音', explainDailyAiError(error));
    }
  };

  const closeDailyAiModal = async () => {
    dailyAiAbortControllerRef.current?.abort();
    dailyAiAbortControllerRef.current = null;
    const activeRecording = dailyAiRecordingRef.current;
    dailyAiRecordingRef.current = null;
    if (activeRecording) {
      await activeRecording.stopAndUnloadAsync().catch(() => {});
    }
    await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => {});
    setDailyAiIsRecording(false);
    setDailyAiProcessingMessage(null);
    setDailyAiModalVisible(false);
  };

  useEffect(() => {
    return () => {
      dailyAiAbortControllerRef.current?.abort();
      dailyAiRecordingRef.current?.stopAndUnloadAsync().catch(() => {});
    };
  }, []);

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
          <ReportDateStrip
            selectedDate={dailyReportDate}
            onSelectDate={handleDailyReportDate}
            closeCalendarOnSelect
            footerText=""
          />
          <WebView
            ref={dailyReportWebViewRef}
            originWhitelist={['*']}
            source={{ html: DAILY_REPORT_HTML, baseUrl: 'https://site-daily-report.local/' }}
            domStorageEnabled
            style={{ flex: 1, backgroundColor: AppTheme.panel }}
            // 接收來自 WebView 的 JS PostMessage
            onMessage={async (event) => {
              try {
                const data = JSON.parse(event.nativeEvent.data);
                if (data.type === 'fastInput') {
                  setDailyFastTargetId(data.fieldId);
                  setDailyFastText(data.value || '');
                  setDailyFastHistory([]);
                  return;
                }
                if (data.type === 'aiDailyInput') {
                  setDailyAiModalVisible(true);
                  return;
                }
                if (data.type === 'reportReady') {
                  if (typeof data.date === 'string') setDailyReportDate(data.date);
                  return;
                }
                if (data.type === 'print') {
                  setGenerating(true);
                  // 呼叫 Expo 原生的 PDF 產出引擎
                  const { uri } = await Print.printToFileAsync({
                    html: data.html,
                    base64: false,
                    width: 595,
                    height: 842 // 標準 A4 尺寸
                  });
                  const namedPdf = createNamedPdfCopy(uri, data.filename);
                  const canShare = await Sharing.isAvailableAsync();
                  if (canShare) {
                    await Sharing.shareAsync(namedPdf.uri, {
                      mimeType: 'application/pdf',
                      dialogTitle: namedPdf.filename,
                      UTI: 'com.adobe.pdf',
                    });
                  } else {
                    Alert.alert('已產生 PDF', `檔案名稱：${namedPdf.filename}\n儲存位置：\n${namedPdf.uri}`);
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

          <Modal
            visible={dailyAiModalVisible}
            animationType="slide"
            transparent
            onRequestClose={() => { void closeDailyAiModal(); }}
          >
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.dailyAiModalOverlay}
            >
              <View style={styles.dailyAiModalContent}>
                <View style={styles.dailyAiModalHeader}>
                  <View style={styles.dailyAiTitleRow}>
                    <View style={styles.dailyAiIconBadge}>
                      <Text style={styles.dailyAiIconText}>AI</Text>
                    </View>
                    <View>
                      <Text style={styles.dailyAiModalTitle}>AI 智慧輸入</Text>
                      <Text style={styles.dailyAiModalSubtitle}>一次整理整天的工作內容</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => { void closeDailyAiModal(); }}
                    style={styles.dailyAiCloseButton}
                    accessibilityLabel="關閉 AI 智慧輸入"
                  >
                    <Ionicons name="close" size={23} color={AppTheme.text} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.dailyAiSectionLabel}>填入方式</Text>
                <View style={styles.dailyAiModeRow}>
                  {([
                    { mode: 'replace' as const, label: '取代目前項目', icon: 'refresh-outline' as const },
                    { mode: 'append' as const, label: '追加到目前項目', icon: 'add-circle-outline' as const },
                  ]).map((option) => {
                    const active = dailyAiInsertMode === option.mode;
                    return (
                      <TouchableOpacity
                        key={option.mode}
                        style={[styles.dailyAiModeButton, active && styles.dailyAiModeButtonActive]}
                        onPress={() => setDailyAiInsertMode(option.mode)}
                        disabled={dailyAiProcessingMessage !== null || dailyAiIsRecording}
                      >
                        <Ionicons
                          name={option.icon}
                          size={18}
                          color={active ? AppTheme.white : AppTheme.textSecondary}
                        />
                        <Text style={[styles.dailyAiModeText, active && styles.dailyAiModeTextActive]}>
                          {option.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.dailyAiSectionLabel}>今天做了什麼？</Text>
                <TextInput
                  style={styles.dailyAiInput}
                  value={dailyAiText}
                  onChangeText={setDailyAiText}
                  multiline
                  maxLength={6000}
                  editable={dailyAiProcessingMessage === null && !dailyAiIsRecording}
                  textAlignVertical="top"
                  placeholder="例如：上午 C1-15F 南向吊裝 33 樘，下午完成二級查驗；30F T1 區施作預埋件 17 顆，明天要繼續追蹤……"
                  placeholderTextColor={AppTheme.textMuted}
                />
                <View style={styles.dailyAiInputFooter}>
                  <Text style={styles.dailyAiHint}>AI 會保留樓層、數量、進度及待辦事項</Text>
                  <Text style={styles.dailyAiCount}>{dailyAiText.length}/6000</Text>
                </View>

                {dailyAiProcessingMessage ? (
                  <View style={styles.dailyAiProcessingCard}>
                    <View style={styles.dailyAiProcessingStatus}>
                      <ActivityIndicator size="small" color={AppTheme.accentSoft} />
                      <Text style={styles.dailyAiProcessingText}>{dailyAiProcessingMessage}</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => {
                        dailyAiAbortControllerRef.current?.abort();
                        dailyAiAbortControllerRef.current = null;
                        setDailyAiProcessingMessage(null);
                      }}
                      style={styles.dailyAiCancelButton}
                    >
                      <Text style={styles.dailyAiCancelText}>取消處理</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.dailyAiActionRow}>
                    <TouchableOpacity
                      style={[styles.dailyAiVoiceButton, dailyAiIsRecording && styles.dailyAiVoiceButtonRecording]}
                      onPress={() => { void handleDailyAiRecording(); }}
                    >
                      <Ionicons
                        name={dailyAiIsRecording ? 'stop-circle' : 'mic'}
                        size={21}
                        color={AppTheme.white}
                      />
                      <Text style={styles.dailyAiActionText}>
                        {dailyAiIsRecording ? '停止並分析' : '語音輸入'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.dailyAiAnalyzeButton,
                        (!dailyAiText.trim() || dailyAiIsRecording) && styles.dailyAiButtonDisabled,
                      ]}
                      onPress={() => { void handleDailyAiAnalyze(); }}
                      disabled={!dailyAiText.trim() || dailyAiIsRecording}
                    >
                      <Ionicons name="sparkles" size={19} color={AppTheme.white} />
                      <Text style={styles.dailyAiActionText}>AI 分析並填入</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </KeyboardAvoidingView>
          </Modal>

          <Modal
            visible={dailyFastTargetId !== null}
            animationType="slide"
            transparent
            onRequestClose={() => setDailyFastTargetId(null)}
          >
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.dailyFastModalOverlay}
            >
              <View style={styles.dailyFastModalContent}>
                <View style={styles.dailyFastModalHeader}>
                  <Text style={styles.dailyFastModalTitle}>⚡ 快速輸入</Text>
                  <View style={styles.dailyFastModalActions}>
                    <TouchableOpacity
                      onPress={undoDailyFastText}
                      disabled={dailyFastHistory.length === 0}
                      style={{ opacity: dailyFastHistory.length > 0 ? 1 : 0.4, padding: 4 }}
                      accessibilityLabel="復原快速輸入"
                    >
                      <Ionicons name="arrow-undo" size={23} color={AppTheme.accentSoft} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setDailyFastTargetId(null)}
                      style={{ padding: 4 }}
                      accessibilityLabel="關閉快速輸入"
                    >
                      <Ionicons name="close" size={24} color={AppTheme.text} />
                    </TouchableOpacity>
                  </View>
                </View>
                <View style={styles.dailyFastPreview}>
                  <ClearableTextInput
                    style={styles.dailyFastPreviewInput}
                    value={dailyFastText}
                    onChangeText={(value) => {
                      if (!dailyFastTargetId) return;
                      setDailyFastHistory((history) => [...history, dailyFastText]);
                      setDailyFastText(value);
                      applyDailyFastText(dailyFastTargetId, value);
                    }}
                    multiline
                    placeholder="點選下方標籤快速輸入..."
                    placeholderTextColor={AppTheme.textMuted}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FastInputPanel
                    siteCategories={dailySiteCategories}
                    onAppend={appendDailyFastText}
                    onToggleCategory={(categoryId) => {
                      setDailySiteCategories((categories) =>
                        categories.map((category) =>
                          category.id === categoryId
                            ? { ...category, visible: category.visible === false }
                            : category
                        )
                      );
                    }}
                    onUpdateCategories={setDailySiteCategories}
                    currentText={dailyFastText}
                    reportDate={dailyReportDate}
                    onSelectDate={handleDailyReportDate}
                    projectName=""
                    onSelectProject={() => {}}
                    defaultFloor="12"
                    rememberLastFloor
                  />
                </View>
              </View>
            </KeyboardAvoidingView>
          </Modal>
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
  dailyAiModalOverlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
  },
  dailyAiModalContent: {
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 28,
    maxHeight: '90%',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
  },
  dailyAiModalHeader: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  dailyAiTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  dailyAiIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#596bb0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dailyAiIconText: {
    color: AppTheme.white,
    fontSize: 14,
    fontWeight: '800',
  },
  dailyAiModalTitle: {
    color: AppTheme.text,
    fontSize: 18,
    fontWeight: '800',
  },
  dailyAiModalSubtitle: {
    color: AppTheme.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  dailyAiCloseButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: AppTheme.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dailyAiSectionLabel: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 12,
    marginBottom: 8,
  },
  dailyAiModeRow: {
    flexDirection: 'row',
    gap: 9,
  },
  dailyAiModeButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 9,
  },
  dailyAiModeButtonActive: {
    backgroundColor: '#596bb0',
    borderColor: '#7183c8',
  },
  dailyAiModeText: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  dailyAiModeTextActive: {
    color: AppTheme.white,
  },
  dailyAiInput: {
    minHeight: 156,
    maxHeight: 230,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    lineHeight: 22,
  },
  dailyAiInputFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 7,
  },
  dailyAiHint: {
    flex: 1,
    color: AppTheme.textMuted,
    fontSize: 11,
  },
  dailyAiCount: {
    color: AppTheme.textDim,
    fontSize: 11,
  },
  dailyAiActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  dailyAiVoiceButton: {
    flex: 0.85,
    minHeight: 50,
    borderRadius: 13,
    backgroundColor: AppTheme.accentDeep,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 10,
  },
  dailyAiVoiceButtonRecording: {
    backgroundColor: AppTheme.error,
  },
  dailyAiAnalyzeButton: {
    flex: 1.15,
    minHeight: 50,
    borderRadius: 13,
    backgroundColor: '#596bb0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 10,
  },
  dailyAiButtonDisabled: {
    opacity: 0.4,
  },
  dailyAiActionText: {
    color: AppTheme.white,
    fontSize: 14,
    fontWeight: '800',
  },
  dailyAiProcessingCard: {
    minHeight: 66,
    marginTop: 18,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(113,131,200,0.45)',
    backgroundColor: 'rgba(89,107,176,0.14)',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  dailyAiProcessingStatus: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  dailyAiProcessingText: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 13,
    fontWeight: '600',
  },
  dailyAiCancelButton: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: AppTheme.elevated,
  },
  dailyAiCancelText: {
    color: AppTheme.dangerBright,
    fontSize: 12,
    fontWeight: '700',
  },
  dailyFastModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  dailyFastModalContent: {
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '90%',
    minHeight: '68%',
    paddingBottom: 20,
  },
  dailyFastModalHeader: {
    minHeight: 54,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  dailyFastModalTitle: {
    color: AppTheme.text,
    fontSize: 17,
    fontWeight: '700',
  },
  dailyFastModalActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  dailyFastPreview: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  dailyFastPreviewInput: {
    minHeight: 72,
    textAlignVertical: 'top',
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    borderColor: AppTheme.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
  },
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

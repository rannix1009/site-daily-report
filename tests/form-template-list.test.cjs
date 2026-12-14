const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');

function load(name, dependencies) {
  const filename = path.resolve(__dirname, '../lib', name + '.ts');
  const loaded = new Module(filename, module);
  loaded.require = id => {
    if (Object.hasOwn(dependencies, id)) return dependencies[id];
    throw new Error('Unexpected dependency ' + id);
  };
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions }).outputText, filename);
  return loaded.exports;
}

function fixture() {
  const data = new Map([['dailyReportWorkLogV1', '{"draftWork":"保留這份草稿"}']]);
  const files = new Map();
  class File {
    constructor(...parts) { this.name = parts.join('/'); }
    get exists() { return files.has(this.name); }
    base64() { return Promise.resolve(files.get(this.name)); }
    write(source) { files.set(this.name, source); }
    delete() { files.delete(this.name); }
  }
  const storage = { getItem: async key => data.get(key) ?? null, setItem: async (key, value) => data.set(key, value) };
  const deps = { '@react-native-async-storage/async-storage': { default: storage } };
  const pdf = load('pdfTemplateStorage', { ...deps, 'react-native': { Platform: { OS: 'ios' } },
    'expo-file-system': { Directory: class { create() {} }, File, Paths: { document: 'document' } } });
  const list = load('formTemplateList', { ...deps, '@/lib/pdfTemplateStorage': pdf });
  return { data, files, pdf, list };
}

const documentPdf = 'JVBERi0xLjQK';
const first = { id: 'm0001-legacy', name: '既有範本', pages: 1, fieldCount: 1, fields: [{ quickValues: ['常用資料'] }] };
const second = { ...first, id: 'm0002-new', name: '新範本' };
const third = { ...first, id: 'm0003-new', name: '第三份' };

test('既有範本列在三個內建範本後，已排序清單的新範本仍會加在底部', async () => {
  const { list, pdf } = fixture();
  await Promise.all([pdf.savePdfTemplate(first, documentPdf), pdf.savePdfTemplate(second, documentPdf)]);
  const rows = await list.loadFormTemplateRows();
  assert.deepEqual(rows.map(row => row.id), ['dailyReport', 'entryExit', 'elevator', first.id, second.id]);
  await list.saveFormTemplateOrder([rows[3], ...rows.slice(0, 3), rows[4]]);
  await pdf.savePdfTemplate(first, undefined);
  await pdf.savePdfTemplate(third, documentPdf);
  assert.deepEqual((await list.loadFormTemplateRows()).map(row => row.id),
    [first.id, 'dailyReport', 'entryExit', 'elevator', second.id, third.id]);
});

test('改名保留 PDF 與欄位，刪除已匯入範本和從清單移除內建範本各自保存', async () => {
  const { data, files, pdf, list } = fixture();
  await pdf.savePdfTemplate(first, documentPdf);
  const rows = await list.loadFormTemplateRows();
  await list.renameFormTemplate(rows[0], '我的日誌');
  await list.renameFormTemplate(rows[3], '新的名稱');
  const renamed = await list.loadFormTemplateRows();
  assert.deepEqual(renamed.map(row => row.name), ['我的日誌', '材料/機具 進、出場申請單', '施工電梯使用申請單', '新的名稱']);
  assert.deepEqual(await pdf.loadPdfTemplate(first.id), { source: documentPdf, template: { ...first, name: '新的名稱' } });
  await list.removeFormTemplate(renamed[0]);
  await list.removeFormTemplate(renamed[3]);
  assert.deepEqual((await list.loadFormTemplateRows()).map(row => row.id), ['entryExit', 'elevator']);
  assert.equal(data.get('dailyReportWorkLogV1'), '{"draftWork":"保留這份草稿"}');
  assert.equal(files.size, 0);
  await assert.rejects(pdf.savePdfTemplate(first, undefined), /原始 PDF/);
});

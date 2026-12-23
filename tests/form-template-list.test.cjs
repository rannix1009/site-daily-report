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
  const deps = { '@/lib/projectStorage': { default: storage, siteSuffix: () => '' } };
  const pdf = load('pdfTemplateStorage', { ...deps, 'react-native': { Platform: { OS: 'ios' } },
    'expo-file-system': { Directory: class { create() {} }, File, Paths: { document: 'document' } } });
  const list = load('formTemplateList', { ...deps, '@/lib/pdfTemplateStorage': pdf });
  return { data, files, pdf, list };
}

const documentPdf = 'JVBERi0xLjQK';
const first = { id: 'm0001-legacy', name: '既有範本', pages: 1, fieldCount: 1, fields: [{ quickValues: ['常用資料'] }] };
const second = { ...first, id: 'm0002-new', name: '新範本' };
const third = { ...first, id: 'm0003-new', name: '第三份' };

test('只列出自己匯入的表單；舊排序裡的內建表單自動略過，新範本加在底部', async () => {
  const { data, list, pdf } = fixture();
  data.set('formTemplateList_v1', JSON.stringify({ order: ['builtIn:dailyReport', 'builtIn:entryExit'], hidden: ['elevator'], names: { dailyReport: '我的日誌' } }));
  await Promise.all([pdf.savePdfTemplate(first, documentPdf), pdf.savePdfTemplate(second, documentPdf)]);
  const rows = await list.loadFormTemplateRows();
  assert.deepEqual(rows.map(row => row.id), [first.id, second.id]);
  assert.ok(rows.every(row => row.kind === 'pdf'));
  await list.saveFormTemplateOrder([rows[1], rows[0]]);
  await pdf.savePdfTemplate(third, documentPdf);
  assert.deepEqual((await list.loadFormTemplateRows()).map(row => row.id), [second.id, first.id, third.id]);
});

test('改名保留 PDF 與欄位，刪除會移除底稿，其他資料不受影響', async () => {
  const { data, files, pdf, list } = fixture();
  await pdf.savePdfTemplate(first, documentPdf);
  const [row] = await list.loadFormTemplateRows();
  await assert.rejects(list.renameFormTemplate(row, '  '), /1 到 80/);
  await list.renameFormTemplate(row, '新的名稱');
  const [renamed] = await list.loadFormTemplateRows();
  assert.equal(renamed.name, '新的名稱');
  assert.deepEqual(await pdf.loadPdfTemplate(first.id), { source: documentPdf, template: { ...first, name: '新的名稱' } });
  await list.removeFormTemplate(renamed);
  assert.deepEqual(await list.loadFormTemplateRows(), []);
  assert.equal(data.get('dailyReportWorkLogV1'), '{\"draftWork\":\"保留這份草稿\"}');
  assert.equal(files.size, 0);
  await assert.rejects(pdf.savePdfTemplate(first, undefined), /原始 PDF/);
});

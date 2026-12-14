/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext, Script } = require('node:vm');
const { crc32 } = require('node:zlib');
const { Buffer } = require('node:buffer');
const ts = require('typescript');

const code = name => readFileSync(join(__dirname, '../assets/capture/' + name + '.txt'), 'utf8');
const G = runInNewContext(code('geometry') + '\nCaptureGeometry', { Blob });
const approx = (x, y) => assert.ok(Math.abs(x - y) < 1e-7);
const vendors = ['fflate-0.8.2','jpeg-js-0.4.4'];
test('擷取工具及離線編碼器可以一起載入', () => {
  new Script([...vendors,'geometry','render','tiles','batch','studio'].map(code).join('\n;\n'));
});
test('使用者原圖 3660 × 5164 可保留 150、300、600 PPI，超限與指定上限才縮小', () => {
  const rect = G.bounds(3660 * 72 / 150, 5164 * 72 / 150);
  for (const ppi of [150,300,600]) {
    const p = G.outputPlan(rect, true, ppi);
    assert.equal(p.width, 3660 * ppi / 150);
    assert.equal(p.height, 5164 * ppi / 150);
    assert.ok(p.tiled && !p.tooLarge);
  }
  assert.ok(G.outputPlan(rect, true, 1200).tooLarge);
  for (const i of [0,1,2,3]) {
    const p = G.outputPlan(rect, true, 1200, true, i);
    assert.ok(!p.tooLarge && p.width * p.height <= G.tiers[i].pixels);
    assert.ok(Math.abs(p.height * rect.w / rect.h - p.width) < 1);
  }
  assert.ok(G.outputPlan(G.bounds(40000,32),false,150).tooLarge);
  assert.ok(!G.outputPlan(G.bounds(40000,32),false,150,true).tooLarge);
});
test('框選與雙指縮放維持文件座標，反向框選、拖移不超出頁面', () => {
  const page = G.bounds(432, 612), frame = G.bounds(360, 490);
  const first = G.fit(page, frame);
  const point = { x: 160, y: 186 };
  const pivot = G.pagePoint(point, first);
  const zoom = G.position(page, frame, first.scale * 4, pivot, point);
  const after = G.projected(pivot, zoom);
  approx(after.x, point.x);
  approx(after.y, point.y);
  const rect = G.box({ x: 155, y: 104 }, { x: 11, y: 32 });
  assert.equal(rect.w, 144);
  assert.equal(rect.h, 72);
  const moved = G.shift(rect, { x: -22, y: 900 }, page);
  assert.equal(moved.x, 0);
  assert.equal(moved.y + moved.h, 612);
  const visible = G.visible(zoom, frame, page);
  for (const corner of G.corners(visible)) assert.ok(G.inside(corner, page));
});
test('PDF 使用實體尺寸重繪，照片保留原始像素，過大必須主動選擇縮小', () => {
  for (const ppi of [150, 300, 600, 1200]) {
    const plan = G.outputPlan(G.bounds(72, 144), true, ppi);
    assert.equal(plan.width, ppi);
    assert.equal(plan.height, ppi * 2);
    assert.equal(plan.paperWidth, 72);
    const photo = G.outputPlan(G.bounds(1440, 2000), false, ppi);
    assert.equal(photo.width, 1440);
    assert.equal(photo.paperHeight, 2000 * 72 / ppi);
  }
  const huge = G.bounds(2384, 3370);
  assert.ok(G.outputPlan(huge, true, 1200).tooLarge);
  const adjusted = G.outputPlan(huge, true, 1200, true);
  assert.ok(!adjusted.tooLarge && adjusted.ppi === 454);
  const standard = G.outputPlan(huge, true, 1200, true, 0);
  assert.ok(!standard.tooLarge && standard.ppi < 150);
  assert.equal(adjusted.paperHeight, 3370);
  assert.throws(() => G.outputPlan(G.bounds(0, 120), true, 300));
});
test('PNG 寫入 pHYs 與正確 CRC，JPG 更新 JFIF，避免重複密度標籤', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const density = async (bytes, type, ppi) => Buffer.from(await G.setDensity(bytes, type, ppi).arrayBuffer());
  const one = await density(png, 'png', 300);
  const two = await density(one, 'png', 1200);
  const pos = two.indexOf('pHYs');
  assert.equal(pos, 37);
  assert.equal(two.length, png.length + 21);
  assert.equal(two.readUInt32BE(pos + 4), 47244);
  assert.equal(two.readUInt32BE(pos + 8), 47244);
  assert.equal(two[pos + 12], 1);
  assert.equal(crc32(two.subarray(pos, pos + 13)), two.readUInt32BE(pos + 13));
  assert.ok(two.subarray(54).equals(png.subarray(33)));
  const jpg = await density(Buffer.from([255,216,255,225,0,2,255,217]), 'jpg', 600);
  const updated = await density(jpg, 'jpg', 150);
  assert.equal(updated.length, 26);
  assert.equal(updated[13], 1);
  assert.equal(updated.readUInt16BE(14), 150);
  assert.equal(updated.readUInt16BE(16), 150);
});

test('手機檔案橋接分段讀寫、阻擋殘缺或錯誤類型，僅清理自行建立的輸出', async () => {
  const original = Buffer.alloc(423000, 17);
  const files = new Map([['original', original]]);
  const saved = [];
  class File {
    constructor(path, name) { this.uri = name || path; }
    create() { files.set(this.uri, Buffer.alloc(0)); }
    get size() { return files.get(this.uri).length; }
    get exists() { return files.has(this.uri); }
    delete() { files.delete(this.uri); }
    open() {
      let at = 0;
      return {
        readBytes: size => files.get(this.uri).subarray(at, at += size),
        writeBytes: bytes => files.set(this.uri, Buffer.concat([files.get(this.uri), bytes])),
        close() {},
      };
    }
  }
  const imports = {
    'base64-js': require('base64-js'),
    'expo-file-system': { File, Paths: { cache: 'cache' } },
    'expo-document-picker': { getDocumentAsync: async () => ({ assets: [{ uri: 'original', name: 'drawing.pdf' }] }) },
    'expo-sharing': { isAvailableAsync: async () => true, shareAsync: async uri => saved.push(files.get(uri)) },
    './photoLibrary': { requestPhotoLibraryWritePermissionAsync: async () => true, savePhotoToLibraryAsync: async uri => saved.push(files.get(uri)) },
  };
  const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/captureFiles.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  runInNewContext(outputText, { exports, require: name => imports[name] });
  const { handle, dispose } = exports.createCaptureFiles();
  assert.equal((await handle({ action: 'file' })).size, original.length);
  const read = async () => Buffer.from(await handle({ action: 'read' }), 'base64');
  assert.ok(Buffer.concat([await read(), await read()]).equals(original));
  await handle({ action: 'reset' });
  await handle({action:'checkPhotos'});
  await handle({action:'beginStream',format:'zip'});
  const zip = Buffer.from([80,75,3,4,20,0,8,0]);
  await handle({action:'write',body:zip.toString('base64')});
  await handle({action:'share',size:zip.length});
  assert.ok(saved.pop().equals(zip));
  await handle({ action: 'begin', format: 'png', size: 123 });
  await assert.rejects(handle({ action: 'write', body: 'JVBERi0x' }));
  await assert.rejects(handle({ action: 'save' }));
  for (const [format, action, signature] of [['png','save','iVBORw0KGgo='], ['pdf','share','JVBERi0x'], ['jpg','share','/9j/']]) {
    const data = Buffer.concat([Buffer.from(signature, 'base64'), original]);
    await handle({ action: 'begin', format, size: data.length });
    for (let i = 0; i < data.length; i += 384 * 1024) {
      await handle({ action: 'write', body: data.subarray(i, i + 384 * 1024).toString('base64') });
    }
    await handle({ action });
    assert.ok(saved.pop().equals(data));
  }
  await handle({action:'beginStream',format:'png'});
  const header = Buffer.from('iVBORw0KGgo=', 'base64');
  await handle({action:'write',body:header.toString('base64')});
  await assert.rejects(handle({action:'save'}));
  await assert.rejects(handle({action:'save',size:20}));
  await handle({action:'save',size:header.length});
  assert.ok(saved.pop().equals(header));
  await handle({action:'beginStream',format:'jpg'});
  await handle({action:'write',body:'/9j/'});
  await handle({action:'reset'});
  assert.equal(files.size,1);
  dispose();
  assert.equal(files.size, 1);
  assert.equal(files.get('original'), original);
});

test('分塊 PNG 與 PDF 逐列還原，跨縫與最後一列像素完整，JPG 分段並可取消', async () => {
  const {inflateSync} = require('node:zlib');
  const {TextEncoder} = require('node:util');
  const ctx = {CaptureGeometry:G, TextEncoder, Uint8Array, setTimeout: fn => fn()};
  ctx.self = ctx;
  let live = 0, tiles = 0;
  ctx.CaptureRender = {
    async region(_, area, {width,height}) {
      assert.ok(width <= 3080 && height <= 776);
      assert.equal(++live, 1);
      tiles++;
      return {getContext: () => ({getImageData(x,y,w,h) {
        const data = new Uint8Array(w*h*4);
        for(let row=0, i=0; row<h; row++) for(let col=0; col<w; col++){
          data[i++] = area.x + x + col;
          data[i++] = area.y + y + row;
          data[i++] = 128;
          data[i++] = 255;
        }
        return {data};
      }})};
    },
    release() { live--; },
  };
  const T = runInNewContext([...vendors,'tiles'].map(code).join('\n;\n') + '\nCaptureTiles',ctx);
  const rect = {x:130,y:27,w:3101,h:861};
  const plan = G.outputPlan(rect,false,600);
  async function build(format, abort=false) {
    const pieces = [];
    let fraction = 0;
    await T.stream({}, rect, [], plan, format, b => pieces.push(Buffer.from(b)), f => {fraction=f;},
      () => { if(abort && fraction>0) throw Error('stop'); });
    assert.equal(fraction,1);
    return Buffer.concat(pieces);
  }
  const png = await build('png');
  const idat = [];
  for(let pos=8;pos<png.length;) {
    const len = png.readUInt32BE(pos);
    if(png.toString('ascii',pos+4,pos+8)==='IDAT') idat.push(png.subarray(pos+8,pos+8+len));
    assert.equal(crc32(png.subarray(pos+4,pos+8+len)),png.readUInt32BE(pos+8+len));
    pos+=12+len;
  }
  const pdf = await build('pdf');
  const start = pdf.indexOf('stream\n',pdf.indexOf('/FlateDecode'))+7;
  const size = Number(pdf.toString('latin1').match(/6 0 obj\n(\d+)/)[1]);
  for (const [bytes, skip] of [[inflateSync(Buffer.concat(idat)),1],[inflateSync(pdf.subarray(start,start+size)),0]]) {
    assert.equal(bytes.length,(rect.w*3+skip)*rect.h);
    for(const y of [0,415,416,417,860]) for(const x of [0,3071,3072,3100]) {
      const pos=y*(rect.w*3+skip)+skip+x*3;
      assert.deepEqual([...bytes.subarray(pos,pos+3)],[(x+rect.x)%256,(y+rect.y)%256,128]);
    }
  }
  const jpg = await build('jpg');
  const sof = jpg.indexOf(Buffer.from([255,192]));
  assert.equal(jpg.readUInt16BE(sof+5),rect.h);
  assert.equal(jpg.readUInt16BE(sof+7),rect.w);
  assert.equal(jpg.readUInt16BE(14),600);
  assert.ok(jpg.includes(Buffer.from([255,208])));
  assert.equal(jpg.readUInt16BE(jpg.length-2),0xffd9);
  await assert.rejects(build('png',true),/stop/);
  assert.ok(tiles>12 && live===0);
});

test('整份 PDF 逐頁轉換含橫直頁，ZIP 依頁碼排列，支援取消、續存與超大頁縮放', async () => {
  const {TextEncoder,TextDecoder} = require('node:util');
  const opened = [], released = [], photos = [], archive = [], done = [];
  const doc = {
    count: 3,
    async at(n) {
      opened.push(n);
      return {...G.bounds(...[[72,144],[144,72],[3500,6000]][n-1]),pdf:true,n,
        pdfPage:{cleanup:()=>released.push(n)}};
    },
  };
  const ctx = {TextEncoder,TextDecoder,Uint8Array,CaptureGeometry:G,CaptureTiles:{
    async stream(page,rect,marks,plan,format,write,progress,check) {
      assert.equal(rect.x,0);
      assert.equal(rect.w,page.w);
      assert.equal(rect.h,page.h);
      assert.equal(marks[0],page.n);
      if (page.n===1) assert.equal(plan.width,300);
      if (page.n===2) assert.equal(plan.height,300);
      if (page.n===3) assert.ok(plan.ppi<300 && !plan.tooLarge);
      await write(Uint8Array.of(page.n));
      progress(.5);
      check();
      await write(Uint8Array.of(42));
    },
  }};
  ctx.self = ctx;
  const api = runInNewContext(code(vendors[0])+'\n;'+code('batch')+'\n;CaptureBatch',ctx);
  const settings = {format:'png',ppi:300,fit:true};
  const io = {
    check:()=>{},progress:()=>{},marks:n=>[n],
    complete:(n,reduced)=>done.push([n,reduced]),
    archive: b=>archive.push(Buffer.from(b)),
    photo: async n=>({write:()=>{},finish:()=>photos.push(n)}),
  };
  await api.convert(doc,settings,io);
  assert.deepEqual(opened,released);
  assert.deepEqual(done,[[1,false],[2,false],[3,true]]);
  const files = ctx.fflate.unzipSync(Buffer.concat(archive));
  assert.deepEqual(Object.keys(files),['page-001.png','page-002.png','page-003.png']);
  assert.deepEqual([...files['page-002.png']],[2,42]);
  assert.equal(photos.length,0);
  let cancel = false;
  await assert.rejects(api.convert(doc,settings,{...io, archive:null,
    progress:(n,f)=>{cancel=n===2 && f>0;},check:()=>{if(cancel)throw Error('cancel');}}),/cancel/);
  assert.deepEqual(photos,[1]);
  assert.deepEqual(opened,released);
  await api.convert(doc,{...settings,first:2,format:'jpg'},{...io,archive:null});
  assert.deepEqual(photos,[1,2,3]);
  await assert.rejects(api.convert(doc,{...settings,fit:false,first:3},io),/上限/);
  assert.deepEqual(opened,released);
});

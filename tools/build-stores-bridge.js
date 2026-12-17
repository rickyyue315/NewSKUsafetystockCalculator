// 由 stores-template.csv 生成 stores-template.js（供 index.html 以 file:// 開啟時讀取店鋪名單）
// 用法：node tools/build-stores-bridge.js（或雙擊根目錄的 sync-stores.bat）
// 說明：HTTP(S) 開啟（GitHub Pages／本機伺服器）時 index.html 會直接 fetch stores-template.csv，
//       無須本檔；只有 file:// 雙擊開啟時瀏覽器會封鎖讀取本機 CSV，才需要靠這個 <script> 版本。

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const csvPath = path.join(rootDir, 'stores-template.csv');
const outPath = path.join(rootDir, 'stores-template.js');

if (!fs.existsSync(csvPath)) {
    console.error('❌ 找不到 stores-template.csv：' + csvPath);
    process.exit(1);
}

// 去掉 UTF-8 BOM；CSV 內容原樣嵌入 JS 字串，解析交給 app.js 的 parseStoresCsvText（與手動上載同一套驗證）
const csvText = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');

if (!csvText.trim()) {
    console.error('❌ stores-template.csv 是空的');
    process.exit(1);
}

// 粗略計算資料行數（扣除標題及空白行）僅作提示
const dataRows = csvText.split(/\r?\n/).filter(line => line.trim() !== '').length - 1;

const output = [
    '// ⚠️ 自動生成檔：由 stores-template.csv 轉換而成，請勿手動編輯。',
    '// 用途：以 file:// 直接開啟 index.html 時無法 fetch 本機 CSV，改由本檔提供同一份店鋪名單。',
    '// 更新方法：修改 stores-template.csv 後執行 sync-stores.bat（或 node tools/build-stores-bridge.js）。',
    'window.STORES_TEMPLATE_CSV = ' + JSON.stringify(csvText) + ';',
    ''
].join('\n');

fs.writeFileSync(outPath, output, 'utf8');
console.log(`✅ 已生成 stores-template.js（${dataRows} 間店鋪）`);

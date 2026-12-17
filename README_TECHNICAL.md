# Safety Stock 計算器 — 技術文件

> **文件狀態**：本文件為新撰寫的技術文件草稿，**沒有覆寫**根目錄既有的 `README.md`。
> 文中以 `<待補：…>` 標示的指令、路徑與網址尚未定案，請由維護者補上後再對外發佈。

---

## 1. 專案用途

本專案是一個**純前端（無後端）**的 Safety Stock（安全庫存）計算與分貨輔助工具，讓使用者可以在瀏覽器中完成店鋪篩選、安全庫存查表／加權計算、目標總量推算，以及 CSV／Excel 匯出。

主要用途：

- 依「區域 × 級別 × 店舖類型 × 貨場面積」的對照表，查出每間店鋪對應的 Safety Stock。
- 以權重模型快速產生整張對照表，或依指定目標總量等比例縮放。
- 依「單一 SKU 月銷量」與「安全庫存天數」推算目標總量。
- 篩選店鋪（區域、級別、面積、類型、OM、店舖組別、需特別關注），批次選取後計算。
- 匯出 CSV、Excel（含公式版）、快速報表 Excel，以及設定 JSON 匯入／匯出。
- 所有操作狀態儲存在瀏覽器 `localStorage`，不需要帳號或伺服器。

目前資料規模與版本（以 `config.js` 為準）：

| 項目 | 內容 |
|------|------|
| 店鋪數 | 94 間（香港 85、澳門 9） |
| 營運經理（OM） | 7 位（Ivy、Queenie、Candy、Violet、Hippo、Eva、Windy） |
| 計算模式 | 3 種（模式 1／2／3） |
| 應用版本 | `v1.5.2`（`APP_BUILD_DATE = 2026-11-02`） |

技術形態：

- HTML + CSS + 原生 JavaScript，**沒有框架、沒有建置流程、沒有後端**。
- 業務資料的單一真實來源是 `config.js`；執行時狀態存於瀏覽器 `localStorage`。
- Excel 匯出依賴 CDN 載入的 SheetJS；字體依賴 Google Fonts（兩者皆需網路）。

**適用**：店鋪安全庫存試算、分貨前的情境模擬、快速產出 Excel 報表。
**不適用**：需要多人協作、權限控管、稽核紀錄、中央資料庫或即時同步的正式 ERP 場景（見第 7 節）。

---

## 2. 安裝步驟

### 2.1 前置需求

| 項目 | 要求 | 說明 |
|------|------|------|
| 瀏覽器 | 支援現代 JavaScript 的瀏覽器 | 需支援 `crypto.subtle`、`FileReader`、`Blob`、`Intl` |
| 網路 | 需要（Excel 匯出與字體） | SheetJS 由 CDN 載入；離線時 Excel 匯出會退回 CSV |
| Node.js／npm | 不需要 | 專案沒有 `dependencies`，`package.json` 的 `scripts` 為空 |
| Python／其他伺服器 | 非必要 | 僅在需要固定網址或部署時使用 |

### 2.2 取得專案

- 取得方式：`<待補：git clone／下載 ZIP／內部共用路徑>`
- 專案根目錄：`<待補：實際落地路徑>`

### 2.3 安裝依賴

**沒有安裝步驟。** 本專案不需要執行套件安裝，也沒有 build 產物；所有前端檔案即為執行檔。

需要一起保留的檔案至少包括：

```text
index.html
styles.css
config.js
app.js
```

`advanced.js` 雖然存在，但目前沒有被 `index.html` 載入（見第 7 節）。

### 2.4 安裝後驗證

1. 以瀏覽器開啟 `index.html`。
2. 頁尾應顯示 `v1.5.2`（由 `APP_VERSION` 渲染）。
3. 打開開發者工具 Console，確認沒有載入錯誤。
4. 隨便勾選一間店鋪，確認「已選」數量與 Safety Stock 數值有更新。

---

## 3. 運行方式

### 3.1 方式 A：直接開檔（零安裝）

直接用瀏覽器開啟專案根目錄的 `index.html`。這種方式不需要任何指令或伺服器，適合單機試算與驗證。

限制：網址會是本機檔案路徑；若瀏覽器或組織政策封鎖 CDN，Excel 匯出與雲端字體會受影響。

### 3.2 方式 B：靜態伺服器／靜態託管

若需要固定網址、分享給他人或部署上線，請用靜態檔案伺服器提供整個專案目錄（不可只部署 `index.html`）。

- 本機啟動指令：`<待補：啟動指令>`
- 本機網址：`<待補：http://localhost:…>`
- 部署平台：`<待補：平台名稱>`
- 正式網址：`<待補：正式 URL>`
- 部署目錄／發佈分支：`<待補：路徑或分支>`

補充：倉庫內已有一個 `zeabur.json`，內容為 `{"type": "static", "output_dir": "./", "build": null}`，代表「靜態輸出、根目錄即發佈目錄、無 build」。實際是否使用該平台、以及對應網址，仍以 `<待補>` 為準。

### 3.3 前端載入順序

`index.html` 底部的載入順序固定為：

```text
config.js  →  app.js  →  SheetJS CDN（xlsx.full.min.js）
```

`config.js` 必須先於 `app.js` 載入；調整順序會導致 `STORES_CONFIG`、`SAFETY_STOCK_MATRIX` 等常數未定義。

### 3.4 版本更新

本專案沒有自動版本機制。發佈前需手動修改 `config.js` 的 `APP_VERSION` 與 `APP_BUILD_DATE`，重新整理頁面後頁尾會顯示新版本。

---

## 4. 使用示例

以下步驟均對應目前 UI 的實際按鈕與行為。

### 範例 1：基本計算（模式 1）

1. 在「🧭 計算模式」選擇 **模式 1：級別 / 類別 / 面積**。
2. 用篩選列選擇區域（香港／澳門）、級別（A/B/C/D）、面積（XL/L/M/S/XS）、類型（T/M/L）、OM 或店舖組別（HA/HB/HC/HD）。
3. 勾選要計算的店鋪，或按「全選」。
4. 確認「⚡ 自動計算」已勾選，數值會即時更新；也可按「🔢 計算 Safety Stock」手動重算。
5. 按「📥 匯出 CSV」或「📊 匯出 Excel」下載結果。

### 範例 2：由月銷量推算目標總量

在權重面板輸入：

- 單一 SKU 月銷量：`300`
- 安全庫存天數：`7`

程式計算方式為：

```text
目標總量 = round(月銷量 ÷ 30 × 安全庫存天數)
         = round(300 ÷ 30 × 7)
         = 70
```

計算結果會寫入「目標總量」欄位；此時該欄位為唯讀。若清空月銷量，目標總量可改為手動輸入。

### 範例 3：套用權重並產生對照表

權重公式（`calculateSafetyStockWithWeights()`）：

```text
Safety Stock = 基礎值 + (Class 權重 × Size 權重 × Type 權重 × 區域係數)
```

以預設值計算「香港、A 級、T 類型、XL 面積」：

```text
2 + (2.2 × 7.22 × 1.23 × 1.0) = 21.54 → Math.round → 22
```

操作方式：在權重面板調整數值或選擇模板（目前／預設／平衡／保守／積極），按「套用權重」後，對照表會依目前模式重建。若已設定目標總量，矩陣會再按已選店鋪（未選則全部店鋪）等比例縮放。

### 範例 4：匯出與匯入

| 功能 | 入口 | 產出／格式 |
|------|------|------------|
| 匯出 CSV | 計算器頁「📥 匯出 CSV」 | `safetystock_YYYYMMDD_HHMMSS.csv` |
| 匯出 Excel | 計算器頁「📊 匯出 Excel」 | `safetystock_YYYYMMDD_HHMMSS.xlsx`（店舖詳細清單／彙總表／OM彙總／對照表） |
| 匯出含公式 Excel | 「📊 匯出 Excel (含公式)」 | `safetystock_formulas_YYYYMMDD_HHMMSS.xlsx` |
| 匯出配置 | 管理區「💾 匯出配置」 | `safetystock_config_YYYYMMDD_HHMMSS.json` |
| 匯入配置 | 管理區「匯入配置」 | 讀取上述 JSON；需先解鎖管理區 |
| 快速報表 | 「📊 快速報表」分頁 | `SafetyStock_QuickReport_YYYYMMDD.xlsx`（店鋪詳細清單／類型彙總／OM彙總／對照表） |

檔名時間戳一律使用香港時區（`Asia/Hong_Kong`）。

### 範例 5：快速報表

1. 切到「📊 快速報表」分頁。
2. 用 HK／MO／需特別關注／OM 篩選。
3. 勾選要輸出的店鋪（可全選）。
4. 按「📊 匯出 Excel」。未勾選任何可見店鋪時，按鈕不會產出檔案，並會提示先勾選。

### 範例 6：批次更新店鋪名單（CSV）

**推薦做法：直接更新 `stores-template.csv`。** 啟動時依開啟方式自動載入（見 `loadStoresAtStartup()`／`loadStoresFromCsvFile()`／`loadStoresFromBridge()`）：

- **以網址開啟（GitHub Pages／本機伺服器）**：`index.html` 載入時 `fetch('stores-template.csv?v=<時間戳>', { cache: 'no-store' })`，解析成功即以 CSV 內容覆寫 `STORES_CONFIG.stores`，無須改 `config.js`。經管理區上載 CSV 亦可即時覆蓋，但重新載入後仍以檔案為準。
- **以 `file://` 雙擊開啟**：瀏覽器會封鎖讀取本機 CSV，故 `index.html` 以 `<script src="stores-template.js">` 載入由 CSV 生成的同一份名單（`window.STORES_TEMPLATE_CSV`）。更新 CSV 後執行 `sync-stores.bat`（或 `node tools/build-stores-bridge.js`）重新生成。
- **全部失敗**（檔案缺失／格式有誤／找不到 `stores-template.js`）：退回 `config.js` 內置名單，並在管理區及 Console 提示。
- 「🔧 店鋪名單管理」會顯示目前名單來源（`stores-template.csv` 自動載入／`stores-template.js`／退回 `config.js`／手動上載）。

亦可沿用管理區上載：

1. 展開「🔧 店鋪名單管理」，查看「店鋪名單來源」指示，輸入管理員密碼解鎖。
2. 下載 CSV 範本，或直接使用 `stores-template.csv`。
3. 欄位固定為：

```text
Site,Shop,Regional,Class 1,Class 2,Size,OM,Type,需特別關注
```

4. 上載 CSV。必填欄位為 `Site`、`Shop`、`Regional`、`Class`、`Size`；`Regional` 只接受 `HK`／`MO`，`Class` 只接受 `A`／`B`／`C`／`D`，`Size` 只接受 `XL`／`L`／`M`／`S`／`XS`（`TBC` 會自動轉為 `M`）。`OM`、`Type` 可留空，`Type` 留空時預設為 `M`。
5. 匯入成功後，名單會即時重建並寫入 `localStorage`；但重新載入頁面後仍以 `stores-template.csv` 檔案內容為準（檔案與上載內容不同時會自動切回檔案版本）。

CSV 以 UTF-8 讀取（自動去除 BOM）；若用 Excel 另存為 Big5 等編碼，中文可能出現亂碼。檔案需隨網站一併發佈（`.gitignore` 已加 `!stores-template.csv` 例外納入版控）。

---

## 5. 關鍵配置說明

### 5.1 檔案職責

| 檔案 | 職責 | 何時修改 |
|------|------|----------|
| `index.html` | 頁面骨架、分頁、表單與按鈕 | 新增 UI 區塊或欄位 |
| `styles.css` | 版面、主題變數、響應式樣式 | 調整視覺或列印樣式 |
| `config.js` | 店鋪後備清單、對照表、權重、主題、版本號 | 對照表／權重／主題改這裡；店鋪名單優先改 `stores-template.csv` |
| `app.js` | `SafetyStockCalculator` 類別、計算流程、匯出／匯入、`localStorage`、啟動自動載入 `stores-template.csv` | 修改互動或計算邏輯 |
| `advanced.js` | 進階計算與分析模組 | 目前未被 `index.html` 載入 |
| `stores-template.csv` | 店鋪名單主檔（載入時自動讀取）＋ CSV 匯入範本 | **店鋪名單異動改這裡**；欄位或範例資料調整 |
| `stores-template.js` | 由 `stores-template.csv` 自動生成的 `<script>` 版名單（file:// 開啟時使用） | 不手改；改完 CSV 執行 `sync-stores.bat` 重新生成 |
| `sync-stores.bat`、`tools/build-stores-bridge.js` | CSV → `stores-template.js` 同步工具 | 一般不用改 |
| `package.json` | 專案中介資料 | 版本／描述調整；`scripts` 目前為空 |
| `zeabur.json` | 靜態部署描述 | 部署平台確定後調整 |

### 5.2 `config.js` 主要常數

| 常數 | 用途 | 備註 |
|------|------|------|
| `APP_VERSION` / `APP_BUILD_DATE` | 頁尾版本顯示 | 每次發佈前手動遞增 |
| `STORES_CONFIG.stores` | 店鋪主檔（載入時由 `stores-template.csv` 覆寫，此處為後備 95 間） | 每筆欄位見 5.3 |
| `SAFETY_STOCK_MATRIX` | 對照表，結構為 `[region][class][type][size]` | `region`：HK／MO；`class`：A–D；`type`：T／M／L；`size`：XL–XS |
| `WEIGHT_CONFIG` | 預設權重、基礎值、區域係數、銷售目標、天數、目標總量 | 預設 `baseValue: 2`、`HK: 1.0`、`MO: 1.22` |
| `WEIGHT_TEMPLATES` | 5 組權重模板：`current`、`default`、`balanced`、`conservative`、`aggressive` | 由 UI 的模板按鈕套用 |
| `AVAILABLE_THEMES` | 實際可切換的主題 | 目前只有 `sasa`、`minimal`、`dark` |
| `DEFAULT_THEME` | 預設主題 | `minimal` |
| `SPECIAL_ATTENTION_NOTE` | 「需特別關注」提示文字 | 滑鼠停留時顯示 |
| `SALE_STORE_NOTES` | 特賣場店鋪提示 | 目前只有 `HB41`（九龍城） |

### 5.3 店鋪物件欄位

```javascript
{
  Site: "HA02",        // 店鋪代號（唯一鍵）
  Shop: "駱克",         // 店鋪名稱
  Regional: "HK",      // HK／MO
  Class: "B",          // A／B／C／D
  Class2: "B2",        // 子級別（選填）
  Size: "S",           // XL／L／M／S／XS
  OM: "Ivy",           // 營運經理
  Type: "T",           // T 遊客／M 混合／L 本地
  SpecialAttention: true // 選填；需特別關注
}
```

`Site` 同時是個別店鋪自訂值的鍵（`customStoreStock`）。

### 5.4 三種計算模式

| 模式 | 參與維度 | 未參與維度的處理 |
|------|----------|------------------|
| 模式 1 | Class + Type + Size | 全部參與 |
| 模式 2 | Class + Size | Type 固定為 `M` |
| 模式 3 | Class + Type | Size 固定為 `M` |

模式 2／3 是「固定為 M」，不是「忽略該維度」；因此不同 Type（模式 2）或不同 Size（模式 3）的店鋪會共用同一格數值。

### 5.5 `localStorage` 鍵值

| 鍵 | 內容 | 何時寫入 |
|----|------|----------|
| `safetyStockCalculatorV2` | 自訂值、OM 範圍、已選店鋪、店鋪名單、主題、權重、三種模式的矩陣草稿、目前模式 | 每次狀態變更 |
| `safetyStockTheme` | 目前主題鍵 | 切換主題 |
| `safetyStockFontScale` | 字體縮放比例 | 使用 A−／A＋ |

清除 `safetyStockCalculatorV2` 會同時清除已選店鋪、自訂 Safety Stock、CSV 上載後的店鋪名單與矩陣草稿。

### 5.6 管理區權限

「店鋪名單管理」與「匯入配置」需要先輸入管理員密碼。驗證方式是在前端以 `SHA-256(password + '_sasa_admin_salt')` 與 `app.js` 內寫死的雜湊比對，成功後僅在本次頁面工作階段設定 `_adminVerified = true`。

這是**前端遮擋**，不是真正的權限控管：原始碼與雜湊都在瀏覽器中可讀，重新整理後也會重置。不可用它保護敏感資料。

---

## 6. 常見問題

**Q1：開啟 `index.html` 後畫面空白或沒有資料？**
先看 Console 是否有 `STORES_CONFIG is not defined` 之類的錯誤，確認 `config.js`、`app.js` 與 `index.html` 在同一層且載入順序正確。若只有樣式錯亂，通常是 `styles.css` 路徑不對。

**Q2：按「匯出 Excel」沒有下載檔案？**
Excel 匯出依賴 CDN 的 SheetJS。若 CDN 被組織網路或離線環境封鎖，程式會跳出提示，可選擇改用 CSV（Excel 可直接開啟）。CSV 不含公式與多工作表。

**Q3：改了 `config.js` 的店鋪資料，畫面還是舊的？**
程式會比對 `localStorage` 與 `config.js` 的店鋪指紋（Site／Shop／Regional／Class／Class2／Size／OM／Type／SpecialAttention），有差異會自動改用 `config.js`。若仍未更新，請強制重新整理，或清除 `safetyStockCalculatorV2` 後重開。

**Q4：用 CSV 上載店鋪後，怎樣回復 `config.js` 的原始名單？**
CSV 上載會把名單寫入 `localStorage` 並覆蓋執行中的 `STORES_CONFIG.stores`。要回復，請清除 `safetyStockCalculatorV2`（或整個網站的儲存資料）後重新載入。

**Q5：按「匯入配置」沒有反應？**
匯入配置位於管理區，必須先輸入管理員密碼解鎖；未解鎖時只會顯示提示，不會開啟檔案選擇器。

**Q6：個別店鋪的 Safety Stock 被改壞了，怎樣還原？**
勾選該店鋪後按「🔄 重設自訂值」，會清除 `customStoreStock` 並回到對照表值。此操作只影響已勾選的店鋪。

**Q7：明明改了參數，匯出的卻是舊數值？**
匯出前需要先完成重算。確認「⚡ 自動計算」已開啟，或手動按一次「🔢 計算 Safety Stock」。手動編輯對照表後，也要按「保存」讓草稿生效。

**Q8：為甚麼主題只有三個？**
`config.js` 定義了 7 組主題常數，但 `AVAILABLE_THEMES` 目前只註冊 `sasa`、`minimal`、`dark`。其餘主題需先加入 `AVAILABLE_THEMES` 才會出現在主題面板。

**Q9：CSV 上載後中文變亂碼？**
CSV 以 UTF-8 讀取。請用 UTF-8 儲存（範本含 BOM）；若從 Excel 另存為 Big5／ANSI，中文會亂碼。

**Q10：為甚麼打開檔案後字體或圖示與截圖不同？**
字體由 Google Fonts 載入（Inter、JetBrains Mono、Noto Sans TC）。網路受限時會回退到系統字體，不影響計算。

---

## 7. 已知限制

1. **沒有後端與資料庫。** 所有計算與資料都在瀏覽器內完成；關閉頁面後僅靠 `localStorage` 保存，換裝置、換瀏覽器或清除網站資料即消失，也沒有備份、版本歷史或多人協作。
2. **管理員密碼不是安全機制。** 密碼雜湊與驗證邏輯都在前端 `app.js`，可被檢視或繞過；只適合防止誤操作，不適合保護敏感資料。
3. **依賴 CDN。** Google Fonts 與 SheetJS 都從外部載入；離線或 CDN 被封鎖時，Excel 匯出會退回 CSV，字體會回退。
4. **`advanced.js` 目前未啟用。** 檔案存在，但 `index.html` 沒有載入，`app.js` 也沒有引用；其中的多公式、成本分析、季節性調整、統計與異常檢測不會出現在 UI。
5. **主題未全部啟用。** `config.js` 有 7 組主題定義，`AVAILABLE_THEMES` 只啟用 3 組（`sasa`、`minimal`、`dark`）。
6. **對照表存在無法被權重模型擬合的格。** 澳門 A 級 `XL/L = 32/30` 與 `M = 19` 之間有明顯斷崖；以現行乘法權重模型擬合時，該格殘差約 `-6`，整體 RMSE 約 `1.4`。`config.js` 已註明這是業務核定值，程式不應自行平滑。
7. **模式 2／3 會合併店鋪。** 未參與的維度固定為 `M`，因此不同 Type 或 Size 的店鋪可能得到同一格數值，報表上的「類型」也會隨模式改變。
8. **店鋪名單自動載入分兩種開啟方式。** 以 HTTP(S) 開啟（GitHub Pages／本機伺服器）時會直接 fetch `stores-template.csv`，更新 CSV 後重新發佈即生效；以 `file://` 雙擊開啟時 fetch 被瀏覽器封鎖，只能讀取由 CSV 生成的 `stores-template.js`（需先執行 `sync-stores.bat` 同步，否則維持舊名單），兩者皆無效時退回 `config.js` 內置名單。名單沒有連動外部主資料系統，線上版本更新 CSV 後仍需 push 重新發佈。
9. **CSV 與其生成檔需一併版控。** `.gitignore` 忽略 `*.csv`，已加 `!stores-template.csv` 例外，確保 `stores-template.csv` 連同 `stores-template.js` 隨網站發佈；其餘 CSV 與兩份 `.xlsx` 參考檔仍不在版控內。
10. **沒有自動化測試與建置流程。** `package.json` 的 `scripts` 為空，沒有測試、lint、bundler 或 CI 建置；正確性目前依靠手動驗證與 Console 診斷（`runDiagnostics()`）。
11. **`example-config.json` 是舊格式。** 它是早期示例（`parameters`、`selectedStores` 為索引陣列），與目前「匯出配置」產生的 JSON（`matrixDraft`、`customStoreStock`、`omScope` 等）不同；不要把它當成現行匯入格式。
12. **根目錄有殘留暫存檔。** `config.js.tmp.21272.1b0f9ec79a70` 沒有被任何頁面載入，但容易與正式 `config.js` 混淆，發佈前建議清理。
13. **Excel 大量資料由前端產生。** 匯出在瀏覽器內組裝活頁簿，店鋪與欄位越多，等待時間越長；沒有伺服器端分批或非同步匯出。

---

## 8. 待補清單

| 項目 | 出現位置 | 待補內容 |
|------|----------|----------|
| 取得專案方式 | 2.2 | git clone／下載 ZIP／內部路徑 |
| 專案根目錄 | 2.2 | 實際落地路徑 |
| 本機啟動指令 | 3.2 | 靜態伺服器指令 |
| 本機網址 | 3.2 | `http://localhost:…` |
| 部署平台 | 3.2 | 平台名稱 |
| 正式網址 | 3.2 | 對外 URL |
| 部署目錄／分支 | 3.2 | 路徑或分支名稱 |

補完後，建議同步檢查 `README.md`、`QUICK_START.md`、`DEPLOYMENT.md` 是否仍與實際情況一致。

---

**文件版本**：草稿（依 2026-11-02 的 `config.js` / `app.js` 現況整理）
**應用版本**：`v1.5.2`

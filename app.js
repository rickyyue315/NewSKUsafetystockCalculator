// ==================== 主應用程序 ====================
// Safety Stock Calculator - 根據 Excel 對照表重新設計

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// 需特別關注店鋪：資料來源為 stores-template.csv 的「需特別關注」欄位（config.js 的 SpecialAttention）
function isSpecialAttentionStore(store) {
    return !!(store && store.SpecialAttention);
}

// 「需特別關注」定義註解與特賣場提示均來自 config.js 全域常數
// （SPECIAL_ATTENTION_NOTE / SALE_STORE_NOTES，按 Site 識別，不受 CSV 上載影響）
function getSaleStoreNote(site) {
    const table = (typeof SALE_STORE_NOTES === 'object' && SALE_STORE_NOTES) ? SALE_STORE_NOTES : {};
    return (site && table[site]) ? table[site] : null;
}

function isBorderStore(site) {
    const list = (typeof BORDER_STORE_SITES !== 'undefined' && Array.isArray(BORDER_STORE_SITES)) ? BORDER_STORE_SITES : [];
    return Boolean(site && list.includes(site));
}

// 重點提示店舖（預設 HB87 / HC72 / HB41，於 config.js 設定）：
// 設定 Safety 或派貨前最好先向相關 OM 查詢確認
function isOmConsultStore(site) {
    const list = (typeof OM_CONSULT_REQUIRED_SITES !== 'undefined' && Array.isArray(OM_CONSULT_REQUIRED_SITES)) ? OM_CONSULT_REQUIRED_SITES : [];
    return Boolean(site && list.includes(site));
}

function getOmConsultSites() {
    return (typeof OM_CONSULT_REQUIRED_SITES !== 'undefined' && Array.isArray(OM_CONSULT_REQUIRED_SITES))
        ? OM_CONSULT_REQUIRED_SITES.slice()
        : [];
}

function getOmConsultNote() {
    return (typeof OM_CONSULT_NOTE === 'string' && OM_CONSULT_NOTE)
        ? OM_CONSULT_NOTE
        : '設定 Safety 或派貨需要特別留意，最好先向相關 OM 查詢確認';
}

function getOmConsultTitle(site) {
    return `⚠️ 重點提示：${site || ''} ${getOmConsultNote()}`;
}

function getOmConsultReminderText() {
    const sites = getOmConsultSites();
    if (sites.length === 0) return '';
    return `⚠️ 重點提示：${sites.join('、')} ${getOmConsultNote()}`;
}

function getOmConsultReason(site) {
    const tags = [];
    if (isBorderStore(site)) tags.push('邊境店');
    if (getSaleStoreNote(site)) tags.push('特賣場');
    return tags.join('、');
}

// 店號圖示（store-code／om-store-code／QR 星號）的停駐提示：合併需特別關注註解與特賣場提示
function storeIconTitle(store) {
    const parts = [];
    if (isOmConsultStore(store && store.Site)) {
        parts.push(`⚠️ 重點提示：${getOmConsultNote()}`);
    }
    if (isSpecialAttentionStore(store)) {
        const note = (typeof SPECIAL_ATTENTION_NOTE === 'string') ? SPECIAL_ATTENTION_NOTE : '';
        parts.push(note ? `⭐ 需特別關注：${note}` : '⭐ 需特別關注');
    }
    const sale = getSaleStoreNote(store && store.Site);
    if (sale) parts.push(`🏷️ ${sale.label}：${sale.tips.join(' ')}`);
    return parts.join('｜');
}

// 需特別關注篩選按鈕／欄位的停駐提示
function specialAttentionTitle() {
    const note = (typeof SPECIAL_ATTENTION_NOTE === 'string') ? SPECIAL_ATTENTION_NOTE : '';
    return note ? `⭐ 需特別關注：${note}` : '⭐ 需特別關注';
}

// 特賣場店（如 HB41）的店號圖示改以『特』字顯示（特別字體），取代 ★
function storeCodeIconClass(store) {
    return getSaleStoreNote(store && store.Site) ? ' store-code-sale' : '';
}

// ==================== 店鋪名單 CSV 解析與自動載入 ====================
// stores-template.csv 與 index.html 放在同一資料夾：頁面載入時自動讀取，
// 成功即以 CSV 內容取代 config.js 的內置店鋪清單（只需維護 CSV 一個來源）。
// 讀取失敗（例如以 file:// 雙擊開啟被瀏覽器攔截）時自動退回 config.js 內置清單。
const STORES_CSV_FILE = 'stores-template.csv';

// 通用 CSV 解析（支援引號、逗號、換行；自動去掉 UTF-8 BOM）
function parseCsvText(text) {
    const rows = [];
    const source = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < source.length; i++) {
        const char = source[i];
        const next = source[i + 1];

        if (inQuotes) {
            if (char === '"') {
                if (next === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += char;
            }
        } else {
            if (char === '"') {
                inQuotes = true;
            } else if (char === ',') {
                row.push(field);
                field = '';
            } else if (char === '\n') {
                row.push(field);
                rows.push(row);
                row = [];
                field = '';
            } else if (char === '\r') {
                continue;
            } else {
                field += char;
            }
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        rows.push(row);
    }

    return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

// 店鋪名單 CSV → { stores: [...], errors: [...] }
// 欄位：Site,Shop,Regional,Class 1,Class 2,Size,OM,Type,需特別關注
function parseStoresCsvText(text) {
    const rows = parseCsvText(text);
    const errors = [];
    const stores = [];

    if (rows.length === 0) {
        return { stores, errors: ['CSV 內容為空'] };
    }

    const headerAliases = {
        Site: ['site', 'code', 'storecode', '代號', '代碼', '店舖代號', '店鋪代號'],
        Shop: ['shop', 'name', 'storename', '店舖', '店鋪', '店名', '店舖名稱', '店鋪名稱'],
        Regional: ['regional', 'region', 'area', 'hk/mo', '區域', '地區'],
        Class: ['class', 'class 1', 'class1', 'category', '舖類', '舖類別', '類別'],
        Class2: ['class 2', 'class2', 'sub class', '子類別', '舖類2'],
        Size: ['size', 'area size', '貨場面積', '面積'],
        OM: ['om', 'manager', '營運經理', '經理'],
        Type: ['type', '客源類型', '客源', '店舖類型'],
        SpecialAttention: ['需特別關注', '特別關注', 'specialattention', 'special attention']
    };

    const headerRow = rows[0].map(v => v.trim());
    const headerLower = headerRow.map(v => v.toLowerCase());
    const columnIndexByField = {};

    headerLower.forEach((cell, idx) => {
        Object.keys(headerAliases).forEach(field => {
            if (columnIndexByField[field] !== undefined) return;
            if (headerAliases[field].some(alias => alias.toLowerCase() === cell)) {
                columnIndexByField[field] = idx;
            }
        });
    });

    const hasHeader = ['Site', 'Shop', 'Regional', 'Class', 'Size']
        .filter(field => columnIndexByField[field] !== undefined).length >= 3;

    const dataStartIndex = hasHeader ? 1 : 0;
    const fixedIndex = { Site: 0, Shop: 1, Regional: 2, Class: 3, Class2: 4, Size: 5, OM: 6, Type: 7, SpecialAttention: 8 };

    const validRegions = ['HK', 'MO'];
    const validCategories = ['A', 'B', 'C', 'D'];
    const validSizes = Object.keys(SIZE_DEFINITIONS || {});
    const validTypes = ['T', 'M', 'L'];

    for (let i = dataStartIndex; i < rows.length; i++) {
        const row = rows[i];
        if (row.every(cell => cell.trim() === '')) continue;

        const getCell = (field) => {
            const idx = hasHeader ? columnIndexByField[field] : fixedIndex[field];
            return (idx !== undefined && row[idx] !== undefined) ? row[idx].trim() : '';
        };

        const Site = getCell('Site');
        const Shop = getCell('Shop');
        const Regional = getCell('Regional').toUpperCase();
        const Class = getCell('Class').toUpperCase();
        const Class2 = getCell('Class2').toUpperCase();
        let Size = getCell('Size').toUpperCase();
        const OM = getCell('OM');
        const Type = getCell('Type').toUpperCase();
        const specialAttentionRaw = getCell('SpecialAttention');

        const rowNumber = i + 1;

        if (!Site || !Shop || !Regional || !Class || !Size) {
            errors.push(`第 ${rowNumber} 行：缺少必填欄位（Site/Shop/Regional/Class/Size）`);
            continue;
        }

        if (!validRegions.includes(Regional)) {
            errors.push(`第 ${rowNumber} 行：Regional 必須為 HK 或 MO`);
            continue;
        }

        if (!validCategories.includes(Class)) {
            errors.push(`第 ${rowNumber} 行：Class 必須為 A/B/C/D`);
            continue;
        }

        if (validSizes.length > 0 && !validSizes.includes(Size)) {
            if (Size === 'TBC') {
                console.warn(`第 ${rowNumber} 行（${Site} ${Shop}）：Size 為 TBC，預設為 M`);
                Size = 'M';
            } else {
                errors.push(`第 ${rowNumber} 行：Size 必須為 ${validSizes.join('/')}`);
                continue;
            }
        }

        // 「需特別關注」欄位：有值且非否定詞即標記（CSV 中填「需特別關注」）
        const specialAttention = specialAttentionRaw !== '' &&
            !['n', 'no', 'false', '0', '否', '無'].includes(specialAttentionRaw.toLowerCase());

        const storeObj = {
            Site,
            Shop,
            Regional,
            Class,
            Size,
            OM: OM || '',
            Type: validTypes.includes(Type) ? Type : 'M',
            SpecialAttention: specialAttention
        };

        // 如果有 Class2 欄位則加入
        if (Class2) {
            storeObj.Class2 = Class2;
        }

        stores.push(storeObj);
    }

    if (stores.length === 0 && errors.length === 0) {
        errors.push('未讀取到任何有效店鋪資料');
    }

    return { stores, errors };
}

// 頁面啟動時自動讀取同目錄的 stores-template.csv；成功即覆寫 STORES_CONFIG.stores。
// 僅適用於 HTTP(S)（GitHub Pages／本機伺服器）：以 file:// 雙擊開啟時瀏覽器會封鎖讀取本機檔案。
// 回傳 { source: 'csv' | 'config', loaded, count, errors, reason }，供畫面顯示名單來源。
async function loadStoresFromCsvFile() {
    const info = { source: 'config', loaded: false, count: 0, errors: [], reason: '' };

    try {
        if (typeof fetch !== 'function') {
            info.reason = '瀏覽器不支援 fetch';
            return info;
        }

        // 加時間戳避開瀏覽器／GitHub Pages 快取，確保更新 CSV 後即時生效
        const url = `${STORES_CSV_FILE}?v=${Date.now()}`;
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) {
            info.reason = `HTTP ${response.status}`;
            return info;
        }

        const text = await response.text();
        const parsed = parseStoresCsvText(text);
        if (parsed.stores.length === 0) {
            info.errors = parsed.errors.slice();
            info.reason = parsed.errors[0] || 'CSV 沒有有效店鋪資料';
            return info;
        }

        STORES_CONFIG.stores = parsed.stores;
        info.source = 'csv';
        info.loaded = true;
        info.count = parsed.stores.length;
        info.errors = parsed.errors.slice();
        return info;
    } catch (err) {
        // 以 file:// 開啟時 fetch 會被瀏覽器攔截 → 交由 loadStoresFromBridge()／config.js 接手
        if (typeof location !== 'undefined' && location.protocol === 'file:') {
            info.reason = '以 file:// 本機開啟，瀏覽器不容許直接讀取本機 CSV';
        } else {
            info.reason = (err && err.message) ? err.message : '無法讀取檔案';
        }
        return info;
    }
}

// file:// 開啟時的替代方案：讀取 stores-template.js 提供的同一份 CSV 內容
// （該檔由 stores-template.csv 自動生成，經 <script> 載入不受 file:// 的 fetch 限制）
function loadStoresFromBridge() {
    const info = { source: 'config', loaded: false, count: 0, errors: [], reason: '' };

    try {
        const text = (typeof window !== 'undefined' && typeof window.STORES_TEMPLATE_CSV === 'string')
            ? window.STORES_TEMPLATE_CSV
            : '';
        if (!text.trim()) {
            info.reason = '找不到 stores-template.js';
            return info;
        }

        const parsed = parseStoresCsvText(text);
        if (parsed.stores.length === 0) {
            info.errors = parsed.errors.slice();
            info.reason = parsed.errors[0] || 'stores-template.js 沒有有效店鋪資料';
            return info;
        }

        STORES_CONFIG.stores = parsed.stores;
        info.source = 'bridge';
        info.loaded = true;
        info.count = parsed.stores.length;
        info.errors = parsed.errors.slice();
        return info;
    } catch (err) {
        info.reason = (err && err.message) ? err.message : '無法讀取 stores-template.js';
        return info;
    }
}

// 啟動載入順序：
//   1. HTTP(S)：fetch stores-template.csv（最新）→ 失敗才試 stores-template.js
//   2. file://：直接試 stores-template.js（fetch 必被瀏覽器攔截，省掉 console 紅字）
//   3. 全部失敗：保留 config.js 內置名單
async function loadStoresAtStartup() {
    const isFileProtocol = typeof location !== 'undefined' && location.protocol === 'file:';

    if (!isFileProtocol) {
        const csvInfo = await loadStoresFromCsvFile();
        if (csvInfo.loaded) return csvInfo;

        const bridgeInfo = loadStoresFromBridge();
        if (bridgeInfo.loaded) {
            bridgeInfo.reason = `未能讀取 ${STORES_CSV_FILE}（${csvInfo.reason || '未知原因'}），改用 stores-template.js`;
            bridgeInfo.errors = csvInfo.errors && csvInfo.errors.length ? csvInfo.errors : bridgeInfo.errors;
            return bridgeInfo;
        }

        csvInfo.reason = [csvInfo.reason, bridgeInfo.reason].filter(Boolean).join('；');
        return csvInfo;
    }

    const bridgeInfo = loadStoresFromBridge();
    if (bridgeInfo.loaded) return bridgeInfo;

    return {
        source: 'config',
        loaded: false,
        count: 0,
        errors: [],
        reason: `以 file:// 本機開啟，瀏覽器會封鎖讀取本機 CSV（${bridgeInfo.reason || '找不到 stores-template.js'}）`
    };
}

class SafetyStockCalculator {
    constructor(options = {}) {
        this.stores = [];
        this.storesLoadInfo = (options && options.storesLoadInfo) || null; // 啟動時店鋪名單載入結果
        this.storesSourceOverride = null; // 'upload' = 工作階段內手動上載 CSV 覆蓋
        this.selectedStores = [];
        this.safetyStockMatrix = {};
        this.results = [];
        this.summaryResults = []; // 按店鋪類型彙總的結果
        this.activeFilters = {
            region: [],
            category: [],
            size: [],
            type: [],
            storeGroup: [],
            manager: [],
            specialStore: []
        };
        this.customSafetyStock = {}; // 使用者自訂的 Safety Stock 值
        this.customStoreStock = {}; // 個別店鋪的自訂 Safety Stock 值 (key: store.Site)
        this.omScope = null; // 分貨 OM 範圍：null = 全部 OM；有值 = 只計呢啲 OM（其餘店鋪 Safety 一律當 0，不佔用目標）
        this.customSafetyStockMode2 = {}; // 模式2：Class+Size
        this.customSafetyStockMode3 = {}; // 模式3：Class+Type
        this.currentTheme = DEFAULT_THEME; // 當前主題
        this.weightConfig = JSON.parse(JSON.stringify(WEIGHT_CONFIG)); // 權重配置
        this.matrixDraft = {}; // 模式1對照表草稿（Class+Type+Size）
        this.matrixDraftMode2 = {}; // 模式2對照表草稿（Class+Size）
        this.matrixDraftMode3 = {}; // 模式3對照表草稿（Class+Type）
        this.calculationMode = 'mode1';
        this.storeMap = new Map();
        this._adminVerified = false;
        // 一屏 + 免確認：自動生效開關與防抖計時器
        this.autoCalc = true;
        this._weightDebounce = null;
        this._pendingWeightApply = false;
        this._calcDebounce = null;
        this._eventsBound = false;
        this._matrixEditBound = false;

        // 簡易計算模式 (Easy Mode) 狀態
        this.ezSku = '';
        this.ezTargetQty = 0;
        this.ezDays = 7;
        this.ezExcludedSites = new Set();
        this.ezBias = {
            region: new Set(),
            class: new Set(),
            type: new Set(),
            size: new Set(),
            strength: 1.4
        };
        this.ezManualOverrides = {};
        this.ezStatusFilter = 'all';
        this.ezSearchText = '';
        this.ezSortKey = null; // 表頭排序欄位（null＝預設：RF 先，再 Site Code）
        this.ezSortDir = 'asc'; // 'asc' | 'desc'
        this.ezRows = [];
        // 首次派貨模式（預設關閉；開啟後按 Safety Qty 150%–200% 計實際首次派貨數量，只作計算，Buyer 自行開 STO/PO）
        this.firstAllocEnabled = false;
        this.firstAllocPct = 150;
        
        this.init();
    }

    // 初始化應用
    init() {
        this.renderAppVersion();
        this.loadStoresFromConfig();
        this.renderStoresSourceInfo();
        this.loadSafetyStockMatrix();
        this.renderOmFilterButtons();
        this.renderOmScopeButtons();
        this.matrixDraft = this.buildMatrixDraftFromApplied();
        this.matrixDraftMode2 = this.buildMatrixDraftMode2();
        this.matrixDraftMode3 = this.buildMatrixDraftMode3();
        this.initTheme(); // 初始化主題
        this.initFontSize(); // 初始化文字大小
        this.setupEventListeners();
        this.setupModeSwitcher();
        this.setupInlineEditListeners();
        this.renderStores();
        this.renderSafetyStockMatrix();
        this.loadFromLocalStorage();
        // 初始化目標安全庫存顯示
        setTimeout(() => this.updateTargetSafetyStock(), 100);
        // 初始化分頁切換與快速報表
        this.initTabNavigation();
        // 初始化簡易計算模式（預設首頁）
        this.initEasyMode();
        // 一屏優化：預設自動預覽一次 + 綁定駕駛艙 + 對照表直接編輯
        setTimeout(() => {
            try { this.previewWeights({ silent: true }); } catch (e) {}
            try { this.updateCockpitBar(); } catch (e) {}
            if (this.selectedStores.length > 0 && this.autoCalc) {
                try { this.calculate({ silent: true }); } catch (e) {}
                try { this.updateCockpitBar(); } catch (e) {}
            }
        }, 300);
    }

    // 頁尾版本號：單一來源為 config.js 的 APP_VERSION / APP_BUILD_DATE
    renderAppVersion() {
        try {
            const version = (typeof APP_VERSION !== 'undefined' && APP_VERSION) ? APP_VERSION : 'v1.3.4';
            const buildDate = (typeof APP_BUILD_DATE !== 'undefined' && APP_BUILD_DATE) ? APP_BUILD_DATE : '2026-10-05';
            const versionEl = document.getElementById('appVersion');
            const dateEl = document.getElementById('appBuildDate');
            if (versionEl) versionEl.textContent = version;
            if (dateEl) dateEl.textContent = buildDate;
        } catch (e) { /* 頁尾版本顯示失敗不影響主流程 */ }
    }

    // ==================== 模式切換 ====================

    setupModeSwitcher() {
        const switcher = document.getElementById('modeSwitcher');
        if (!switcher) return;

        switcher.querySelectorAll('.mode-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.dataset.mode;
                this.setCalculationMode(mode);
            });
        });

        this.updateModeSwitcherUI();
        this.updateModeDescriptions();
    }

    setCalculationMode(mode, options = {}) {
        const allowed = ['mode1', 'mode2', 'mode3'];
        if (!allowed.includes(mode)) return;

        this.calculationMode = mode;
        this.updateModeSwitcherUI();
        this.updateModeDescriptions();

        if (options.render !== false) {
            this.renderSafetyStockMatrix();
            this.renderStores();
            this.updateStoresPreview();
            this.updateStoreCount();
            this.refreshQuickReportForMode();
            try { this.previewWeights({ silent: true }); } catch (e) {}
            try { this.updateCockpitBar(); } catch (e) {}
        }

        if (options.recalculate !== false && this.summaryResults.length > 0) {
            this.calculate({ silent: true });
        }

        if (options.persist !== false) {
            this.saveToLocalStorage();
        }
    }

    refreshQuickReportForMode() {
        this.updateQuickReportModeUI();

        const quickPanel = document.getElementById('tab-quickReport');
        const quickBody = document.getElementById('qrTableBody');
        if (!quickPanel || !quickBody) return;

        if (quickPanel.classList.contains('active') || quickBody.children.length > 0) {
            this.renderQuickReport();
        }
    }

    updateModeSwitcherUI() {
        const switcher = document.getElementById('modeSwitcher');
        if (!switcher) return;

        switcher.querySelectorAll('.mode-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === this.calculationMode);
        });
    }

    updateModeDescriptions() {
        const mode = this.calculationMode;
        const modeHint = document.getElementById('modeHint');
        const matrixHint = document.getElementById('matrixHint');
        const formulaCode = document.getElementById('formulaCode');
        const formulaNote = document.getElementById('formulaNote');
        const formulaSizeDesc = document.getElementById('formulaSizeDesc');
        const formulaTypeDesc = document.getElementById('formulaTypeDesc');
        const weightTypeHint = document.getElementById('weightTypeHint');
        const weightSizeHint = document.getElementById('weightSizeHint');
        const templateModeHint = document.getElementById('templateModeHint');

        if (modeHint) {
            modeHint.textContent = mode === 'mode2'
                ? '模式 2：級別 / 面積（Type 固定為 M）'
                : mode === 'mode3'
                    ? '模式 3：級別 / 類別（Size 固定為 M）'
                    : '模式 1：級別 / 類別 / 面積';
        }

        if (matrixHint) {
            matrixHint.textContent = mode === 'mode2'
                ? '此對照表根據區域、舖類和貨場面積決定每間店舖的 Safety Stock（Type 固定為 M）'
                : mode === 'mode3'
                    ? '此對照表根據區域、舖類和店舖類型決定每間店舖的 Safety Stock（Size 固定為 M）'
                    : '此對照表根據區域、舖類和貨場面積決定每間店舖的 Safety Stock 數量';
        }

        if (formulaCode) {
            formulaCode.textContent = mode === 'mode2'
                ? 'Safety Stock = 基礎值 + (Class權重 × Size權重 × 區域係數)'
                : mode === 'mode3'
                    ? 'Safety Stock = 基礎值 + (Class權重 × Type權重 × 區域係數)'
                    : 'Safety Stock = 基礎值 + (Class權重 × Size權重 × Type權重 × 區域係數)';
        }

        if (formulaNote) {
            formulaNote.textContent = mode === 'mode2'
                ? '模式 2：Type 固定為 M（不參與計算）'
                : mode === 'mode3'
                    ? '模式 3：Size 固定為 M（不參與計算）'
                    : '模式 1：Class / Size / Type 全部參與';
        }

        if (formulaSizeDesc) {
            formulaSizeDesc.textContent = mode === 'mode3'
                ? '模式 3 中 Size 固定為 M（不參與計算）'
                : '根據貨場面積 (XL/L/M/S/XS) 設定的權重係數';
        }

        if (formulaTypeDesc) {
            formulaTypeDesc.textContent = mode === 'mode2'
                ? '模式 2 中 Type 固定為 M（不參與計算）'
                : '根據店舖類型 (T-遊客區/M-混合型/L-本地客源) 設定的權重係數，用於調整不同客源特性的庫存需求';
        }

        if (weightTypeHint) {
            if (mode === 'mode2') {
                weightTypeHint.textContent = '模式 2：Type 固定為 M（此欄位不參與計算）';
                weightTypeHint.style.display = '';
            } else {
                weightTypeHint.style.display = 'none';
            }
        }

        if (weightSizeHint) {
            if (mode === 'mode3') {
                weightSizeHint.textContent = '模式 3：Size 固定為 M（此欄位不參與計算）';
                weightSizeHint.style.display = '';
            } else {
                weightSizeHint.style.display = 'none';
            }
        }

        if (templateModeHint) {
            templateModeHint.textContent = mode === 'mode2'
                ? '模式 2：模板會將 Type 權重對齊為 M'
                : mode === 'mode3'
                    ? '模式 3：模板會將 Size 權重對齊為 M'
                    : '模板會依目前模式套用';
        }
    }

    // ==================== 主題管理功能 ====================
    
    initTheme() {
        // 從 localStorage 加載保存的主題
        const savedTheme = localStorage.getItem('safetyStockTheme');
        if (savedTheme && AVAILABLE_THEMES[savedTheme]) {
            this.currentTheme = savedTheme;
        }
        // 應用主題
        this.applyTheme(this.currentTheme);
        // 渲染主題選擇器
        this.renderThemeSelector();
        // 設置主題面板事件
        this.setupThemeEvents();
    }
    
    applyTheme(themeKey) {
        const theme = AVAILABLE_THEMES[themeKey];
        if (!theme) return;

        const root = document.documentElement;
        const colors = theme.colors;

        // 應用所有顏色變數
        root.style.setProperty('--color-primary', colors.primary);
        root.style.setProperty('--color-primary-light', colors.primaryLight);
        root.style.setProperty('--color-primary-dark', colors.primaryDark);
        root.style.setProperty('--color-secondary', colors.secondary);
        root.style.setProperty('--color-accent', colors.accent);

        root.style.setProperty('--color-body-bg', colors.bodyBg);
        root.style.setProperty('--color-container-bg', colors.containerBg);
        root.style.setProperty('--color-section-bg', colors.sectionBg);
        root.style.setProperty('--color-header-bg', colors.headerBg);
        root.style.setProperty('--color-footer-bg', colors.footerBg);

        root.style.setProperty('--color-text-primary', colors.textPrimary);
        root.style.setProperty('--color-text-secondary', colors.textSecondary);
        root.style.setProperty('--color-text-muted', colors.textMuted);
        root.style.setProperty('--color-text-light', colors.textLight);

        root.style.setProperty('--color-border-light', colors.borderLight);
        root.style.setProperty('--color-border-medium', colors.borderMedium);

        root.style.setProperty('--color-region-hk', colors.regionHk);
        root.style.setProperty('--color-region-mo', colors.regionMo);

        root.style.setProperty('--color-category-a', colors.categoryA);
        root.style.setProperty('--color-category-b', colors.categoryB);
        root.style.setProperty('--color-category-c', colors.categoryC);
        root.style.setProperty('--color-category-d', colors.categoryD);

        root.style.setProperty('--color-success', colors.success);
        root.style.setProperty('--color-warning', colors.warning);
        root.style.setProperty('--color-danger', colors.danger);
        root.style.setProperty('--color-info', colors.info);
        root.style.setProperty('--color-highlight', colors.highlight);

        root.style.setProperty('--color-table-header-bg', colors.tableHeaderBg);
        root.style.setProperty('--color-table-header-text', colors.tableHeaderText);
        root.style.setProperty('--color-table-row-even', colors.tableRowEven);
        root.style.setProperty('--color-table-row-hover', colors.tableRowHover);
        root.style.setProperty('--color-table-total-bg', colors.tableTotalBg);
        root.style.setProperty('--color-table-carry-bg', colors.tableCarryBg);

        root.style.setProperty('--color-btn-primary-bg', colors.btnPrimaryBg);
        root.style.setProperty('--color-btn-primary-hover', colors.btnPrimaryHover);
        root.style.setProperty('--color-btn-secondary-bg', colors.btnSecondaryBg);
        root.style.setProperty('--color-btn-success-bg', colors.btnSuccessBg);
        root.style.setProperty('--color-btn-warning-bg', colors.btnWarningBg);
        root.style.setProperty('--color-btn-danger-bg', colors.btnDangerBg);
        root.style.setProperty('--color-btn-info-bg', colors.btnInfoBg);

        root.style.setProperty('--color-scrollbar-track', colors.scrollbarTrack);
        root.style.setProperty('--color-scrollbar-thumb', colors.scrollbarThumb);
        root.style.setProperty('--color-scrollbar-thumb-hover', colors.scrollbarThumbHover);

        // 標記當前主題，供 CSS 深色模式覆寫規則使用
        root.setAttribute('data-theme', themeKey);
        if (document.body) document.body.setAttribute('data-theme', themeKey);

        this.currentTheme = themeKey;
        this.updateThemeSelectorUI();
    }

    renderThemeSelector() {
        const themeList = document.getElementById('themeList');
        if (!themeList) return;

        const themeIcons = {
            sasa: '💄',
            minimal: '◻️',
            dark: '🌙'
        };

        let html = '';
        Object.keys(AVAILABLE_THEMES).forEach(key => {
            const theme = AVAILABLE_THEMES[key];
            const isDefault = key === DEFAULT_THEME;
            const badge = isDefault ? '<span style="color: var(--color-success); margin-left: 4px;">✓</span>' : '';
            html += `
                <div class="theme-option ${key === this.currentTheme ? 'active' : ''}" data-theme="${key}">
                    <div class="theme-preview theme-${key}">${themeIcons[key] || '🎨'}</div>
                    <div class="theme-info">
                        <div class="theme-name">${theme.name}${badge}</div>
                        <div class="theme-desc">${theme.description}</div>
                    </div>
                </div>
            `;
        });

        themeList.innerHTML = html;

        // 添加點擊事件
        themeList.querySelectorAll('.theme-option').forEach(option => {
            option.addEventListener('click', () => {
                const themeKey = option.dataset.theme;
                this.switchTheme(themeKey);
            });
        });
    }

    setupThemeEvents() {
        const toggleBtn = document.getElementById('themeToggleBtn');
        const themePanel = document.getElementById('themePanel');

        if (!toggleBtn || !themePanel) return;

        // 切換面板顯示
        toggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            themePanel.classList.toggle('active');
        });

        // 點擊外部關閉面板
        document.addEventListener('click', (e) => {
            if (!themePanel.contains(e.target) && !toggleBtn.contains(e.target)) {
                themePanel.classList.remove('active');
            }
        });

        // 阻止面板內部點擊冒泡
        themePanel.addEventListener('click', (e) => {
            e.stopPropagation();
        });
    }

    switchTheme(themeKey) {
        if (!AVAILABLE_THEMES[themeKey]) return;

        this.applyTheme(themeKey);
        try {
            localStorage.setItem('safetyStockTheme', themeKey);
        } catch (err) {
            console.warn('無法保存主題設定:', err);
        }

        // 顯示提示
        const themeName = AVAILABLE_THEMES[themeKey].name;
        this.showToast(`已切換到「${themeName}」配色方案`);
    }

    updateThemeSelectorUI() {
        // 更新主題選項的高亮狀態
        const themeOptions = document.querySelectorAll('.theme-option');
        themeOptions.forEach(option => {
            option.classList.toggle('active', option.dataset.theme === this.currentTheme);
        });
    }

    // ==================== 文字大小調整 ====================
    // 只縮放字體：改 :root --font-scale，body 字級用 calc 跟隨；
    // 版面尺寸全用 px/em 間距，不受影響。偏好存 localStorage。
    initFontSize() {
        let scale = 1;
        try {
            const saved = parseFloat(localStorage.getItem('safetyStockFontScale'));
            if (!isNaN(saved)) scale = Math.min(1.4, Math.max(0.8, saved));
        } catch (e) {}
        this.fontScale = Math.round(scale * 10) / 10;
        this.applyFontScale();

        const decBtn = document.getElementById('fontDecreaseBtn');
        const incBtn = document.getElementById('fontIncreaseBtn');
        const label = document.getElementById('fontScaleLabel');
        if (decBtn) decBtn.addEventListener('click', (e) => { e.stopPropagation(); this.changeFontScale(-0.1); });
        if (incBtn) incBtn.addEventListener('click', (e) => { e.stopPropagation(); this.changeFontScale(0.1); });
        if (label) label.addEventListener('click', (e) => { e.stopPropagation(); this.setFontScale(1); });
    }

    applyFontScale() {
        try {
            document.documentElement.style.setProperty('--font-scale', String(this.fontScale));
        } catch (e) {}
        const label = document.getElementById('fontScaleLabel');
        if (label) label.textContent = Math.round(this.fontScale * 100) + '%';
    }

    changeFontScale(delta) {
        this.setFontScale((this.fontScale || 1) + delta);
    }

    setFontScale(scale) {
        this.fontScale = Math.round(Math.min(1.4, Math.max(0.8, scale)) * 10) / 10;
        try {
            localStorage.setItem('safetyStockFontScale', String(this.fontScale));
        } catch (e) {}
        this.applyFontScale();
    }

    showToast(message) {
        // 創建提示元素
        const toast = document.createElement('div');
        toast.style.cssText = `
            position: fixed;
            bottom: 24px;
            left: 50%;
            transform: translateX(-50%);
            background: var(--color-primary-dark);
            color: var(--color-text-light);
            border: 1px solid rgba(255, 255, 255, 0.16);
            padding: 10px 22px;
            border-radius: 999px;
            font-size: 0.9em;
            font-weight: 600;
            box-shadow: 0 10px 28px rgba(15, 23, 42, 0.35);
            z-index: 10000;
            animation: slideUp 0.25s ease;
        `;
        toast.textContent = message;
        document.body.appendChild(toast);

        // 3秒後移除
        setTimeout(() => {
            toast.style.animation = 'slideDown 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    // ==================== 數據加載 ====================

    loadStoresFromConfig() {
        if (STORES_CONFIG && STORES_CONFIG.stores) {
            this.stores = STORES_CONFIG.stores;
            // 建立店鋪索引 Map 以提升查詢效能
            this.storeMap = new Map();
            this.stores.forEach(store => {
                this.storeMap.set(store.Site, store);
            });
        }
    }

    // 店鋪名單管理區顯示目前名單來源（自動讀取 stores-template.csv／file:// 用 stores-template.js／退回 config.js／手動上載）
    renderStoresSourceInfo() {
        const el = document.getElementById('storesSourceInfo');
        if (!el) return;
        const info = this.storesLoadInfo;
        const count = this.stores ? this.stores.length : 0;
        const errorNote = (info && info.errors && info.errors.length > 0)
            ? `；⚠️ 有 ${info.errors.length} 行格式有誤已略過，詳見瀏覽器 Console`
            : '';
        let text = '';
        let stateClass = 'is-fallback';
        if (this.storesSourceOverride === 'upload') {
            text = `📤 店鋪名單來源：手動上載 CSV（${count} 間）。重新載入頁面後會改以 stores-template.csv 檔案為準。`;
            stateClass = 'is-csv';
        } else if (info && info.loaded && info.source === 'csv') {
            text = `📄 店鋪名單來源：${STORES_CSV_FILE} 自動載入（${count} 間）${errorNote}。`;
            stateClass = errorNote ? 'is-warning' : 'is-csv';
        } else if (info && info.loaded && info.source === 'bridge') {
            text = `📄 店鋪名單來源：stores-template.js（由 ${STORES_CSV_FILE} 生成，file:// 開啟時使用；${count} 間）${errorNote}。`;
            stateClass = errorNote ? 'is-warning' : 'is-csv';
        } else {
            const reason = info && info.reason ? `（${info.reason}）` : '';
            text = `⚠️ 未能自動讀取 ${STORES_CSV_FILE}${reason}，現使用 config.js 內置名單（${count} 間）。更新名單：以網址（GitHub Pages／本機伺服器）開啟會自動讀取 CSV；以 file:// 雙擊開啟請先執行 sync-stores.bat 生成 stores-template.js，或按下方「上載 CSV」手動載入。`;
            stateClass = 'is-fallback';
        }
        el.textContent = text;
        el.className = `hint stores-source-info ${stateClass}`;
    }

    loadSafetyStockMatrix() {
        if (SAFETY_STOCK_MATRIX) {
            this.safetyStockMatrix = JSON.parse(JSON.stringify(SAFETY_STOCK_MATRIX));
        }
    }

    renderOmFilterButtons() {
        const container = document.getElementById('omFilterButtons');
        if (!container) return;

        const omCounts = {};
        this.stores.forEach(store => {
            const om = store.OM;
            if (om) {
                omCounts[om] = (omCounts[om] || 0) + 1;
            }
        });

        const sortedOms = Object.keys(omCounts).sort();
        let html = '';
        sortedOms.forEach(om => {
            const activeClass = this.activeFilters.manager.includes(om) ? ' active' : '';
            html += `
                <button class="filter-btn om-filter-btn${activeClass}" data-filter="manager" data-value="${escapeHtml(om)}" title="${escapeHtml(om)} 負責的店鋪">
                    <span class="om-name">${escapeHtml(om)}</span>
                    <span class="om-count">${omCounts[om]}間</span>
                </button>
            `;
        });
        container.innerHTML = html;

        // 篩選按鈕使用事件委派，由 setupEventListeners 統一綁定，
        // 避免 OM 按鈕動態重建後被重複綁定而一次點擊被切換兩次。
    }

    // ==================== 分貨 OM 範圍 ====================

    /** 取得所有 OM 名稱（店鋪未填 OM 時歸入「未分配」） */
    getAllOmNames() {
        const names = new Set();
        this.stores.forEach(store => {
            names.add((store.OM || '').trim() || '未分配');
        });
        return [...names].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    }

    /** 店鋪是否在分貨 OM 範圍內（範圍為空/未設定 = 全部 OM） */
    isStoreInOmScope(store) {
        if (!store) return false;
        if (!this.omScope || this.omScope.length === 0) return true;
        return this.omScope.includes((store.OM || '').trim() || '未分配');
    }

    /**
     * 店鋪實際 Safety Stock（單一取值入口）：
     * 不在分貨 OM 範圍 → 一律 0（唔佔用 Safety）；否則 個別自訂值 > 對照表值。
     * 計算、預覽、駕駛艙、快速報表、匯出全部經由此函數取值。
     */
    getStoreSafetyStock(store, mode = this.calculationMode) {
        if (!store) return 0;
        if (!this.isStoreInOmScope(store)) return 0;
        if (this.customStoreStock[store.Site] !== undefined) return this.customStoreStock[store.Site];
        return this.getSafetyStock(store.Regional, store.Class, store.Size, store.Type || 'M', mode);
    }

    /** 渲染分貨 OM 範圍按鈕（預設全部；㩒走邊個 OM 就唔分貨畀佢） */
    renderOmScopeButtons() {
        const container = document.getElementById('omScopeButtons');
        if (!container) return;

        const allOms = this.getAllOmNames();
        // 店鋪名單更新後，清走已不存在的 OM；選齊全部時收斂回 null
        if (this.omScope && this.omScope.length > 0) {
            this.omScope = this.omScope.filter(om => allOms.includes(om));
            if (this.omScope.length === 0 || this.omScope.length === allOms.length) {
                this.omScope = null;
            }
        }

        const allActive = !this.omScope || this.omScope.length === 0;
        let html = `
            <button type="button" class="filter-btn om-filter-btn om-scope-btn${allActive ? ' active' : ''}" data-om="__ALL__" title="全部 OM 都分貨（點擊重設）">
                <span class="om-name">全部 OM</span>
                <span class="om-count">${allOms.length} 位</span>
            </button>
        `;

        allOms.forEach(om => {
            const active = allActive || this.omScope.includes(om);
            const count = this.stores.filter(s => ((s.OM || '').trim() || '未分配') === om).length;
            const title = active
                ? `${om}：會分貨（點擊可排除）`
                : `${om}：不分貨，其店鋪 Safety = 0（點擊可重新加入）`;
            html += `
            <button type="button" class="filter-btn om-filter-btn om-scope-btn${active ? ' active' : ''}" data-om="${escapeHtml(om)}" title="${escapeHtml(title)}">
                <span class="om-name">${escapeHtml(om)}</span>
                <span class="om-count">${count}間</span>
            </button>
        `;
        });

        container.innerHTML = html;

        const hint = document.getElementById('omScopeHint');
        if (hint) {
            hint.innerHTML = this.omScope
                ? `💡 現正只分貨給 <strong>${this.omScope.map(v => escapeHtml(v)).join('、')}</strong>，其餘 OM 嘅店鋪 Safety 一律當 0、唔會佔用目標數量。`
                : '💡 現時全部 OM 都會分貨；㩒走唔想分貨嘅 OM，佢哋嘅店鋪 Safety 就會變 0。';
        }
    }

    /** 分貨 OM 範圍按鈕點擊（事件委派，避免重建後重複綁定） */
    handleOmScopeClick(e) {
        const btn = e.target.closest('.om-scope-btn');
        if (!btn) return;

        const omName = btn.dataset.om;
        const allOms = this.getAllOmNames();

        if (omName === '__ALL__') {
            if (!this.omScope) return; // 已係全部，無需處理
            this.omScope = null;
        } else {
            const current = (this.omScope || allOms).slice();
            const idx = current.indexOf(omName);
            if (idx >= 0) {
                if (current.length <= 1) {
                    this.showToast('⚠️ 最少要保留一個 OM');
                    return;
                }
                current.splice(idx, 1);
            } else {
                current.push(omName);
            }
            this.omScope = current.length === allOms.length ? null : current;
        }

        this.renderOmScopeButtons();
        this.saveToLocalStorage();
        try { this.updateStoresPreview(); } catch (err) {}
        // 有目標數量：依新範圍重新分配（維持「輸入即自動生效」行為）
        // 無目標數量：只做顯示層過濾（未選 OM 店鋪顯示 0），避免覆蓋手動編輯過的對照表
        let targetTotal = 0;
        try { targetTotal = Math.round(this.readWeightsFromUI().targetTotal || 0); } catch (err) {}
        if (targetTotal > 0) {
            try { this.autoApplyWeightsSilent(); } catch (err) { console.warn('OM 範圍套用失敗', err); }
        } else {
            try { this.renderStores(); } catch (err) {}
            try { this.updateCockpitBar(); } catch (err) {}
            this.scheduleAutoCalculate();
        }
        try { this.refreshQuickReportForMode(); } catch (err) {}

        this.showToast(this.omScope
            ? `👤 只分貨給：${this.omScope.join('、')}（其餘 OM 嘅店鋪 Safety = 0）`
            : '👤 已重設為全部 OM 分貨');
    }

    // ==================== 事件監聽設置 ====================

    setupEventListeners() {
        if (this._eventsBound) return;
        this._eventsBound = true;

        // 首次派貨模式控制（三頁共用開關／滑桿／快捷按鈕）
        this.setupFirstAllocEvents();

        // 店鋪選擇按鈕
        document.getElementById('selectAllBtn')?.addEventListener('click', () => this.selectAllStores());
        document.getElementById('deselectAllBtn')?.addEventListener('click', () => this.deselectAllStores());
        document.getElementById('invertSelectionBtn')?.addEventListener('click', () => this.invertSelection());
        document.getElementById('clearFiltersBtn')?.addEventListener('click', () => this.clearFilters());
        document.getElementById('resetCustomStockBtn')?.addEventListener('click', () => this.resetCustomStoreStock());

        // 分類及動態 OM 篩選按鈕：使用事件委派，確保每個按鈕只觸發一次
        const filterContainer = document.querySelector('.category-filters');
        if (filterContainer && !this._filterEventsBound) {
            filterContainer.addEventListener('click', (e) => this.handleFilterClick(e));
            this._filterEventsBound = true;
        }

        // 分貨 OM 範圍按鈕：同樣用事件委派（按鈕會動態重建，不可逐粒綁定）
        document.getElementById('omScopeButtons')?.addEventListener('click', (e) => this.handleOmScopeClick(e));

        // 計算和導出
        document.getElementById('calculateBtn')?.addEventListener('click', () => this.calculate());
        document.getElementById('advCopyRfBtn')?.addEventListener('click', () => this.advCopyRfColumns());
        document.getElementById('advCopyFirstAllocBtn')?.addEventListener('click', () => this.advCopyFirstAllocColumns());
        document.getElementById('exportBtn')?.addEventListener('click', () => this.exportToCSV());
        document.getElementById('exportExcelBtn')?.addEventListener('click', () => {
            if (this.summaryResults.length === 0) { alert('請先計算結果'); return; }
            this.confirmAndRunExport(() => this.exportToExcel(), { showFirstAlloc: this.firstAllocEnabled });
        });
        document.getElementById('exportExcelWithFormulasBtn')?.addEventListener('click', () => {
            if (this.summaryResults.length === 0) { alert('請先計算結果'); return; }
            this.confirmAndRunExport(() => this.exportToExcelWithFormulas(), { showFirstAlloc: this.firstAllocEnabled });
        });
        document.getElementById('exportConfigBtn')?.addEventListener('click', () => this.exportConfiguration());
        document.getElementById('importBtn')?.addEventListener('click', () => document.getElementById('importFile').click());
        document.getElementById('importFile')?.addEventListener('change', (e) => this.importConfiguration(e));
        document.getElementById('printBtn')?.addEventListener('click', () => this.printResults());

        // 店鋪管理（CSV 上載）
        document.getElementById('uploadStoresBtn')?.addEventListener('click', () => this.triggerStoresCsvUpload());
        document.getElementById('downloadStoresTemplateBtn')?.addEventListener('click', () => this.downloadStoresCsvTemplate());
        document.getElementById('storesCsvFile')?.addEventListener('change', (e) => this.importStoresFromCsv(e));

        // 店鋪管理區域摺疊
        document.getElementById('toggleStoresManagement')?.addEventListener('click', () => this.toggleStoresManagement());

        // 密碼驗證
        document.getElementById('verifyPasswordBtn')?.addEventListener('click', () => this.verifyAdminPassword());
        document.getElementById('adminPassword')?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.verifyAdminPassword();
        });

        // 鎖定管理區域
        document.getElementById('lockManagementBtn')?.addEventListener('click', () => this.lockManagement());

        // Safety Stock Matrix 編輯（已改為直接點擊自動生效，舊按鈕保留兼容）
        document.getElementById('editMatrixBtn')?.addEventListener('click', () => this.enableMatrixEdit());
        document.getElementById('saveMatrixBtn')?.addEventListener('click', () => this.saveMatrixEdit());
        document.getElementById('cancelMatrixBtn')?.addEventListener('click', () => this.cancelMatrixEdit());
        document.getElementById('resetMatrixBtn')?.addEventListener('click', () => this.resetMatrix());
        document.getElementById('applyMatrixBtn')?.addEventListener('click', () => this.applyMatrixToStores());
        // 駕駛艙一鍵操作
        document.getElementById('cockpitCalcBtn')?.addEventListener('click', () => this.calculate());
        document.getElementById('cockpitExportBtn')?.addEventListener('click', () => {
            if (this.summaryResults.length === 0) this.calculate({ silent: true });
            if (this.summaryResults.length === 0) { alert('請先選擇店舖並計算結果'); return; }
            this.confirmAndRunExport(() => this.exportToExcel(), { showFirstAlloc: this.firstAllocEnabled });
        });
        // 回到頂部浮動按鈕：捲動離開頂部超過一屏距離才顯示，在頂部時隱藏
        const backToTopBtn = document.getElementById('backToTopBtn');
        if (backToTopBtn) {
            backToTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
            const toggleBackToTop = () => backToTopBtn.classList.toggle('visible', window.scrollY > 300);
            window.addEventListener('scroll', toggleBackToTop, { passive: true });
            toggleBackToTop();
        }
        // 自動計算開關
        document.getElementById('autoCalcToggle')?.addEventListener('change', (e) => {
            this.autoCalc = e.target.checked;
            this.showToast(this.autoCalc ? '⚡ 已開啟自動計算' : '已關閉自動計算（需手動按計算）');
            this.scheduleAutoCalculate({ invalidate: false });
        });

        // 權重設定面板事件
        this.setupWeightPanelListeners();

        // 店鋪 Safety Stock 編輯監聽
        this.setupStoreStockEditListeners();
    }

    setupStoreStockEditListeners() {
        const container = document.getElementById('storesContainer');
        if (!container) return;
        
        container.addEventListener('click', (e) => {
            const span = e.target.closest('.editable-store-stock');
            if (span) {
                this.enableStoreStockEdit(span);
            }
        });
        
        container.addEventListener('blur', (e) => {
            const input = e.target.closest('.store-stock-input');
            if (input && input.classList.contains('editing')) {
                this.saveStoreStockEdit(input);
            }
        }, true);
        
        container.addEventListener('keydown', (e) => {
            const input = e.target.closest('.store-stock-input');
            if (!input || !input.classList.contains('editing')) return;
            
            if (e.key === 'Enter') {
                e.preventDefault();
                this.saveStoreStockEdit(input);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.cancelStoreStockEdit(input);
            }
        }, true);
    }

    handleStoreStockEdit(e, storeCode) {
        e.stopPropagation();
        const span = e.target;
        this.enableStoreStockEdit(span);
    }

    enableStoreStockEdit(span) {
        if (span.classList.contains('editing')) return;
        
        const currentValue = span.textContent;
        const storeCode = span.dataset.storeCode;
        
        span.classList.add('editing');
        span.innerHTML = `<input type="number" class="store-stock-input" value="${currentValue}" min="0">`;
        
        const input = span.querySelector('input');
        input.classList.add('editing');
        input.focus();
        input.select();
    }

    saveStoreStockEdit(input) {
        const span = input.closest('.editable-store-stock');
        if (!span) return;
        
        const storeCode = span.dataset.storeCode;
        const newValue = Math.max(0, parseInt(input.value) || 0);
        
        // 保存自訂值
        this.customStoreStock[storeCode] = newValue;
        
        // 更新顯示（若不在分貨 OM 範圍，仍然顯示 0，但自訂值會保留待範圍重開時生效）
        const store = this.getStoreBySite(storeCode);
        span.textContent = this.getStoreSafetyStock(store, this.calculationMode);
        span.classList.remove('editing');
        
        this.saveToLocalStorage();
        this.updateStoresPreview();
        this.updateCockpitBar();
        this.scheduleAutoCalculate();
        this.flushPendingWeightApply();
    }

    cancelStoreStockEdit(input) {
        const span = input.closest('.editable-store-stock');
        if (span) {
            const storeCode = span.dataset.storeCode;
            const store = this.getStoreBySite(storeCode);
            const value = this.getStoreSafetyStock(store, this.calculationMode);
            span.textContent = value;
            span.classList.remove('editing');
        }
        this.flushPendingWeightApply();
    }

    getStoreBySite(site) {
        return this.storeMap.get(site) || this.stores.find(s => s.Site === site);
    }

    getStoreTypeLabel(type = 'M') {
        const labels = { T: '遊客', M: '混合', L: '本地' };
        return labels[type] || labels.M;
    }

    getQuickReportDimensionMeta(mode = this.calculationMode) {
        if (mode === 'mode3') {
            return {
                key: '店鋪類型',
                shortKey: '類型',
                valueGetter: (store) => this.getStoreTypeLabel(store.Type || 'M')
            };
        }

        return {
            key: '貨場面積',
            shortKey: '面積',
            valueGetter: (store) => store.Size
        };
    }

    buildModeTypeCode(store, mode) {
        const region = store.Regional;
        const category = store.Class;
        const size = store.Size;
        const type = store.Type || 'M';

        if (mode === 'mode2') {
            return `${region}${category}${size}`;
        }

        if (mode === 'mode3') {
            return `${region}${category}${type}`;
        }

        return `${region}${category}${type}${size}`;
    }

    updateQuickReportModeUI() {
        const mode = this.calculationMode;
        const dimensionMeta = this.getQuickReportDimensionMeta(mode);
        const hint = document.querySelector('#tab-quickReport .hint');
        const tableDimensionHeader = document.querySelector('#qrTable thead th:nth-child(6)');
        const summaryDimensionHeader = document.querySelector('#qrTypeSummaryTable thead th:nth-child(4)');

        if (tableDimensionHeader) {
            tableDimensionHeader.textContent = dimensionMeta.shortKey;
        }

        if (summaryDimensionHeader) {
            summaryDimensionHeader.textContent = dimensionMeta.shortKey;
        }

        if (hint) {
            hint.textContent = mode === 'mode2'
                ? '簡潔模式：選擇店鋪 → 自動計算（模式 2：Type 固定為 M）→ 直接匯出 Excel'
                : mode === 'mode3'
                    ? '簡潔模式：選擇店鋪 → 自動計算（模式 3：Size 固定為 M）→ 直接匯出 Excel'
                    : '簡潔模式：選擇店鋪 → 自動計算 → 直接匯出 Excel，表格即所見即所得';
        }
    }

    // ==================== 店鋪選擇函數 ====================
    
    renderStores() {
        const container = document.getElementById('storesContainer');
        if (!container) return;
        
        container.innerHTML = '';
        
        // 按區域和分類排序
        const sortedStores = [...this.stores].sort((a, b) => {
            if (a.Regional !== b.Regional) return a.Regional.localeCompare(b.Regional);
            if (a.Class !== b.Class) return a.Class.localeCompare(b.Class);
            return a.Shop.localeCompare(b.Shop);
        });
        
        sortedStores.forEach((store, index) => {
            const originalIndex = this.stores.indexOf(store);
            const div = document.createElement('div');
            const omConsult = isOmConsultStore(store.Site);
            div.className = 'store-item' + (omConsult ? ' store-item-om-consult' : '');
            div.dataset.region = store.Regional;
            div.dataset.category = store.Class;
            div.dataset.size = store.Size;
            div.dataset.type = store.Type || '';
            div.dataset.storeGroup = store.Site ? store.Site.substring(0, 2).toUpperCase() : '';
            div.dataset.manager = store.OM || '';

            // 檢查是否有個別店鋪的自訂值，或全局對照表的自訂值；不在分貨 OM 範圍 → 一律顯示 0
            const inOmScope = this.isStoreInOmScope(store);
            const safetyStock = this.getStoreSafetyStock(store, this.calculationMode);

            // 根據 Type 生成商業級色彩標籤（高對比度 WCAG AA）
            const typeColors = { 'T': '#9f1239', 'M': '#0f766e', 'L': '#0369a1' };
            const typeLabels = { 'T': '遊客', 'M': '混合', 'L': '本地' };
            const typeKey = (store.Type || 'M').toLowerCase();
            const typeColor = typeColors[store.Type] || '#475569';
            const typeLabel = typeLabels[store.Type] || '未分類';
            const isSpecial = isSpecialAttentionStore(store);
            div.dataset.specialattention = isSpecial ? '1' : '0';

            div.innerHTML = `
                <input type="checkbox" id="store-${originalIndex}" value="${originalIndex}">
                <label for="store-${originalIndex}" class="store-name">${escapeHtml(store.Shop)}</label>
                <span class="store-code${isSpecial ? ' store-code-special' : ''}${storeCodeIconClass(store)}" title="${escapeHtml(storeIconTitle(store))}">${escapeHtml(store.Site)}</span>
                ${omConsult ? `<span class="store-om-consult-flag" title="${escapeHtml(getOmConsultTitle(store.Site))}">⚠️ 先問OM</span>` : ''}
                <span class="store-badge region-${store.Regional.toLowerCase()}">${escapeHtml(store.Regional)}</span>
                <span class="store-badge category-${store.Class.toLowerCase()}">${escapeHtml(store.Class)}</span>
                <span class="store-badge size-badge">${escapeHtml(store.Size)}</span>
                <span class="store-badge type-badge type-badge-${typeKey}" style="background-color: ${typeColor}; color: #ffffff;">${escapeHtml(typeLabel)}</span>
                <span class="store-safety-stock editable-store-stock${inOmScope ? '' : ' om-out-of-scope'}" data-store-code="${escapeHtml(store.Site)}" title="${inOmScope ? '點擊編輯 Safety Stock' : '不在分貨 OM 範圍，Safety 一律顯示 0（可於目標總量下方調整）'}">${safetyStock}</span>
            `;

            const checkbox = div.querySelector('input[type="checkbox"]');
            checkbox.checked = this.selectedStores.includes(originalIndex);
            checkbox.addEventListener('change', (e) => this.handleStoreToggle(e));

            const safetyStockSpan = div.querySelector('.store-safety-stock');
            safetyStockSpan.addEventListener('click', (e) => this.handleStoreStockEdit(e, store.Site));

            container.appendChild(div);
        });
        
        console.log('renderStores completed, selectedStores after:', this.selectedStores);
        // renderStores() 會重建所有 row；重建後必須重新套用目前篩選狀態
        this.applyFilters();
    }

    handleStoreToggle(e) {
        const index = parseInt(e.target.value);
        if (e.target.checked) {
            if (!this.selectedStores.includes(index)) {
                this.selectedStores.push(index);
            }
        } else {
            this.selectedStores = this.selectedStores.filter(i => i !== index);
        }
        this.saveToLocalStorage();
        this.updateStoresPreview();
        this.updateStoreCount();
        this.updateCockpitBar();
        this.scheduleAutoCalculate();
    }

    selectAllStores(includeHidden = false) {
        const selector = includeHidden
            ? '#storesContainer .store-item'
            : '#storesContainer .store-item:not(.filtered-out)';
        const visibleItems = document.querySelectorAll(selector);
        visibleItems.forEach(item => {
            const checkbox = item.querySelector('input[type="checkbox"]');
            if (checkbox && !checkbox.checked) {
                checkbox.checked = true;
                const index = parseInt(checkbox.value);
                if (!this.selectedStores.includes(index)) {
                    this.selectedStores.push(index);
                }
            }
        });
        this.saveToLocalStorage();
        this.updateStoresPreview();
        this.updateStoreCount();
        this.updateCockpitBar();
        this.scheduleAutoCalculate();
    }

    deselectAllStores() {
        const visibleItems = document.querySelectorAll('#storesContainer .store-item:not(.filtered-out)');
        visibleItems.forEach(item => {
            const checkbox = item.querySelector('input[type="checkbox"]');
            if (checkbox && checkbox.checked) {
                checkbox.checked = false;
                const index = parseInt(checkbox.value);
                this.selectedStores = this.selectedStores.filter(i => i !== index);
            }
        });
        this.saveToLocalStorage();
        this.updateStoresPreview();
        this.updateStoreCount();
        this.updateCockpitBar();
        this.scheduleAutoCalculate();
    }

    invertSelection() {
        const visibleItems = document.querySelectorAll('#storesContainer .store-item:not(.filtered-out)');
        visibleItems.forEach(item => {
            const checkbox = item.querySelector('input[type="checkbox"]');
            if (checkbox) {
                checkbox.checked = !checkbox.checked;
                const index = parseInt(checkbox.value);
                if (checkbox.checked) {
                    if (!this.selectedStores.includes(index)) {
                        this.selectedStores.push(index);
                    }
                } else {
                    this.selectedStores = this.selectedStores.filter(i => i !== index);
                }
            }
        });
        this.saveToLocalStorage();
        this.updateStoresPreview();
        this.updateStoreCount();
        this.updateCockpitBar();
        this.scheduleAutoCalculate();
    }

    clearFilters() {
        this.activeFilters = {
            region: [],
            category: [],
            size: [],
            type: [],
            storeGroup: [],
            manager: [],
            specialStore: []
        };
        document.querySelectorAll('.category-filters .filter-btn.active').forEach(btn => {
            btn.classList.remove('active');
        });
        this.resetOmStoresPanel();
        this.applyFilters();
    }

    // ==================== 診斷函數 ====================
    
    /**
     * 全面診斷系統狀態和功能
     * 用於排查問題和驗證系統完整性
     */
    runDiagnostics() {
        console.clear();
        console.log('🔍 ========== 系統診斷開始 ==========');
        
        const results = {
            timestamp: new Date().toISOString(),
            checks: {}
        };
        
        // 1. 檢查店鋪數據
        console.log('\n📊 1. 店鋪數據檢查');
        results.checks.stores = {
            total: this.stores.length,
            valid: this.stores.filter(s => s.Site && s.Regional && s.Class && s.Size).length,
            withType: this.stores.filter(s => s.Type).length,
            typeMissing: this.stores.filter(s => !s.Type).map(s => s.Site)
        };
        console.log(`   ✓ 總店鋪數: ${results.checks.stores.total}`);
        console.log(`   ✓ 有效店鋪: ${results.checks.stores.valid}`);
        console.log(`   ✓ 有 Type 屬性: ${results.checks.stores.withType}`);
        if (results.checks.stores.typeMissing.length > 0) {
            console.warn(`   ⚠️  缺少 Type 的店鋪: ${results.checks.stores.typeMissing.join(', ')}`);
        }
        
        // 2. 檢查筛选功能
        console.log('\n🔽 2. 篩選功能檢查');
        results.checks.filters = {
            activeFilters: JSON.stringify(this.activeFilters),
            filterButtons: document.querySelectorAll('.filter-btn').length,
            activeButtons: document.querySelectorAll('.filter-btn.active').length,
            storeItemsTotal: document.querySelectorAll('.store-item').length,
            storeItemsVisible: document.querySelectorAll('.store-item:not([style*="display: none"])').length
        };
        console.log(`   ✓ 過濾按鈕總數: ${results.checks.filters.filterButtons}`);
        console.log(`   ✓ 活躍篩選: ${results.checks.filters.activeButtons}`);
        console.log(`   ✓ 店鋪項目: ${results.checks.filters.storeItemsTotal} (${results.checks.filters.storeItemsVisible} 可見)`);
        console.log(`   ✓ activeFilters 內容:`, this.activeFilters);
        
        // 3. 檢查店鋪選擇
        console.log('\n✅ 3. 店鋪選擇檢查');
        results.checks.selection = {
            selectedCount: this.selectedStores.length,
            selectedIndices: this.selectedStores,
            selectedStores: this.selectedStores.map(idx => this.stores[idx]?.Site || `unknown-${idx}`),
            checkboxesChecked: document.querySelectorAll('.store-item input:checked').length
        };
        console.log(`   ✓ 已選店鋪: ${results.checks.selection.selectedCount}`);
        console.log(`   ✓ 選中複選框: ${results.checks.selection.checkboxesChecked}`);
        if (results.checks.selection.selectedCount !== results.checks.selection.checkboxesChecked) {
            console.warn('   ⚠️  selectedStores 與複選框不同步！');
        }
        
        // 4. 檢查對照表
        console.log('\n📋 4. 對照表檢查');
        const matrixValid = this.isValidMatrixDraftStructure(this.matrixDraft);
        results.checks.matrix = {
            draftStructureValid: matrixValid,
            hasCustomSafetyStock: Object.keys(this.customSafetyStock).length,
            hasCustomStoreStock: Object.keys(this.customStoreStock).length,
            draftSize: Object.keys(this.matrixDraft).length
        };
        console.log(`   ✓ Draft 3D 結構有效: ${matrixValid}`);
        console.log(`   ✓ 自訂對照表值: ${results.checks.matrix.hasCustomSafetyStock}`);
        console.log(`   ✓ 自訂店鋪值: ${results.checks.matrix.hasCustomStoreStock}`);
        
        // 5. 檢查 DOM 元素
        console.log('\n🎨 5. DOM 元素檢查');
        const requiredElements = [
            'storesContainer',
            'matrixContainer',
            'matrixSummaryContainer',
            'calculateBtn',
            'exportBtn',
            'selectAllBtn',
            'clearFiltersBtn'
        ];
        results.checks.dom = {};
        requiredElements.forEach(id => {
            const exists = !!document.getElementById(id);
            results.checks.dom[id] = exists;
            console.log(`   ${exists ? '✓' : '✗'} #${id}`);
        });
        
        // 6. 檢查計算相關
        console.log('\n🧮 6. 計算功能檢查');
        results.checks.calculation = {
            resultsCount: this.results.length,
            summaryResultsCount: this.summaryResults.length,
            lastCalculationTime: this.lastCalculationTime || '未執行'
        };
        console.log(`   ✓ 計算結果: ${results.checks.calculation.resultsCount}`);
        console.log(`   ✓ 摘要結果: ${results.checks.calculation.summaryResultsCount}`);
        
        // 7. 檢查本地儲存
        console.log('\n💾 7. 本地儲存檢查');
        try {
            const stored = localStorage.getItem('safetyStockCalculatorV2');
            results.checks.localStorage = {
                exists: !!stored,
                size: stored ? (stored.length / 1024).toFixed(2) + ' KB' : 'N/A'
            };
            console.log(`   ✓ 儲存存在: ${results.checks.localStorage.exists}`);
            console.log(`   ✓ 大小: ${results.checks.localStorage.size}`);
        } catch (e) {
            console.error('   ✗ localStorage 讀取失敗:', e.message);
        }
        
        console.log('\n📋 診斷報告:', results);
        console.log('🔍 ========== 診斷完成 ==========');
        
        return results;
    }

    // 重設所有店鋪的自訂 Safety Stock 值，恢復為對照表的值
    resetCustomStoreStock() {
        if (this.selectedStores.length === 0) {
            alert('⚠️ 請先選擇要重設的店鋪');
            return;
        }

        // 只處理實際存在自訂值的店鋪；重複按「重設」時也能提供明確反饋
        const customStoreStock = this.customStoreStock || (this.customStoreStock = {});
        const storesToReset = [...new Set(this.selectedStores)]
            .map(index => this.stores[index])
            .filter(store => store && Object.prototype.hasOwnProperty.call(customStoreStock, store.Site));

        if (storesToReset.length === 0) {
            alert('ℹ️ 已選擇的店鋪目前沒有自訂 Safety Stock 值');
            return;
        }

        const storeNames = storesToReset
            .map(store => `${store.Site} ${store.Shop}`)
            .join('\n');

        const confirmMsg = `確認要重設以下 ${storesToReset.length} 間店鋪的自訂 Safety Stock 值？\n\n${storeNames}\n\n系統將恢復使用對照表中的數值。`;

        if (!confirm(confirmMsg)) {
            return;
        }

        // 清除選中店鋪的自訂值
        storesToReset.forEach(store => {
            delete customStoreStock[store.Site];
        });

        // 保存到 localStorage、重新渲染，並立即重算結果，避免表格仍顯示舊值
        this.saveToLocalStorage();
        this.renderStores();
        if (this._calcDebounce) {
            clearTimeout(this._calcDebounce);
            this._calcDebounce = null;
        }
        this.calculate({ silent: true });

        alert(`✅ 已成功重設 ${storesToReset.length} 間店鋪的自訂值`);
    }

    handleFilterClick(e) {
        const btn = e.target.closest('.filter-btn');
        if (!btn) return;
        
        const filterType = btn.dataset.filter;
        const filterValue = btn.dataset.value;
        
        // 如果是OM按鈕，顯示店鋪清單
        if (filterType === 'manager') {
            this.showOmStoresPanel(filterValue);
        }
        
        btn.classList.toggle('active');
        
        if (btn.classList.contains('active')) {
            if (!this.activeFilters[filterType].includes(filterValue)) {
                this.activeFilters[filterType].push(filterValue);
            }
        } else {
            this.activeFilters[filterType] = this.activeFilters[filterType].filter(v => v !== filterValue);
            if (filterType === 'manager' && this.activeFilters.manager.length === 0) {
                this.resetOmStoresPanel();
            }
        }
        
        this.applyFilters();
    }

    // 顯示OM店鋪清單面板（右側面板版本）
    showOmStoresPanel(omName) {
        const title = document.getElementById('omStoresTitle');
        const content = document.getElementById('omStoresContent');
        const count = document.getElementById('omStoresCount');
        
        if (!title || !content) return;
        
        // 獲取該OM的店鋪
        const omStores = this.stores.filter(store => store.OM === omName);
        
        // 更新標題
        title.innerHTML = `👤 ${escapeHtml(omName)} 負責的店鋪`;
        if (count) count.textContent = `共 ${omStores.length} 間`;
        
        // 生成店鋪清單HTML
        if (omStores.length === 0) {
            content.innerHTML = `
                <div class="om-empty-message">
                    <p>暫無店鋪資料</p>
                </div>
            `;
        } else {
            // 按區域和代號排序
            const sortedStores = omStores.sort((a, b) => {
                if (a.Regional !== b.Regional) return a.Regional.localeCompare(b.Regional);
                return a.Site.localeCompare(b.Site);
            });
            
            let html = '<div class="om-stores-grid">';
            sortedStores.forEach(store => {
                const regionColor = store.Regional === 'HK' ? 'var(--color-region-hk)' : 'var(--color-region-mo)';
                const isSpecial = isSpecialAttentionStore(store);
                const omConsult = isOmConsultStore(store.Site);
                const codeBg = isSpecial
                    ? 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)'
                    : regionColor;
                html += `
                    <div class="om-store-item${omConsult ? ' om-store-item-om-consult' : ''}">
                        <span class="om-store-code${isSpecial ? ' om-store-code-special' : ''}${storeCodeIconClass(store)}" style="background:${codeBg};color:${isSpecial ? '#1a1b26' : 'white'}" title="${escapeHtml(storeIconTitle(store))}">${escapeHtml(store.Site)}</span>
                        <span class="om-store-name">${escapeHtml(store.Shop)}</span>
                        ${omConsult ? `<span class="om-store-om-consult-flag" title="${escapeHtml(getOmConsultTitle(store.Site))}">⚠️ 先問OM</span>` : ''}
                        <div class="om-store-badges">
                            <span class="om-store-badge category-${store.Class.toLowerCase()}" style="background:${this.getCategoryColor(store.Class)};color:#ffffff">${escapeHtml(store.Class)}</span>
                            <span class="om-store-badge" style="background:#475569;color:#ffffff">${escapeHtml(store.Size)}</span>
                        </div>
                    </div>
                `;
            });
            html += '</div>';
            
            // 添加區域分佈統計
            const hkStores = omStores.filter(s => s.Regional === 'HK').length;
            const moStores = omStores.filter(s => s.Regional === 'MO').length;
            
            html += `
                <div class="om-stores-summary">
                    <span>📍 區域分佈：</span>
                    <span>
                        ${hkStores > 0 ? `<span style="color:var(--color-region-hk)">🇭🇰 香港 ${hkStores} 間</span>` : ''}
                        ${hkStores > 0 && moStores > 0 ? ' / ' : ''}
                        ${moStores > 0 ? `<span style="color:var(--color-region-mo)">🇲🇴 澳門 ${moStores} 間</span>` : ''}
                    </span>
                </div>
            `;
            
            content.innerHTML = html;
        }
    }

    // 關閉OM店鋪清單面板
    closeOmStoresPanel() {
        const panel = document.getElementById('omStoresPanel');
        if (panel) {
            panel.style.display = 'none';
        }
    }

    // 清除 OM 篩選後，將右側面板恢復為初始提示狀態
    resetOmStoresPanel() {
        const panel = document.getElementById('omStoresPanel');
        const title = document.getElementById('omStoresTitle');
        const count = document.getElementById('omStoresCount');
        const content = document.getElementById('omStoresContent');

        if (panel) panel.style.display = 'flex';
        if (title) title.textContent = '👤 請選擇營運經理查看店鋪';
        if (count) count.textContent = '';
        if (content) {
            content.innerHTML = `
                <div class="om-empty-state">
                    <div class="om-empty-icon">🏪</div>
                    <p>點擊左側營運經理按鈕</p>
                    <p class="om-empty-hint">查看該經理負責的店鋪清單</p>
                </div>
            `;
        }
    }

    // 獲取類別顏色
    getCategoryColor(category) {
        const colors = {
            'A': 'var(--color-category-a)',
            'B': 'var(--color-category-b)',
            'C': 'var(--color-category-c)',
            'D': 'var(--color-category-d)'
        };
        return colors[category] || '#666';
    }

    applyFilters() {
        const container = document.getElementById('storesContainer');
        if (!container) return;
        
        const items = container.querySelectorAll('.store-item');
        items.forEach(item => {
            let show = true;
            
            // 檢查區域篩選
            if (this.activeFilters.region.length > 0) {
                show = show && this.activeFilters.region.includes(item.dataset.region);
            }
            
            // 檢查分類篩選
            if (this.activeFilters.category.length > 0) {
                show = show && this.activeFilters.category.includes(item.dataset.category);
            }
            
            // 檢查尺寸篩選
            if (this.activeFilters.size.length > 0) {
                show = show && this.activeFilters.size.includes(item.dataset.size);
            }
            
            // 檢查客源類型篩選
            if (this.activeFilters.type.length > 0) {
                show = show && this.activeFilters.type.includes(item.dataset.type);
            }
            
            // 檢查店鋪組別篩選 (HA/HB/HC/HD)
            if (this.activeFilters.storeGroup.length > 0) {
                show = show && this.activeFilters.storeGroup.includes(item.dataset.storeGroup);
            }
            
            // 檢查營運經理篩選
            if (this.activeFilters.manager.length > 0) {
                show = show && this.activeFilters.manager.some(m => item.dataset.manager === m);
            }
            
            // 檢查需特別關注店鋪篩選（依 CSV「需特別關注」欄位標記）
            if (this.activeFilters.specialStore.length > 0) {
                show = show && item.dataset.specialattention === '1';
            }
            
            if (show) {
                item.style.display = 'flex';
                item.classList.remove('filtered-out');
            } else {
                item.style.display = 'none';
                item.classList.add('filtered-out');
            }
        });
        
        this.updateStoreCount();
        this.updateStoresPreview();
    }

    updateCheckboxes() {
        this.stores.forEach((_, index) => {
            const checkbox = document.getElementById(`store-${index}`);
            if (checkbox) {
                checkbox.checked = this.selectedStores.includes(index);
            }
        });
    }

    updateStoresPreview() {
        const preview = document.getElementById('storesPreview');
        if (!preview) return;
        
        const selectedCount = this.selectedStores.length;
        const totalCount = this.stores.length;
        
        if (selectedCount === 0) {
            preview.innerHTML = `
                <div class="no-selection">
                    <p>尚未選擇任何店鋪</p>
                    <p class="hint">請勾選左側店鋪或使用篩選功能</p>
                </div>
            `;
            try { this.updateCockpitBar(); } catch (e) {}
            return;
        }
        
        // 按類型分組統計（考慮個別店鋪的自訂值）
        const typeStats = {};
        let totalCustomSS = 0;
        const mode = this.calculationMode;
        this.selectedStores.forEach(idx => {
            const store = this.stores[idx];
            // 防禦性檢查：確保店鋪存在
            if (!store) {
                console.warn(`Store at index ${idx} is undefined, skipping`);
                return;
            }
            const code = this.buildModeTypeCode(store, mode);

            // 計算該店鋪的實際 Safety Stock（不在分貨 OM 範圍的店鋪一律以 0 計）
            const storeActualSS = this.getStoreSafetyStock(store, mode);

            const sizeDisplay = mode === 'mode3' ? '不分類' : store.Size;

            if (!typeStats[code]) {
                typeStats[code] = {
                    region: store.Regional,
                    category: store.Class,
                    size: sizeDisplay,
                    safetyStock: storeActualSS,
                    minSafetyStock: storeActualSS,
                    maxSafetyStock: storeActualSS,
                    avgCustomSS: 0,
                    totalCustomSS: 0,
                    count: 0
                };
            } else {
                typeStats[code].minSafetyStock = Math.min(typeStats[code].minSafetyStock, storeActualSS);
                typeStats[code].maxSafetyStock = Math.max(typeStats[code].maxSafetyStock, storeActualSS);
            }
            typeStats[code].count++;
            typeStats[code].totalCustomSS += storeActualSS;
            totalCustomSS += storeActualSS;
        });
        
        let html = `
            <div class="preview-summary">
                <span>已選擇: <strong>${selectedCount} / ${totalCount}</strong> 間店鋪</span>
            </div>
            <div class="preview-types">
                <table class="preview-table">
                    <thead>
                        <tr>
                            <th>代碼</th>
                            <th>區域</th>
                            <th>類別</th>
                            <th>面積</th>
                            <th>店數</th>
                            <th>SS</th>
                            <th>小計</th>
                        </tr>
                    </thead>
                    <tbody>
        `;
        
        let totalSS = 0;
        Object.keys(typeStats).sort().forEach(code => {
            const stat = typeStats[code];
            const subtotal = stat.totalCustomSS; // 使用考慮個別店鋪自訂值的總計
            totalSS += subtotal;
            const isMixed = stat.minSafetyStock !== stat.maxSafetyStock;
            const avgSafetyStock = Math.round(stat.totalCustomSS / stat.count);
            const displaySafetyStock = isMixed ? avgSafetyStock : stat.safetyStock;
            const ssTitle = isMixed ? '此群組含不同自訂值，顯示平均值' : '';
            html += `
                <tr>
                    <td><strong>${code}</strong></td>
                    <td>${stat.region}</td>
                    <td>${stat.category}</td>
                    <td>${stat.size}</td>
                    <td style="text-align:center">${stat.count}</td>
                    <td style="text-align:center" title="${ssTitle}">${displaySafetyStock}</td>
                    <td style="text-align:center"><strong>${subtotal}</strong></td>
                </tr>
            `;
        });
        
        html += `
                    </tbody>
                    <tfoot>
                        <tr class="total-row">
                            <td colspan="4">總計</td>
                            <td style="text-align:center"><strong>${selectedCount}</strong></td>
                            <td></td>
                            <td style="text-align:center" class="total-highlight"><strong>${totalSS}</strong></td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        `;
        
        preview.innerHTML = html;
        try { this.updateCockpitBar(); } catch (e) {}
    }

    updateStoreCount() {
        const countEl = document.getElementById('storeCount');
        if (countEl) {
            const visibleItems = document.querySelectorAll('#storesContainer .store-item:not(.filtered-out)');
            const selectedVisible = Array.from(visibleItems).filter(item => 
                item.querySelector('input[type="checkbox"]').checked
            ).length;
            countEl.textContent = `顯示 ${visibleItems.length} 間 / 已選 ${this.selectedStores.length} 間`;
        }
    }

    // ==================== Safety Stock Matrix ====================
    
    getSafetyStock(region, category, size, type = 'M', mode = this.calculationMode) {
        if (mode === 'mode2') {
            const key = `${region}-${category}-${size}`;
            if (this.customSafetyStockMode2[key] !== undefined) {
                return this.customSafetyStockMode2[key];
            }
            return getSafetyStockValue(region, category, size, 'M');
        }

        if (mode === 'mode3') {
            const key = `${region}-${category}-${type}`;
            if (this.customSafetyStockMode3[key] !== undefined) {
                return this.customSafetyStockMode3[key];
            }
            return getSafetyStockValue(region, category, 'M', type);
        }

        const key = `${region}-${category}-${type}-${size}`;
        if (this.customSafetyStock[key] !== undefined) {
            return this.customSafetyStock[key];
        }
        return getSafetyStockValue(region, category, size, type);
    }

    getMatrixDraftValue(region, category, size, type = 'M', mode = this.calculationMode) {
        if (mode === 'mode2') {
            if (this.matrixDraftMode2?.[region]?.[category]?.[size] !== undefined) {
                return this.matrixDraftMode2[region][category][size];
            }
            return this.getSafetyStock(region, category, size, type, mode);
        }

        if (mode === 'mode3') {
            if (this.matrixDraftMode3?.[region]?.[category]?.[type] !== undefined) {
                return this.matrixDraftMode3[region][category][type];
            }
            return this.getSafetyStock(region, category, size, type, mode);
        }

        if (this.matrixDraft?.[region]?.[category]?.[type]?.[size] !== undefined) {
            return this.matrixDraft[region][category][type][size];
        }
        return this.getSafetyStock(region, category, size, type, mode);
    }

    buildMatrixDraftFromApplied() {
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const categories = ['A', 'B', 'C', 'D'];
        const regions = ['HK', 'MO'];
        const types = ['T', 'M', 'L'];
        const matrix = {};

        regions.forEach(region => {
            matrix[region] = {};
            categories.forEach(category => {
                matrix[region][category] = {};
                types.forEach(type => {
                    matrix[region][category][type] = {};
                    sizes.forEach(size => {
                        matrix[region][category][type][size] = this.getSafetyStock(region, category, size, type, 'mode1');
                    });
                });
            });
        });

        return matrix;
    }

    buildMatrixDraftMode2() {
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const categories = ['A', 'B', 'C', 'D'];
        const regions = ['HK', 'MO'];
        const matrix = {};

        regions.forEach(region => {
            matrix[region] = {};
            categories.forEach(category => {
                matrix[region][category] = {};
                sizes.forEach(size => {
                    // 用 getSafetyStock（含該模式自訂值），避免草稿重建時顯示值與實際計算值脫鉤
                    matrix[region][category][size] = this.getSafetyStock(region, category, size, 'M', 'mode2');
                });
            });
        });

        return matrix;
    }

    buildMatrixDraftMode3() {
        const categories = ['A', 'B', 'C', 'D'];
        const regions = ['HK', 'MO'];
        const types = ['T', 'M', 'L'];
        const matrix = {};

        regions.forEach(region => {
            matrix[region] = {};
            categories.forEach(category => {
                matrix[region][category] = {};
                types.forEach(type => {
                    // 用 getSafetyStock（含該模式自訂值），避免草稿重建時顯示值與實際計算值脫鉤
                    matrix[region][category][type] = this.getSafetyStock(region, category, 'M', type, 'mode3');
                });
            });
        });

        return matrix;
    }

    buildDefaultMatrix() {
        return SAFETY_STOCK_MATRIX
            ? JSON.parse(JSON.stringify(SAFETY_STOCK_MATRIX))
            : this.buildMatrixDraftFromApplied();
    }

    // 驗證matrixDraft是否為有效的3D結構 (模式1)
    isValidMatrixDraftStructure(matrix) {
        if (!matrix || typeof matrix !== 'object') return false;
        
        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        
        try {
            for (let region of regions) {
                if (!matrix[region]) return false;
                for (let cat of categories) {
                    if (!matrix[region][cat]) return false;
                    for (let type of types) {
                        if (!matrix[region][cat][type]) return false;
                        for (let size of sizes) {
                            const val = matrix[region][cat][type][size];
                            if (typeof val !== 'number' || val < 0) return false;
                        }
                    }
                }
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    isValidMatrixDraftMode2(matrix) {
        if (!matrix || typeof matrix !== 'object') return false;

        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];

        try {
            for (let region of regions) {
                if (!matrix[region]) return false;
                for (let cat of categories) {
                    if (!matrix[region][cat]) return false;
                    for (let size of sizes) {
                        const val = matrix[region][cat][size];
                        if (typeof val !== 'number' || val < 0) return false;
                    }
                }
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    isValidMatrixDraftMode3(matrix) {
        if (!matrix || typeof matrix !== 'object') return false;

        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];

        try {
            for (let region of regions) {
                if (!matrix[region]) return false;
                for (let cat of categories) {
                    if (!matrix[region][cat]) return false;
                    for (let type of types) {
                        const val = matrix[region][cat][type];
                        if (typeof val !== 'number' || val < 0) return false;
                    }
                }
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    renderSafetyStockMatrix() {
        const container = document.getElementById('matrixContainer');
        if (!container) return;
        
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const categories = ['A', 'B', 'C', 'D'];
        const regions = ['HK', 'MO'];
        const types = ['T', 'M', 'L'];
        const typeLabels = { 'T': '遊客', 'M': '混合', 'L': '本地' };
        const mode = this.calculationMode;
        
        let html = '';
        
        regions.forEach(region => {
            html += `
                <div class="matrix-region">
                    <h3 class="region-title region-${region.toLowerCase()}">${REGION_DEFINITIONS[region].name} (${region})</h3>
                    <table class="matrix-table">
                        <thead>
                            <tr>
            `;

            if (mode === 'mode2') {
                html += `
                                <th>級別 \\ 面積</th>
                                ${sizes.map(s => `<th>${s}</th>`).join('')}
                            </tr>
                        </thead>
                        <tbody>
                `;

                categories.forEach(cat => {
                    html += `<tr><td class="category-cell category-${cat.toLowerCase()}">${cat}級</td>`;
                    sizes.forEach(size => {
                        const value = this.getMatrixDraftValue(region, cat, size, 'M', mode);
                        const key = `${region}-${cat}-${size}`;
                        html += `
                            <td class="matrix-cell" data-key="${key}">
                                <span class="display-value">${value}</span>
                                <input type="number" class="edit-value" value="${value}" min="0" style="display:none">
                            </td>
                        `;
                    });
                    html += '</tr>';
                });
            } else if (mode === 'mode3') {
                html += `
                                <th>級別 \\ 類別</th>
                                ${types.map(t => `<th>${typeLabels[t]}</th>`).join('')}
                            </tr>
                        </thead>
                        <tbody>
                `;

                categories.forEach(cat => {
                    html += `<tr><td class="category-cell category-${cat.toLowerCase()}">${cat}級</td>`;
                    types.forEach(type => {
                        const value = this.getMatrixDraftValue(region, cat, 'M', type, mode);
                        const key = `${region}-${cat}-${type}`;
                        html += `
                            <td class="matrix-cell" data-key="${key}">
                                <span class="display-value">${value}</span>
                                <input type="number" class="edit-value" value="${value}" min="0" style="display:none">
                            </td>
                        `;
                    });
                    html += '</tr>';
                });
            } else {
                html += `
                                <th>級別 \\ 類別 \\ 面積</th>
                                ${sizes.map(s => `<th>${s}</th>`).join('')}
                            </tr>
                        </thead>
                        <tbody>
                `;

                categories.forEach(cat => {
                    types.forEach(type => {
                        const rowLabel = `${cat}級(${typeLabels[type]})`;
                        html += `<tr><td class="category-cell category-${cat.toLowerCase()}">${rowLabel}</td>`;
                        sizes.forEach(size => {
                            const value = this.getMatrixDraftValue(region, cat, size, type, mode);
                            const key = `${region}-${cat}-${type}-${size}`;
                            html += `
                                <td class="matrix-cell" data-key="${key}">
                                    <span class="display-value">${value}</span>
                                    <input type="number" class="edit-value" value="${value}" min="0" style="display:none">
                                </td>
                            `;
                        });
                        html += '</tr>';
                    });
                });
            }
            
            html += `
                        </tbody>
                    </table>
                </div>
            `;
        });
        
        container.innerHTML = html;
        
        // 渲染矩陣摘要 + 綁定直接點擊編輯（免去編輯/保存兩步）
        this.renderMatrixSummary();
        this.setupMatrixInlineEdit();
        try { this.updateCockpitBar(); } catch (e) {}
    }

    // 對照表直接編輯：點擊數字即改，失焦/Enter 自動保存並同步全鏈路
    setupMatrixInlineEdit() {
        const container = document.getElementById('matrixContainer');
        if (!container || this._matrixEditBound) return;
        this._matrixEditBound = true;

        container.addEventListener('click', (e) => {
            const cell = e.target.closest('.matrix-cell');
            if (!cell || cell.classList.contains('editing')) return;
            // 若點到 input 本身則忽略
            if (e.target.tagName === 'INPUT') return;
            this.enableSingleMatrixCell(cell);
        });

        container.addEventListener('focusout', (e) => {
            const input = e.target.closest?.('.matrix-cell .edit-value');
            if (!input) return;
            const cell = input.closest('.matrix-cell');
            if (cell && cell.classList.contains('editing')) {
                setTimeout(() => {
                    if (!cell.contains(document.activeElement)) this.saveSingleMatrixCell(cell);
                }, 120);
            }
        }, true);

        container.addEventListener('keydown', (e) => {
            const input = e.target.closest?.('.matrix-cell .edit-value');
            if (!input) return;
            const cell = input.closest('.matrix-cell');
            if (!cell || !cell.classList.contains('editing')) return;
            if (e.key === 'Enter') { e.preventDefault(); this.saveSingleMatrixCell(cell); }
            else if (e.key === 'Escape') { e.preventDefault(); this.cancelSingleMatrixCell(cell); }
        }, true);

        container.addEventListener('input', (e) => {
            if (e.target.closest?.('.matrix-cell .edit-value')) {
                try { this.renderMatrixSummary(); } catch (err) {}
            }
        });
    }

    enableSingleMatrixCell(cell) {
        if (cell.classList.contains('editing')) return;
        const display = cell.querySelector('.display-value');
        const input = cell.querySelector('.edit-value');
        if (!display || !input) return;
        cell.classList.add('editing');
        display.style.display = 'none';
        input.style.display = 'inline-block';
        input.focus();
        input.select();
    }

    cancelSingleMatrixCell(cell) {
        const display = cell.querySelector('.display-value');
        const input = cell.querySelector('.edit-value');
        if (!display || !input) return;
        input.value = display.textContent;
        cell.classList.remove('editing');
        display.style.display = 'inline-block';
        input.style.display = 'none';
        this.flushPendingWeightApply();
    }

    saveSingleMatrixCell(cell) {
        if (!cell.classList.contains('editing')) return;
        const key = cell.dataset.key;
        const input = cell.querySelector('.edit-value');
        const display = cell.querySelector('.display-value');
        if (!key || !input || !display) return;
        const value = Math.max(0, parseInt(input.value) || 0);
        const parts = key.split('-');
        const mode = this.calculationMode;
        try {
            if (mode === 'mode2' && parts.length === 3) {
                const [region, category, size] = parts;
                if (!this.matrixDraftMode2[region]) this.matrixDraftMode2[region] = {};
                if (!this.matrixDraftMode2[region][category]) this.matrixDraftMode2[region][category] = {};
                this.matrixDraftMode2[region][category][size] = value;
            } else if (mode === 'mode3' && parts.length === 3) {
                const [region, category, type] = parts;
                if (!this.matrixDraftMode3[region]) this.matrixDraftMode3[region] = {};
                if (!this.matrixDraftMode3[region][category]) this.matrixDraftMode3[region][category] = {};
                this.matrixDraftMode3[region][category][type] = value;
            } else if (parts.length === 4) {
                const [region, category, type, size] = parts;
                if (!this.matrixDraft[region]) this.matrixDraft[region] = {};
                if (!this.matrixDraft[region][category]) this.matrixDraft[region][category] = {};
                if (!this.matrixDraft[region][category][type]) this.matrixDraft[region][category][type] = {};
                this.matrixDraft[region][category][type][size] = value;
            }
        } catch (err) { console.warn('saveSingleMatrixCell failed', err); }
        display.textContent = value;
        cell.classList.remove('editing');
        display.style.display = 'inline-block';
        input.style.display = 'none';
        // 全鏈路自動同步：草稿→生效→店鋪→重算，不彈 confirm
        this.saveToLocalStorage();
        try { this.syncDraftToApplied({ silent: true }); } catch (e) {}
        try { this.renderStores(); } catch (e) {}
        try { this.renderMatrixSummary(); } catch (e) {}
        try { this.updateCockpitBar(); } catch (e) {}
        this.scheduleAutoCalculate();
        this.flushPendingWeightApply();
    }

    // 計算並渲染對照表統計摘要
    calculateMatrixSummary() {
        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const types = ['T', 'M', 'L'];
        const mode = this.calculationMode;
        
        const summary = {
            HK: { values: [], storeCounts: 0 },
            MO: { values: [], storeCounts: 0 }
        };
        
        // 計算各區域的平均值和店舖數
        regions.forEach(region => {
            if (mode === 'mode2') {
                categories.forEach(category => {
                    sizes.forEach(size => {
                        const value = this.getMatrixDraftValue(region, category, size, 'M', mode);
                        summary[region].values.push(value);

                        const storeCount = this.stores.filter(s => s.Regional === region && s.Class === category && s.Size === size).length;
                        summary[region].storeCounts += storeCount;
                    });
                });
            } else if (mode === 'mode3') {
                categories.forEach(category => {
                    types.forEach(type => {
                        const value = this.getMatrixDraftValue(region, category, 'M', type, mode);
                        summary[region].values.push(value);

                        const storeCount = this.stores.filter(s => s.Regional === region && s.Class === category && s.Type === type).length;
                        summary[region].storeCounts += storeCount;
                    });
                });
            } else {
                categories.forEach(category => {
                    sizes.forEach(size => {
                        types.forEach(type => {
                            const value = this.getMatrixDraftValue(region, category, size, type, mode);
                            summary[region].values.push(value);

                            const storeCount = this.stores.filter(s => s.Regional === region && s.Class === category && s.Size === size && s.Type === type).length;
                            summary[region].storeCounts += storeCount;
                        });
                    });
                });
            }
        });
        
        // 計算各區域的統計數據
        const getRegionStats = (region) => {
            const values = summary[region].values;
            const avg = values.length > 0 ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : '0';
            return { avg, values };
        };
        
        // 計算整體平均值
        const allValues = [...summary.HK.values, ...summary.MO.values];
        const overallAvg = allValues.length > 0 ? (allValues.reduce((a, b) => a + b, 0) / allValues.length).toFixed(1) : '0';
        
        // 計算依現有店舖數量估算總量（只計分貨 OM 範圍內的店鋪）
        let totalHK = 0, totalMO = 0;
        const storesForTotal = (this.selectedStores.length > 0
            ? this.selectedStores.map(idx => this.stores[idx]).filter(Boolean)
            : this.stores
        ).filter(store => this.isStoreInOmScope(store));
        storesForTotal.forEach(store => {
            const value = this.getMatrixDraftValue(store.Regional, store.Class, store.Size, store.Type);
            if (store.Regional === 'HK') {
                totalHK += value;
            } else {
                totalMO += value;
            }
        });
        const totalAll = totalHK + totalMO;
        let totalLabel = this.selectedStores.length > 0
            ? `依已選 ${storesForTotal.length} 間店舖估算總量`
            : '依所有店舖數量估算總量';
        if (this.omScope && this.omScope.length > 0) {
            totalLabel += `（已套用 OM 範圍：${this.omScope.join('、')}）`;
        }
        
        return {
            hk: getRegionStats('HK'),
            mo: getRegionStats('MO'),
            overallAvg,
            totalHK,
            totalMO,
            totalAll,
            totalLabel
        };
    }

    renderMatrixSummary() {
        const summaryContainer = document.getElementById('matrixSummaryContainer');
        if (!summaryContainer) return;
        
        const summary = this.calculateMatrixSummary();

        // 目標總量行（原預覽摘要的增量資訊，二合一後併入此處）
        let targetHtml = '';
        const targetTotal = Math.round(this.weightConfig?.targetTotal || 0);
        if (targetTotal > 0) {
            const diff = targetTotal - summary.totalAll;
            const diffText = diff === 0 ? '✅ 已對齊' : `（差 ${diff}）`;
            targetHtml = `
                    <div class="summary-item highlight">
                        <span class="summary-label">🎯 目標總量:</span>
                        <span class="summary-value">${targetTotal} / 實際 ${summary.totalAll} ${diffText}</span>
                    </div>`;
        }

        const html = `
            <div class="matrix-summary-box">
                <h3>📈 統計摘要</h3>
                <div class="summary-content">
                    <div class="summary-item">
                        <span class="summary-label">🇭🇰 香港 (HK):</span>
                        <span class="summary-value">平均 ${summary.hk.avg}</span>
                    </div>
                    <div class="summary-item">
                        <span class="summary-label">🇲🇴 澳門 (MO):</span>
                        <span class="summary-value">平均 ${summary.mo.avg}</span>
                    </div>
                    <div class="summary-item highlight">
                        <span class="summary-label">📈 整體平均:</span>
                        <span class="summary-value">${summary.overallAvg}</span>
                    </div>
                    <div class="summary-item">
                        <span class="summary-label">🧮 ${summary.totalLabel}:</span>
                        <span class="summary-value">${summary.totalAll} (HK ${summary.totalHK} / MO ${summary.totalMO})</span>
                    </div>${targetHtml}
                </div>
            </div>
        `;
        
        summaryContainer.innerHTML = html;
        try { this.updateCockpitBar(); } catch (e) {}
    }

    enableMatrixEdit() {
        document.querySelectorAll('.matrix-cell').forEach(cell => {
            cell.classList.add('editing');
            cell.querySelector('.display-value').style.display = 'none';
            cell.querySelector('.edit-value').style.display = 'inline-block';
        });
        
        document.getElementById('editMatrixBtn').style.display = 'none';
        document.getElementById('saveMatrixBtn').style.display = 'inline-block';
        document.getElementById('cancelMatrixBtn').style.display = 'inline-block';
        document.getElementById('resetMatrixBtn').style.display = 'inline-block';
        
        // 設置即時摘要更新
        this.setupMatrixEditListeners();
    }

    saveMatrixEdit() {
        try {
            let savedCount = 0;
            const mode = this.calculationMode;
            document.querySelectorAll('.matrix-cell').forEach(cell => {
                try {
                    const key = cell.dataset.key;
                    const input = cell.querySelector('.edit-value');
                    const display = cell.querySelector('.display-value');
                    
                    if (!input || !display) {
                        console.warn(`跳過無效單元格: ${key}`);
                        return;
                    }
                    
                    const value = Math.max(0, parseInt(input.value) || 0);
                    const parts = key.split('-');

                    if (mode === 'mode2') {
                        if (parts.length !== 3) {
                            console.error(`無效的 key 格式: ${key} (長度: ${parts.length})`);
                            return;
                        }

                        const [region, category, size] = parts;
                        if (!this.matrixDraftMode2[region]) this.matrixDraftMode2[region] = {};
                        if (!this.matrixDraftMode2[region][category]) this.matrixDraftMode2[region][category] = {};
                        this.matrixDraftMode2[region][category][size] = value;
                    } else if (mode === 'mode3') {
                        if (parts.length !== 3) {
                            console.error(`無效的 key 格式: ${key} (長度: ${parts.length})`);
                            return;
                        }

                        const [region, category, type] = parts;
                        if (!this.matrixDraftMode3[region]) this.matrixDraftMode3[region] = {};
                        if (!this.matrixDraftMode3[region][category]) this.matrixDraftMode3[region][category] = {};
                        this.matrixDraftMode3[region][category][type] = value;
                    } else {
                        if (parts.length !== 4) {
                            console.error(`無效的 key 格式: ${key} (長度: ${parts.length})`);
                            return;
                        }

                        const [region, category, type, size] = parts;
                        if (!this.matrixDraft[region]) this.matrixDraft[region] = {};
                        if (!this.matrixDraft[region][category]) this.matrixDraft[region][category] = {};
                        if (!this.matrixDraft[region][category][type]) this.matrixDraft[region][category][type] = {};
                        this.matrixDraft[region][category][type][size] = value;
                    }

                    display.textContent = value;
                    
                    cell.classList.remove('editing');
                    display.style.display = 'inline-block';
                    input.style.display = 'none';
                    
                    savedCount++;
                } catch (cellErr) {
                    console.error('儲存單個單元格時出錯:', cellErr);
                }
            });
            
            console.log(`成功保存 ${savedCount} 個單元格`);
            
            document.getElementById('editMatrixBtn').style.display = 'inline-block';
            document.getElementById('saveMatrixBtn').style.display = 'none';
            document.getElementById('cancelMatrixBtn').style.display = 'none';
            document.getElementById('resetMatrixBtn').style.display = 'none';
            
            this.saveToLocalStorage();
            this.renderMatrixSummary(); // 更新統計摘要
            this.showToast(`✅ 對照表已保存 (${savedCount} 個值)，已自動同步店鋪`);
            try { this.syncDraftToApplied({ silent: true }); } catch (e) {}
            try { this.renderStores(); } catch (e) {}
            try { this.updateCockpitBar(); } catch (e) {}
            this.scheduleAutoCalculate();
        } catch (err) {
            console.error('保存矩陣編輯時出錯:', err);
            this.showToast('❌ 保存失敗，請檢查瀏覽器控制台查看錯誤信息');
        }
    }

    cancelMatrixEdit() {
        this.renderSafetyStockMatrix();
        
        document.getElementById('editMatrixBtn').style.display = 'inline-block';
        document.getElementById('saveMatrixBtn').style.display = 'none';
        document.getElementById('cancelMatrixBtn').style.display = 'none';
        document.getElementById('resetMatrixBtn').style.display = 'none';
    }

    resetMatrix() {
        if (!this._adminVerified) { this.showToast('❌ 請先解鎖管理區域'); return; }
        if (confirm('確定要重置 Safety Stock 對照表為預設值嗎？')) {
            if (this.calculationMode === 'mode2') {
                this.customSafetyStockMode2 = {};
                this.matrixDraftMode2 = this.buildMatrixDraftMode2();
            } else if (this.calculationMode === 'mode3') {
                this.customSafetyStockMode3 = {};
                this.matrixDraftMode3 = this.buildMatrixDraftMode3();
            } else {
                this.customSafetyStock = {};
                this.matrixDraft = this.buildDefaultMatrix();
            }
            this.syncDraftToApplied({ silent: true });
            this.renderSafetyStockMatrix();
            this.saveToLocalStorage();
            this.renderMatrixSummary(); // 更新統計摘要
            // 同步店鋪清單、預覽與既有結果，避免重置後畫面／匯出仍是舊值
            try { this.renderStores(); } catch (e) {}
            try { this.updateStoresPreview(); } catch (e) {}
            try { this.updateCockpitBar(); } catch (e) {}
            this.scheduleAutoCalculate();
        }
    }

    applyMatrixToStores(options = {}) {
        // 免確認：直接同步（保留舊行為：清除已選店鋪的個別自訂值，讓對照表生效）
        const selectedSites = new Set(
            this.selectedStores
                .map(index => this.stores[index])
                .filter(store => store && store.Site)
                .map(store => store.Site)
        );
        let clearedStoreCustom = 0;
        if (selectedSites.size > 0) {
            selectedSites.forEach(site => {
                if (this.customStoreStock[site] !== undefined) {
                    delete this.customStoreStock[site];
                    clearedStoreCustom++;
                }
            });
        }

        // 同步更新所有依賴 store 的介面（店鋪清單／預覽／已算結果），避免重置後仍顯示舊值
        this.syncDraftToApplied({ silent: true });
        this.renderStores();
        this.updateStoresPreview();
        this.updateCockpitBar();
        this.renderMatrixSummary();
        this.scheduleAutoCalculate();
        if (!options.silent) {
            this.showToast(clearedStoreCustom > 0
                ? `✅ 對照表已套用到選擇店鋪（已清除 ${clearedStoreCustom} 間個別自訂值）`
                : '✅ 對照表已套用到選擇店鋪');
        }
    }

    // ==================== 計算函數 ====================

    clearCalculationResults() {
        this.results = [];
        this.summaryResults = [];

        const resultBody = document.getElementById('resultTableBody');
        if (resultBody) {
            resultBody.innerHTML = '<tr><td colspan="9" class="empty-message">請選擇店鋪後點擊「計算」按鈕</td></tr>';
        }

        const detailCols = this.firstAllocEnabled ? 12 : 11;
        const detailBody = document.getElementById('detailTableBody');
        if (detailBody) {
            detailBody.innerHTML = `<tr><td id="advDetailEmptyCell" colspan="${detailCols}" class="empty-message">請選擇店鋪後點擊「計算」按鈕</td></tr>`;
        }

        const omSummaryBody = document.getElementById('omSummaryTableBody');
        if (omSummaryBody) {
            omSummaryBody.innerHTML = '<tr><td colspan="7" class="empty-message">請選擇店鋪後點擊「計算」按鈕</td></tr>';
        }

        const statsContainer = document.getElementById('statsContainer');
        if (statsContainer) statsContainer.style.display = 'none';
        this.updateStats(0, 0, 0);

        try { this.updateCockpitBar(); } catch (e) {}
        try { this.refreshQuickReportForMode(); } catch (e) {}
    }

    calculate(options = {}) {
        if (this.selectedStores.length === 0) {
            this.clearCalculationResults();
            if (!options.silent) alert('請至少選擇一間店鋪');
            return;
        }
        
        this.results = [];
        this.summaryResults = [];
        
        const mode = this.calculationMode;

        // 計算每間店鋪的結果
        this.selectedStores.forEach(storeIndex => {
            const store = this.stores[storeIndex];
            // 優先使用個別店鋪的自訂值，否則使用對照表值再根據 Type 調整；
            // 不在分貨 OM 範圍的店鋪一律 0（不佔用 Safety）
            const safetyStock = this.getStoreSafetyStock(store, mode);
            const typeCode = this.buildModeTypeCode(store, mode);
            const baseType = store.Type || 'M';
            const resultType = mode === 'mode2' ? 'M' : baseType;
            const resultSize = mode === 'mode3' ? 'M' : store.Size;
            const displayType = mode === 'mode2' ? '不分類' : baseType;
            const displaySize = mode === 'mode3' ? '不分類' : store.Size;

            this.results.push({
                code: store.Site,
                name: store.Shop,
                region: store.Regional,
                category: store.Class,
                size: resultSize,
                type: resultType,
                displaySize: displaySize,
                displayType: displayType,
                typeCode: typeCode,
                safetyStock: safetyStock,
                remarks: '',
                carry: safetyStock > 0 // 如果 Safety Stock > 0 則 carry
            });
        });
        
        // 按類型彙總（群內若含不同個別自訂值，顯示平均；與預覽/快速報表一致）
        const typeSummary = {};
        this.results.forEach(result => {
            if (!typeSummary[result.typeCode]) {
                typeSummary[result.typeCode] = {
                    typeCode: result.typeCode,
                    region: result.region,
                    category: result.category,
                    size: result.size,
                    type: result.type,
                    displaySize: result.displaySize,
                    displayType: result.displayType,
                    safetyStock: result.safetyStock,
                    ssMin: result.safetyStock,
                    ssMax: result.safetyStock,
                    displaySs: result.safetyStock,
                    storeCount: 0,
                    allShopQty: 0,
                    stores: []
                };
            }
            typeSummary[result.typeCode].storeCount++;
            typeSummary[result.typeCode].allShopQty += result.safetyStock;
            typeSummary[result.typeCode].stores.push(result.name);
            if (result.safetyStock < typeSummary[result.typeCode].ssMin) {
                typeSummary[result.typeCode].ssMin = result.safetyStock;
            }
            if (result.safetyStock > typeSummary[result.typeCode].ssMax) {
                typeSummary[result.typeCode].ssMax = result.safetyStock;
            }
        });

        Object.values(typeSummary).forEach(g => {
            g.displaySs = g.ssMax !== g.ssMin && g.storeCount > 0
                ? Math.round(g.allShopQty / g.storeCount)
                : g.safetyStock;
        });
        
        // 轉換為陣列並排序
        const typeOrder = { T: 1, M: 2, L: 3 };
        this.summaryResults = Object.values(typeSummary).sort((a, b) => {
            if (a.region !== b.region) return a.region.localeCompare(b.region);
            if (a.category !== b.category) return a.category.localeCompare(b.category);

            if (mode === 'mode3') {
                return (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
            }

            if (mode === 'mode1') {
                const typeDiff = (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
                if (typeDiff !== 0) return typeDiff;
            }

            return (SIZE_DEFINITIONS[a.size]?.order || 0) - (SIZE_DEFINITIONS[b.size]?.order || 0);
        });
        
        this.displayResults();
        this.displayOmSummary(); // 新增 OM 彙總顯示
        this.saveToLocalStorage();
        try { this.updateCockpitBar(); } catch (e) {}
        try { this.refreshQuickReportForMode(); } catch (e) {}
    }

    // 防抖自動重算：勾選 / 改參數後免手動按計算
    scheduleAutoCalculate(options = {}) {
        // 選取或參數改變後，先使上一輪結果失效，避免匯出舊資料
        if (options.invalidate !== false && (this.results.length > 0 || this.summaryResults.length > 0)) {
            this.clearCalculationResults();
        }

        // 沒有選中店鋪時，立即清除上一輪結果並取消待處理的重算
        if (this.selectedStores.length === 0) {
            this.clearCalculationResults();
            if (this._calcDebounce) {
                clearTimeout(this._calcDebounce);
                this._calcDebounce = null;
            }
            return;
        }

        if (!this.autoCalc) {
            // 關閉自動計算時，也要取消之前已排程的計算
            if (this._calcDebounce) {
                clearTimeout(this._calcDebounce);
                this._calcDebounce = null;
            }
            try { this.updateCockpitBar(); } catch (e) {}
            return;
        }
        if (this._calcDebounce) clearTimeout(this._calcDebounce);
        this._calcDebounce = setTimeout(() => {
            this._calcDebounce = null;
            // 使用者可能在上次排程後關閉自動計算
            if (!this.autoCalc) return;
            if (this.selectedStores.length === 0) {
                try { this.updateCockpitBar(); } catch (e) {}
                return;
            }
            this.calculate({ silent: true });
        }, 350);
    }

    // 駕駛艙總覽：已選數 / 預估總量 / 目標，不用捲動也看得到
    updateCockpitBar() {
        const selEl = document.getElementById('cockpitSelected');
        const totalEl = document.getElementById('cockpitTotal');
        const targetEl = document.getElementById('cockpitTarget');
        if (!selEl && !totalEl && !targetEl) return;
        const mode = this.calculationMode;
        let total = 0;
        this.selectedStores.forEach(idx => {
            const s = this.stores[idx];
            if (!s) return;
            // 真相來源與 calculate() 一致：個別自訂值 > 已生效對照表值（含分貨 OM 範圍過濾）。
            // 刻意不用 getMatrixDraftValue（草稿），避免草稿未同步時駕駛艙與計算結果脫鉤。
            total += (this.getStoreSafetyStock(s, mode) || 0);
        });
        // 若已有計算結果，優先用結果總量（與表格一致）
        if (this.summaryResults && this.summaryResults.length > 0) {
            total = this.summaryResults.reduce((a, r) => a + (r.allShopQty || 0), 0);
        }
        if (selEl) selEl.textContent = this.selectedStores.length;
        if (totalEl) totalEl.textContent = total;
        if (targetEl) {
            const t = document.getElementById('targetTotal');
            const v = t ? parseFloat(t.value) : NaN;
            targetEl.textContent = (!isNaN(v) && v > 0) ? v : '—';
        }
    }

    displayResults() {
        const tbody = document.getElementById('resultTableBody');
        if (!tbody) return;
        
        tbody.innerHTML = '';
        
        let totalStores = 0;
        let totalSafetyStock = 0;
        let carryCount = 0;
        
        // 按區域分組
        const regions = ['HK', 'MO'];

        // 每個群組實際有 Safety > 0 的店舖數（群組混合 0 值／OM 範圍外店舖時不可直接用 storeCount）
        const carryCountByTypeCode = {};
        this.results.forEach(r => {
            if (r.safetyStock > 0) {
                carryCountByTypeCode[r.typeCode] = (carryCountByTypeCode[r.typeCode] || 0) + 1;
            }
        });
        
        regions.forEach(region => {
            const regionResults = this.summaryResults.filter(r => r.region === region);
            if (regionResults.length === 0) return;
            
            // 區域標題
            const regionRow = document.createElement('tr');
            regionRow.className = 'group-header';
            regionRow.innerHTML = `<td colspan="9" class="region-header-${region.toLowerCase()}">${REGION_DEFINITIONS[region].name}</td>`;
            tbody.appendChild(regionRow);
            
            // 數據行
            regionResults.forEach(result => {
                const tr = document.createElement('tr');
                tr.className = 'data-row';
                tr.dataset.typeCode = result.typeCode;

                const displaySs = result.displaySs ?? result.safetyStock;
                const isMixed = (result.ssMax ?? displaySs) !== (result.ssMin ?? displaySs);
                const ssTitle = isMixed ? '此群組含不同自訂值，顯示平均值' : '';
                const carryStatus = result.allShopQty > 0 ? 'Y' : 'FALSE';
                carryCount += carryCountByTypeCode[result.typeCode] || 0;
                
                // Type 標籤樣式（商業級高對比配色）
                const typeColors = { 'T': '#9f1239', 'M': '#0f766e', 'L': '#0369a1', '不分類': '#475569' };
                const typeLabels = { 'T': '遊客', 'M': '混合', 'L': '本地' };
                const typeDisplay = result.displayType || typeLabels[result.type] || '-';
                const typeColor = typeColors[typeDisplay] || typeColors[result.type] || '#475569';
                const typeKey = (result.type || 'm').toLowerCase();
                
                tr.innerHTML = `
                    <td>${result.region}</td>
                    <td><span class="badge category-${result.category.toLowerCase()}">${result.category}</span></td>
                    <td><span class="badge badge-neutral">${result.displaySize || result.size}</span></td>
                    <td><span class="badge type-badge-${typeKey}" style="background:${typeColor}; color:#ffffff;">${typeDisplay}</span></td>
                    <td><strong>${result.typeCode}</strong></td>
                    <td style="text-align:center">${result.storeCount}</td>
                    <td style="text-align:center" class="editable-cell" data-field="safetyStock" title="${ssTitle}">
                        <span class="display-value">${displaySs}</span>
                        <input type="number" class="edit-value" value="${displaySs}" min="0" style="display:none">
                    </td>
                    <td style="text-align:center;font-weight:bold">${result.allShopQty}</td>
                    <td class="carry-status ${carryStatus === 'Y' ? 'carry-yes' : 'carry-no'}">${carryStatus}</td>
                `;
                tbody.appendChild(tr);
                
                totalStores += result.storeCount;
                totalSafetyStock += result.allShopQty;
            });
        });
        
        // 總計行
        const totalRow = document.createElement('tr');
        totalRow.className = 'total-row';
        totalRow.innerHTML = `
            <td colspan="5" style="text-align:right">TOTAL:</td>
            <td style="text-align:center"><strong>${totalStores}</strong></td>
            <td style="text-align:center">Safety Stock:</td>
            <td style="text-align:center" class="total-highlight"><strong>${totalSafetyStock}</strong></td>
            <td></td>
        `;
        tbody.appendChild(totalRow);
        
        // Carry 統計行
        const carryRow = document.createElement('tr');
        carryRow.className = 'carry-row';
        carryRow.innerHTML = `
            <td colspan="5" style="text-align:right">No. of shops carry:</td>
            <td style="text-align:center"><strong>${carryCount}</strong></td>
            <td colspan="3"></td>
        `;
        tbody.appendChild(carryRow);
        
        // 更新統計信息
        this.updateStats(totalStores, totalSafetyStock, carryCount);
        
        // 顯示統計容器
        const statsContainer = document.getElementById('statsContainer');
        if (statsContainer) {
            statsContainer.style.display = 'grid';
        }
        
        // 顯示詳細清單
        this.displayDetailedResults();
        try { this.updateCockpitBar(); } catch (e) {}
    }

    displayDetailedResults() {
        const detailBody = document.getElementById('detailTableBody');
        if (!detailBody) return;
        
        detailBody.innerHTML = '';
        
        // 按區域、分類、名稱排序
        const sortedResults = [...this.results].sort((a, b) => {
            if (a.region !== b.region) return a.region.localeCompare(b.region);
            if (a.category !== b.category) return a.category.localeCompare(b.category);
            return a.name.localeCompare(b.name);
        });
        
        sortedResults.forEach((result, index) => {
            const tr = document.createElement('tr');
            tr.className = 'detail-row';
            
            // 從店鋪清單中找到 OM 資訊
            const store = this.storeMap.get(result.code);
            const omName = store?.OM || '未分配';
            const storeType = store?.Type || result.type || '';
            
            const carryStatus = result.safetyStock > 0 ? 'Y' : 'FALSE';
            const firstAllocQty = this.calcFirstAllocQty(result.safetyStock);
            const firstAllocCell = this.firstAllocEnabled
                ? `<td class="detail-cell-firstalloc" title="Safety Qty ${result.safetyStock} × ${this.firstAllocPct}%（四捨五入）；Buyer 需自行開 STO / PO">${firstAllocQty}</td>`
                : '';
            
            // Type 標籤樣式（商業級高對比配色）
            const typeColors = { 'T': '#9f1239', 'M': '#0f766e', 'L': '#0369a1' };
            const typeLabels = { 'T': '遊客', 'M': '混合', 'L': '本地' };
            const typeColor = typeColors[storeType] || '#475569';
            const typeLabel = typeLabels[storeType] || '-';
            const typeKey = (storeType || 'm').toLowerCase();
            const isSpecial = isSpecialAttentionStore(store);
            const omConsultFlag = isOmConsultStore(result.code)
                ? `<span class="detail-om-consult-flag" title="${escapeHtml(getOmConsultTitle(result.code))}">⚠️ 先問OM</span>`
                : '';

            tr.innerHTML = `
                <td>${escapeHtml(result.region)}</td>
                <td><span class="detail-code">${escapeHtml(result.code)}</span></td>
                <td><strong>${escapeHtml(result.name)}</strong></td>
                <td><span class="badge type-badge-${typeKey}" style="background:${typeColor}; color:#ffffff;">${escapeHtml(typeLabel)}</span></td>
                <td><span class="detail-type-code">${escapeHtml(result.typeCode)}</span></td>
                <td><span class="badge category-${escapeHtml(String(result.category).toLowerCase())}">${escapeHtml(result.category)}</span></td>
                <td><span class="badge badge-neutral">${escapeHtml(store?.Size || result.size)}</span></td>
                <td style="text-align:center; font-weight:700;">${result.safetyStock}</td>
                ${firstAllocCell}
                <td>${escapeHtml(omName)}</td>
                <td class="carry-status ${carryStatus === 'Y' ? 'carry-yes' : 'carry-no'}">${carryStatus}</td>
                <td class="special-attention-cell"${isSpecial ? ` title="${specialAttentionTitle()}"` : ''}>${isSpecial ? '⭐ 需特別關注' : ''}${omConsultFlag}</td>
            `;
            detailBody.appendChild(tr);
        });
    }

    // ==================== OM 彙總功能 ====================
    
    /**
     * 計算按 OM 分組的彙總結果
     */
    calculateOmSummary() {
        const omSummary = {};
        
        this.results.forEach(result => {
            // 從 stores 中找到對應的店鋪獲取 OM 資訊
            const store = this.storeMap.get(result.code);
            const omName = store?.OM || '未分配';
            
            if (!omSummary[omName]) {
                omSummary[omName] = {
                    omName: omName,
                    storeCount: 0,
                    totalSS: 0,
                    hkCount: 0,
                    moCount: 0,
                    categoryCount: { A: 0, B: 0, C: 0, D: 0 },
                    carryCount: 0,
                    stores: []
                };
            }
            
            omSummary[omName].storeCount++;
            omSummary[omName].totalSS += result.safetyStock;
            if (result.safetyStock > 0) {
                omSummary[omName].carryCount++;
            }
            
            if (result.region === 'HK') {
                omSummary[omName].hkCount++;
            } else {
                omSummary[omName].moCount++;
            }
            
            omSummary[omName].categoryCount[result.category]++;
            omSummary[omName].stores.push(result.name);
        });
        
        // 計算平均值和比例
        const grandTotalSS = Object.values(omSummary).reduce((sum, om) => sum + om.totalSS, 0);
        
        Object.values(omSummary).forEach(om => {
            om.avgSS = om.storeCount > 0 ? Math.round(om.totalSS / om.storeCount) : 0;
            om.percentage = grandTotalSS > 0 ? ((om.totalSS / grandTotalSS) * 100).toFixed(1) : 0;
            om.carryCount = om.carryCount || 0;
        });
        
        // 轉換為陣列並按店鋪數量排序
        return Object.values(omSummary).sort((a, b) => b.storeCount - a.storeCount);
    }

    /**
     * 顯示 OM 彙總表格
     */
    displayOmSummary() {
        const tbody = document.getElementById('omSummaryTableBody');
        if (!tbody) return;
        
        const omSummary = this.calculateOmSummary();
        
        if (omSummary.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="7" class="empty-message">沒有 OM 資料</td>
                </tr>
            `;
            return;
        }
        
        let html = '';
        let totalStores = 0;
        let totalSS = 0;
        
        omSummary.forEach(om => {
            const regionDisplay = om.moCount === 0 ? '🇭🇰 香港' : 
                                  om.hkCount === 0 ? '🇲🇴 澳門' : '🇭🇰🇲🇴 港澳';
            
            // 類型分佈標籤
            const categoryTags = [];
            if (om.categoryCount.A > 0) categoryTags.push(`<span class="om-badge om-badge-a">A:${om.categoryCount.A}</span>`);
            if (om.categoryCount.B > 0) categoryTags.push(`<span class="om-badge om-badge-b">B:${om.categoryCount.B}</span>`);
            if (om.categoryCount.C > 0) categoryTags.push(`<span class="om-badge om-badge-c">C:${om.categoryCount.C}</span>`);
            if (om.categoryCount.D > 0) categoryTags.push(`<span class="om-badge om-badge-d">D:${om.categoryCount.D}</span>`);
            
            html += `
                <tr>
                    <td><strong>${escapeHtml(om.omName)}</strong></td>
                    <td>${regionDisplay}</td>
                    <td style="text-align:center">${om.storeCount}</td>
                    <td style="text-align:center">${om.avgSS}</td>
                    <td style="text-align:center;font-weight:bold;color:var(--color-primary)">${om.totalSS}</td>
                    <td>
                        <div class="percentage-bar">
                            <div class="percentage-fill" style="width:${om.percentage}%"></div>
                            <span>${om.percentage}%</span>
                        </div>
                    </td>
                    <td style="text-align:center">${om.carryCount}</td>
                </tr>
                <tr class="category-detail-row">
                    <td colspan="7" class="category-tags">${categoryTags.join(' ')}</td>
                </tr>
            `;
            
            totalStores += om.storeCount;
            totalSS += om.totalSS;
        });
        
        // 總計行
        html += `
            <tr class="total-row">
                <td colspan="2" style="text-align:right"><strong>總計:</strong></td>
                <td style="text-align:center"><strong>${totalStores}</strong></td>
                <td></td>
                <td style="text-align:center" class="total-highlight"><strong>${totalSS}</strong></td>
                <td style="text-align:center">${totalSS > 0 ? '100%' : '0%'}</td>
                <td></td>
            </tr>
        `;
        
        tbody.innerHTML = html;
    }

    updateStats(totalStores, totalSafetyStock, carryCount) {
        const statsEl = {
            totalShops: document.getElementById('totalShops'),
            totalSafetyStock: document.getElementById('totalSafetyStock'),
            carryShops: document.getElementById('carryShops')
        };
        
        if (statsEl.totalShops) statsEl.totalShops.textContent = totalStores;
        if (statsEl.totalSafetyStock) statsEl.totalSafetyStock.textContent = totalSafetyStock;
        if (statsEl.carryShops) statsEl.carryShops.textContent = carryCount;
        this.updateAdvancedFirstAllocStats();
    }

    // ==================== 編輯功能 ====================
    
    setupInlineEditListeners() {
        const tbody = document.getElementById('resultTableBody');
        if (!tbody) return;
        
        tbody.addEventListener('click', (e) => {
            const cell = e.target.closest('.editable-cell');
            if (cell) {
                this.enableCellEdit(cell);
            }
        });
        
        tbody.addEventListener('focusout', (e) => {
            const cell = e.target.closest('.editable-cell');
            if (cell && cell.classList.contains('editing')) {
                setTimeout(() => {
                    if (!cell.contains(document.activeElement)) {
                        this.saveCellEdit(cell);
                    }
                }, 100);
            }
        }, true);
        
        tbody.addEventListener('keydown', (e) => {
            const cell = e.target.closest('.editable-cell');
            if (!cell || !cell.classList.contains('editing')) return;
            
            if (e.key === 'Enter') {
                e.preventDefault();
                this.saveCellEdit(cell);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.cancelCellEdit(cell);
            }
        }, true);
    }

    enableCellEdit(cell) {
        if (cell.classList.contains('editing')) return;
        
        const currentlyEditing = document.querySelector('.editable-cell.editing');
        if (currentlyEditing) {
            this.saveCellEdit(currentlyEditing);
        }
        
        cell.classList.add('editing');
        const displayValue = cell.querySelector('.display-value');
        const editValue = cell.querySelector('.edit-value');
        
        if (displayValue && editValue) {
            displayValue.style.display = 'none';
            editValue.style.display = 'inline-block';
            editValue.focus();
            editValue.select();
        }
    }

    saveCellEdit(cell) {
        if (!cell.classList.contains('editing')) return;
        
        const row = cell.closest('.data-row');
        const editValue = cell.querySelector('.edit-value');
        const displayValue = cell.querySelector('.display-value');
        
        if (!editValue || !row) return;
        
        const typeCode = row.dataset.typeCode;
        const newValue = Math.max(0, parseInt(editValue.value) || 0);
        const mode = this.calculationMode;
        
        // 更新 summaryResults
        const result = this.summaryResults.find(r => r.typeCode === typeCode);
        let clearedStoreCustom = 0;
        if (result) {
            result.safetyStock = newValue;

            // 不在分貨 OM 範圍的店舖一律維持 0，不可被群組編輯蓋成非 0
            let inScopeCount = 0;
            this.results.forEach(r => {
                if (r.typeCode !== typeCode) return;
                const st = this.storeMap.get(r.code);
                const inScope = !st || this.isStoreInOmScope(st);
                r.safetyStock = inScope ? newValue : 0;
                if (inScope) inScopeCount++;
            });

            // 該群組成員若留有個別店鋪自訂值，下次 calculate() 會優先採用、蓋過剛設的群組值；
            // 一併清除，否則這次群組編輯對這些店形同無效
            this.results.forEach(r => {
                if (r.typeCode === typeCode && this.customStoreStock[r.code] !== undefined) {
                    delete this.customStoreStock[r.code];
                    clearedStoreCustom++;
                }
            });

            result.allShopQty = inScopeCount * newValue;
            // 群組含 OM 範圍外店舖時維持 0／新值的混合狀態，與 calculate() 的平均顯示一致
            result.ssMin = inScopeCount < result.storeCount ? 0 : newValue;
            result.ssMax = inScopeCount > 0 ? newValue : 0;
            result.displaySs = result.ssMin !== result.ssMax
                ? Math.round(result.allShopQty / result.storeCount)
                : result.ssMax;

            if (mode === 'mode2') {
                const key = `${result.region}-${result.category}-${result.size}`;
                this.customSafetyStockMode2[key] = newValue;

                if (!this.matrixDraftMode2[result.region]) this.matrixDraftMode2[result.region] = {};
                if (!this.matrixDraftMode2[result.region][result.category]) this.matrixDraftMode2[result.region][result.category] = {};
                this.matrixDraftMode2[result.region][result.category][result.size] = newValue;
            } else if (mode === 'mode3') {
                const key = `${result.region}-${result.category}-${result.type}`;
                this.customSafetyStockMode3[key] = newValue;

                if (!this.matrixDraftMode3[result.region]) this.matrixDraftMode3[result.region] = {};
                if (!this.matrixDraftMode3[result.region][result.category]) this.matrixDraftMode3[result.region][result.category] = {};
                this.matrixDraftMode3[result.region][result.category][result.type] = newValue;
            } else {
                const key = `${result.region}-${result.category}-${result.type}-${result.size}`;
                this.customSafetyStock[key] = newValue;

                if (!this.matrixDraft[result.region]) this.matrixDraft[result.region] = {};
                if (!this.matrixDraft[result.region][result.category]) this.matrixDraft[result.region][result.category] = {};
                if (!this.matrixDraft[result.region][result.category][result.type]) this.matrixDraft[result.region][result.category][result.type] = {};
                this.matrixDraft[result.region][result.category][result.type][result.size] = newValue;
            }
        }
        
        displayValue.textContent = newValue;
        
        cell.classList.remove('editing');
        displayValue.style.display = 'inline-block';
        editValue.style.display = 'none';
        
        // 重新顯示結果以更新總計，並同步所有依賴結果的區塊
        this.displayResults();
        try { this.displayOmSummary(); } catch (e) {}
        try { this.renderMatrixSummary(); } catch (e) {}
        try { this.refreshQuickReportForMode(); } catch (e) {}
        this.saveToLocalStorage();
        try { this.renderStores(); } catch (e) {}
        try { this.updateCockpitBar(); } catch (e) {}
        if (clearedStoreCustom > 0) {
            this.showToast(`✅ 群組值已更新（已清除 ${clearedStoreCustom} 間個別自訂值，統一使用群組值）`);
        }
    }

    cancelCellEdit(cell) {
        if (!cell.classList.contains('editing')) return;
        
        const displayValue = cell.querySelector('.display-value');
        const editValue = cell.querySelector('.edit-value');
        
        editValue.value = displayValue.textContent;
        
        cell.classList.remove('editing');
        displayValue.style.display = 'inline-block';
        editValue.style.display = 'none';
    }

    // ==================== 導出/導入函數 ====================
    
    // 生成格式化的檔案名稱 (safetystock_YYYYMMDD_HHMMSS)
    generateFileName(prefix = 'safetystock', extension = 'csv') {
        const now = new Date();
        const hkFormatter = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Hong_Kong',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
        
        const parts = hkFormatter.formatToParts(now);
        const getPart = (type) => parts.find(p => p.type === type)?.value;
        
        const year = getPart('year');
        const month = getPart('month');
        const day = getPart('day');
        const hour = getPart('hour');
        const minute = getPart('minute');
        const second = getPart('second');
        
        const timestamp = `${year}${month}${day}_${hour}${minute}${second}`;
        return `${prefix}_${timestamp}.${extension}`;
    }

    downloadBlob(blob, fileName) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', fileName);
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // SheetJS 缺失時的統一處理：Excel 不可用時提供 CSV 替代，避免按鈕無反應
    // @returns {boolean} true = XLSX 可用可繼續；false = 已轉用 fallback，呼叫方應直接 return
    handleMissingXLSX(fallbackFn, featureName = 'Excel 匯出') {
        if (typeof XLSX !== 'undefined') return true;
        const useCsv = confirm(
            `${featureName}元件載入失敗（可能離線或 CDN 被擋）。\n按「確定」改用 CSV 匯出（Excel 可直接開啟），按「取消」則返回。`
        );
        if (useCsv && typeof fallbackFn === 'function') {
            try { fallbackFn(); } catch (e) { console.warn('CSV fallback failed', e); }
        }
        return false;
    }

    // 快速報表無 XLSX 時的 CSV fallback（僅匯出已勾選列，與 Excel 版同資料來源）
    qrExportCsvFallback() {
        const checkedRows = document.querySelectorAll('#qrTableBody .qr-chk:checked');
        const visibleCheckedRows = Array.from(checkedRows).filter(chk => {
            const row = chk.closest('tr');
            return row && !row.classList.contains('qr-row-hidden');
        });
        if (visibleCheckedRows.length === 0) {
            alert('請至少勾選一間店鋪');
            return;
        }
        const mode = this.calculationMode;
        const faEnabled = Boolean(this.firstAllocEnabled);
        let csv = '\uFEFF代號,店鋪名稱,區域,舖類,面積/類型,類型代碼,OM,Safety Stock' + (faEnabled ? ',首次派貨 Qty' : '') + ',Carry\n';
        visibleCheckedRows.forEach(chk => {
            const idx = parseInt(chk.dataset.idx);
            const store = this.stores[idx];
            if (!store) return;
            const ss = this.getStoreSafetyStock(store, mode);
            const tc = this.buildModeTypeCode(store, mode);
            const dim = mode === 'mode3' ? this.getStoreTypeLabel(store.Type || 'M') : store.Size;
            const carry = ss > 0 ? 'Y' : '';
            const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
            const faCol = faEnabled ? `,${this.calcFirstAllocQty(ss)}` : '';
            // 欄位順序必須與表頭一致：代號,店鋪名稱,區域,舖類,面積/類型,類型代碼,OM,Safety Stock[,首次派貨],Carry
            csv += `${q(store.Site)},${q(store.Shop)},${q(store.Regional)},${q(store.Class)},${q(dim)},${q(tc)},${q(store.OM || '')},${ss}${faCol},${q(carry)}\n`;
        });
        this.downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), this.generateFileName('safetystock_quickreport', 'csv'));
    }
    
    exportToCSV() {
        if (this.summaryResults.length === 0) {
            alert('請先計算結果');
            return;
        }
        
        let csv = '\uFEFF'; // BOM for UTF-8
        
        // ========== 第一頁：店舖詳細清單（優先顯示）==========
        const faEnabledCsv = Boolean(this.firstAllocEnabled);
        csv += '店舖詳細清單\n';
        csv += `生成日期: ${new Date().toLocaleString('zh-TW')}\n\n`;
        csv += 'HK/MO,代號,店舖,類型代碼,舖類,貨場面積,Safety Stock' + (faEnabledCsv ? ',首次派貨 Qty' : '') + ',Carry,需特別關注\n';

        this.results.forEach(result => {
            const carry = result.safetyStock > 0 ? 'Y' : 'FALSE';
            const store = this.storeMap.get(result.code);
            const storeSize = store?.Size || result.size;
            const specialFlag = [
                isSpecialAttentionStore(store) ? '需特別關注' : '',
                isOmConsultStore(result.code) ? '⚠️ 先問OM' : ''
            ].filter(Boolean).join('；');
            const faCol = faEnabledCsv ? `,${this.calcFirstAllocQty(result.safetyStock)}` : '';
            csv += `${result.region},${result.code},"${result.name}",${result.typeCode},${result.category},${storeSize},${result.safetyStock}${faCol},${carry},${specialFlag}\n`;
        });
        
        // 分頁分隔（空行）
        csv += '\n\n\n\n\n\n\n\n\n\n';
        
        // ========== 第二頁：Safety Stock 計算結果 - 彙總表 ==========
        csv += 'Safety Stock 計算結果 - 彙總表\n';
        csv += `生成日期: ${new Date().toLocaleString('zh-TW')}\n\n`;
        csv += 'HK/MO,舖類,貨場面積,代碼,店舖數量,Safety Stock,ALL SHOP QTY,Carry\n';
        
        let totalStores = 0;
        let totalSS = 0;
        
        this.summaryResults.forEach(result => {
            const carry = result.allShopQty > 0 ? 'Y' : 'FALSE';
            const sizeDisplay = result.displaySize || result.size;
            const displaySs = result.displaySs ?? result.safetyStock;
            csv += `${result.region},${result.category},${sizeDisplay},${result.typeCode},${result.storeCount},${displaySs},${result.allShopQty},${carry}\n`;
            totalStores += result.storeCount;
            totalSS += result.allShopQty;
        });
        
        csv += `\nTOTAL:,,,,${totalStores},,${totalSS},\n`;
        
        // ========== 第四頁：按 OM 彙總 ==========
        csv += '\n\n\n\n\n\n\n\n\n\n';
        csv += '按營運經理 (OM) 彙總\n';
        csv += `生成日期: ${new Date().toLocaleString('zh-TW')}\n\n`;
        csv += '營運經理,區域分佈,店舖數量,平均SS,SS總計,佔比,Carry,A類店,B類店,C類店,D類店\n';
        
        const omSummary = this.calculateOmSummary();
        let omTotalStores = 0;
        let omTotalSS = 0;
        
        omSummary.forEach(om => {
            const region = om.moCount === 0 ? 'HK' : om.hkCount === 0 ? 'MO' : 'HK+MO';
            csv += `${om.omName},${region},${om.storeCount},${om.avgSS},${om.totalSS},${om.percentage}%,${om.carryCount},${om.categoryCount.A},${om.categoryCount.B},${om.categoryCount.C},${om.categoryCount.D}\n`;
            omTotalStores += om.storeCount;
            omTotalSS += om.totalSS;
        });
        
        csv += `\nTOTAL:,,${omTotalStores},,${omTotalSS},${omTotalSS > 0 ? '100%' : '0%'},,,\n`;
        
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        this.downloadBlob(blob, this.generateFileName('safetystock', 'csv'));
    }

    exportToExcel() {
        if (this.summaryResults.length === 0) {
            alert('請先計算結果');
            return;
        }

        // SheetJS 缺失時改用 CSV（Excel 可直接開啟）
        if (!this.handleMissingXLSX(() => this.exportToCSV(), 'Excel 匯出')) {
            return;
        }

        // 創建工作簿
        const wb = XLSX.utils.book_new();
        
        // 獲取香港時區的日期時間
        const now = new Date();
        const hkFormatter = new Intl.DateTimeFormat('zh-TW', {
            timeZone: 'Asia/Hong_Kong',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const dateTimeStr = hkFormatter.format(now);

        // ========== 第一個工作表：Safety Stock 剪貼清單（第 1 列直接為標題，方便剪貼，RF 排前、ND 排後） ==========
        const skuVal = this.ezSku || '';
        const selectedSiteMap = new Map(this.results.map(r => [r.code, r]));
        const allExportRows = this.stores.map(store => {
            const res = selectedSiteMap.get(store.Site);
            const ss = res ? res.safetyStock : 0;
            const status = ss > 0 ? 'RF' : 'ND';
            const notes = [];
            if (!res) notes.push('未選擇');
            if (isOmConsultStore(store.Site)) notes.push('⚠️ 先問OM');
            if (getSaleStoreNote(store.Site)) notes.push('特賣場');
            if (isSpecialAttentionStore(store)) notes.push('需特別關注');
            return {
                sku: skuVal,
                site: store.Site,
                ss,
                firstAllocQty: this.calcFirstAllocQty(ss),
                shop: store.Shop,
                typeLabel: this.ezFormatTypeLabel(store.Type || 'M'),
                storeClass: store.Class,
                status,
                region: store.Regional,
                size: store.Size,
                om: store.OM || '',
                note: notes.join(' / ')
            };
        }).sort((a, b) => {
            if (a.status !== b.status) return a.status === 'RF' ? -1 : 1;
            return a.site.localeCompare(b.site);
        });

        const advFirstAllocEnabled = Boolean(this.firstAllocEnabled);
        const advFirstAllocTotal = allExportRows.reduce((s, r) => s + r.firstAllocQty, 0);
        const advTotalSS = allExportRows.reduce((s, r) => s + (Number(r.ss) || 0), 0);
        const detailHeader = ['SKU', 'Site Code', 'Safety Qty'];
        if (advFirstAllocEnabled) detailHeader.push('首次派貨 Qty');
        detailHeader.push('店舖名稱', '類別', 'Class', 'RF/ND', '區域', '面積', 'OM', '備註');
        const detailData = [detailHeader];
        allExportRows.forEach(r => {
            const row = [r.sku, r.site, r.ss];
            if (advFirstAllocEnabled) row.push(r.firstAllocQty);
            row.push(r.shop, r.typeLabel, r.storeClass, r.status, r.region, r.size, r.om, r.note);
            detailData.push(row);
        });
        if (advFirstAllocEnabled) {
            detailData.push([]);
            detailData.push([
                '合計', '', advTotalSS, advFirstAllocTotal,
                '', '', '', '', '', '', '',
                '⚠️ 首次派貨數量需由 Buyer 自行開 STO / PO（此工具不會自動下單）'
            ]);
        }

        const wsDetail = XLSX.utils.aoa_to_sheet(detailData);
        wsDetail['!cols'] = advFirstAllocEnabled
            ? [
                { wch: 16 }, { wch: 11 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 11 },
                { wch: 8 }, { wch: 9 }, { wch: 7 }, { wch: 7 }, { wch: 10 }, { wch: 42 }
            ]
            : [
                { wch: 16 }, { wch: 11 }, { wch: 12 }, { wch: 16 }, { wch: 11 },
                { wch: 8 }, { wch: 9 }, { wch: 7 }, { wch: 7 }, { wch: 10 }, { wch: 18 }
            ];

        XLSX.utils.book_append_sheet(wb, wsDetail, 'Safety Stock 剪貼清單');

        // ========== 第二個工作表：彙總表 ==========
        let totalStores = 0;
        let totalSS = 0;

        const summaryData = [
            ['Safety Stock 計算結果 - 彙總表'],
            ['⚠️ 重要提示：此工具僅協助計算，並非直接申請！Buyer 更改 Safety Stock 必須於 X:/to RP team 填寫並提交申請表。'],
            [`SKU: ${skuVal || '（未填寫）'}  |  生成日期: ${dateTimeStr}${getOmConsultReminderText() ? '  |  ' + getOmConsultReminderText() : ''}`],
            [],
            ['HK/MO', '舖類', '貨場面積', '類型代碼', '店舖數量', 'Safety Stock', 'ALL SHOP QTY', 'Carry']
        ];

        this.summaryResults.forEach(result => {
            const carry = result.allShopQty > 0 ? 'Y' : 'FALSE';
            const sizeDisplay = result.displaySize || result.size;
            const displaySs = result.displaySs ?? result.safetyStock;
            summaryData.push([
                result.region,
                result.category,
                sizeDisplay,
                result.typeCode,
                result.storeCount,
                displaySs,
                result.allShopQty,
                carry
            ]);
            totalStores += result.storeCount;
            totalSS += result.allShopQty;
        });

        // 添加總計行
        summaryData.push([]);
        summaryData.push(['TOTAL:', '', '', '', totalStores, '', totalSS, '']);

        const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
        
        // 設置欄寬
        wsSummary['!cols'] = [
            { wch: 10 },  // HK/MO
            { wch: 8 },   // 舖類
            { wch: 12 },  // 貨場面積
            { wch: 12 },  // 類型代碼
            { wch: 12 },  // 店舖數量
            { wch: 14 },  // Safety Stock
            { wch: 14 },  // ALL SHOP QTY
            { wch: 10 }   // Carry
        ];

        XLSX.utils.book_append_sheet(wb, wsSummary, '彙總表');

        // ========== 第三個工作表：按 OM 彙總 ==========
        const omSummaryData = [
            ['按營運經理 (OM) 彙總'],
            [`生成日期: ${dateTimeStr}`],
            [],
            ['營運經理', '區域分佈', '店舖數量', '平均SS', 'SS總計', '佔比', 'Carry', 'A類店', 'B類店', 'C類店', 'D類店']
        ];

        const omSummary = this.calculateOmSummary();
        let omTotalStores = 0;
        let omTotalSS = 0;

        omSummary.forEach(om => {
            const region = om.moCount === 0 ? 'HK' : om.hkCount === 0 ? 'MO' : 'HK+MO';
            omSummaryData.push([
                om.omName,
                region,
                om.storeCount,
                om.avgSS,
                om.totalSS,
                `${om.percentage}%`,
                om.carryCount,
                om.categoryCount.A,
                om.categoryCount.B,
                om.categoryCount.C,
                om.categoryCount.D
            ]);
            omTotalStores += om.storeCount;
            omTotalSS += om.totalSS;
        });

        // 添加總計行
        omSummaryData.push([]);
        omSummaryData.push(['TOTAL:', '', omTotalStores, '', omTotalSS, omTotalSS > 0 ? '100%' : '0%', '', '', '', '', '']);

        const wsOmSummary = XLSX.utils.aoa_to_sheet(omSummaryData);
        
        // 設置欄寬
        wsOmSummary['!cols'] = [
            { wch: 15 },  // 營運經理
            { wch: 12 },  // 區域分佈
            { wch: 12 },  // 店舖數量
            { wch: 12 },  // 平均SS
            { wch: 12 },  // SS總計
            { wch: 12 },  // 佔比
            { wch: 10 },  // Carry
            { wch: 10 },  // A類店
            { wch: 10 },  // B類店
            { wch: 10 },  // C類店
            { wch: 10 }   // D類店
        ];

        XLSX.utils.book_append_sheet(wb, wsOmSummary, 'OM彙總');

        if (advFirstAllocEnabled) {
            const faEntries = this.results.map(r => {
                const store = this.storeMap.get(r.code);
                return {
                    sku: skuVal,
                    site: r.code,
                    firstAllocQty: this.calcFirstAllocQty(r.safetyStock),
                    safetyQty: r.safetyStock,
                    shop: r.name,
                    region: r.region,
                    om: store?.OM || ''
                };
            });
            const wsFa = XLSX.utils.aoa_to_sheet(this.buildFirstAllocSheetAoa(faEntries));
            wsFa['!cols'] = this.firstAllocSheetCols();
            XLSX.utils.book_append_sheet(wb, wsFa, '首次派貨 (需自行開STO-PO)');
        }
        
        // 匯出檔案
        const fileName = this.generateFileName('safetystock', 'xlsx');
        XLSX.writeFile(wb, fileName);
    }

    // ==================== 匯出含公式的 Excel ====================
    exportToExcelWithFormulas() {
        if (this.summaryResults.length === 0) {
            alert('請先計算結果');
            return;
        }

        // 含公式版必須有 SheetJS；缺失時退回 CSV（公式無法在 CSV 保留，但數值與明細完整）
        if (!this.handleMissingXLSX(() => this.exportToCSV(), 'Excel（含公式）匯出')) {
            return;
        }

        // 創建工作簿
        const wb = XLSX.utils.book_new();
        
        // 獲取香港時區的日期時間
        const now = new Date();
        const hkFormatter = new Intl.DateTimeFormat('zh-TW', {
            timeZone: 'Asia/Hong_Kong',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const dateTimeStr = hkFormatter.format(now);

        const mode = this.calculationMode;

        // ========== 第一個工作表：Safety Stock 對照表（可編輯，含公式）==========
        const matrixData = this.buildEditableMatrixForExcelByMode(mode);
        const wsMatrix = XLSX.utils.aoa_to_sheet(matrixData);
        
        // 設置欄寬
        wsMatrix['!cols'] = mode === 'mode3'
            ? [
                { wch: 14 },  // 區域/舖類
                { wch: 12 },  // 遊客
                { wch: 12 },  // 混合
                { wch: 12 }   // 本地
            ]
            : [
                { wch: 12 },  // 區域/舖類/尺寸
                { wch: 12 },  // XL
                { wch: 12 },  // L
                { wch: 12 },  // M
                { wch: 12 },  // S
                { wch: 12 }   // XS
            ];

        XLSX.utils.book_append_sheet(wb, wsMatrix, '對照表');

        // ========== 第二個工作表：店舖詳細清單（含公式） ==========
        // 需特別關注固定放最後欄（J），D/E/G/I 欄的跨表公式不受影響
        // 首次派貨 Qty 開啟時加在最後欄（K），不動原有欄位順序及跨表公式
        const formulaFirstAllocEnabled = Boolean(this.firstAllocEnabled);
        const formulaFirstAllocPct = this.firstAllocPct || 150;
        const formulaDetailHeader = ['HK/MO', '代號', '店舖', '類型代碼', '舖類', '貨場面積', 'Safety Stock', 'Carry', 'OM', '需特別關注'];
        if (formulaFirstAllocEnabled) formulaDetailHeader.push('首次派貨 Qty');
        const detailData = [
            ['店舖詳細清單'],
            [`生成日期: ${dateTimeStr}${getOmConsultReminderText() ? '  |  ' + getOmConsultReminderText() : ''}`],
            [],
            formulaDetailHeader
        ];

        // 對照表數據位置（會在對照表工作表中）
        const matrixSheetRef = '對照表';
        
        this.results.forEach((result, index) => {
            const store = this.storeMap.get(result.code);
            const om = (store && store.OM) ? store.OM : '未分配';
            const storeSize = store?.Size || result.size;
            const typeForFormula = mode === 'mode2' ? 'M' : (store?.Type || result.type || 'M');
            const sizeForFormula = mode === 'mode3' ? 'M' : storeSize;

            // Excel列號（1-based，加上標題和空行）
            const rowNum = 5 + index;
            // Carry 用活公式跟隨 G 欄，避免改對照表後 Carry 過期
            const carryFormula = `IF(G${rowNum}>0,"Y","FALSE")`;
            // 個別店鋪自訂值不在對照表裡，VLOOKUP 查不到，必須輸出靜態數才與網頁一致；
            // 不在分貨 OM 範圍的店鋪同樣輸出靜態值（0），否則公式查表結果會與網頁不符；
            // 其餘用公式查詢對照表，保持改表即連動
            const hasStoreCustom = this.customStoreStock[result.code] !== undefined;
            const safetyStockCell = (hasStoreCustom || !this.isStoreInOmScope(store))
                ? result.safetyStock
                : this.buildSafetyStockFormula(
                    result.region,
                    result.category,
                    sizeForFormula,
                    typeForFormula,
                    matrixSheetRef,
                    mode
                );

            const detailRow = [
                result.region,
                result.code,
                result.name,
                result.typeCode,
                result.category,
                storeSize,
                safetyStockCell,
                carryFormula,
                om,
                [
                    isSpecialAttentionStore(store) ? '需特別關注' : '',
                    isOmConsultStore(result.code) ? '⚠️ 先問OM' : ''
                ].filter(Boolean).join('；')
            ];
            if (formulaFirstAllocEnabled) {
                detailRow.push(`ROUND(G${rowNum}*${formulaFirstAllocPct}/100,0)`);
            }
            detailData.push(detailRow);
        });

        const wsDetail = XLSX.utils.aoa_to_sheet(detailData);

        // 設置欄寬
        wsDetail['!cols'] = [
            { wch: 10 },  // HK/MO
            { wch: 10 },  // 代號
            { wch: 20 },  // 店舖
            { wch: 12 },  // 類型代碼
            { wch: 8 },   // 舖類
            { wch: 12 },  // 貨場面積
            { wch: 14 },  // Safety Stock
            { wch: 10 },  // Carry
            { wch: 12 },  // OM
            { wch: 12 },  // 需特別關注
            ...(formulaFirstAllocEnabled ? [{ wch: 14 }] : []) // 首次派貨 Qty
        ];

        // 設置公式屬性，使其被識別為公式（靜態數值欄保留原快取值，與網頁一致）
        detailData.forEach((row, idx) => {
            if (idx >= 4) { // 跳過標題行
                const res = this.results[idx - 4];
                const cachedSs = res ? res.safetyStock : 0;
                // Safety Stock列：字串才是公式；數字是個別店鋪自訂靜態值，不設公式
                if (typeof row[6] === 'string' && row[6]) {
                    const cellRef = XLSX.utils.encode_cell({ r: idx, c: 6 });
                    if (wsDetail[cellRef]) {
                        wsDetail[cellRef].t = 'n';
                        wsDetail[cellRef].f = row[6]; // 設置為公式
                        wsDetail[cellRef].v = cachedSs;
                    }
                }
                // Carry列：一律為活公式
                if (typeof row[7] === 'string' && row[7]) {
                    const carryRef = XLSX.utils.encode_cell({ r: idx, c: 7 });
                    if (wsDetail[carryRef]) {
                        wsDetail[carryRef].t = 's';
                        wsDetail[carryRef].f = row[7];
                        wsDetail[carryRef].v = cachedSs > 0 ? 'Y' : 'FALSE';
                    }
                }
                // 首次派貨 Qty 列（K）：ROUND(Safety Stock × 比例, 0)
                if (formulaFirstAllocEnabled && typeof row[10] === 'string' && row[10]) {
                    const faRef = XLSX.utils.encode_cell({ r: idx, c: 10 });
                    if (wsDetail[faRef]) {
                        wsDetail[faRef].t = 'n';
                        wsDetail[faRef].f = row[10];
                        wsDetail[faRef].v = this.calcFirstAllocQty(cachedSs);
                    }
                }
            }
        });

        XLSX.utils.book_append_sheet(wb, wsDetail, '店舖詳細清單');

        // ========== 第三個工作表：彙總表（含公式） ==========
        const summaryDataFormulas = [
            ['Safety Stock 計算結果 - 彙總表'],
            [`生成日期: ${dateTimeStr}`],
            [],
            ['HK/MO', '舖類', '貨場面積', '類型代碼', '店舖數量', 'Safety Stock', 'ALL SHOP QTY', 'Carry']
        ];

        this.summaryResults.forEach((result, idx) => {
            // 使用類型代碼做彙總，適用所有模式
            const storeCountFormula = `COUNTIF('店舖詳細清單'!D:D,"${result.typeCode}")`;
            const safetyStockSumFormula = `SUMIF('店舖詳細清單'!D:D,"${result.typeCode}",'店舖詳細清單'!G:G)`;
            // Safety Stock 欄為單店值（總和÷店數），ALL SHOP QTY 欄為群組總和，兩者語義不同
            const safetyStockPerStoreFormula = `IF(${storeCountFormula}=0,0,ROUND(${safetyStockSumFormula}/${storeCountFormula},0))`;
            const carryFormula = `IF(${safetyStockSumFormula}>0,"Y","FALSE")`;
            const sizeDisplay = result.displaySize || result.size;

            summaryDataFormulas.push([
                result.region,
                result.category,
                sizeDisplay,
                result.typeCode,
                storeCountFormula,
                safetyStockPerStoreFormula,
                safetyStockSumFormula, // ALL SHOP QTY 為群組總和
                carryFormula
            ]);
        });

        // 添加總計行（含公式）
        summaryDataFormulas.push([]);
        const totalRow = [
            'TOTAL:',
            '',
            '',
            '',
            `COUNTA('店舖詳細清單'!B:B)-1`, // B 欄非空 = 表頭 1 格 + N 筆資料，故減 1
            '',
            `SUM('彙總表'!G5:G${4 + this.summaryResults.length})`, // 彙總所有Safety Stock
            ''
        ];
        summaryDataFormulas.push(totalRow);

        const wsSummary = XLSX.utils.aoa_to_sheet(summaryDataFormulas);
        
        // 設置欄寬
        wsSummary['!cols'] = [
            { wch: 10 },  // HK/MO
            { wch: 8 },   // 舖類
            { wch: 12 },  // 貨場面積
            { wch: 12 },  // 類型代碼
            { wch: 12 },  // 店舖數量
            { wch: 14 },  // Safety Stock
            { wch: 14 },  // ALL SHOP QTY
            { wch: 10 }   // Carry
        ];

        // 設置公式屬性（同時寫入正確快取值，讓不重新計算的檢視器/預覽也顯示與網頁一致）
        summaryDataFormulas.forEach((row, idx) => {
            if (idx >= 4 && idx < 4 + this.summaryResults.length) {
                const sres = this.summaryResults[idx - 4] || {};
                const cachedCount = Number(sres.storeCount) || 0;
                const cachedSs = Number(sres.displaySs ?? sres.safetyStock) || 0;
                const cachedQty = Number(sres.allShopQty) || 0;
                // 店舖數量列
                const countCellRef = XLSX.utils.encode_cell({ r: idx, c: 4 });
                if (wsSummary[countCellRef]) {
                    wsSummary[countCellRef].t = 'n';
                    wsSummary[countCellRef].f = row[4];
                    wsSummary[countCellRef].v = cachedCount;
                }
                // Safety Stock列
                const ssCellRef = XLSX.utils.encode_cell({ r: idx, c: 5 });
                if (wsSummary[ssCellRef]) {
                    wsSummary[ssCellRef].t = 'n';
                    wsSummary[ssCellRef].f = row[5];
                    wsSummary[ssCellRef].v = cachedSs;
                }
                // ALL SHOP QTY列
                const qtyRefCell = XLSX.utils.encode_cell({ r: idx, c: 6 });
                if (wsSummary[qtyRefCell]) {
                    wsSummary[qtyRefCell].t = 'n';
                    wsSummary[qtyRefCell].f = row[6];
                    wsSummary[qtyRefCell].v = cachedQty;
                }
                // Carry列
                const carryCellRef = XLSX.utils.encode_cell({ r: idx, c: 7 });
                if (wsSummary[carryCellRef]) {
                    wsSummary[carryCellRef].t = 's';
                    wsSummary[carryCellRef].f = row[7];
                    wsSummary[carryCellRef].v = cachedQty > 0 ? 'Y' : 'FALSE';
                }
            } else if (idx === 4 + this.summaryResults.length + 1) {
                // 總計行
                const cachedTotalStores = this.results.length;
                const cachedTotalQty = this.summaryResults.reduce((sum, r) => sum + (Number(r.allShopQty) || 0), 0);
                const totalCountRef = XLSX.utils.encode_cell({ r: idx, c: 4 });
                if (wsSummary[totalCountRef]) {
                    wsSummary[totalCountRef].t = 'n';
                    wsSummary[totalCountRef].f = row[4];
                    wsSummary[totalCountRef].v = cachedTotalStores;
                }
                const totalSsRef = XLSX.utils.encode_cell({ r: idx, c: 6 });
                if (wsSummary[totalSsRef]) {
                    wsSummary[totalSsRef].t = 'n';
                    wsSummary[totalSsRef].f = row[6];
                    wsSummary[totalSsRef].v = cachedTotalQty;
                }
            }
        });

        XLSX.utils.book_append_sheet(wb, wsSummary, '彙總表');

        // ========== 第四個工作表：按 OM 彙總（含公式） ==========
        const omSummaryDataFormulas = [
            ['按營運經理 (OM) 彙總'],
            [`生成日期: ${dateTimeStr}`],
            [],
            ['營運經理', '區域分佈', '店舖數量', '平均SS', 'SS總計', '佔比', 'Carry', 'A類店', 'B類店', 'C類店', 'D類店']
        ];

        const omSummary = this.calculateOmSummary();

        omSummary.forEach((om, idx) => {
            const region = om.moCount === 0 ? 'HK' : om.hkCount === 0 ? 'MO' : 'HK+MO';
            
            // 使用公式計算OM下的店舖數量
            const omStoreCountFormula = `COUNTIF('店舖詳細清單'!I:I,"${om.omName}")`;
            
            // 使用公式計算OM下的SS總計
            const omTotalSSFormula = `SUMIF('店舖詳細清單'!I:I,"${om.omName}",'店舖詳細清單'!G:G)`;
            
            // 平均SS = SS總計 / 店舖數量（ROUND 取整，與網頁 Math.round 一致）
            const omAvgSSFormula = `IF(${omStoreCountFormula}=0,0,ROUND(${omTotalSSFormula}/${omStoreCountFormula},0))`;
            
            // 佔比 = SS總計 / 全部SS總計 * 100
            const omPercentageFormula = `IF(SUM('OM彙總'!E:E)=0,0,ROUND(${omTotalSSFormula}/SUM('OM彙總'!E5:E${4 + omSummary.length})*100,1))`;
            
            // Carry標誌
            const omCarryFormula = `IF(${omTotalSSFormula}>0,"Y","FALSE")`;
            
            // 各類店舖數
            const categoryAFormula = `COUNTIFS('店舖詳細清單'!I:I,"${om.omName}",'店舖詳細清單'!E:E,"A")`;
            const categoryBFormula = `COUNTIFS('店舖詳細清單'!I:I,"${om.omName}",'店舖詳細清單'!E:E,"B")`;
            const categoryCFormula = `COUNTIFS('店舖詳細清單'!I:I,"${om.omName}",'店舖詳細清單'!E:E,"C")`;
            const categoryDFormula = `COUNTIFS('店舖詳細清單'!I:I,"${om.omName}",'店舖詳細清單'!E:E,"D")`;
            
            omSummaryDataFormulas.push([
                om.omName,
                region,
                omStoreCountFormula,
                omAvgSSFormula,
                omTotalSSFormula,
                omPercentageFormula,
                omCarryFormula,
                categoryAFormula,
                categoryBFormula,
                categoryCFormula,
                categoryDFormula
            ]);
        });

        // 添加總計行（含公式）
        const omGrandTotalSS = omSummary.reduce((sum, om) => sum + (Number(om.totalSS) || 0), 0);
        omSummaryDataFormulas.push([]);
        omSummaryDataFormulas.push([
            'TOTAL:',
            '',
            `SUM('OM彙總'!C5:C${4 + omSummary.length})`,
            '',
            `SUM('OM彙總'!E5:E${4 + omSummary.length})`,
            omGrandTotalSS > 0 ? '100%' : '0%',
            '',
            '',
            '',
            '',
            ''
        ]);

        const wsOmSummary = XLSX.utils.aoa_to_sheet(omSummaryDataFormulas);
        
        // 設置欄寬
        wsOmSummary['!cols'] = [
            { wch: 15 },  // 營運經理
            { wch: 12 },  // 區域分佈
            { wch: 12 },  // 店舖數量
            { wch: 12 },  // 平均SS
            { wch: 12 },  // SS總計
            { wch: 12 },  // 佔比
            { wch: 10 },  // Carry
            { wch: 10 },  // A類店
            { wch: 10 },  // B類店
            { wch: 10 },  // C類店
            { wch: 10 }   // D類店
        ];

        // 設置公式屬性（同時寫入正確快取值，讓不重新計算的檢視器/預覽也顯示與網頁一致）
        omSummaryDataFormulas.forEach((row, idx) => {
            if (idx >= 4 && idx < 4 + omSummary.length) {
                const om = omSummary[idx - 4] || {};
                const cachedOm = {
                    2: Number(om.storeCount) || 0,
                    3: Number(om.avgSS) || 0,
                    4: Number(om.totalSS) || 0,
                    5: Number(om.percentage) || 0,
                    6: (Number(om.totalSS) || 0) > 0 ? 'Y' : 'FALSE',
                    7: Number(om.categoryCount && om.categoryCount.A) || 0,
                    8: Number(om.categoryCount && om.categoryCount.B) || 0,
                    9: Number(om.categoryCount && om.categoryCount.C) || 0,
                    10: Number(om.categoryCount && om.categoryCount.D) || 0
                };
                // 各種需要公式的列（第 6 欄 Carry 為字串公式，其餘皆為數值公式）
                [2, 3, 4, 5, 6, 7, 8, 9, 10].forEach(col => {
                    const cellRef = XLSX.utils.encode_cell({ r: idx, c: col });
                    if (wsOmSummary[cellRef] && row[col]) {
                        wsOmSummary[cellRef].t = col === 6 ? 's' : 'n';
                        wsOmSummary[cellRef].f = row[col];
                        wsOmSummary[cellRef].v = cachedOm[col];
                    }
                });
            } else if (idx === 4 + omSummary.length + 1) {
                // 總計行
                const cachedOmStores = omSummary.reduce((sum, om) => sum + (Number(om.storeCount) || 0), 0);
                const cachedOmTotalSs = omSummary.reduce((sum, om) => sum + (Number(om.totalSS) || 0), 0);
                const cachedOmTotal = { 2: cachedOmStores, 4: cachedOmTotalSs };
                [2, 4].forEach(col => {
                    const cellRef = XLSX.utils.encode_cell({ r: idx, c: col });
                    if (wsOmSummary[cellRef] && row[col]) {
                        wsOmSummary[cellRef].t = 'n';
                        wsOmSummary[cellRef].f = row[col];
                        wsOmSummary[cellRef].v = cachedOmTotal[col];
                    }
                });
            }
        });

        XLSX.utils.book_append_sheet(wb, wsOmSummary, 'OM彙總');
        
        // 匯出檔案
        if (formulaFirstAllocEnabled) {
            const faEntries = this.results.map(r => {
                const store = this.storeMap.get(r.code);
                return {
                    sku: this.ezSku || '',
                    site: r.code,
                    firstAllocQty: this.calcFirstAllocQty(r.safetyStock),
                    safetyQty: r.safetyStock,
                    shop: r.name,
                    region: r.region,
                    om: store?.OM || ''
                };
            });
            const wsFa = XLSX.utils.aoa_to_sheet(this.buildFirstAllocSheetAoa(faEntries));
            wsFa['!cols'] = this.firstAllocSheetCols();
            XLSX.utils.book_append_sheet(wb, wsFa, '首次派貨 (需自行開STO-PO)');
        }

        const fileName = this.generateFileName('safetystock_formulas', 'xlsx');
        XLSX.writeFile(wb, fileName);
    }

    // 建構 Safety Stock 的 VLOOKUP 公式
    buildSafetyStockFormula(region, category, size, type, sheetName, mode = this.calculationMode) {
        // 建構公式：使用 VLOOKUP 從對照表查詢（現包含 Type 維度）
        // 對照表格式: 第一列是 Row Header (HK-A-T, HK-A-M, HK-A-L 等)，列是 Size (XL, L, M, S, XS)

        if (mode === 'mode2') {
            const regionCatKey = `${region}-${category}`;
            const sizeColumn = this.getSizeColumnNumber(size);
            return `VLOOKUP("${regionCatKey}",'${sheetName}'!A:F,${sizeColumn},FALSE)`;
        }

        if (mode === 'mode3') {
            const regionCatKey = `${region}-${category}`;
            const typeColumn = this.getTypeColumnNumber(type);
            return `VLOOKUP("${regionCatKey}",'${sheetName}'!A:D,${typeColumn},FALSE)`;
        }

        const typeLabel = { 'T': '遊客', 'M': '混合', 'L': '本地' }[type] || '混合';
        const regionCatTypeKey = `${region}-${category}-${type}(${typeLabel})`;
        const sizeColumn = this.getSizeColumnNumber(size); // 取得Size對應的列號

        return `VLOOKUP("${regionCatTypeKey}",'${sheetName}'!A:F,${sizeColumn},FALSE)`;
    }

    // 取得 Size 對應的列號
    getSizeColumnNumber(size) {
        const sizeMap = {
            'XL': 2,
            'L': 3,
            'M': 4,
            'S': 5,
            'XS': 6
        };
        return sizeMap[size] || 2;
    }

    // 取得 Type 對應的列號（模式 3 用）
    getTypeColumnNumber(type) {
        const typeMap = {
            'T': 2,
            'M': 3,
            'L': 4
        };
        return typeMap[type] || 3;
    }

    // 為 Excel 構建可編輯的對照表數據（依模式）
    buildEditableMatrixForExcelByMode(mode = this.calculationMode) {
        const matrixData = [];
        
        // 標題行
        if (mode === 'mode2') {
            matrixData.push(['Safety Stock 對照表（模式 2）', 'XL', 'L', 'M', 'S', 'XS']);
        } else if (mode === 'mode3') {
            matrixData.push(['Safety Stock 對照表（模式 3）', '遊客', '混合', '本地']);
        } else {
            matrixData.push(['Safety Stock 對照表（含客源類型）', 'XL', 'L', 'M', 'S', 'XS']);
        }
        matrixData.push([]);

        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];
        const typeLabels = { 'T': '遊客', 'M': '混合', 'L': '本地' };
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];

        regions.forEach(region => {
            if (mode === 'mode3') {
                matrixData.push([`${region} 區域`, '', '', '']);
            } else {
                matrixData.push([`${region} 區域`, '', '', '', '', '']);
            }

            categories.forEach(category => {
                if (mode === 'mode2') {
                    const rowLabel = `${region}-${category}`;
                    const rowData = [rowLabel];
                    sizes.forEach(size => {
                        const value = this.getSafetyStock(region, category, size, 'M', mode);
                        rowData.push(value);
                    });
                    matrixData.push(rowData);
                } else if (mode === 'mode3') {
                    const rowLabel = `${region}-${category}`;
                    const rowData = [rowLabel];
                    types.forEach(type => {
                        const value = this.getSafetyStock(region, category, 'M', type, mode);
                        rowData.push(value);
                    });
                    matrixData.push(rowData);
                } else {
                    types.forEach(type => {
                        const rowLabel = `${region}-${category}-${type}(${typeLabels[type]})`;
                        const rowData = [rowLabel];

                        sizes.forEach(size => {
                            const value = this.getSafetyStock(region, category, size, type, 'mode1');
                            rowData.push(value);
                        });

                        matrixData.push(rowData);
                    });
                }
            });

            matrixData.push([]); // 區域之間的空行
        });

        return matrixData;
    }

    exportConfiguration() {
        const config = {
            customSafetyStock: this.customSafetyStock,
            customSafetyStockMode2: this.customSafetyStockMode2,
            customSafetyStockMode3: this.customSafetyStockMode3,
            customStoreStock: this.customStoreStock,
            omScope: this.omScope, // 分貨 OM 範圍（null = 全部）
            matrixDraft: this.matrixDraft,
            matrixDraftMode2: this.matrixDraftMode2,
            matrixDraftMode3: this.matrixDraftMode3,
            calculationMode: this.calculationMode,
            selectedStores: this.selectedStores,
            stores: this.stores,
            exportDate: new Date().toISOString()
        };
        
        const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
        this.downloadBlob(blob, this.generateFileName('safetystock_config', 'json'));
    }

    importConfiguration(e) {
        if (!this._adminVerified) { this.showToast('❌ 請先解鎖管理區域'); return; }
        const file = e.target.files[0];
        if (!file) return;

        const importToken = (this._configImportToken || 0) + 1;
        this._configImportToken = importToken;
        if (this._configReader && this._configReader.readyState === 1) {
            this._configReader.abort();
        }

        const reader = new FileReader();
        this._configReader = reader;
        reader.onload = (event) => {
            if (importToken !== this._configImportToken) return;
            this._configReader = null;
            try {
                const config = JSON.parse(event.target.result);
                
                if (config.customSafetyStock) {
                    this.customSafetyStock = config.customSafetyStock;
                    this.matrixDraft = this.buildMatrixDraftFromApplied();
                }

                if (config.customSafetyStockMode2) {
                    this.customSafetyStockMode2 = config.customSafetyStockMode2;
                }

                if (config.customSafetyStockMode3) {
                    this.customSafetyStockMode3 = config.customSafetyStockMode3;
                }

                if (config.customStoreStock) {
                    this.customStoreStock = config.customStoreStock;
                }

                // 分貨 OM 範圍：舊版配置未包含 → 重設為全部 OM
                if (Array.isArray(config.omScope) && config.omScope.length > 0) {
                    this.omScope = config.omScope.filter(om => typeof om === 'string' && om);
                    if (this.omScope.length === 0) this.omScope = null;
                } else {
                    this.omScope = null;
                }

                if (config.matrixDraft) {
                    if (this.isValidMatrixDraftStructure(config.matrixDraft)) {
                        this.matrixDraft = config.matrixDraft;
                    }
                }

                if (config.matrixDraftMode2) {
                    if (this.isValidMatrixDraftMode2(config.matrixDraftMode2)) {
                        this.matrixDraftMode2 = config.matrixDraftMode2;
                    }
                }

                if (config.matrixDraftMode3) {
                    if (this.isValidMatrixDraftMode3(config.matrixDraftMode3)) {
                        this.matrixDraftMode3 = config.matrixDraftMode3;
                    }
                }

                if (config.stores) {
                    this.stores = config.stores;
                    STORES_CONFIG.stores = config.stores;
                    // 重建店鋪索引 Map
                    this.storeMap = new Map();
                    this.stores.forEach(store => {
                        this.storeMap.set(store.Site, store);
                    });
                }

                if (config.calculationMode) {
                    this.setCalculationMode(config.calculationMode, { render: false, persist: false });
                }
                
                if (Array.isArray(config.selectedStores)) {
                    this.selectedStores = [...new Set(config.selectedStores)]
                        .filter(idx => Number.isInteger(idx) && idx >= 0 && idx < this.stores.length && this.stores[idx] !== undefined);
                }

                // 匯入的草稿必須同步為生效值，否則 calculate() 讀的是舊生效值，匯入等於無效
                try { this.syncDraftToApplied({ silent: true }); } catch (e) {}

                // 匯入後一次重建所有依賴狀態，避免沿用舊結果 / 舊店鋪列表
                this.clearFilters();
                this.renderOmFilterButtons();
                this.renderOmScopeButtons();
                this.qrPopulateOmFilter();
                this.renderStores();
                this.renderSafetyStockMatrix();
                this.scheduleAutoCalculate();

                this.saveToLocalStorage();
                alert('配置導入成功！');
            } catch (err) {
                alert('配置導入失敗：' + err.message);
            }
        };
        reader.onerror = () => {
            if (importToken === this._configImportToken) {
                this._configReader = null;
                alert('配置導入失敗：無法讀取檔案');
            }
        };
        reader.onabort = () => {
            if (importToken === this._configImportToken) this._configReader = null;
        };
        reader.readAsText(file);
        e.target.value = ''; // 重置 input
    }

    // ==================== 打印函數 ====================
    
    printResults() {
        if (this.summaryResults.length === 0) {
            alert('請先計算結果');
            return;
        }
        
        const printWindow = window.open('', '_blank');
        
        let totalStores = 0;
        let totalSS = 0;
        let carryCount = 0;
        const carryCountByTypeCode = {};
        this.results.forEach(r => {
            if (r.safetyStock > 0) carryCountByTypeCode[r.typeCode] = (carryCountByTypeCode[r.typeCode] || 0) + 1;
        });
        
        let summaryHTML = '';
        this.summaryResults.forEach(result => {
            const carry = result.allShopQty > 0 ? 'Y' : 'FALSE';
            carryCount += carryCountByTypeCode[result.typeCode] || 0;
            totalStores += result.storeCount;
            totalSS += result.allShopQty;
            const sizeDisplay = result.displaySize || result.size;
            const displaySs = result.displaySs ?? result.safetyStock;

            summaryHTML += `
                <tr>
                    <td>${result.region}</td>
                    <td>${result.category}</td>
                    <td>${sizeDisplay}</td>
                    <td><strong>${result.typeCode}</strong></td>
                    <td style="text-align:center">${result.storeCount}</td>
                    <td style="text-align:center">${displaySs}</td>
                    <td style="text-align:center"><strong>${result.allShopQty}</strong></td>
                    <td style="text-align:center">${carry}</td>
                </tr>
            `;
        });
        
        let detailHTML = '';
        this.results.forEach(result => {
            const carry = result.safetyStock > 0 ? 'Y' : 'FALSE';
            const store = this.storeMap.get(result.code);
            const storeSize = store?.Size || result.size;
            const isSpecial = isSpecialAttentionStore(store);
            const omConsult = isOmConsultStore(result.code);
            const specialFlag = [
                isSpecial ? '⭐ 需特別關注' : '',
                omConsult ? '⚠️ 先問OM' : ''
            ].filter(Boolean).join(' ');
            const detailTitle = [
                isSpecial ? specialAttentionTitle() : '',
                omConsult ? getOmConsultTitle(result.code) : ''
            ].filter(Boolean).join('｜');
            detailHTML += `
                <tr>
                    <td>${escapeHtml(result.region)}</td>
                    <td>${escapeHtml(result.code)}</td>
                    <td>${escapeHtml(result.name)}</td>
                    <td>${escapeHtml(result.typeCode)}</td>
                    <td>${escapeHtml(result.category)}</td>
                    <td>${escapeHtml(storeSize)}</td>
                    <td style="text-align:center">${result.safetyStock}</td>
                    <td style="text-align:center">${carry}</td>
                    <td${detailTitle ? ` title="${escapeHtml(detailTitle)}"` : ''}>${specialFlag}</td>
                </tr>
            `;
        });
        
        const html = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>Safety Stock 計算結果</title>
                <style>
                    body { font-family: 'Inter', -apple-system, 'Microsoft JhengHei', sans-serif; margin: 24px; color: #0f172a; line-height: 1.5; }
                    h1 { color: #0f172a; text-align: left; font-size: 20px; border-bottom: 2px solid #1e293b; padding-bottom: 10px; margin-bottom: 16px; }
                    h2 { color: #1e293b; margin-top: 24px; font-size: 15px; border-left: 4px solid #1e293b; padding-left: 10px; }
                    .info { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 14px 16px; border-radius: 8px; margin: 16px 0; font-size: 13px; }
                    .info p { margin: 0; }
                    .om-consult-print { background: #fffbeb; border: 2px solid #d97706; border-left: 6px solid #d97706; color: #7c2d12; padding: 10px 14px; border-radius: 8px; margin: 0 0 16px; font-size: 13px; font-weight: 700; }
                    table { border-collapse: collapse; width: 100%; margin: 14px 0; font-size: 12.5px; font-variant-numeric: tabular-nums; }
                    th, td { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: left; }
                    th { background: #1e293b; color: #ffffff; font-weight: 700; }
                    tr:nth-child(even) { background: #f8fafc; }
                    .total-row { background: #ecfdf5 !important; font-weight: 700; }
                    .total-highlight { background: #fde047 !important; color: #0f172a !important; font-weight: 800; }
                    .no-print button { background: #1e293b; color: #ffffff; border: 1px solid #1e293b; border-radius: 6px; font-weight: 600; }
                    @media print { .no-print { display: none; } }
                </style>
            </head>
            <body>
                <h1>🏪 Safety Stock 計算結果</h1>
                ${getOmConsultReminderText() ? `<div class="om-consult-print">${escapeHtml(getOmConsultReminderText())}</div>` : ''}
                <div class="info">
                    <p><strong>生成日期：</strong>${new Date().toLocaleString('zh-TW')}</p>
                    <p><strong>店舖總數：</strong>${totalStores} 間</p>
                    <p><strong>Safety Stock 總需求：</strong>${totalSS}</p>
                    <p><strong>Carry 店舖數：</strong>${carryCount} 間</p>
                </div>
                
                <h2>📊 彙總表</h2>
                <table>
                    <thead>
                        <tr>
                            <th>HK/MO</th>
                            <th>舖類</th>
                            <th>貨場面積</th>
                            <th>代碼</th>
                            <th>店舖數量</th>
                            <th>Safety Stock</th>
                            <th>ALL SHOP QTY</th>
                            <th>Carry</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${summaryHTML}
                        <tr class="total-row">
                            <td colspan="4" style="text-align:right">TOTAL:</td>
                            <td style="text-align:center">${totalStores}</td>
                            <td style="text-align:center">SS:</td>
                            <td style="text-align:center" class="total-highlight">${totalSS}</td>
                            <td></td>
                        </tr>
                    </tbody>
                </table>
                
                <h2>📋 店舖詳細清單</h2>
                <table>
                    <thead>
                        <tr>
                            <th>HK/MO</th>
                            <th>代號</th>
                            <th>店舖</th>
                            <th>類型代碼</th>
                            <th>舖類</th>
                            <th>貨場面積</th>
                            <th>Safety Stock</th>
                            <th>Carry</th>
                            <th>需特別關注</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${detailHTML}
                    </tbody>
                </table>
                
                <div class="no-print" style="text-align:center;margin-top:30px">
                    <button onclick="window.print()" style="padding:10px 20px;font-size:0.94em;cursor:pointer">打印</button>
                    <button onclick="window.close()" style="padding:10px 20px;font-size:0.94em;cursor:pointer;margin-left:10px">關閉</button>
                </div>
            </body>
            </html>
        `;
        
        printWindow.document.write(html);
        printWindow.document.close();
    }

    // ==================== 店鋪 CSV 導入 ====================

    triggerStoresCsvUpload() {
        if (!this._adminVerified) { this.showToast('❌ 請先解鎖管理區域'); return; }
        const input = document.getElementById('storesCsvFile');
        if (input) input.click();
    }

    downloadStoresCsvTemplate() {
        // 使用當前店鋪名單生成 CSV 範本（包含 Class 1, Class 2, Type, 需特別關注欄位）
        const header = 'Site,Shop,Regional,Class 1,Class 2,Size,OM,Type,需特別關注';
        
        // 按區域、代號排序店鋪
        const sortedStores = [...this.stores].sort((a, b) => {
            if (a.Regional !== b.Regional) return a.Regional.localeCompare(b.Regional);
            return a.Site.localeCompare(b.Site);
        });
        
        // 生成數據行
        const rows = sortedStores.map(store => {
            const site = store.Site || '';
            const shop = store.Shop || '';
            const regional = store.Regional || '';
            const classVal = store.Class || '';
            const class2 = store.Class2 || '';
            const size = store.Size || '';
            const om = store.OM || '';
            const type = store.Type || 'M';
            const special = store.SpecialAttention ? '需特別關注' : '';

            // 處理可能包含逗號、雙引號或換行的店鋪名稱（標準 CSV 轉義）
            const csvField = (v) => {
                const str = String(v == null ? '' : v);
                return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
            };

            return [site, shop, regional, classVal, class2, size, om, type, special].map(csvField).join(',');
        });
        
        // 組合 CSV 內容
        const csv = '\uFEFF' + header + '\n' + rows.join('\n') + '\n';
        
        // 生成檔案名稱（包含日期時間）
        const fileName = this.generateFileName('stores-template', 'csv');
        
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        this.downloadBlob(blob, fileName);
        
        // 顯示提示
        this.showToast(`✅ 已下載店鋪範本（${sortedStores.length} 間店鋪）`);
    }

    importStoresFromCsv(e) {
        if (!this._adminVerified) { this.showToast('❌ 請先解鎖管理區域'); return; }
        const file = e.target.files[0];
        if (!file) return;

        const importToken = (this._storesImportToken || 0) + 1;
        this._storesImportToken = importToken;
        if (this._storesReader && this._storesReader.readyState === 1) {
            this._storesReader.abort();
        }

        const reader = new FileReader();
        this._storesReader = reader;
        reader.onload = (event) => {
            if (importToken !== this._storesImportToken) return;
            this._storesReader = null;
            try {
                const text = event.target.result || '';
                const parsed = this.parseStoresCsv(text);
                if (parsed.errors.length > 0) {
                    alert('CSV 內容有誤：\n' + parsed.errors.join('\n'));
                    return;
                }

                this.stores = parsed.stores;
                STORES_CONFIG.stores = parsed.stores;
                this.storesSourceOverride = 'upload';
                // 重建店鋪索引 Map
                this.storeMap = new Map();
                this.stores.forEach(store => {
                    this.storeMap.set(store.Site, store);
                });
                this.selectedStores = [];
                // 同步清理簡易計算中已不存在的店鋪設定並刷新全部相關介面
                const validSiteSet = new Set(this.stores.map(s => s.Site));
                this.ezExcludedSites = new Set(Array.from(this.ezExcludedSites).filter(site => validSiteSet.has(site)));
                const nextManual = {};
                Object.keys(this.ezManualOverrides || {}).forEach(site => {
                    if (validSiteSet.has(site)) nextManual[site] = this.ezManualOverrides[site];
                });
                this.ezManualOverrides = nextManual;
                const totalEl = document.getElementById('ezTotalStoreCount');
                if (totalEl) totalEl.textContent = String(this.stores.length);

                this.clearFilters();
                this.renderOmFilterButtons();
                this.renderOmScopeButtons();
                this.qrPopulateOmFilter();
                this.renderStores();
                this.renderStoresSourceInfo();
                this.ezPopulateOmSelect();
                this.ezRenderOmConsultHint();
                this.ezRenderExcludedUI();
                this.ezRecalculate();
                this.ezSaveState();
                if (document.getElementById('qrTableBody')) {
                    this.renderQuickReport();
                }
                if (typeof this._onStoresUpdated === 'function') this._onStoresUpdated();
                this.scheduleAutoCalculate();
                this.saveToLocalStorage();
                alert(`店鋪名單更新成功！共 ${parsed.stores.length} 間店鋪。`);
            } catch (err) {
                alert('CSV 導入失敗：' + err.message);
            }
        };
        reader.onerror = () => {
            if (importToken === this._storesImportToken) {
                this._storesReader = null;
                alert('CSV 導入失敗：無法讀取檔案');
            }
        };
        reader.onabort = () => {
            if (importToken === this._storesImportToken) this._storesReader = null;
        };
        reader.readAsText(file, 'utf-8');
        e.target.value = '';
    }

    // 實際解析交由檔案頂層 parseStoresCsvText()（自動載入 stores-template.csv 與手動上載共用同一套邏輯）
    parseStoresCsv(text) {
        return parseStoresCsvText(text);
    }


    parseCsv(text) {
        return parseCsvText(text);
    }

    // ==================== 店鋪管理區域摺疊與密碼保護 ====================

    // 切換店鋪管理區域顯示/隱藏
    toggleStoresManagement() {
        const content = document.getElementById('storesManagementContent');
        const btn = document.getElementById('toggleStoresManagement');
        
        if (!content || !btn) {
            console.error('無法找到必要的 DOM 元素');
            return;
        }

        // 使用 getComputedStyle 來獲取實際的顯示狀態
        const currentDisplay = window.getComputedStyle(content).display;
        
        if (currentDisplay === 'none') {
            content.style.display = 'block';
            btn.textContent = '▲';
        } else {
            content.style.display = 'none';
            btn.textContent = '▼';
        }
    }

    // 驗證管理員密碼
    async verifyAdminPassword() {
        const passwordInput = document.getElementById('adminPassword');
        if (!passwordInput) return;
        const password = passwordInput.value.trim();

        if (!window.crypto || !window.crypto.subtle) {
            this.showToast('⚠️ 瀏覽器在非安全連線（HTTP）下停用了加密驗證，請改用 HTTPS 或 localhost 開啟');
            return;
        }

        try {
            const encoder = new TextEncoder();
            const data = encoder.encode(password + '_sasa_admin_salt');
            const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

            const ADMIN_PASSWORD_HASH = '18c6390a3e189277c6f18c9602de2aa1116bdf40464008fdb56f2c7fd05f348f';

            if (hashHex === ADMIN_PASSWORD_HASH) {
                this._adminVerified = true;
                document.getElementById('passwordLock').style.display = 'none';
                document.getElementById('unlockedContent').style.display = 'block';
                passwordInput.value = '';
                this.showToast('✅ 管理員權限已確認');
            } else {
                this.showToast('❌ 密碼錯誤，請重試');
                passwordInput.value = '';
                passwordInput.focus();
            }
        } catch (err) {
            console.error('密碼驗證失敗:', err);
            this.showToast('❌ 無法進行密碼驗證，請改用 HTTPS 或 localhost 開啟');
        }
    }

    // 鎖定管理區域
    lockManagement() {
        this._adminVerified = false;
        document.getElementById('passwordLock').style.display = 'block';
        document.getElementById('unlockedContent').style.display = 'none';
        this.showToast('🔒 管理區域已鎖定');
    }

    // ==================== 本地存儲函數 ====================
    
    saveToLocalStorage() {
        const data = {
            customSafetyStock: this.customSafetyStock,
            customSafetyStockMode2: this.customSafetyStockMode2,
            customSafetyStockMode3: this.customSafetyStockMode3,
            customStoreStock: this.customStoreStock, // 個別店鋪的自訂值
            omScope: this.omScope, // 分貨 OM 範圍（null = 全部）
            selectedStores: this.selectedStores,
            stores: this.stores,
            theme: this.currentTheme, // 保存當前主題
            weightConfig: this.weightConfig,
            matrixDraft: this.matrixDraft,
            matrixDraftMode2: this.matrixDraftMode2,
            matrixDraftMode3: this.matrixDraftMode3,
            calculationMode: this.calculationMode
        };
        try {
            localStorage.setItem('safetyStockCalculatorV2', JSON.stringify(data));
            return true;
        } catch (err) {
            // 私隱模式／配額錯誤不應中斷店鋪選擇及重算流程
            console.warn('無法保存至 localStorage:', err);
            return false;
        }
    }

    loadFromLocalStorage() {
        let hasSavedSelection = false;
        try {
            const data = JSON.parse(localStorage.getItem('safetyStockCalculatorV2'));
            // 檢查是否需要更新店鋪資料（如果 localStorage 中的店鋪數量與 config.js 不同）
            const configStoreCount = STORES_CONFIG.stores.length;
            let storeCountMismatch = false;
            let needsTypeUpdate = false;
            let needsClass2Update = false;
            let needsSpecialAttentionUpdate = false;

            if (data && data.stores) {
                const savedStoreCount = data.stores.length;
                if (savedStoreCount !== configStoreCount) {
                    console.log(`店鋪數量已更新：${savedStoreCount} → ${configStoreCount}，使用新的店鋪資料`);
                    storeCountMismatch = true;
                }

                // 檢查是否缺少 Type 屬性（數據版本檢查）
                if (!storeCountMismatch && data.stores.length > 0) {
                    const hasTypeProperty = data.stores.every(store => store.hasOwnProperty('Type'));
                    if (!hasTypeProperty) {
                        console.log('偵測到舊版本店鋪資料（缺少 Type 屬性），正在更新...');
                        needsTypeUpdate = true;
                    }
                }

                // 檢查是否缺少 Class2 屬性（數據版本檢查）
                if (!storeCountMismatch && !needsTypeUpdate && data.stores.length > 0) {
                    const hasClass2Property = data.stores.some(store => store.hasOwnProperty('Class2'));
                    if (!hasClass2Property) {
                        console.log('偵測到舊版本店鋪資料（缺少 Class2 屬性），正在更新...');
                        needsClass2Update = true;
                    }
                }

                // 檢查是否缺少 SpecialAttention 屬性（需特別關注，數據版本檢查）
                if (!storeCountMismatch && !needsTypeUpdate && !needsClass2Update && data.stores.length > 0) {
                    const hasSpecialAttentionProperty = data.stores.some(store => store.hasOwnProperty('SpecialAttention'));
                    if (!hasSpecialAttentionProperty) {
                        console.log('偵測到舊版本店鋪資料（缺少 SpecialAttention 屬性），正在更新...');
                        needsSpecialAttentionUpdate = true;
                    }
                }

                // 檢查店鋪資料是否與 config.js 一致（比對全部標準欄位：
                // Site/Shop/Regional/Class/Class2/Size/OM/Type/需特別關注標記，
                // 任何欄位有變更（例如 OM 重新分配）都改用 config.js 的新資料）
                if (!storeCountMismatch && !needsTypeUpdate && !needsClass2Update && !needsSpecialAttentionUpdate && data.stores.length > 0) {
                    const standardFields = ['Site', 'Shop', 'Regional', 'Class', 'Class2', 'Size', 'OM', 'Type', 'SpecialAttention'];
                    // 布林值 false 與缺省視為相同（CSV 解析會明確寫入 SpecialAttention:false，
                    // config.js 則只在需要特別關注時才有此屬性），避免升級後誤判名單有變而重設
                    const fingerprint = (stores) => stores
                        .map(s => standardFields.map(f => {
                            const v = s[f];
                            return (v === undefined || v === null || v === false) ? '' : String(v);
                        }).join('|'))
                        .sort()
                        .join(',');
                    if (fingerprint(data.stores) !== fingerprint(STORES_CONFIG.stores)) {
                        console.log('偵測到店鋪資料已變更（欄位內容不一致），使用新的店鋪資料');
                        storeCountMismatch = true;
                    }
                }
            }

            if (data) {
                if (data.calculationMode) {
                    this.setCalculationMode(data.calculationMode, { render: false, persist: false });
                }

                if (storeCountMismatch || needsTypeUpdate || needsClass2Update || needsSpecialAttentionUpdate) {
                    this.stores = JSON.parse(JSON.stringify(STORES_CONFIG.stores));
                    this.storeMap = new Map();
                    this.stores.forEach(store => {
                        this.storeMap.set(store.Site, store);
                    });
                    const hasSavedSelectionData = Object.prototype.hasOwnProperty.call(data, 'selectedStores') && Array.isArray(data.selectedStores);
                    if (hasSavedSelectionData) {
                        hasSavedSelection = true;
                        const savedSelectedSites = new Set(
                            data.selectedStores
                                .map(index => data.stores?.[index]?.Site)
                                .filter(Boolean)
                        );
                        this.selectedStores = this.stores
                            .map((store, index) => savedSelectedSites.has(store.Site) ? index : -1)
                            .filter(index => index >= 0);
                    } else {
                        this.selectedStores = this.stores.map((_, index) => index);
                    }

                    if (needsClass2Update) {
                        this.showToast(`✅ 店鋪資料已更新（新增 Class2 分類），已預設全選`);
                    } else if (needsTypeUpdate) {
                        this.showToast(`✅ 店鋪資料已更新（新增 Type 分類），已預設全選`);
                    } else if (needsSpecialAttentionUpdate) {
                        this.showToast(`✅ 店鋪資料已更新（新增需特別關注標記），已預設全選`);
                    } else {
                        this.showToast(`🔄 店鋪資料已更新（${configStoreCount} 間），已預設全選`);
                    }
                } else {
                    if (data.stores && data.stores.length > 0) {
                        this.stores = data.stores;
                        STORES_CONFIG.stores = data.stores;
                        this.storeMap = new Map();
                        this.stores.forEach(store => {
                            this.storeMap.set(store.Site, store);
                        });
                    }

                    if (Object.prototype.hasOwnProperty.call(data, 'selectedStores') && Array.isArray(data.selectedStores)) {
                        hasSavedSelection = true;
                        this.selectedStores = [...new Set(data.selectedStores)]
                            .filter(idx => Number.isInteger(idx) && idx >= 0 && idx < this.stores.length && this.stores[idx] !== undefined);
                    }
                }

                // 載入其他設定（與店鋪數量無關）
                if (data.customSafetyStock) {
                    this.customSafetyStock = data.customSafetyStock;
                }
                if (data.customSafetyStockMode2) {
                    this.customSafetyStockMode2 = data.customSafetyStockMode2;
                }
                if (data.customSafetyStockMode3) {
                    this.customSafetyStockMode3 = data.customSafetyStockMode3;
                }
                if (data.customStoreStock) {
                    this.customStoreStock = data.customStoreStock;
                }
                // 分貨 OM 範圍（新版才有；舊資料維持全部 OM）
                if (Array.isArray(data.omScope) && data.omScope.length > 0) {
                    this.omScope = data.omScope.filter(om => typeof om === 'string' && om);
                    if (this.omScope.length === 0) this.omScope = null;
                }
                // 加載保存的主題（如果有的話）
                if (data.theme && AVAILABLE_THEMES[data.theme]) {
                    this.currentTheme = data.theme;
                    this.applyTheme(data.theme);
                }
                // 加載權重配置（如果有的話）
                if (data.weightConfig) {
                    this.weightConfig = data.weightConfig;
                    this.loadWeightConfigToUI();
                }
                if (data.matrixDraft) {
                    // 檢查matrixDraft是否是有效的3D結構（HK/MO → Category → Type → Size）
                    const isValid3DMatrix = this.isValidMatrixDraftStructure(data.matrixDraft);
                    if (isValid3DMatrix) {
                        this.matrixDraft = data.matrixDraft;
                        console.log('✓ 成功加載保存的對照表草稿');
                    } else {
                        console.warn('偵測到舊版本或無效的對照表格式，正在重新構建...');
                        this.matrixDraft = this.buildMatrixDraftFromApplied();
                    }
                } else {
                    this.matrixDraft = this.buildMatrixDraftFromApplied();
                }

                if (data.matrixDraftMode2) {
                    const isValidMode2 = this.isValidMatrixDraftMode2(data.matrixDraftMode2);
                    if (isValidMode2) {
                        this.matrixDraftMode2 = data.matrixDraftMode2;
                    } else {
                        this.matrixDraftMode2 = this.buildMatrixDraftMode2();
                    }
                } else {
                    this.matrixDraftMode2 = this.buildMatrixDraftMode2();
                }

                if (data.matrixDraftMode3) {
                    const isValidMode3 = this.isValidMatrixDraftMode3(data.matrixDraftMode3);
                    if (isValidMode3) {
                        this.matrixDraftMode3 = data.matrixDraftMode3;
                    } else {
                        this.matrixDraftMode3 = this.buildMatrixDraftMode3();
                    }
                } else {
                    this.matrixDraftMode3 = this.buildMatrixDraftMode3();
                }
                this.renderSafetyStockMatrix();
            }
        } catch (err) {
            console.log('無法從本地存儲加載數據');
        }

        if (!this.selectedStores || (!hasSavedSelection && this.selectedStores.length === 0)) {
            this.selectedStores = this.stores.map((_, index) => index);
        }

        // 所有狀態 hydration 完成後只渲染一次，確保店鋪列使用已載入的 custom values
        this.renderStores();
        this.renderOmScopeButtons();
        this.updateCheckboxes();
        this.saveToLocalStorage();
    }

    // ==================== 權重快速設定功能 ====================

    // 設置權重面板事件監聽（輸入即自動生效，免去預覽→套用兩步）
    setupWeightPanelListeners() {
        // 切換面板顯示/隱藏
        document.getElementById('toggleWeightPanel')?.addEventListener('click', () => this.toggleWeightPanel());

        // 算式簡介摺疊/展開
        document.getElementById('formulaToggleBtn')?.addEventListener('click', () => this.toggleFormulaIntro());

        // 套用權重（手動備用，免確認直接生效）
        document.getElementById('applyWeightsBtn')?.addEventListener('click', () => this.applyWeights({ skipConfirm: true }));

        // 銷售目標數量變化事件（含自動生效）
        document.getElementById('salesTarget')?.addEventListener('change', () => { this.updateTargetSafetyStock(); this.scheduleAutoWeightApply(); });
        document.getElementById('salesTarget')?.addEventListener('input', () => { this.updateTargetSafetyStock(); this.scheduleAutoWeightApply(); });
        document.getElementById('targetTotal')?.addEventListener('input', () => this.scheduleAutoWeightApply());

        // Safety Stock Days 滑塊變化事件（含自動生效）
        document.getElementById('safetyStockDays')?.addEventListener('input', (e) => {
            const display = document.querySelector('.days-display');
            if (display) {
                display.textContent = e.target.value;
            }
            this.updateTargetSafetyStock();
            this.scheduleAutoWeightApply();
        });
        document.getElementById('safetyStockDays')?.addEventListener('change', () => this.scheduleAutoWeightApply());

        // 所有權重數字輸入：輸入即自動預覽 + 套用（防抖）
        const weightIds = ['weightClassA','weightClassB','weightClassC','weightClassD','weightSizeXL','weightSizeL','weightSizeM','weightSizeS','weightSizeXS','weightTypeT','weightTypeM','weightTypeL','baseValue','hkFactor','moFactor'];
        weightIds.forEach(id => {
            document.getElementById(id)?.addEventListener('input', () => this.scheduleAutoWeightApply());
            document.getElementById(id)?.addEventListener('change', () => this.scheduleAutoWeightApply());
        });

        // 模板按鈕
        document.querySelectorAll('.template-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const templateName = e.target.dataset.template;
                this.applyWeightTemplate(templateName);
            });
        });
    }

    hasActiveSafetyEditor() {
        return !!document.querySelector('#storesContainer .store-stock-input.editing, #matrixContainer .matrix-cell.editing .edit-value');
    }

    flushPendingWeightApply() {
        if (!this._pendingWeightApply) return;
        this._pendingWeightApply = false;
        try { this.autoApplyWeightsSilent(); } catch (e) { console.warn('autoApplyWeightsSilent failed', e); }
    }

    // 防抖：權重輸入後 450ms 自動走完 預覽→套用→同步→重算
    scheduleAutoWeightApply() {
        // 參數一改動就使舊結果失效，避免防抖等待期間匯出舊值
        if (this.results.length > 0 || this.summaryResults.length > 0) {
            this.clearCalculationResults();
        }
        if (this._weightDebounce) clearTimeout(this._weightDebounce);
        this._weightDebounce = setTimeout(() => {
            this._weightDebounce = null;
            if (this.hasActiveSafetyEditor()) {
                // 不可在 inline editor 仍focus時重建 DOM，先等儲存/取消
                this._pendingWeightApply = true;
                return;
            }
            try { this.updateTargetSafetyStock(); } catch (e) {}
            try { this.autoApplyWeightsSilent(); } catch (e) { console.warn('autoApplyWeightsSilent failed', e); }
        }, 450);
    }

    // 目標總量合理性提示（雙向共用）：上調>3x 或下調<1/3 皆告警；正常範圍回傳 ''
    getTargetSanityWarn(targetTotal, naturalTotal) {
        if (!(targetTotal > 0) || !(naturalTotal > 0)) return '';
        if (targetTotal > 3 * naturalTotal) {
            const ratio = (targetTotal / naturalTotal).toFixed(1);
            return ` ⚠️ 目標約為自然總量 ${ratio} 倍，請確認銷售目標是否為「單一 SKU」月銷量`;
        }
        if (targetTotal * 3 < naturalTotal) {
            const ratio = (naturalTotal / targetTotal).toFixed(1);
            return ` ⚠️ 目標僅為自然總量約 1/${ratio}，多數對照表格將被壓成 0，請確認目標是否正確（是否少填一位數）`;
        }
        return '';
    }

    // 靜默自動套用：不彈 confirm、不打斷輸入焦點
    autoApplyWeightsSilent() {
        if (this.hasActiveSafetyEditor()) {
            this._pendingWeightApply = true;
            return;
        }

        const weights = this.readWeightsFromUI();
        let newMatrix = this.buildWeightMatrixByType(weights);
        const targetTotal = Math.round(weights.targetTotal || 0);
        const mode = this.calculationMode;
        const naturalTotal = this.calculateStoreTotals(newMatrix, mode).totalAll;
        if (targetTotal > 0) {
            const targetInfo = this.scaleMatrixToTarget(newMatrix, targetTotal, mode);
            newMatrix = targetInfo.matrix;
        }
        this.syncWeightMatrixToDraft(newMatrix, weights, mode);
        this.renderSafetyStockMatrix();
        this.saveToLocalStorage();
        try { this.previewWeights({ silent: true }); } catch (e) {}
        try { this.syncDraftToApplied({ silent: true }); } catch (e) {}
        try { this.renderStores(); } catch (e) {}
        try { this.updateCockpitBar(); } catch (e) {}
        this.scheduleAutoCalculate();
        // 自動模式平時保持靜默，但目標極端時仍需提醒（已防抖，不會逐字彈）
        try {
            const warn = this.getTargetSanityWarn(targetTotal, naturalTotal);
            if (warn) this.showToast(warn.trim());
        } catch (e) {}
    }

    // 共用：把權重矩陣寫入對照表草稿 + 保存權重配置
    syncWeightMatrixToDraft(newMatrix, weights, mode) {
        if (mode === 'mode2') {
            Object.keys(this.matrixDraftMode2).forEach(region => {
                Object.keys(this.matrixDraftMode2[region]).forEach(category => {
                    Object.keys(this.matrixDraftMode2[region][category]).forEach(size => {
                        this.matrixDraftMode2[region][category][size] = newMatrix?.[region]?.[category]?.M?.[size] ?? 0;
                    });
                });
            });
        } else if (mode === 'mode3') {
            Object.keys(this.matrixDraftMode3).forEach(region => {
                Object.keys(this.matrixDraftMode3[region]).forEach(category => {
                    Object.keys(this.matrixDraftMode3[region][category]).forEach(type => {
                        this.matrixDraftMode3[region][category][type] = newMatrix?.[region]?.[category]?.[type]?.M ?? 0;
                    });
                });
            });
        } else {
            this.matrixDraft = JSON.parse(JSON.stringify(newMatrix));
        }
        this.weightConfig = weights;
    }

    // 共用：把草稿同步為生效值（原 applyMatrixToStores 的核心，不彈 confirm）
    syncDraftToApplied(options = {}) {
        if (this.calculationMode === 'mode2') {
            this.customSafetyStockMode2 = {};
            if (this.matrixDraftMode2) {
                Object.keys(this.matrixDraftMode2).forEach(region => {
                    Object.keys(this.matrixDraftMode2[region] || {}).forEach(category => {
                        Object.keys(this.matrixDraftMode2[region][category] || {}).forEach(size => {
                            const draftValue = this.matrixDraftMode2[region][category][size];
                            const originalValue = getSafetyStockValue(region, category, size, 'M');
                            if (draftValue !== originalValue) {
                                const key = `${region}-${category}-${size}`;
                                this.customSafetyStockMode2[key] = draftValue;
                            }
                        });
                    });
                });
            }
        } else if (this.calculationMode === 'mode3') {
            this.customSafetyStockMode3 = {};
            if (this.matrixDraftMode3) {
                Object.keys(this.matrixDraftMode3).forEach(region => {
                    Object.keys(this.matrixDraftMode3[region] || {}).forEach(category => {
                        Object.keys(this.matrixDraftMode3[region][category] || {}).forEach(type => {
                            const draftValue = this.matrixDraftMode3[region][category][type];
                            const originalValue = getSafetyStockValue(region, category, 'M', type);
                            if (draftValue !== originalValue) {
                                const key = `${region}-${category}-${type}`;
                                this.customSafetyStockMode3[key] = draftValue;
                            }
                        });
                    });
                });
            }
        } else {
            // 模式1：全量同步（自動模式下不再只限已選店鋪，避免混淆）
            const newCustom = {};
            if (this.matrixDraft) {
                Object.keys(this.matrixDraft).forEach(region => {
                    Object.keys(this.matrixDraft[region] || {}).forEach(category => {
                        Object.keys(this.matrixDraft[region][category] || {}).forEach(type => {
                            Object.keys(this.matrixDraft[region][category][type] || {}).forEach(size => {
                                const draftValue = this.matrixDraft[region][category][type][size];
                                const originalValue = getSafetyStockValue(region, category, size, type);
                                if (draftValue !== originalValue) {
                                    const key = `${region}-${category}-${type}-${size}`;
                                    newCustom[key] = draftValue;
                                }
                            });
                        });
                    });
                });
            }
            this.customSafetyStock = newCustom;
        }
        this.saveToLocalStorage();
        if (!options.silent) this.showToast('✅ 對照表已自動同步到店鋪');
    }

    // 更新目標安全庫存數量
    updateTargetSafetyStock() {
        const salesTargetEl = document.getElementById('salesTarget');
        const safetyStockDaysEl = document.getElementById('safetyStockDays');
        const targetTotalEl = document.getElementById('targetTotal');
        
        const salesTarget = parseFloat(salesTargetEl?.value || 0);
        const safetyStockDays = parseFloat(safetyStockDaysEl?.value || 7);
        
        if (salesTarget > 0) {
            const calculatedTarget = Math.round((salesTarget / 30) * safetyStockDays);
            if (targetTotalEl) {
                targetTotalEl.value = calculatedTarget;
                // 當有銷售目標時，鎖定 targetTotal 為 readonly（淺灰底 + 深色字，兩種主題都清晰）
                targetTotalEl.readOnly = true;
                targetTotalEl.style.backgroundColor = '#f5f5f5';
                targetTotalEl.style.color = '#1a1b26';
            }
        } else {
            // 當沒有銷售目標時，允許手動編輯 targetTotal
            if (targetTotalEl) {
                targetTotalEl.readOnly = false;
                targetTotalEl.style.backgroundColor = '';
                targetTotalEl.style.color = '';
            }
        }
    }

    // 切換算式簡介摺疊/展開
    toggleFormulaIntro() {
        const btn = document.getElementById('formulaToggleBtn');
        const content = document.getElementById('formulaContent');

        if (btn && content) {
            btn.classList.toggle('collapsed');
            content.classList.toggle('collapsed');
        }
    }

    // 切換權重面板顯示/隱藏
    toggleWeightPanel() {
        const panel = document.getElementById('weightContent');
        const btn = document.getElementById('toggleWeightPanel');

        if (!panel) return;
        const hidden = panel.style.display === 'none' || getComputedStyle(panel).display === 'none';
        if (hidden) {
            panel.style.display = '';
            btn?.classList.add('active');
        } else {
            panel.style.display = 'none';
            btn?.classList.remove('active');
        }
    }

    // 從 UI 讀取權重設定 - 與對照表數值一致
    readWeightsFromUI() {
        const getValue = (id, defaultValue) => {
            const el = document.getElementById(id);
            const val = parseFloat(el?.value);
            return isNaN(val) ? defaultValue : val;
        };

        const salesTarget = getValue('salesTarget', 0);
        const safetyStockDays = getValue('safetyStockDays', 7);
        
        // 計算目標總量: salesTarget / 30 * safetyStockDays
        let targetTotal = getValue('targetTotal', 0);
        if (salesTarget > 0) {
            targetTotal = Math.round((salesTarget / 30) * safetyStockDays);
            // 實時更新 UI 中的目標總量顯示
            const targetTotalEl = document.getElementById('targetTotal');
            if (targetTotalEl) {
                targetTotalEl.value = targetTotal;
            }
        }

        return {
            class: {
                A: getValue('weightClassA', 2.2),
                B: getValue('weightClassB', 1.75),
                C: getValue('weightClassC', 1.52),
                D: getValue('weightClassD', 1.35)
            },
            size: {
                XL: getValue('weightSizeXL', 7.22),
                L: getValue('weightSizeL', 6.55),
                M: getValue('weightSizeM', 5.3),
                S: getValue('weightSizeS', 4.6),
                XS: getValue('weightSizeXS', 4.03)
            },
            type: {
                T: getValue('weightTypeT', 1.23),
                M: getValue('weightTypeM', 1.0),
                L: getValue('weightTypeL', 0.88)
            },
            baseValue: getValue('baseValue', 2),
            regionFactor: {
                HK: getValue('hkFactor', 1.0),
                MO: getValue('moFactor', 1.22)
            },
            salesTarget: salesTarget,
            safetyStockDays: safetyStockDays,
            targetTotal: targetTotal
        };
    }

    // 將權重配置載入 UI
    loadWeightConfigToUI() {
        const setValue = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.value = value;
        };

        setValue('weightClassA', this.weightConfig.class.A);
        setValue('weightClassB', this.weightConfig.class.B);
        setValue('weightClassC', this.weightConfig.class.C);
        setValue('weightClassD', this.weightConfig.class.D);

        setValue('weightSizeXL', this.weightConfig.size.XL);
        setValue('weightSizeL', this.weightConfig.size.L);
        setValue('weightSizeM', this.weightConfig.size.M);
        setValue('weightSizeS', this.weightConfig.size.S);
        setValue('weightSizeXS', this.weightConfig.size.XS);

        // 載入 Type 權重
        if (this.weightConfig.type) {
            setValue('weightTypeT', this.weightConfig.type.T);
            setValue('weightTypeM', this.weightConfig.type.M);
            setValue('weightTypeL', this.weightConfig.type.L);
        }

        setValue('baseValue', this.weightConfig.baseValue);
        setValue('hkFactor', this.weightConfig.regionFactor.HK);
        setValue('moFactor', this.weightConfig.regionFactor.MO);
        
        // 載入銷售目標和安全庫存天數
        if (this.weightConfig.salesTarget !== undefined) {
            setValue('salesTarget', this.weightConfig.salesTarget);
        }
        if (this.weightConfig.safetyStockDays !== undefined) {
            setValue('safetyStockDays', this.weightConfig.safetyStockDays);
            // 更新對應的天數顯示
            const display = document.querySelector('.days-display');
            if (display) display.textContent = this.weightConfig.safetyStockDays;
        }
        
        if (this.weightConfig.targetTotal !== undefined) {
            setValue('targetTotal', this.weightConfig.targetTotal);
        }
    }

    // 套用權重模板
    applyWeightTemplate(templateName) {
        const template = WEIGHT_TEMPLATES[templateName];
        if (!template) return;

        const mode = this.calculationMode;

        const setValue = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.value = value;
        };

        setValue('weightClassA', template.class.A);
        setValue('weightClassB', template.class.B);
        setValue('weightClassC', template.class.C);
        setValue('weightClassD', template.class.D);

        setValue('weightSizeXL', template.size.XL);
        setValue('weightSizeL', template.size.L);
        setValue('weightSizeM', template.size.M);
        setValue('weightSizeS', template.size.S);
        setValue('weightSizeXS', template.size.XS);

        // 套用 Type 權重
        if (template.type) {
            setValue('weightTypeT', template.type.T);
            setValue('weightTypeM', template.type.M);
            setValue('weightTypeL', template.type.L);
        }

        setValue('baseValue', template.baseValue);
        setValue('hkFactor', template.regionFactor.HK);
        setValue('moFactor', template.regionFactor.MO);

        if (mode === 'mode2') {
            const typeM = parseFloat(document.getElementById('weightTypeM')?.value);
            if (!isNaN(typeM)) {
                setValue('weightTypeT', typeM);
                setValue('weightTypeL', typeM);
            }
        } else if (mode === 'mode3') {
            const sizeM = parseFloat(document.getElementById('weightSizeM')?.value);
            if (!isNaN(sizeM)) {
                setValue('weightSizeXL', sizeM);
                setValue('weightSizeL', sizeM);
                setValue('weightSizeS', sizeM);
                setValue('weightSizeXS', sizeM);
            }
        }

        const modeNote = mode === 'mode2'
            ? '（模式 2：Type 固定為 M）'
            : mode === 'mode3'
                ? '（模式 3：Size 固定為 M）'
                : '';

        const templateLabels = { current: '目前設定', default: '預設權重', balanced: '平衡權重', conservative: '保守型', aggressive: '積極型' };
        const templateLabel = templateLabels[templateName] || templateName;

        this.showToast(`已套用「${templateLabel}」模板 ${modeNote}`.trim());

        // 模板即時生效：預覽 + 同步 + 重算（免確認）
        try { this.previewWeights({ silent: true }); } catch (e) {}
        try { this.autoApplyWeightsSilent(); } catch (e) {}
    }

    // 預覽權重計算結果（二合一後：不再渲染重複表格，直接更新下方對照表 + 統計摘要）
    previewWeights(options = {}) {
        const weights = this.readWeightsFromUI();

        // 保存權重配置
        this.weightConfig = weights;
        this.saveToLocalStorage();
        try { this.renderMatrixSummary(); } catch (e) {}
        try { this.updateCockpitBar(); } catch (e) {}
    }

    // 依店舖數量計算矩陣總量
    // 基準與 scaleMatrixToTarget／calculateMatrixSummary 一致：有選店時只計已選店鋪，否則計全店；並只限分貨 OM 範圍內
    calculateStoreTotals(matrix, mode = this.calculationMode) {
        let totalHK = 0;
        let totalMO = 0;
        let totalAll = 0;

        const basisStores = (this.selectedStores.length > 0
            ? this.selectedStores.map(idx => this.stores[idx]).filter(Boolean)
            : this.stores
        ).filter(store => this.isStoreInOmScope(store));

        basisStores.forEach(store => {
            let value = 0;
            if (mode === 'mode2') {
                value = matrix?.[store.Regional]?.[store.Class]?.M?.[store.Size] ?? 0;
            } else if (mode === 'mode3') {
                value = matrix?.[store.Regional]?.[store.Class]?.[store.Type]?.M ?? 0;
            } else {
                value = matrix?.[store.Regional]?.[store.Class]?.[store.Type]?.[store.Size] ?? 0;
            }
            totalAll += value;
            if (store.Regional === 'HK') {
                totalHK += value;
            } else {
                totalMO += value;
            }
        });

        return { totalHK, totalMO, totalAll };
    }

    // 統計各店舖類型數量
    getStoreTypeCounts() {
        const counts = {};
        this.stores.forEach(store => {
            const type = store.Type || 'M';
            const key = `${store.Regional}-${store.Class}-${type}-${store.Size}`;
            counts[key] = (counts[key] || 0) + 1;
        });
        return counts;
    }

    // 依權重生成三維矩陣（Region → Class → Type → Size）
    buildWeightMatrixByType(weights) {
        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const matrix = {};

        regions.forEach(region => {
            matrix[region] = {};
            categories.forEach(category => {
                matrix[region][category] = {};
                types.forEach(type => {
                    matrix[region][category][type] = {};
                    sizes.forEach(size => {
                        matrix[region][category][type][size] = calculateSafetyStockWithWeights(
                            region,
                            category,
                            size,
                            type,
                            weights
                        );
                    });
                });
            });
        });

        return matrix;
    }

    // 依目標總量縮放矩陣
    // 基準與顯示一致：有選店時只按已選店鋪縮放，否則按全店（與 calculateMatrixSummary 同基準）
    scaleMatrixToTarget(matrix, targetTotal, mode = this.calculationMode) {
        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const basisStores = (this.selectedStores.length > 0
            ? this.selectedStores.map(idx => this.stores[idx]).filter(Boolean)
            : this.stores
        ).filter(store => this.isStoreInOmScope(store));
        // 各模式實際生效的切片不同（mode2 取 Type=M，mode3 取 Size=M），
        // 計數必須映射到生效切片，否則縮放分母與實際套用的分子口徑不一，目標永遠對不準
        const counts = {};
        basisStores.forEach(store => {
            if (!store) return;
            const effType = mode === 'mode2' ? 'M' : (store.Type || 'M');
            const effSize = mode === 'mode3' ? 'M' : store.Size;
            const key = `${store.Regional}-${store.Class}-${effType}-${effSize}`;
            counts[key] = (counts[key] || 0) + 1;
        });

        let currentTotal = 0;
        const cells = [];

        regions.forEach(region => {
            categories.forEach(category => {
                types.forEach(type => {
                    sizes.forEach(size => {
                        const value = matrix?.[region]?.[category]?.[type]?.[size] ?? 0;
                        const count = counts[`${region}-${category}-${type}-${size}`] || 0;
                        currentTotal += count * value;
                        cells.push({ region, category, type, size, count, value });
                    });
                });
            });
        });

        if (currentTotal === 0) {
            return {
                matrix,
                currentTotal,
                appliedTotal: 0,
                remaining: targetTotal,
                scale: 0
            };
        }

        const scale = targetTotal / currentTotal;
        let appliedTotal = 0;

        cells.forEach(cell => {
            const scaled = cell.value * scale;
            const base = Math.max(0, Math.floor(scaled));
            cell.base = base;
            cell.frac = scaled - base;
            appliedTotal += cell.count * cell.base;
        });

        let remaining = targetTotal - appliedTotal;
        if (remaining > 0) {
            // 只把餘量分配給該模式實際會生效的切片，
            // 否則 +1 會漏到被丟棄的維度（mode2 丟 T/L、mode3 丟非 M 尺寸），目標永遠欠配
            const sliceOK = (c) => {
                if (mode === 'mode2') return c.type === 'M';
                if (mode === 'mode3') return c.size === 'M';
                return true;
            };
            const sorted = [...cells].filter(c => c.count > 0 && sliceOK(c)).sort((a, b) => {
                if (b.frac !== a.frac) return b.frac - a.frac;
                return b.count - a.count;
            });

            let safety = 0;
            let idx = 0;
            while (remaining > 0 && safety < 10000) {
                safety++;
                let found = false;
                for (let i = 0; i < sorted.length; i++) {
                    const candidate = sorted[(idx + i) % sorted.length];
                    if (candidate.count <= remaining) {
                        candidate.base += 1;
                        remaining -= candidate.count;
                        idx = (idx + i + 1) % sorted.length;
                        found = true;
                        break;
                    }
                }
                if (!found) break;
            }
        }

        const scaledMatrix = {};
        regions.forEach(region => {
            scaledMatrix[region] = {};
            categories.forEach(category => {
                scaledMatrix[region][category] = {};
                types.forEach(type => {
                    scaledMatrix[region][category][type] = {};
                    sizes.forEach(size => {
                        const cell = cells.find(item =>
                            item.region === region && item.category === category && item.type === type && item.size === size
                        );
                        scaledMatrix[region][category][type][size] = cell ? cell.base : 0;
                    });
                });
            });
        });

        // 強制單調性：確保每個 (region, class) 中 XL >= L >= M >= S >= XS
        // （mode2 僅 M-Type 切片會生效，mode3 的 Size 已收斂為 M，均在函數內處理）
        this.enforceMonotonicity(scaledMatrix, counts, mode);

        // 單調性修正會改變總量，重算實際已分配總量，否則 toast/提示用的 remaining 是修正前舊值
        let finalTotal = 0;
        cells.forEach(cell => {
            const v = scaledMatrix?.[cell.region]?.[cell.category]?.[cell.type]?.[cell.size] ?? 0;
            finalTotal += cell.count * v;
        });
        remaining = Math.max(0, targetTotal - finalTotal);

        return {
            matrix: scaledMatrix,
            currentTotal,
            appliedTotal: finalTotal,
            remaining,
            scale
        };
    }

    /**
    * 強制尺寸單調性約束：確保 XL >= L >= M >= S >= XS
    * 修正 scaleMatrixToTarget 中餘量分配造成的違規情況。
     *
     * 策略：
    * 1. 對每個 (region, class, type) 組合，將較小尺寸的值 cap 到不超過較大尺寸
     * 2. 將釋放的配額以「從大到小每輪各 +1」的方式平均回填，
     *    保證不違反順序且盡量貼近目標總量
     */
    enforceMonotonicity(scaledMatrix, counts, mode = this.calculationMode) {
        // mode3 的 Size 已收斂為 M，跨尺寸單調性無意義且會扭曲 M 值，直接跳過
        if (mode === 'mode3') return 0;
        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        let totalFreed = 0;

        regions.forEach(region => {
            categories.forEach(category => {
                types.forEach(type => {
                    // mode2 僅 M-Type 切片會生效，T/L 組的修正與回填會被丟棄，直接跳過以免配額洩漏
                    if (mode === 'mode2' && type !== 'M') return;
                    let groupFreed = 0;

                    // Step 1: 將較小尺寸 cap 到不超過較大尺寸
                    for (let i = 1; i < sizes.length; i++) {
                        const curVal = scaledMatrix?.[region]?.[category]?.[type]?.[sizes[i]] ?? 0;
                        const prevVal = scaledMatrix?.[region]?.[category]?.[type]?.[sizes[i - 1]] ?? 0;
                        if (curVal > prevVal) {
                            const excess = curVal - prevVal;
                            const count = counts[`${region}-${category}-${type}-${sizes[i]}`] || 0;
                            groupFreed += excess * count;
                            scaledMatrix[region][category][type][sizes[i]] = prevVal;
                        }
                    }

                    totalFreed += groupFreed;

                    // Step 2: 將釋放的配額回填到本組
                    if (groupFreed > 0) {
                        let remaining = groupFreed;
                        let safety = 0;

                        while (remaining > 0 && safety < 10000) {
                            safety++;
                            let addedAny = false;

                            for (let i = 0; i < sizes.length; i++) {
                                const size = sizes[i];
                                const count = counts[`${region}-${category}-${type}-${size}`] || 0;
                                if (count === 0 || count > remaining) continue;

                                // 檢查單調性：新值不能超過更大尺寸的值
                                const newVal = scaledMatrix[region][category][type][size] + 1;
                                if (i > 0 && newVal > scaledMatrix[region][category][type][sizes[i - 1]]) {
                                    continue;
                                }

                                scaledMatrix[region][category][type][size] = newVal;
                                remaining -= count;
                                addedAny = true;
                            }

                            if (!addedAny) break;
                        }
                    }
                });
            });
        });

        return totalFreed;
    }

    // 套用權重到對照表（免確認：預設直接生效；手動按鈕亦不再彈 confirm）
    applyWeights(options = {}) {
        const weights = this.readWeightsFromUI();
        let newMatrix = this.buildWeightMatrixByType(weights);
        const targetTotal = Math.round(weights.targetTotal || 0);
        let targetInfo = null;
        const mode = this.calculationMode;
        const naturalTotals = this.calculateStoreTotals(newMatrix, mode);

        if (targetTotal > 0) {
            targetInfo = this.scaleMatrixToTarget(newMatrix, targetTotal, mode);
            newMatrix = targetInfo.matrix;
        }

        // 直接生效（不再 confirm）
        this.syncWeightMatrixToDraft(newMatrix, weights, mode);
        this.renderSafetyStockMatrix();
        this.saveToLocalStorage();
        try { this.previewWeights({ silent: true }); } catch (e) {}
        try { this.syncDraftToApplied({ silent: true }); } catch (e) {}
        try { this.renderStores(); } catch (e) {}
        try { this.updateCockpitBar(); } catch (e) {}
        this.scheduleAutoCalculate();

        const totals = this.calculateStoreTotals(newMatrix, mode);
        // 合理性提示（雙向，邏輯見 getTargetSanityWarn）
        let sanityWarn = this.getTargetSanityWarn(targetTotal, naturalTotals.totalAll);
        if (targetTotal > 0 && targetInfo && targetInfo.remaining > 0) {
            this.showToast(`✅ 權重已套用！實際總量 ${totals.totalAll}（尚有 ${targetInfo.remaining} 未分配）${sanityWarn}`);
        } else {
            this.showToast(`✅ 權重已套用！總量 ${totals.totalAll}${sanityWarn}`);
        }
    }

    // 設置即時摘要更新（在編輯對照表時）
    setupMatrixEditListeners() {
        const container = document.getElementById('matrixContainer');
        if (!container) return;
        
        container.addEventListener('input', (e) => {
            const input = e.target.closest('.matrix-cell .edit-value');
            if (input) {
                // 實時更新摘要
                this.renderMatrixSummary();
            }
        });
    }

    // ==================== 快速報表分頁 (Quick Report Tab) ====================

    /**
     * 初始化分頁切換與快速報表功能
     * 在 init() 之後由 setupEventListeners 呼叫
     */
    initTabNavigation() {
        this.updateQuickReportModeUI();

        // 分頁按鈕切換
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tabId = btn.dataset.tab;
                // 切換按鈕 active
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                // 切換面板
                document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
                const panel = document.getElementById(`tab-${tabId}`);
                if (panel) panel.classList.add('active');
                // 簡易模式隱藏進階模式切換列與駕駛艙，保持畫面極簡
                const advBar = document.getElementById('advancedOnlyBar');
                if (advBar) advBar.style.display = tabId === 'easy' ? 'none' : '';
                // 初次切換到快速報表時渲染數據
                if (tabId === 'quickReport') {
                    this.renderQuickReport();
                } else if (tabId === 'easy') {
                    this.ezRecalculate();
                }
            });
        });

        // 快速報表事件
        document.getElementById('qrSelectAll')?.addEventListener('click', () => this.qrToggleAll(true));
        document.getElementById('qrDeselectAll')?.addEventListener('click', () => this.qrToggleAll(false));
        document.getElementById('qrCheckAll')?.addEventListener('change', (e) => this.qrToggleAll(e.target.checked));
        document.getElementById('qrCopyRfBtn')?.addEventListener('click', () => this.qrCopyRfColumns());
        document.getElementById('qrCopyFirstAllocBtn')?.addEventListener('click', () => this.qrCopyFirstAllocColumns());
        document.getElementById('qrExportExcel')?.addEventListener('click', () => {
            this.confirmAndRunExport(() => this.qrExportExcel(), { showFirstAlloc: this.firstAllocEnabled });
        });

        // 區域快速篩選
        document.querySelectorAll('.qr-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                btn.classList.toggle('active');
                this.qrApplyFilters();
            });
        });

        // 搜尋與進階下拉篩選（Class / 客源 / 面積 / OM）
        document.getElementById('qrSearchInput')?.addEventListener('input', () => this.qrApplyFilters());
        document.getElementById('qrClassFilter')?.addEventListener('change', () => this.qrApplyFilters());
        document.getElementById('qrTypeFilter')?.addEventListener('change', () => this.qrApplyFilters());
        document.getElementById('qrSizeFilter')?.addEventListener('change', () => this.qrApplyFilters());
        document.getElementById('qrOmFilter')?.addEventListener('change', () => this.qrApplyFilters());
        document.getElementById('qrClearFiltersBtn')?.addEventListener('click', () => {
            document.querySelectorAll('.qr-filter-btn.active').forEach(b => b.classList.remove('active'));
            ['qrSearchInput', 'qrClassFilter', 'qrTypeFilter', 'qrSizeFilter', 'qrOmFilter'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            this.qrApplyFilters();
        });

        // 填充 OM 下拉
        this.qrPopulateOmFilter();
    }

    /** 填充 OM 篩選下拉 */
    qrPopulateOmFilter() {
        const select = document.getElementById('qrOmFilter');
        if (!select) return;
        const currentValue = select.value;
        select.innerHTML = '';
        // 重建時必須保留「全部 OM」空選項，否則瀏覽器會自動選上第一個 OM，
        // 導致快速報表載入後只顯示該 OM 的店鋪
        const allOpt = document.createElement('option');
        allOpt.value = '';
        allOpt.textContent = '全部 OM';
        select.appendChild(allOpt);
        const oms = [...new Set(this.stores.map(s => s.OM).filter(Boolean))].sort();
        oms.forEach(om => {
            const opt = document.createElement('option');
            opt.value = om;
            opt.textContent = om;
            select.appendChild(opt);
        });
        if (oms.includes(currentValue)) select.value = currentValue;
    }

    /** 渲染快速報表主表格（全部店鋪，含勾選） */
    renderQuickReport() {
        const tbody = document.getElementById('qrTableBody');
        if (!tbody) return;

        this.updateQuickReportModeUI();
        const mode = this.calculationMode;
        const dimensionMeta = this.getQuickReportDimensionMeta(mode);
        const firstAllocEnabled = Boolean(this.firstAllocEnabled);
        this.syncFirstAllocControls();

        // 按區域 → 舖類 → 名稱排序
        const sorted = [...this.stores].sort((a, b) => {
            if (a.Regional !== b.Regional) return a.Regional.localeCompare(b.Regional);
            if (a.Class !== b.Class) return a.Class.localeCompare(b.Class);
            if (a.Size !== b.Size) return (SIZE_DEFINITIONS[a.Size]?.order || 9) - (SIZE_DEFINITIONS[b.Size]?.order || 9);
            return a.Shop.localeCompare(b.Shop);
        });

        let html = '';
        sorted.forEach((store, idx) => {
            const origIdx = this.stores.indexOf(store);
            const ss = this.getStoreSafetyStock(store, mode);
            const isChecked = this.selectedStores.includes(origIdx);
            const checked = isChecked ? 'checked' : '';
            const isRf = isChecked && ss > 0;
            const statusBadge = isRf
                ? '<span class="ez-badge-rf">RF</span>'
                : '<span class="ez-badge-nd">ND</span>';
            const isCustom = Object.prototype.hasOwnProperty.call(this.customStoreStock, store.Site);
            const dimensionValue = dimensionMeta.valueGetter(store);
            const regionBadge = store.Regional === 'HK'
                ? '<span class="qr-badge qr-badge-hk">HK</span>'
                : '<span class="qr-badge qr-badge-mo">MO</span>';
            const classBadge = `<span class="qr-badge qr-badge-${store.Class.toLowerCase()}">${store.Class}</span>`;
            const saleNote = getSaleStoreNote(store.Site);
            const omConsult = isOmConsultStore(store.Site);
            const omConsultMark = omConsult
                ? `<span class="qr-om-consult-badge" title="${escapeHtml(getOmConsultTitle(store.Site))}">⚠️ 先問OM</span>`
                : '';
            const specialMark = isSpecialAttentionStore(store)
                ? (saleNote
                    ? `<span class="qr-special-star qr-special-sale" title="${escapeHtml(storeIconTitle(store))}">特</span>`
                    : `<span class="qr-special-star" title="${escapeHtml(specialAttentionTitle())}">★</span>`)
                : (saleNote
                    ? `<span class="qr-special-star qr-special-sale" title="${escapeHtml(storeIconTitle(store))}">特</span>`
                    : '');
            const searchHay = `${store.Site} ${store.Shop} ${store.OM || ''} ${store.Regional} ${store.Class} ${store.Size} ${store.Type || 'M'}`.toLowerCase();

            const firstAllocCell = firstAllocEnabled
                ? `<td class="qr-cell-firstalloc${ss > 0 ? '' : ' is-zero'}" title="Safety Qty ${ss} × ${this.firstAllocPct}%（四捨五入）；Buyer 需自行開 STO / PO">${this.calcFirstAllocQty(ss)}</td>`
                : '';
            html += `<tr class="${omConsult ? 'qr-row-om-consult' : ''}" data-orig="${origIdx}" data-region="${escapeHtml(store.Regional)}" data-class="${escapeHtml(store.Class)}" data-type="${escapeHtml(store.Type || 'M')}" data-size="${escapeHtml(store.Size)}" data-om="${escapeHtml(store.OM || '')}" data-special="${isSpecialAttentionStore(store) ? '1' : '0'}" data-om-consult="${omConsult ? '1' : '0'}" data-search="${escapeHtml(searchHay)}">
                <td><input type="checkbox" class="qr-chk" data-idx="${origIdx}" aria-label="選擇 ${escapeHtml(store.Shop)}" ${checked}></td>
                <td>${specialMark}${escapeHtml(store.Site)}</td>
                <td>${escapeHtml(store.Shop)}${omConsultMark}</td>
                <td>${regionBadge}</td>
                <td>${classBadge}</td>
                <td>${escapeHtml(dimensionValue)}</td>
                <td>${escapeHtml(store.OM || '')}</td>
                <td class="qr-cell-ss"><input type="number" min="0" step="1" class="qr-ss-input ${isCustom ? 'is-custom' : ''}" data-site="${escapeHtml(store.Site)}" data-idx="${origIdx}" value="${ss}" aria-label="${escapeHtml(store.Site)} Safety Stock"></td>
                ${firstAllocCell}
                <td class="qr-cell-carry">${statusBadge}</td>
            </tr>`;
        });
        tbody.innerHTML = html;

        // 綁定勾選與內聯編輯事件
        tbody.querySelectorAll('.qr-chk').forEach(chk => {
            chk.addEventListener('change', () => {
                this.qrUpdateRowStatusBadge(chk.closest('tr'));
                this.qrOnCheckChange();
            });
        });
        tbody.querySelectorAll('.qr-ss-input').forEach(inp => {
            inp.addEventListener('change', () => {
                const site = inp.dataset.site;
                if (!site) return;
                const val = Math.max(0, Math.round(parseFloat(inp.value) || 0));
                inp.value = val;
                this.customStoreStock[site] = val;
                inp.classList.add('is-custom');
                this.qrUpdateRowStatusBadge(inp.closest('tr'));
                this.saveToLocalStorage();
                this.renderStores();
                this.updateStoresPreview();
                this.qrUpdateSummary();
                this.scheduleAutoCalculate();
            });
        });

        this.qrApplyFilters();
        this.qrUpdateSummary();
    }

    qrUpdateRowStatusBadge(row) {
        if (!row) return;
        const chk = row.querySelector('.qr-chk');
        const inp = row.querySelector('.qr-ss-input');
        const cell = row.querySelector('.qr-cell-carry');
        if (!cell) return;
        const ssVal = Math.max(0, parseInt(inp?.value || '0', 10) || 0);
        const isRf = Boolean(chk?.checked) && ssVal > 0;
        cell.innerHTML = isRf
            ? '<span class="ez-badge-rf">RF</span>'
            : '<span class="ez-badge-nd">ND</span>';
        const faCell = row.querySelector('.qr-cell-firstalloc');
        if (faCell) {
            faCell.textContent = String(this.calcFirstAllocQty(ssVal));
            faCell.classList.toggle('is-zero', !(ssVal > 0));
        }
    }

    /** 全選/取消全選（僅可見行） */
    qrToggleAll(checked) {
        const rows = document.querySelectorAll('#qrTableBody tr:not(.qr-row-hidden)');
        rows.forEach(row => {
            const chk = row.querySelector('.qr-chk');
            if (chk) chk.checked = checked;
            this.qrUpdateRowStatusBadge(row);
        });
        this.qrOnCheckChange();
    }

    /** 勾選變更回調 */
    qrOnCheckChange() {
        // 同步到主計算器的 selectedStores
        const allChks = document.querySelectorAll('#qrTableBody .qr-chk');
        const newSelection = [];
        allChks.forEach(chk => {
            if (chk.checked) {
                newSelection.push(parseInt(chk.dataset.idx));
            }
        });
        this.selectedStores = newSelection;
        this.saveToLocalStorage();
        this.updateCheckboxes();
        this.updateStoresPreview();
        this.updateStoreCount();
        this.qrUpdateSummary();
        this.scheduleAutoCalculate();
    }

    /** 套用篩選（區域 + 特別關注 + Class + 客源 + 面積 + OM + 搜尋） */
    qrApplyFilters() {
        const activeRegions = [];
        document.querySelectorAll('.qr-filter-btn.active').forEach(btn => {
            if (btn.dataset.qrFilter) activeRegions.push(btn.dataset.qrFilter);
        });
        const specialOnly = !!document.querySelector('.qr-special-filter-btn.active');
        const omVal = document.getElementById('qrOmFilter')?.value || '';
        const classVal = document.getElementById('qrClassFilter')?.value || '';
        const typeVal = document.getElementById('qrTypeFilter')?.value || '';
        const sizeVal = document.getElementById('qrSizeFilter')?.value || '';
        const searchVal = (document.getElementById('qrSearchInput')?.value || '').trim().toLowerCase();

        document.querySelectorAll('#qrTableBody tr').forEach(row => {
            let show = true;
            if (activeRegions.length > 0) show = show && activeRegions.includes(row.dataset.region);
            if (specialOnly) show = show && row.dataset.special === '1';
            if (omVal) show = show && row.dataset.om === omVal;
            if (classVal) show = show && row.dataset.class === classVal;
            if (typeVal) show = show && row.dataset.type === typeVal;
            if (sizeVal) show = show && row.dataset.size === sizeVal;
            if (searchVal) show = show && (row.dataset.search || '').includes(searchVal);
            row.classList.toggle('qr-row-hidden', !show);
        });
        this.qrUpdateSummary();
    }

    /** 更新快速報表底部統計 */
    qrUpdateSummary() {
        const panel = document.getElementById('qrSummaryPanel');
        const tfoot = document.getElementById('qrTableFoot');
        const checkedRows = document.querySelectorAll('#qrTableBody .qr-chk:checked');
        const mode = this.calculationMode;
        const dimensionMeta = this.getQuickReportDimensionMeta(mode);

        // 過濾掉隱藏的行
        const visibleCheckedRows = Array.from(checkedRows).filter(chk => {
            const row = chk.closest('tr');
            return row && !row.classList.contains('qr-row-hidden');
        });

        if (visibleCheckedRows.length === 0) {
            if (panel) panel.style.display = 'none';
            if (tfoot) tfoot.innerHTML = '';
            document.getElementById('qrSelectedCount').textContent = `已選 0 間 (RF) / ${this.stores.length} 間 (ND)`;
            const exportBtn = document.getElementById('qrExportExcel');
            if (exportBtn) exportBtn.disabled = true;
            const copyBtn = document.getElementById('qrCopyRfBtn');
            if (copyBtn) copyBtn.disabled = true;
            const copyFaBtn = document.getElementById('qrCopyFirstAllocBtn');
            if (copyFaBtn) copyFaBtn.disabled = true;
            const faTotalEl = document.getElementById('qrFirstAllocTotal');
            if (faTotalEl) faTotalEl.textContent = '0';
            const faCountEl = document.getElementById('qrFirstAllocStoreCount');
            if (faCountEl) faCountEl.textContent = '0';
            return;
        }

        if (panel) panel.style.display = '';
        const exportBtn = document.getElementById('qrExportExcel');
        if (exportBtn) exportBtn.disabled = false;
        const copyBtn = document.getElementById('qrCopyRfBtn');
        if (copyBtn) copyBtn.disabled = false;
        const copyFaBtn = document.getElementById('qrCopyFirstAllocBtn');
        if (copyFaBtn) copyFaBtn.disabled = false;

        const firstAllocEnabled = Boolean(this.firstAllocEnabled);
        let totalSS = 0, carryCount = 0, totalFirstAlloc = 0, firstAllocStoreCount = 0;
        const typeSummary = {};
        const omSummary = {};
        const typeOrder = { T: 1, M: 2, L: 3 };

        visibleCheckedRows.forEach(chk => {
            const idx = parseInt(chk.dataset.idx);
            const store = this.stores[idx];
            const ss = this.getStoreSafetyStock(store, mode);
            totalSS += ss;
            if (ss > 0) carryCount++;
            const fa = this.calcFirstAllocQty(ss);
            totalFirstAlloc += fa;
            if (fa > 0) firstAllocStoreCount++;

            // 類型彙總
            const tc = this.buildModeTypeCode(store, mode);
            const dimensionValue = dimensionMeta.valueGetter(store);
            if (!typeSummary[tc]) {
                typeSummary[tc] = {
                    typeCode: tc,
                    region: store.Regional,
                    category: store.Class,
                    dimension: dimensionValue,
                    type: store.Type || 'M',
                    count: 0,
                    ssFirst: ss,
                    ssMin: ss,
                    ssMax: ss,
                    total: 0
                };
            }
            typeSummary[tc].count++;
            typeSummary[tc].total += ss;
            if (ss < typeSummary[tc].ssMin) typeSummary[tc].ssMin = ss;
            if (ss > typeSummary[tc].ssMax) typeSummary[tc].ssMax = ss;

            // OM 彙總
            const om = store.OM || '未分配';
            if (!omSummary[om]) {
                omSummary[om] = { name: om, count: 0, totalSS: 0 };
            }
            omSummary[om].count++;
            omSummary[om].totalSS += ss;
        });

        const storeCount = visibleCheckedRows.length;
        const avg = storeCount > 0 ? Math.round(totalSS / storeCount) : 0;

        // 統計卡
        document.getElementById('qrStatStores').textContent = storeCount;
        document.getElementById('qrStatTotal').textContent = totalSS;
        document.getElementById('qrStatCarry').textContent = carryCount;
        document.getElementById('qrStatAvg').textContent = avg;
        document.getElementById('qrSelectedCount').textContent = `已選 ${carryCount} 間 (RF) / ${this.stores.length - carryCount} 間 (ND)`;
        const statFaCard = document.getElementById('qrStatFirstAllocCard');
        if (statFaCard) statFaCard.style.display = firstAllocEnabled ? '' : 'none';
        const statFa = document.getElementById('qrStatFirstAlloc');
        if (statFa) statFa.textContent = firstAllocEnabled ? totalFirstAlloc.toLocaleString() : '0';
        const panelFaTotal = document.getElementById('qrFirstAllocTotal');
        if (panelFaTotal) panelFaTotal.textContent = totalFirstAlloc.toLocaleString();
        const panelFaCount = document.getElementById('qrFirstAllocStoreCount');
        if (panelFaCount) panelFaCount.textContent = String(firstAllocStoreCount);

        // tfoot 合計行
        if (tfoot) {
            tfoot.innerHTML = firstAllocEnabled
                ? `<tr>
                    <td></td><td colspan="6" style="text-align:right">合計：</td>
                    <td style="text-align:center">${totalSS}</td>
                    <td style="text-align:center;color:#b45309;font-weight:700;">${totalFirstAlloc}</td>
                    <td style="text-align:center">${carryCount}</td>
                </tr>`
                : `<tr>
                    <td></td><td colspan="6" style="text-align:right">合計：</td>
                    <td style="text-align:center">${totalSS}</td>
                    <td style="text-align:center">${carryCount}</td>
                </tr>`;
        }

        // 類型彙總表
        const typeBody = document.getElementById('qrTypeSummaryBody');
        if (typeBody) {
            const types = Object.values(typeSummary).sort((a, b) => {
                if (a.region !== b.region) return a.region.localeCompare(b.region);
                if (a.category !== b.category) return a.category.localeCompare(b.category);
                if (mode === 'mode3') {
                    return (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
                }
                if (mode === 'mode1') {
                    const diff = (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
                    if (diff !== 0) return diff;
                }
                    return (SIZE_DEFINITIONS[a.dimension]?.order || 9) - (SIZE_DEFINITIONS[b.dimension]?.order || 9);
            });
            let h = '';
            types.forEach(t => {
                    // 群內含不同個別自訂值時顯示平均（與主預覽一致），否則顯示單一值
                    const mixed = t.ssMax !== t.ssMin;
                    const displaySs = mixed ? Math.round(t.total / t.count) : t.ssFirst;
                    const ssTitle = mixed ? '此群組含不同自訂值，顯示平均值' : '';
                    h += `<tr><td>${escapeHtml(t.typeCode)}</td><td>${escapeHtml(t.region)}</td><td>${escapeHtml(t.category)}</td><td>${escapeHtml(t.dimension)}</td><td>${t.count}</td><td title="${ssTitle}">${displaySs}</td><td>${t.total}</td></tr>`;
            });
            h += `<tr class="qr-sub-total"><td colspan="4">合計</td><td>${storeCount}</td><td></td><td>${totalSS}</td></tr>`;
            typeBody.innerHTML = h;
        }

        // OM 彙總表
        const omBody = document.getElementById('qrOmSummaryBody');
        if (omBody) {
            const oms = Object.values(omSummary).sort((a, b) => b.count - a.count);
            let h = '';
            oms.forEach(om => {
                const pct = totalSS > 0 ? ((om.totalSS / totalSS) * 100).toFixed(1) : 0;
                const avgOm = om.count > 0 ? Math.round(om.totalSS / om.count) : 0;
                h += `<tr><td>${escapeHtml(om.name)}</td><td>${om.count}</td><td>${om.totalSS}</td><td>${avgOm}</td><td>${pct}%</td></tr>`;
            });
            h += `<tr class="qr-sub-total"><td>合計</td><td>${storeCount}</td><td>${totalSS}</td><td>${avg}</td><td>${totalSS > 0 ? '100%' : '0%'}</td></tr>`;
            omBody.innerHTML = h;
        }
    }

    /** 快速報表 — 匯出 Excel（缺失時改用 CSV） */
    qrExportExcel() {
        if (!this.handleMissingXLSX(() => this.qrExportCsvFallback(), '快速報表 Excel 匯出')) {
            return;
        }

        const checkedRows = document.querySelectorAll('#qrTableBody .qr-chk:checked');
        
        // 過濾掉隱藏的行
        const visibleCheckedRows = Array.from(checkedRows).filter(chk => {
            const row = chk.closest('tr');
            return row && !row.classList.contains('qr-row-hidden');
        });

        if (visibleCheckedRows.length === 0) {
            alert('請至少勾選一間店鋪（篩選後至少要有一間可見的店鋪）');
            return;
        }

        // ---- 收集資料 ----
        const detailData = [];
        const typeBucket = {};
        const typeLookup = {};
        const omBucket = {};
        const mode = this.calculationMode;
        const dimensionMeta = this.getQuickReportDimensionMeta(mode);
        const dimensionKey = dimensionMeta.key;

        visibleCheckedRows.forEach(chk => {
            const idx = parseInt(chk.dataset.idx);
            const store = this.stores[idx];
            const ss = this.getStoreSafetyStock(store, mode);
            const tc = this.buildModeTypeCode(store, mode);
            const carry = ss > 0 ? 'Y' : '';
            const dimensionValue = dimensionMeta.valueGetter(store);

            detailData.push({
                '代號': store.Site,
                '店鋪名稱': store.Shop,
                '區域': store.Regional,
                '舖類': store.Class,
                [dimensionKey]: dimensionValue,
                '類型代碼': tc,
                'OM': store.OM || '',
                'Safety Stock': ss,
                'Carry': carry,
                '需特別關注': [
                    isSpecialAttentionStore(store) ? '需特別關注' : '',
                    isOmConsultStore(store.Site) ? '⚠️ 先問OM' : ''
                ].filter(Boolean).join('；')
            });

            if (!typeBucket[tc]) {
                typeBucket[tc] = { '類型代碼': tc, '區域': store.Regional, '舖類': store.Class, [dimensionKey]: dimensionValue, '店鋪數': 0, 'Safety Stock': ss, '小計': 0, _ssMin: ss, _ssMax: ss };
            }
            if (!typeLookup[tc]) {
                typeLookup[tc] = store.Type || 'M';
            }
            typeBucket[tc]['店鋪數']++;
            typeBucket[tc]['小計'] += ss;
            if (ss < typeBucket[tc]._ssMin) typeBucket[tc]._ssMin = ss;
            if (ss > typeBucket[tc]._ssMax) typeBucket[tc]._ssMax = ss;

            const om = store.OM || '未分配';
            if (!omBucket[om]) {
                omBucket[om] = { '營運經理': om, '店鋪數': 0, 'SS 總計': 0 };
            }
            omBucket[om]['店鋪數']++;
            omBucket[om]['SS 總計'] += ss;
        });

        // 在 detail 底部加合計
        const totalSS = detailData.reduce((s, d) => s + d['Safety Stock'], 0);
        detailData.push({
            '代號': '',
            '店鋪名稱': '合計',
            '區域': '',
            '舖類': '',
            [dimensionKey]: '',
            '類型代碼': '',
            'OM': '',
            'Safety Stock': totalSS,
            'Carry': '',
            '需特別關注': ''
        });

        // 類型彙總（群內含不同個別自訂值時，Safety Stock 取平均，與畫面一致）
        Object.values(typeBucket).forEach(b => {
            if (b._ssMax !== b._ssMin && b['店鋪數'] > 0) {
                b['Safety Stock'] = Math.round(b['小計'] / b['店鋪數']);
            }
            delete b._ssMin;
            delete b._ssMax;
        });
        const typeOrder = { T: 1, M: 2, L: 3 };
        const typeData = Object.values(typeBucket).sort((a, b) => {
            if (a['區域'] !== b['區域']) return a['區域'].localeCompare(b['區域']);
            if (a['舖類'] !== b['舖類']) return a['舖類'].localeCompare(b['舖類']);
            if (mode === 'mode3') {
                return (typeOrder[typeLookup[a['類型代碼']] || 'M'] || 0) - (typeOrder[typeLookup[b['類型代碼']] || 'M'] || 0);
            }
            if (mode === 'mode1') {
                const diff = (typeOrder[typeLookup[a['類型代碼']] || 'M'] || 0) - (typeOrder[typeLookup[b['類型代碼']] || 'M'] || 0);
                if (diff !== 0) return diff;
            }
            return (SIZE_DEFINITIONS[a[dimensionKey]]?.order || 9) - (SIZE_DEFINITIONS[b[dimensionKey]]?.order || 9);
        });
        typeData.push({ '類型代碼': '合計', '區域': '', '舖類': '', [dimensionKey]: '', '店鋪數': visibleCheckedRows.length, 'Safety Stock': '', '小計': totalSS });

        // OM 彙總
        const omData = Object.values(omBucket).sort((a, b) => b['店鋪數'] - a['店鋪數']);
        omData.forEach(om => {
            om['平均 SS'] = om['店鋪數'] > 0 ? Math.round(om['SS 總計'] / om['店鋪數']) : 0;
            om['佔比'] = totalSS > 0 ? ((om['SS 總計'] / totalSS) * 100).toFixed(1) + '%' : '0%';
        });
        omData.push({ '營運經理': '合計', '店鋪數': visibleCheckedRows.length, 'SS 總計': totalSS, '平均 SS': visibleCheckedRows.length > 0 ? Math.round(totalSS / visibleCheckedRows.length) : 0, '佔比': totalSS > 0 ? '100%' : '0%' });

        // ---- 建立 Excel（Sheet 1 統一剪貼友善格式：SKU | Site Code | Safety Qty | 店舖名稱 | 類別 | Class | RF/ND） ----
        const wb = XLSX.utils.book_new();
        const skuVal = this.ezSku || '';
        const checkedIdxSet = new Set(visibleCheckedRows.map(chk => parseInt(chk.dataset.idx, 10)));
        const pasteRows = this.stores.map((store, idx) => {
            const isSelected = checkedIdxSet.has(idx);
            const ss = isSelected ? this.getStoreSafetyStock(store, mode) : 0;
            const status = ss > 0 ? 'RF' : 'ND';
            const notes = [];
            if (!isSelected) notes.push('未選擇');
            if (isOmConsultStore(store.Site)) notes.push('⚠️ 先問OM');
            if (getSaleStoreNote(store.Site)) notes.push('特賣場');
            if (isSpecialAttentionStore(store)) notes.push('需特別關注');
            return {
                sku: skuVal,
                site: store.Site,
                ss,
                firstAllocQty: this.calcFirstAllocQty(ss),
                shop: store.Shop,
                typeLabel: this.ezFormatTypeLabel(store.Type || 'M'),
                storeClass: store.Class,
                status,
                region: store.Regional,
                size: store.Size,
                om: store.OM || '',
                note: notes.join(' / ')
            };
        }).sort((a, b) => {
            if (a.status !== b.status) return a.status === 'RF' ? -1 : 1;
            return a.site.localeCompare(b.site);
        });

        const qrFirstAllocEnabled = Boolean(this.firstAllocEnabled);
        const qrFirstAllocTotal = pasteRows.reduce((s, r) => s + r.firstAllocQty, 0);
        const ws1Header = ['SKU', 'Site Code', 'Safety Qty'];
        if (qrFirstAllocEnabled) ws1Header.push('首次派貨 Qty');
        ws1Header.push('店舖名稱', '類別', 'Class', 'RF/ND', '區域', '面積', 'OM', '備註');
        const ws1Aoa = [ws1Header];
        pasteRows.forEach(r => {
            const row = [r.sku, r.site, r.ss];
            if (qrFirstAllocEnabled) row.push(r.firstAllocQty);
            row.push(r.shop, r.typeLabel, r.storeClass, r.status, r.region, r.size, r.om, r.note);
            ws1Aoa.push(row);
        });
        if (qrFirstAllocEnabled) {
            ws1Aoa.push([]);
            ws1Aoa.push([
                '合計', '', totalSS, qrFirstAllocTotal,
                '', '', '', '', '', '', '',
                '⚠️ 首次派貨數量需由 Buyer 自行開 STO / PO（此工具不會自動下單）'
            ]);
        }
        const ws1 = XLSX.utils.aoa_to_sheet(ws1Aoa);
        ws1['!cols'] = qrFirstAllocEnabled
            ? [
                { wch: 16 }, { wch: 11 }, { wch: 12 }, { wch: 14 }, { wch: 16 }, { wch: 11 },
                { wch: 8 }, { wch: 9 }, { wch: 7 }, { wch: 7 }, { wch: 10 }, { wch: 42 }
            ]
            : [
                { wch: 16 }, { wch: 11 }, { wch: 12 }, { wch: 16 }, { wch: 11 },
                { wch: 8 }, { wch: 9 }, { wch: 7 }, { wch: 7 }, { wch: 10 }, { wch: 18 }
            ];
        XLSX.utils.book_append_sheet(wb, ws1, 'Safety Stock 剪貼清單');

        // Sheet 2：類型彙總
        const ws2 = XLSX.utils.json_to_sheet(typeData);
        ws2['!cols'] = [
            { wch: 10 }, { wch: 6 }, { wch: 6 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 10 }
        ];
        XLSX.utils.book_append_sheet(wb, ws2, '類型彙總');

        // Sheet 3：OM 彙總
        const ws3 = XLSX.utils.json_to_sheet(omData);
        ws3['!cols'] = [
            { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 8 }
        ];
        XLSX.utils.book_append_sheet(wb, ws3, 'OM彙總');

        // Sheet 4：對照表
        const matrixData = this.qrBuildMatrixSheet();
        const ws4 = XLSX.utils.aoa_to_sheet(matrixData);
        ws4['!cols'] = [
            { wch: 12 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 }
        ];
        XLSX.utils.book_append_sheet(wb, ws4, '對照表');

        // 選填：首次派貨清單工作表（只於開啟首次派貨模式時加入）
        if (qrFirstAllocEnabled) {
            const faEntries = visibleCheckedRows.map(chk => {
                const store = this.stores[parseInt(chk.dataset.idx, 10)];
                const ss = this.getStoreSafetyStock(store, mode);
                return {
                    sku: skuVal,
                    site: store.Site,
                    firstAllocQty: this.calcFirstAllocQty(ss),
                    safetyQty: ss,
                    shop: store.Shop,
                    region: store.Regional,
                    om: store.OM || ''
                };
            });
            const wsFa = XLSX.utils.aoa_to_sheet(this.buildFirstAllocSheetAoa(faEntries));
            wsFa['!cols'] = this.firstAllocSheetCols();
            XLSX.utils.book_append_sheet(wb, wsFa, '首次派貨 (需自行開STO-PO)');
        }

        const now = new Date();
        const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        XLSX.writeFile(wb, `SafetyStock_QuickReport_${dateStr}.xlsx`);
        this.showToast('✅ Excel 已匯出');
    }

    /** 組裝對照表 Sheet 的二維陣列 */
    qrBuildMatrixSheet() {
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const categories = ['A', 'B', 'C', 'D'];
        const regions = ['HK', 'MO'];
        const types = ['T', 'M', 'L'];
        const typeLabels = { 'T': '遊客', 'M': '混合', 'L': '本地' };
        const mode = this.calculationMode;

        let aoa = [];

        if (mode === 'mode2') {
            aoa = [['區域-舖類', 'XL', 'L', 'M', 'S', 'XS']];
            regions.forEach(region => {
                categories.forEach(cat => {
                    const row = [`${region}-${cat}`];
                    sizes.forEach(size => {
                        row.push(this.getSafetyStock(region, cat, size, 'M', mode));
                    });
                    aoa.push(row);
                });
            });
        } else if (mode === 'mode3') {
            aoa = [['區域-舖類', '遊客', '混合', '本地']];
            regions.forEach(region => {
                categories.forEach(cat => {
                    const row = [`${region}-${cat}`];
                    types.forEach(type => {
                        row.push(this.getSafetyStock(region, cat, 'M', type, mode));
                    });
                    aoa.push(row);
                });
            });
        } else {
            aoa = [['區域-舖類-客源', 'XL', 'L', 'M', 'S', 'XS']];
            regions.forEach(region => {
                categories.forEach(cat => {
                    types.forEach(type => {
                        const row = [`${region}-${cat}-${type}(${typeLabels[type]})`];
                        sizes.forEach(size => {
                            row.push(this.getSafetyStock(region, cat, size, type, mode));
                        });
                        aoa.push(row);
                    });
                });
            });
        }
        return aoa;
    }

    // ==================== 簡易計算模式 (Easy Mode / 簡易式介面) ====================

    initEasyMode() {
        this.ezLoadState();
        this.ezPopulateOmSelect();
        this.ezRenderOmConsultHint();
        this.ezBindEvents();
        this.ezSyncInputsToUI();
        this.ezRenderExcludedUI();
        this.ezRecalculate();
    }

    // 「有無特定店舖不派？」步驟的重點提示（細字，不搶眼）：
    // 提示 HB87 / HC72 / HB41 設定 Safety 或派貨前，最好先向相關 OM 查詢確認
    ezRenderOmConsultHint() {
        const el = document.getElementById('ezOmConsultHint');
        if (!el) return;
        const sites = getOmConsultSites();
        if (sites.length === 0) {
            el.style.display = 'none';
            el.innerHTML = '';
            return;
        }
        const items = sites.map(site => {
            const store = this.getStoreBySite(site);
            const shop = store ? store.Shop : '';
            const reason = getOmConsultReason(site);
            return `${site}${shop ? ' ' + shop : ''}${reason ? `（${reason}）` : ''}`;
        });
        el.innerHTML = `<span class="ez-om-consult-icon" aria-hidden="true">💡</span><strong>提示：</strong>${escapeHtml(items.join('、'))} — ${escapeHtml(getOmConsultNote())}`;
        el.title = getOmConsultNote();
        el.style.display = '';
    }

    ezGetScenarioMeta(days) {
        const map = {
            5: { label: '5 日 — 倉貨標準（Lead time 2–4 日）', short: '倉貨標準' },
            7: { label: '7 日 — 正常業務標準（包 Display Safety）', short: '穩陣標準' },
            10: { label: '10 日 — 行貨標準（Lead time 通常 5 日）', short: '行貨標準' },
            14: { label: '14 日 — 長貨期行貨 / 重點新品（Lead time 5–10 日）', short: '長貨期 / 熱賣' }
        };
        return map[days] || { label: `自訂日數（${days} 日）`, short: `自訂 ${days} 日` };
    }

    ezFormatTypeLabel(type) {
        const map = { T: 'T (遊客)', M: 'M (混合)', L: 'L (本地)' };
        return map[type] || (type || 'M (混合)');
    }

    ezSaveState() {
        try {
            const payload = {
                sku: this.ezSku,
                targetQty: this.ezTargetQty,
                days: this.ezDays,
                excluded: Array.from(this.ezExcludedSites),
                bias: {
                    region: Array.from(this.ezBias.region),
                    class: Array.from(this.ezBias.class),
                    type: Array.from(this.ezBias.type),
                    size: Array.from(this.ezBias.size),
                    strength: this.ezBias.strength
                },
                firstAllocation: {
                    enabled: this.firstAllocEnabled,
                    pct: this.firstAllocPct
                }
            };
            localStorage.setItem('safetyStock_easyMode_v1', JSON.stringify(payload));
            this.saveFirstAllocState();
        } catch (e) {}
    }

    ezLoadState() {
        try {
            const loadedGlobalFirstAlloc = this.loadFirstAllocState();
            const raw = localStorage.getItem('safetyStock_easyMode_v1');
            if (!raw) return;
            const data = JSON.parse(raw);
            if (typeof data.sku === 'string') this.ezSku = data.sku;
            if (typeof data.targetQty === 'number' && data.targetQty >= 0) this.ezTargetQty = data.targetQty;
            const savedDays = Math.round(Number(data.days));
            if (Number.isFinite(savedDays) && savedDays >= 1 && savedDays <= 90) this.ezDays = savedDays;
            if (Array.isArray(data.excluded)) {
                const validSites = new Set(this.stores.map(s => s.Site));
                this.ezExcludedSites = new Set(data.excluded.filter(site => validSites.has(site)));
            }
            if (data.bias && typeof data.bias === 'object') {
                if (Array.isArray(data.bias.region)) this.ezBias.region = new Set(data.bias.region.filter(v => ['HK', 'MO'].includes(v)));
                if (Array.isArray(data.bias.class)) this.ezBias.class = new Set(data.bias.class.filter(v => ['A', 'B', 'C', 'D'].includes(v)));
                if (Array.isArray(data.bias.type)) this.ezBias.type = new Set(data.bias.type.filter(v => ['T', 'M', 'L'].includes(v)));
                if (Array.isArray(data.bias.size)) this.ezBias.size = new Set(data.bias.size.filter(v => ['XL', 'L', 'M', 'S', 'XS'].includes(v)));
                if ([1.4, 1.75].includes(Number(data.bias.strength))) this.ezBias.strength = Number(data.bias.strength);
            }
            // 兼容舊版只存在簡易模式 payload 的首次派貨設定
            if (!loadedGlobalFirstAlloc && data.firstAllocation && typeof data.firstAllocation === 'object') {
                this.firstAllocEnabled = Boolean(data.firstAllocation.enabled);
                const savedPct = this.normalizeFirstAllocPct(data.firstAllocation.pct);
                if (savedPct !== null) this.firstAllocPct = savedPct;
            }
        } catch (e) {}
    }

    ezSyncInputsToUI() {
        const skuEl = document.getElementById('ezSkuInput');
        if (skuEl) skuEl.value = this.ezSku;
        const advSkuEl = document.getElementById('advSkuInput');
        if (advSkuEl) advSkuEl.value = this.ezSku;
        const qrSkuEl = document.getElementById('qrSkuInput');
        if (qrSkuEl) qrSkuEl.value = this.ezSku;
        const qtyEl = document.getElementById('ezTargetQty');
        if (qtyEl) qtyEl.value = this.ezTargetQty > 0 ? this.ezTargetQty : '';
        const totalEl = document.getElementById('ezTotalStoreCount');
        if (totalEl) totalEl.textContent = String(this.stores.length);
        const presetDays = [5, 7, 10, 14];
        const isPreset = presetDays.includes(this.ezDays);
        document.querySelectorAll('#ezScenarioGrid .ez-scenario-card').forEach(card => {
            const isMatch = Number(card.dataset.days) === this.ezDays;
            card.classList.toggle('active', isMatch);
            card.setAttribute('aria-checked', isMatch ? 'true' : 'false');
        });
        const customInput = document.getElementById('ezCustomDaysInput');
        const customWrap = document.getElementById('ezCustomDaysWrap');
        if (customInput) customInput.value = isPreset ? '' : String(this.ezDays);
        if (customWrap) customWrap.classList.toggle('active', !isPreset);
        this.ezRenderBiasUI();
        this.syncFirstAllocControls();
    }

    // ==================== 首次派貨模式（三頁共用設定；預設關閉） ====================

    normalizeFirstAllocPct(value) {
        const n = Math.round(Number(value));
        if (!Number.isFinite(n)) return null;
        return Math.min(200, Math.max(100, Math.round(n / 5) * 5));
    }

    loadFirstAllocState() {
        try {
            const raw = localStorage.getItem('safetyStock_firstAllocation_v1');
            if (!raw) return false;
            const data = JSON.parse(raw);
            if (data && typeof data === 'object') {
                this.firstAllocEnabled = Boolean(data.enabled);
                const pct = this.normalizeFirstAllocPct(data.pct);
                if (pct !== null) this.firstAllocPct = pct;
                return true;
            }
        } catch (e) {}
        return false;
    }

    saveFirstAllocState() {
        try {
            localStorage.setItem('safetyStock_firstAllocation_v1', JSON.stringify({
                enabled: Boolean(this.firstAllocEnabled),
                pct: this.firstAllocPct || 150
            }));
        } catch (e) {}
    }

    /** 首次派貨 Qty：Safety Qty × 所選比例（逐店四捨五入）；未開啟時一律 0 */
    calcFirstAllocQty(safetyQty) {
        if (!this.firstAllocEnabled) return 0;
        const ss = Number(safetyQty) || 0;
        return Math.round(ss * (this.firstAllocPct || 150) / 100);
    }

    /** 同步三頁所有首次派貨控制項、欄位與按鈕顯示 */
    syncFirstAllocControls() {
        const enabled = Boolean(this.firstAllocEnabled);
        const pct = this.firstAllocPct || 150;
        document.querySelectorAll('[data-firstalloc-toggle]').forEach(el => {
            el.checked = enabled;
            el.setAttribute('aria-checked', enabled ? 'true' : 'false');
        });
        document.querySelectorAll('[data-firstalloc-toggle-text]').forEach(el => {
            el.textContent = enabled ? '已開啟' : '未開啟';
        });
        document.querySelectorAll('[data-firstalloc-details]').forEach(el => {
            el.style.display = enabled ? '' : 'none';
        });
        document.querySelectorAll('[data-firstalloc-card]').forEach(el => {
            el.classList.toggle('is-active', enabled);
        });
        document.querySelectorAll('[data-firstalloc-range]').forEach(el => {
            el.value = String(pct);
        });
        document.querySelectorAll('[data-firstalloc-preset]').forEach(btn => {
            btn.classList.toggle('active', Number(btn.dataset.firstallocPreset) === pct);
        });
        document.querySelectorAll('[data-firstalloc-value]').forEach(el => {
            el.textContent = `${pct}%`;
        });
        document.querySelectorAll('[data-firstalloc-text]').forEach(el => {
            el.textContent = `首次派貨 Qty ＝ Safety Qty × ${pct}%（逐店四捨五入）`;
        });

        const toggleVis = (id, show) => {
            const el = document.getElementById(id);
            if (el) el.style.display = show ? '' : 'none';
        };
        toggleVis('ezCopyFirstAllocBtn', enabled);
        toggleVis('advCopyFirstAllocBtn', enabled);
        toggleVis('qrCopyFirstAllocBtn', enabled);
        toggleVis('advFirstAllocTh', enabled);
        toggleVis('qrFirstAllocTh', enabled);
        toggleVis('qrStatFirstAllocCard', enabled);
        toggleVis('ezKpiFirstAllocCard', enabled);
        const ezTh = document.getElementById('ezFirstAllocTh');
        if (ezTh) ezTh.style.display = enabled ? '' : 'none';
        const ezThLabel = document.getElementById('ezFirstAllocLabel');
        if (ezThLabel) ezThLabel.innerHTML = `首次派貨 Qty <small>(${pct}%)</small>`;
        const advEmpty = document.getElementById('advDetailEmptyCell');
        if (advEmpty) advEmpty.setAttribute('colspan', enabled ? '12' : '11');
    }

    setupFirstAllocEvents() {
        if (this._firstAllocEventsBound) return;
        this._firstAllocEventsBound = true;

        document.querySelectorAll('[data-firstalloc-toggle]').forEach(toggle => {
            toggle.addEventListener('change', (e) => {
                this.updateFirstAllocSetting({ enabled: Boolean(e.target.checked) });
            });
        });

        document.querySelectorAll('[data-firstalloc-preset]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.updateFirstAllocSetting({ pct: Number(btn.dataset.firstallocPreset) });
            });
        });

        document.querySelectorAll('[data-firstalloc-range]').forEach(range => {
            range.addEventListener('input', (e) => {
                this.updateFirstAllocSetting({ pct: Number(e.target.value) });
            });
        });
    }

    updateFirstAllocSetting(patch = {}) {
        if (typeof patch.enabled === 'boolean') this.firstAllocEnabled = patch.enabled;
        if (patch.pct !== undefined) {
            const pct = this.normalizeFirstAllocPct(patch.pct);
            if (pct !== null) this.firstAllocPct = pct;
        }
        this.ezSaveState();
        this.syncFirstAllocControls();
        this.refreshFirstAllocViews();
    }

    /** 首次派貨設定變更後，重新整理三個模式的介面數字 */
    refreshFirstAllocViews() {
        if (typeof this.ezRecalculate === 'function' && Array.isArray(this.ezRows)) {
            this.ezRecalculate();
        }
        if (this.summaryResults && this.summaryResults.length > 0) {
            this.displayResults();
        } else {
            this.updateAdvancedFirstAllocStats();
        }
        const qrBody = document.getElementById('qrTableBody');
        if (qrBody && this.stores.length > 0) {
            this.renderQuickReport();
        }
    }

    updateAdvancedFirstAllocStats() {
        const enabled = Boolean(this.firstAllocEnabled);
        const wrap = document.getElementById('advStatFirstAllocWrap');
        if (wrap) wrap.style.display = enabled ? '' : 'none';
        const qtyList = (this.results || []).map(r => this.calcFirstAllocQty(r.safetyStock));
        const total = qtyList.reduce((sum, q) => sum + q, 0);
        const count = qtyList.filter(q => q > 0).length;
        const stat = document.getElementById('advStatFirstAlloc');
        if (stat) stat.textContent = total.toLocaleString();
        const totalEl = document.getElementById('advFirstAllocTotal');
        if (totalEl) totalEl.textContent = total.toLocaleString();
        const countEl = document.getElementById('advFirstAllocStoreCount');
        if (countEl) countEl.textContent = String(count);
    }

    /** 建立「首次派貨 (需自行開STO-PO)」工作表內容（只列首次派貨 Qty > 0 的店舖） */
    buildFirstAllocSheetAoa(entries) {
        const pct = this.firstAllocPct || 150;
        const aoa = [['SKU', 'Site Code', '首次派貨 Qty', 'Safety Qty', '比例', '店舖名稱', '區域', 'OM', '備註']];
        let totalFa = 0;
        let totalSs = 0;
        (entries || []).forEach(e => {
            const fa = Number(e.firstAllocQty) || 0;
            if (fa <= 0) return;
            const ss = Number(e.safetyQty) || 0;
            totalFa += fa;
            totalSs += ss;
            aoa.push([
                e.sku !== undefined ? e.sku : (this.ezSku || ''),
                e.site, fa, ss, `${pct}%`, e.shop || '', e.region || '', e.om || '',
                'Buyer 自行開 STO / PO'
            ]);
        });
        aoa.push([]);
        aoa.push(['合計', '', totalFa, totalSs, '', '', '', '', '⚠️ 首次派貨僅供計算參考，需由 Buyer 自行開 STO / PO']);
        return aoa;
    }

    firstAllocSheetCols() {
        return [
            { wch: 16 }, { wch: 11 }, { wch: 14 }, { wch: 10 }, { wch: 7 },
            { wch: 16 }, { wch: 7 }, { wch: 10 }, { wch: 42 }
        ];
    }

    ezPopulateOmSelect() {
        const select = document.getElementById('ezExcludeOmSelect');
        if (!select) return;
        select.innerHTML = '<option value="">＋ 按 OM 整組不派...</option>';
        const oms = [...new Set(this.stores.map(s => s.OM).filter(Boolean))].sort();
        oms.forEach(om => {
            const count = this.stores.filter(s => s.OM === om).length;
            const opt = document.createElement('option');
            opt.value = om;
            opt.textContent = `排除 ${om} (${count}間)`;
            select.appendChild(opt);
        });
    }

    ezBindEvents() {
        if (this._ezEventsBound) return;
        this._ezEventsBound = true;

        // 右上角快捷重設鍵
        document.getElementById('quickResetBtn')?.addEventListener('click', () => this.ezResetAll());

        // Step 1: SKU（三頁同步）& Target Qty
        const bindSkuSync = (id) => {
            document.getElementById(id)?.addEventListener('input', (e) => {
                this.ezSku = e.target.value.trim();
                ['ezSkuInput', 'advSkuInput', 'qrSkuInput'].forEach(otherId => {
                    if (otherId !== id) {
                        const el = document.getElementById(otherId);
                        if (el) el.value = this.ezSku;
                    }
                });
                this.ezSaveState();
                this.ezRenderTable();
                if (typeof this._onEzSkuChange === 'function') this._onEzSkuChange();
            });
        };
        bindSkuSync('ezSkuInput');
        bindSkuSync('advSkuInput');
        bindSkuSync('qrSkuInput');

        document.getElementById('ezTargetQty')?.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            this.ezTargetQty = Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
            this.ezSaveState();
            this.ezRecalculate();
        });

        // 快捷月銷量按鈕
        document.querySelectorAll('[data-ez-qty]').forEach(btn => {
            btn.addEventListener('click', () => {
                const qty = parseInt(btn.dataset.ezQty, 10) || 0;
                this.ezTargetQty = qty;
                const qtyEl = document.getElementById('ezTargetQty');
                if (qtyEl) qtyEl.value = qty;
                this.ezSaveState();
                this.ezRecalculate();
            });
        });

        // Step 2: 情景日數卡片
        document.querySelectorAll('#ezScenarioGrid .ez-scenario-card').forEach(card => {
            card.addEventListener('click', () => {
                const days = parseInt(card.dataset.days, 10) || 7;
                this.ezDays = days;
                document.querySelectorAll('#ezScenarioGrid .ez-scenario-card').forEach(c => {
                    const active = c === card;
                    c.classList.toggle('active', active);
                    c.setAttribute('aria-checked', active ? 'true' : 'false');
                });
                const customInput = document.getElementById('ezCustomDaysInput');
                const customWrap = document.getElementById('ezCustomDaysWrap');
                if (customInput) customInput.value = '';
                if (customWrap) customWrap.classList.remove('active');
                this.ezSaveState();
                this.ezRecalculate();
            });
        });

        // Step 2: 自訂日數輸入
        document.getElementById('ezCustomDaysInput')?.addEventListener('input', (e) => {
            const raw = parseInt(e.target.value, 10);
            if (!Number.isFinite(raw) || raw < 1) return;
            const days = Math.min(90, Math.max(1, raw));
            if (raw !== days) e.target.value = String(days);
            this.ezDays = days;
            const isPreset = [5, 7, 10, 14].includes(days);
            document.querySelectorAll('#ezScenarioGrid .ez-scenario-card').forEach(c => {
                const active = Number(c.dataset.days) === days;
                c.classList.toggle('active', active);
                c.setAttribute('aria-checked', active ? 'true' : 'false');
            });
            const customWrap = document.getElementById('ezCustomDaysWrap');
            if (customWrap) customWrap.classList.toggle('active', !isPreset);
            this.ezSaveState();
            this.ezRecalculate();
        });

        // Step 3: 快捷一鍵不派按鈕
        const toggleSitesGroup = (sites) => {
            if (!sites.length) return;
            const allExcluded = sites.every(site => this.ezExcludedSites.has(site));
            sites.forEach(site => {
                if (allExcluded) this.ezExcludedSites.delete(site);
                else this.ezExcludedSites.add(site);
            });
            this.ezSaveState();
            this.ezRenderExcludedUI();
            this.ezRecalculate();
        };

        document.getElementById('ezExcludeSaleBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => Boolean(getSaleStoreNote(s.Site))).map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeBorderBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => isBorderStore(s.Site)).map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeSpecialBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => isSpecialAttentionStore(s)).map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeNonTouristBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => (s.Type || 'M') !== 'T').map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeLocalBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => (s.Type || 'M') === 'L').map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeMixedBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => (s.Type || 'M') === 'M').map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeTouristBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => (s.Type || 'M') === 'T').map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeMoBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => s.Regional === 'MO').map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeHkBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => s.Regional === 'HK').map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.getElementById('ezExcludeClassDBtn')?.addEventListener('click', () => {
            const sites = this.stores.filter(s => s.Class === 'D').map(s => s.Site);
            toggleSitesGroup(sites);
        });
        document.querySelectorAll('[data-ez-exclude-size]').forEach(btn => {
            btn.addEventListener('click', () => {
                const size = btn.dataset.ezExcludeSize;
                if (!size) return;
                const sites = this.stores.filter(s => s.Size === size).map(s => s.Site);
                toggleSitesGroup(sites);
            });
        });
        document.getElementById('ezExcludeOmSelect')?.addEventListener('change', (e) => {
            const om = e.target.value;
            if (!om) return;
            this.stores.filter(s => s.OM === om).forEach(s => this.ezExcludedSites.add(s.Site));
            e.target.value = '';
            this.ezSaveState();
            this.ezRenderExcludedUI();
            this.ezRecalculate();
        });
        document.getElementById('ezClearExcludedBtn')?.addEventListener('click', () => {
            this.ezExcludedSites.clear();
            this.ezSaveState();
            this.ezRenderExcludedUI();
            this.ezRecalculate();
        });

        // 搜尋與批量貼上不派店舖
        const excludeInput = document.getElementById('ezExcludeInput');
        const acList = document.getElementById('ezAutocompleteList');

        excludeInput?.addEventListener('input', () => {
            this.ezRenderAutocomplete(excludeInput.value);
        });
        excludeInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.ezAddExcludeFromInput();
            }
        });
        document.addEventListener('click', (e) => {
            if (acList && !e.target.closest('.ez-search-box')) {
                acList.style.display = 'none';
            }
        });
        document.getElementById('ezAddExcludeBtn')?.addEventListener('click', () => {
            this.ezAddExcludeFromInput();
        });

        // 展開/收起 95 店快速點選清單
        document.getElementById('ezTogglePickerBtn')?.addEventListener('click', () => {
            const picker = document.getElementById('ezStorePicker');
            if (!picker) return;
            const willOpen = picker.style.display === 'none';
            picker.style.display = willOpen ? '' : 'none';
            const btn = document.getElementById('ezTogglePickerBtn');
            if (btn) btn.textContent = willOpen ? '▲ 收起店舖名單' : '📋 展開店舖名單點選';
            if (willOpen) this.ezRenderPickerGrid();
        });

        document.getElementById('ezPickerFilter')?.addEventListener('input', () => {
            this.ezRenderPickerGrid();
        });

        // 選填：配貨偏重設定（預設放首位）
        document.getElementById('ezBiasDefaultBtn')?.addEventListener('click', () => {
            this.ezBias.region.clear();
            this.ezBias.class.clear();
            this.ezBias.type.clear();
            this.ezBias.size.clear();
            this.ezSaveState();
            this.ezRenderBiasUI();
            this.ezRecalculate();
        });

        document.querySelectorAll('[data-bias-dim]').forEach(btn => {
            btn.addEventListener('click', () => {
                const dim = btn.dataset.biasDim;
                const val = btn.dataset.biasVal;
                if (!dim || !val || !this.ezBias[dim]) return;
                if (this.ezBias[dim].has(val)) this.ezBias[dim].delete(val);
                else this.ezBias[dim].add(val);
                this.ezSaveState();
                this.ezRenderBiasUI();
                this.ezRecalculate();
            });
        });

        document.querySelectorAll('[data-ez-strength]').forEach(btn => {
            btn.addEventListener('click', () => {
                const strength = parseFloat(btn.dataset.ezStrength);
                if (!Number.isFinite(strength) || strength <= 1) return;
                this.ezBias.strength = strength;
                this.ezSaveState();
                this.ezRenderBiasUI();
                this.ezRecalculate();
            });
        });

        // 選填：首次派貨模式 — 開關／比例控制由 setupFirstAllocEvents() 統一綁定（三頁共用）
        document.getElementById('ezCopyFirstAllocBtn')?.addEventListener('click', () => this.ezCopyFirstAllocColumns());

        // Step 4: 篩選分頁、搜尋、重設手動值、複製與匯出 Excel
        document.querySelectorAll('#ezStatusFilterTabs .ez-ftab').forEach(btn => {
            btn.addEventListener('click', () => {
                this.ezSetStatusFilter(btn.dataset.status || 'all');
            });
        });

        // Safety Qty = 1 快速篩選：點擊 KPI 卡（再點一次取消）或警示列「只看這 N 間」按鈕
        const ezKpiOneCardEl = document.getElementById('ezKpiOneCard');
        if (ezKpiOneCardEl) {
            ezKpiOneCardEl.addEventListener('click', () => this.ezToggleOneQtyFilter());
            ezKpiOneCardEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.ezToggleOneQtyFilter();
                }
            });
        }
        document.getElementById('ezOneQtyFilterBtn')?.addEventListener('click', () => {
            this.ezSetStatusFilter('ONE', { scroll: true });
        });

        document.getElementById('ezTableSearch')?.addEventListener('input', (e) => {
            this.ezSearchText = e.target.value.trim().toLowerCase();
            this.ezRenderTable();
        });

        // 表頭排序：點擊欄位標題切換 升冪 → 降冪 → 預設順序（RF 先、再 Site Code）
        document.querySelectorAll('#ezPreviewTable thead .ez-sort-btn').forEach(btn => {
            btn.addEventListener('click', () => this.ezToggleSort(btn.dataset.sortKey));
        });

        document.getElementById('ezResetManualBtn')?.addEventListener('click', () => {
            this.ezManualOverrides = {};
            this.ezRecalculate();
            this.ezShowToast('↺ 已重設所有手動修改數值');
        });

        // 表格內直接修改 Safety Qty
        document.getElementById('ezPreviewBody')?.addEventListener('change', (e) => {
            const input = e.target.closest('.ez-qty-input');
            if (!input) return;
            const site = input.dataset.site;
            if (!site) return;
            const prevRow = (this.ezRows || []).find(r => r.site === site);
            const prevQty = prevRow ? prevRow.safetyQty : null;
            const val = Math.max(0, Math.round(parseFloat(input.value) || 0));
            this.ezManualOverrides[site] = val;
            this.ezRecalculate();
            // Safety = 1 調整提示（尤其在「只看 Safety = 1」篩選下，改完會自動移出清單）
            if (prevQty === 1 && val !== 1) {
                const remain = (this.ezRows || []).filter(r => r.safetyQty === 1).length;
                if (this.ezStatusFilter === 'ONE') {
                    this.ezShowToast(remain > 0
                        ? `✅ ${site} 已改為 ${val} 件，已移出「Safety = 1」名單（剩餘 ${remain} 間）`
                        : `🎉 ${site} 已改為 ${val} 件；已沒有 Safety Qty = 1 的店舖`);
                } else {
                    this.ezShowToast(`✅ ${site} 已改為 ${val} 件（Safety = 1 店舖剩餘 ${remain} 間）`);
                }
            } else if (prevQty !== 1 && val === 1) {
                this.ezShowToast(`⚠️ ${site} 設為 1 件（不建議設定 1 件的 Safety）`);
            }
        });

        document.getElementById('ezCopyBtn')?.addEventListener('click', () => this.ezCopyRfColumns());
        document.getElementById('ezExportExcelBtn')?.addEventListener('click', () => this.ezPromptAndExportExcel());
        document.getElementById('ezExportNoticeCancel')?.addEventListener('click', () => this.ezCloseExportModal());
        document.getElementById('ezExportNoticeConfirm')?.addEventListener('click', () => {
            const action = this._pendingExportAction;
            this._pendingExportAction = null;
            this.ezCloseExportModal();
            if (typeof action === 'function') action();
        });
        document.getElementById('ezExportNoticeModal')?.addEventListener('click', (e) => {
            if (e.target.id === 'ezExportNoticeModal') this.ezCloseExportModal();
        });
    }

    ezRenderAutocomplete(query) {
        const acList = document.getElementById('ezAutocompleteList');
        if (!acList) return;
        const q = (query || '').trim().toLowerCase();
        // 若包含分隔符（批量貼上模式），隱藏下拉
        if (!q || /[\s,，;；\n]/.test(q)) {
            acList.style.display = 'none';
            return;
        }
        const matches = this.stores.filter(s =>
            s.Site.toLowerCase().includes(q) || s.Shop.toLowerCase().includes(q)
        ).slice(0, 10);

        if (matches.length === 0) {
            acList.style.display = 'none';
            return;
        }

        acList.innerHTML = matches.map(s => {
            const excluded = this.ezExcludedSites.has(s.Site);
            return `<div class="ez-ac-item ${excluded ? 'is-excluded' : ''}" data-site="${escapeHtml(s.Site)}">
                <span><strong>${escapeHtml(s.Site)}</strong> ${escapeHtml(s.Shop)}</span>
                <span class="ez-ac-meta">${escapeHtml(s.Regional)} · ${escapeHtml(s.Class)}級 · ${escapeHtml(s.OM || '')} ${excluded ? '（已不派）' : '＋不派'}</span>
            </div>`;
        }).join('');

        acList.querySelectorAll('.ez-ac-item').forEach(item => {
            item.addEventListener('click', () => {
                const site = item.dataset.site;
                if (site) {
                    this.ezExcludedSites.add(site);
                    this.ezSaveState();
                    this.ezRenderExcludedUI();
                    this.ezRecalculate();
                }
                const inp = document.getElementById('ezExcludeInput');
                if (inp) inp.value = '';
                acList.style.display = 'none';
            });
        });

        acList.style.display = '';
    }

    ezAddExcludeFromInput() {
        const inp = document.getElementById('ezExcludeInput');
        const acList = document.getElementById('ezAutocompleteList');
        if (!inp) return;
        const raw = inp.value.trim();
        if (!raw) return;

        const tokens = raw.split(/[\s,，;；、\n\r\t]+/).map(t => t.trim()).filter(Boolean);
        let addedCount = 0;
        const notFound = [];

        tokens.forEach(token => {
            const upper = token.toUpperCase();
            const exactCode = this.stores.find(s => s.Site.toUpperCase() === upper);
            if (exactCode) {
                if (!this.ezExcludedSites.has(exactCode.Site)) addedCount++;
                this.ezExcludedSites.add(exactCode.Site);
                return;
            }
            const byName = this.stores.filter(s => s.Shop.toLowerCase().includes(token.toLowerCase()));
            if (byName.length > 0) {
                byName.forEach(s => {
                    if (!this.ezExcludedSites.has(s.Site)) addedCount++;
                    this.ezExcludedSites.add(s.Site);
                });
            } else {
                notFound.push(token);
            }
        });

        inp.value = '';
        if (acList) acList.style.display = 'none';
        this.ezSaveState();
        this.ezRenderExcludedUI();
        this.ezRecalculate();

        if (addedCount > 0 && notFound.length === 0) {
            this.ezShowToast(`🚫 已加入 ${addedCount} 間不派店舖 (ND)`);
        } else if (notFound.length > 0) {
            this.ezShowToast(`已加入 ${addedCount} 間；找不到：${notFound.slice(0, 5).join(', ')}`);
        }
    }

    ezRenderExcludedUI() {
        const chipsEl = document.getElementById('ezExcludedChips');
        const allActiveHint = document.getElementById('ezAllActiveHint');
        const clearBtn = document.getElementById('ezClearExcludedBtn');
        const excludedCount = this.ezExcludedSites.size;

        if (allActiveHint) allActiveHint.style.display = excludedCount === 0 ? '' : 'none';
        if (clearBtn) clearBtn.style.display = excludedCount > 0 ? '' : 'none';

        // 同步快捷鍵 active 狀態
        const syncShortcut = (id, predicate) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            const group = this.stores.filter(predicate);
            const active = group.length > 0 && group.every(s => this.ezExcludedSites.has(s.Site));
            btn.classList.toggle('active', active);
        };
        syncShortcut('ezExcludeSaleBtn', s => Boolean(getSaleStoreNote(s.Site)));
        syncShortcut('ezExcludeBorderBtn', s => isBorderStore(s.Site));
        syncShortcut('ezExcludeSpecialBtn', s => isSpecialAttentionStore(s));
        syncShortcut('ezExcludeNonTouristBtn', s => (s.Type || 'M') !== 'T');
        syncShortcut('ezExcludeLocalBtn', s => (s.Type || 'M') === 'L');
        syncShortcut('ezExcludeMixedBtn', s => (s.Type || 'M') === 'M');
        syncShortcut('ezExcludeTouristBtn', s => (s.Type || 'M') === 'T');
        syncShortcut('ezExcludeMoBtn', s => s.Regional === 'MO');
        syncShortcut('ezExcludeHkBtn', s => s.Regional === 'HK');
        syncShortcut('ezExcludeClassDBtn', s => s.Class === 'D');
        document.querySelectorAll('[data-ez-exclude-size]').forEach(btn => {
            const size = btn.dataset.ezExcludeSize;
            const group = this.stores.filter(s => s.Size === size);
            const active = group.length > 0 && group.every(s => this.ezExcludedSites.has(s.Site));
            btn.classList.toggle('active', active);
        });

        if (chipsEl) {
            const excludedStores = this.stores
                .filter(s => this.ezExcludedSites.has(s.Site))
                .sort((a, b) => a.Site.localeCompare(b.Site));

            chipsEl.innerHTML = excludedStores.map(s =>
                `<span class="ez-chip">
                    <span>${escapeHtml(s.Site)} ${escapeHtml(s.Shop)}</span>
                    <button type="button" class="ez-chip-remove" data-remove-site="${escapeHtml(s.Site)}" title="恢復派貨">×</button>
                </span>`
            ).join('');

            chipsEl.querySelectorAll('.ez-chip-remove').forEach(btn => {
                btn.addEventListener('click', () => {
                    const site = btn.dataset.removeSite;
                    if (site) {
                        this.ezExcludedSites.delete(site);
                        this.ezSaveState();
                        this.ezRenderExcludedUI();
                        this.ezRecalculate();
                    }
                });
            });
        }

        const picker = document.getElementById('ezStorePicker');
        if (picker && picker.style.display !== 'none') {
            this.ezRenderPickerGrid();
        }
    }

    ezRenderPickerGrid() {
        const grid = document.getElementById('ezPickerGrid');
        if (!grid) return;
        const filter = (document.getElementById('ezPickerFilter')?.value || '').trim().toLowerCase();
        const list = this.stores.filter(s =>
            !filter ||
            s.Site.toLowerCase().includes(filter) ||
            s.Shop.toLowerCase().includes(filter) ||
            (s.OM || '').toLowerCase().includes(filter) ||
            s.Regional.toLowerCase().includes(filter)
        );

        grid.innerHTML = list.map(s => {
            const excluded = this.ezExcludedSites.has(s.Site);
            return `<button type="button" class="ez-picker-item ${excluded ? 'excluded' : ''}" data-pick-site="${escapeHtml(s.Site)}">
                <span><span class="ez-picker-code">${escapeHtml(s.Site)}</span> ${escapeHtml(s.Shop)}</span>
                <span>${excluded ? 'ND' : s.Class}</span>
            </button>`;
        }).join('');

        grid.querySelectorAll('.ez-picker-item').forEach(btn => {
            btn.addEventListener('click', () => {
                const site = btn.dataset.pickSite;
                if (!site) return;
                if (this.ezExcludedSites.has(site)) this.ezExcludedSites.delete(site);
                else this.ezExcludedSites.add(site);
                this.ezSaveState();
                this.ezRenderExcludedUI();
                this.ezRecalculate();
            });
        });
    }

    /** 依指定有效店舖清單縮放對照表至目標總量（不改動進階模式狀態） */
    ezScaleMatrixForStores(baseMatrix, targetTotal, activeStores) {
        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];

        const counts = {};
        activeStores.forEach(store => {
            const type = store.Type || 'M';
            const key = `${store.Regional}-${store.Class}-${type}-${store.Size}`;
            counts[key] = (counts[key] || 0) + 1;
        });

        let currentTotal = 0;
        const cells = [];
        regions.forEach(region => {
            categories.forEach(category => {
                types.forEach(type => {
                    sizes.forEach(size => {
                        const value = baseMatrix?.[region]?.[category]?.[type]?.[size] ?? 0;
                        const count = counts[`${region}-${category}-${type}-${size}`] || 0;
                        currentTotal += count * value;
                        cells.push({ region, category, type, size, count, value, base: 0, frac: 0 });
                    });
                });
            });
        });

        if (currentTotal === 0 || targetTotal <= 0) {
            return {};
        }

        const scale = targetTotal / currentTotal;
        let appliedTotal = 0;
        cells.forEach(cell => {
            const scaled = cell.value * scale;
            const base = Math.max(0, Math.floor(scaled));
            cell.base = base;
            cell.frac = scaled - base;
            appliedTotal += cell.count * base;
        });

        let remaining = targetTotal - appliedTotal;
        if (remaining > 0) {
            const sorted = [...cells].filter(c => c.count > 0).sort((a, b) => {
                if (b.frac !== a.frac) return b.frac - a.frac;
                return b.count - a.count;
            });
            let safety = 0;
            let idx = 0;
            while (remaining > 0 && safety < 10000) {
                safety++;
                let found = false;
                for (let i = 0; i < sorted.length; i++) {
                    const candidate = sorted[(idx + i) % sorted.length];
                    if (candidate.count <= remaining) {
                        candidate.base += 1;
                        remaining -= candidate.count;
                        idx = (idx + i + 1) % sorted.length;
                        found = true;
                        break;
                    }
                }
                if (!found) break;
            }
        }

        const scaledMatrix = {};
        cells.forEach(c => {
            if (!scaledMatrix[c.region]) scaledMatrix[c.region] = {};
            if (!scaledMatrix[c.region][c.category]) scaledMatrix[c.region][c.category] = {};
            if (!scaledMatrix[c.region][c.category][c.type]) scaledMatrix[c.region][c.category][c.type] = {};
            scaledMatrix[c.region][c.category][c.type][c.size] = c.base;
        });
        return scaledMatrix;
    }

    ezHasAnyBias() {
        return this.ezBias.region.size > 0 || this.ezBias.class.size > 0 || this.ezBias.type.size > 0 || this.ezBias.size.size > 0;
    }

    ezGetBiasSummaryText() {
        if (!this.ezHasAnyBias()) return '預設標準（均衡配貨）';
        const parts = [];
        if (this.ezBias.region.size > 0) {
            const regionMap = { HK: '香港(HK)', MO: '澳門(MO)' };
            parts.push(`區域：${Array.from(this.ezBias.region).map(r => regionMap[r] || r).join('/')}`);
        }
        if (this.ezBias.class.size > 0) parts.push(`舖類：${Array.from(this.ezBias.class).join('/')}`);
        if (this.ezBias.type.size > 0) {
            const typeMap = { T: '遊客(T)', M: '混合(M)', L: '本地(L)' };
            parts.push(`客源：${Array.from(this.ezBias.type).map(t => typeMap[t] || t).join('/')}`);
        }
        if (this.ezBias.size.size > 0) parts.push(`面積：${Array.from(this.ezBias.size).join('/')}`);
        const pct = Math.round((this.ezBias.strength - 1) * 100);
        return `偏重 ${parts.join(' ＋ ')}（+${pct}%）`;
    }

    ezRenderBiasUI() {
        const hasBias = this.ezHasAnyBias();
        const defaultBtn = document.getElementById('ezBiasDefaultBtn');
        if (defaultBtn) defaultBtn.classList.toggle('active', !hasBias);

        document.querySelectorAll('[data-bias-dim]').forEach(btn => {
            const dim = btn.dataset.biasDim;
            const val = btn.dataset.biasVal;
            const active = Boolean(dim && val && this.ezBias[dim]?.has(val));
            btn.classList.toggle('active', active);
        });

        document.querySelectorAll('[data-ez-strength]').forEach(btn => {
            const val = parseFloat(btn.dataset.ezStrength);
            btn.classList.toggle('active', Math.abs(val - this.ezBias.strength) < 0.01);
        });

        const statusEl = document.getElementById('ezBiasStatusText');
        if (statusEl) {
            statusEl.textContent = hasBias ? `已套用：${this.ezGetBiasSummaryText()}` : '目前使用標準比例（無額外偏重）';
        }
    }

    ezBuildBiasedMatrix(baseMatrix) {
        if (!this.ezHasAnyBias()) return baseMatrix;
        const boost = this.ezBias.strength || 1.4;
        const regions = ['HK', 'MO'];
        const categories = ['A', 'B', 'C', 'D'];
        const types = ['T', 'M', 'L'];
        const sizes = ['XL', 'L', 'M', 'S', 'XS'];
        const result = {};
        regions.forEach(region => {
            result[region] = {};
            const regionMul = this.ezBias.region.has(region) ? boost : 1;
            categories.forEach(cat => {
                result[region][cat] = {};
                const classMul = this.ezBias.class.has(cat) ? boost : 1;
                types.forEach(type => {
                    result[region][cat][type] = {};
                    const typeMul = this.ezBias.type.has(type) ? boost : 1;
                    sizes.forEach(size => {
                        const sizeMul = this.ezBias.size.has(size) ? boost : 1;
                        const baseVal = baseMatrix?.[region]?.[cat]?.[type]?.[size] ?? 0;
                        result[region][cat][type][size] = baseVal * classMul * typeMul * sizeMul * regionMul;
                    });
                });
            });
        });
        return result;
    }

    ezUpdateRatioPreview(effectiveMatrix, activeStores, rows = []) {
        const titleEl = document.getElementById('ezRatioTitle');
        const classEl = document.getElementById('ezRatioClassText');
        const typeEl = document.getElementById('ezRatioTypeText');
        const regionEl = document.getElementById('ezRatioRegionText');
        if (!titleEl && !classEl && !typeEl && !regionEl) return;

        const byRegion = { HK: 0, MO: 0 };
        const byClass = { A: 0, B: 0, C: 0, D: 0 };
        const byType = { T: 0, M: 0, L: 0 };
        let total = 0;

        activeStores.forEach(store => {
            const t = store.Type || 'M';
            const w = effectiveMatrix?.[store.Regional]?.[store.Class]?.[t]?.[store.Size] ?? 0;
            total += w;
            if (byRegion[store.Regional] !== undefined) byRegion[store.Regional] += w;
            if (byClass[store.Class] !== undefined) byClass[store.Class] += w;
            if (byType[t] !== undefined) byType[t] += w;
        });

        // 實時件數統計：按實際配貨結果（含手動修改）加總，與「實際總 Safety」KPI 一致
        const qtyRegion = { HK: 0, MO: 0 };
        const qtyClass = { A: 0, B: 0, C: 0, D: 0 };
        const qtyType = { T: 0, M: 0, L: 0 };
        let totalQty = 0;
        if (Array.isArray(rows)) {
            rows.forEach(r => {
                const q = Number(r.safetyQty) || 0;
                if (!q) return;
                totalQty += q;
                if (qtyRegion[r.region] !== undefined) qtyRegion[r.region] += q;
                if (qtyClass[r.storeClass] !== undefined) qtyClass[r.storeClass] += q;
                if (qtyType[r.type] !== undefined) qtyType[r.type] += q;
            });
        }
        const showQty = totalQty > 0;
        const pct = (v) => total > 0 ? `${(v / total * 100).toFixed(1)}%` : '0%';
        const cell = (label, share, qty) => showQty
            ? `${label} ${pct(share)}（${qty.toLocaleString()} 件）`
            : `${label} ${pct(share)}`;

        if (titleEl) {
            titleEl.textContent = showQty
                ? `📊 目前理論佔比（合共 ${totalQty.toLocaleString()} 件）：`
                : '📊 目前理論佔比：';
        }
        if (classEl) {
            classEl.textContent = `舖類：${cell('A', byClass.A, qtyClass.A)} · ${cell('B', byClass.B, qtyClass.B)} · ${cell('C', byClass.C, qtyClass.C)} · ${cell('D', byClass.D, qtyClass.D)}`;
        }
        if (typeEl) {
            typeEl.textContent = `客源：${cell('遊客 T', byType.T, qtyType.T)} · ${cell('混合 M', byType.M, qtyType.M)} · ${cell('本地 L', byType.L, qtyType.L)}`;
        }
        if (regionEl) {
            regionEl.textContent = `區域：${cell('香港 HK', byRegion.HK, qtyRegion.HK)} · ${cell('澳門 MO', byRegion.MO, qtyRegion.MO)}`;
        }
    }

    // 右上角快捷重設鍵：一鍵回到預設輸入狀態（不影響店鋪名單、權重及對照表）
    ezResetAll() {
        const hasSomething = Boolean(this.ezSku) ||
            (this.ezTargetQty || 0) > 0 ||
            this.ezDays !== 7 ||
            this.ezExcludedSites.size > 0 ||
            this.ezHasAnyBias() ||
            Object.keys(this.ezManualOverrides).length > 0 ||
            this.ezStatusFilter !== 'all' ||
            Boolean(this.ezSearchText) ||
            this.firstAllocEnabled ||
            this.firstAllocPct !== 150;

        if (hasSomething && typeof window.confirm === 'function') {
            const ok = window.confirm(
                '確定要重設所有輸入？\n\n' +
                '• SKU 及 Target Qty 會清空\n' +
                '• Safety Stock 日數回復 7 日（正常業務標準）\n' +
                `• 已設為不派的 ${this.ezExcludedSites.size} 間店舖會回復照派\n` +
                '• 配貨偏重回復預設標準、手動修改的 Safety Qty 會清除\n' +
                '• 首次派貨模式回復預設關閉（150%）\n\n' +
                '（店鋪名單、權重及對照表設定不受影響）'
            );
            if (!ok) return;
        }

        this.ezSku = '';
        this.ezTargetQty = 0;
        this.ezDays = 7;
        this.ezExcludedSites.clear();
        this.ezBias.region.clear();
        this.ezBias.class.clear();
        this.ezBias.type.clear();
        this.ezBias.size.clear();
        this.ezBias.strength = 1.4;
        this.ezManualOverrides = {};
        this.ezStatusFilter = 'all';
        this.ezSearchText = '';
        this.ezSortKey = null;
        this.ezSortDir = 'asc';
        this.firstAllocEnabled = false;
        this.firstAllocPct = 150;

        // 清空搜尋類輸入框與狀態分頁
        ['ezExcludeInput', 'ezPickerFilter', 'ezTableSearch'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const acList = document.getElementById('ezAutocompleteList');
        if (acList) acList.style.display = 'none';
        this.ezSyncFilterUI();
        this.ezSyncSortUI();

        // 同時清掉瀏覽器記憶的輸入狀態，避免重新載入又復原
        try {
            localStorage.removeItem('safetyStock_easyMode_v1');
            localStorage.removeItem('safetyStock_firstAllocation_v1');
        } catch (e) {}
        this.ezSaveState();
        this.ezSyncInputsToUI();
        this.ezRenderExcludedUI();
        this.syncFirstAllocControls();
        this.refreshFirstAllocViews();
        if (typeof this._onEzReset === 'function') this._onEzReset();
        this.ezShowToast('↺ 已重設所有輸入，回復預設狀態（7 日、全派、首次派貨關閉）');
    }

    ezRecalculate() {
        const targetQty = this.ezTargetQty || 0;
        const days = this.ezDays || 7;
        const targetTotal = targetQty > 0 ? Math.round((targetQty / 30) * days) : 0;

        // 更新算式提示條
        const fDays = document.getElementById('ezFormulaDays');
        const fRes = document.getElementById('ezFormulaResult');
        if (fDays) fDays.textContent = String(days);
        if (fRes) fRes.textContent = targetTotal > 0 ? targetTotal.toLocaleString() : '—';

        const activeStores = this.stores.filter(s => !this.ezExcludedSites.has(s.Site));
        this.ezUpdateGmroiAlert(targetQty, activeStores.length);
        const baseMatrix = (this.safetyStockMatrix && this.safetyStockMatrix.HK)
            ? this.safetyStockMatrix
            : SAFETY_STOCK_MATRIX;
        const effectiveMatrix = this.ezBuildBiasedMatrix(baseMatrix);
        const scaledMatrix = targetTotal > 0
            ? this.ezScaleMatrixForStores(effectiveMatrix, targetTotal, activeStores)
            : {};

        const rows = this.stores.map(store => {
            const isExcluded = this.ezExcludedSites.has(store.Site);
            const type = store.Type || 'M';
            let autoQty = 0;
            if (!isExcluded && targetTotal > 0) {
                autoQty = scaledMatrix?.[store.Regional]?.[store.Class]?.[type]?.[store.Size] ?? 0;
            }
            const manual = Object.prototype.hasOwnProperty.call(this.ezManualOverrides, store.Site);
            // 已排除（不派）店舖一律 ND、Safety Qty = 0；手動改值只在非排除時生效
            const hasManual = !isExcluded && manual;
            const safetyQty = hasManual ? this.ezManualOverrides[store.Site] : autoQty;
            const status = safetyQty > 0 ? 'RF' : 'ND';
            const firstAllocQty = this.calcFirstAllocQty(safetyQty);
            const notes = [];
            if (isExcluded) notes.push('不派(已排除)');
            if (isOmConsultStore(store.Site)) notes.push('⚠️ 先問OM');
            if (getSaleStoreNote(store.Site)) notes.push('特賣場');
            if (isSpecialAttentionStore(store)) notes.push('需特別關注');

            return {
                store,
                site: store.Site,
                shop: store.Shop,
                region: store.Regional,
                type,
                typeLabel: this.ezFormatTypeLabel(type),
                storeClass: store.Class,
                size: store.Size,
                om: store.OM || '',
                safetyQty,
                firstAllocQty,
                status,
                isExcluded,
                hasManual,
                note: notes.join(' / ')
            };
        });

        // RF 排前（按 Site Code 排序），ND 排後（按 Site Code 排序），方便剪貼
        rows.sort((a, b) => {
            if (a.status !== b.status) return a.status === 'RF' ? -1 : 1;
            return a.site.localeCompare(b.site);
        });

        this.ezRows = rows;

        // 更新 KPI
        const rfCount = rows.filter(r => r.status === 'RF').length;
        const ndCount = rows.length - rfCount;
        const actualTotal = rows.reduce((sum, r) => sum + r.safetyQty, 0);
        const oneQtyCount = rows.filter(r => r.safetyQty === 1).length;
        const firstAllocTotal = rows.reduce((sum, r) => sum + r.firstAllocQty, 0);
        const firstAllocStoreCount = rows.filter(r => r.firstAllocQty > 0).length;

        // 佔比＋實時件數預覽（需在 rows 計算後更新）
        this.ezUpdateRatioPreview(effectiveMatrix, activeStores, rows);

        const setEl = (id, text) => {
            const el = document.getElementById(id);
            if (el) el.textContent = text;
        };
        setEl('ezKpiTarget', targetTotal > 0 ? targetTotal.toLocaleString() : '—');
        setEl('ezKpiActual', actualTotal.toLocaleString());
        setEl('ezKpiRf', String(rfCount));
        setEl('ezKpiNd', String(ndCount));
        setEl('ezCountAll', String(rows.length));
        setEl('ezCountRf', String(rfCount));
        setEl('ezCountNd', String(ndCount));
        setEl('ezCountOne', String(oneQtyCount));
        setEl('ezOneQtyFilterCount', String(oneQtyCount));

        // Safety = 1 件店舖統計（不建議設定 1 件的 Safety）
        setEl('ezKpiOne', String(oneQtyCount));
        const oneCard = document.getElementById('ezKpiOneCard');
        if (oneCard) oneCard.classList.toggle('is-warning', oneQtyCount > 0);
        const oneWarn = document.getElementById('ezOneQtyWarn');
        if (oneWarn) oneWarn.style.display = oneQtyCount > 0 ? '' : 'none';
        setEl('ezOneQtyWarnCount', String(oneQtyCount));

        // 首次派貨：只有開啟時才顯示實際數字（KPI、摘要、表格欄位）
        const firstAllocEnabled = Boolean(this.firstAllocEnabled);
        const firstAllocPct = this.firstAllocPct || 150;
        const firstAllocKpiCard = document.getElementById('ezKpiFirstAllocCard');
        if (firstAllocKpiCard) firstAllocKpiCard.style.display = firstAllocEnabled ? '' : 'none';
        setEl('ezKpiFirstAllocPct', `${firstAllocPct}%`);
        setEl('ezKpiFirstAllocTotal', firstAllocTotal.toLocaleString());
        setEl('ezFirstAllocTotal', firstAllocTotal.toLocaleString());
        setEl('ezFirstAllocStoreCount', String(firstAllocStoreCount));
        const firstAllocTh = document.getElementById('ezFirstAllocTh');
        if (firstAllocTh) firstAllocTh.style.display = firstAllocEnabled ? '' : 'none';
        const firstAllocLabel = document.getElementById('ezFirstAllocLabel');
        if (firstAllocLabel) firstAllocLabel.innerHTML = `首次派貨 Qty <small>(${firstAllocPct}%)</small>`;

        const resetBtn = document.getElementById('ezResetManualBtn');
        if (resetBtn) {
            resetBtn.style.display = Object.keys(this.ezManualOverrides).length > 0 ? '' : 'none';
        }

        this.ezRenderTable();
        this.ezSyncFilterUI();
        this.ezSyncSortUI();
    }

    // ===== 表頭排序（簡易模式預覽表）=====

    // 點擊欄位標題：其他欄 → 升冪；同一欄 升冪 → 降冪 → 回復預設（RF 先、再 Site Code）
    ezToggleSort(key) {
        if (!key) return;
        if (this.ezSortKey !== key) {
            this.ezSortKey = key;
            this.ezSortDir = 'asc';
        } else if (this.ezSortDir === 'asc') {
            this.ezSortDir = 'desc';
        } else {
            this.ezSortKey = null;
            this.ezSortDir = 'asc';
        }
        this.ezRenderTable();
        this.ezSyncSortUI();
    }

    // 各欄排序比較（回傳負數／0／正數；空格 / 未知值排最後）
    ezCompareRows(a, b, key) {
        if (!this._ezSortCollator) {
            try {
                this._ezSortCollator = new Intl.Collator('zh-HK', { numeric: true, sensitivity: 'base' });
            } catch (e) {
                this._ezSortCollator = { compare: (x, y) => String(x).localeCompare(String(y)) };
            }
        }
        const collator = this._ezSortCollator;
        const cmpText = (x, y) => collator.compare(String(x ?? ''), String(y ?? ''));
        const sizeRank = { XS: 0, S: 1, M: 2, L: 3, XL: 4 };
        switch (key) {
            case 'site': return cmpText(a.site, b.site);
            case 'safetyQty': return (a.safetyQty || 0) - (b.safetyQty || 0);
            case 'firstAllocQty': return (a.firstAllocQty || 0) - (b.firstAllocQty || 0);
            case 'shop': return cmpText(a.shop, b.shop);
            case 'type': return cmpText(a.typeLabel, b.typeLabel);
            case 'storeClass': return cmpText(a.storeClass, b.storeClass);
            case 'status': return a.status === b.status ? 0 : (a.status === 'RF' ? -1 : 1);
            case 'region': return cmpText(a.region, b.region);
            case 'size': return (sizeRank[a.size] ?? 99) - (sizeRank[b.size] ?? 99);
            case 'om': return cmpText(a.om, b.om);
            default: return 0;
        }
    }

    // 同步表頭排序指示（▲ 升冪／▼ 降冪／⇅ 可點擊）及 aria-sort
    ezSyncSortUI() {
        // 首次派貨欄隱藏時，自動取消該欄排序
        if (this.ezSortKey === 'firstAllocQty' && !this.firstAllocEnabled) {
            this.ezSortKey = null;
            this.ezSortDir = 'asc';
        }
        document.querySelectorAll('#ezPreviewTable thead .ez-sort-btn').forEach(btn => {
            const active = Boolean(this.ezSortKey) && btn.dataset.sortKey === this.ezSortKey;
            const isAsc = active && this.ezSortDir === 'asc';
            const isDesc = active && this.ezSortDir === 'desc';
            btn.classList.toggle('is-sorted', active);
            btn.classList.toggle('asc', isAsc);
            btn.classList.toggle('desc', isDesc);
            const th = btn.closest('th');
            if (th) th.setAttribute('aria-sort', active ? (isAsc ? 'ascending' : 'descending') : 'none');
            btn.title = active
                ? (isAsc ? '目前：升冪（點擊轉為降冪）' : '目前：降冪（點擊回復預設排序）')
                : '點擊排序（升冪 → 降冪 → 預設）';
        });
    }

    // 設定表格狀態篩選（all / RF / ND / ONE＝只看 Safety Qty = 1）
    ezSetStatusFilter(status, options = {}) {
        const allowed = ['all', 'RF', 'ND', 'ONE'];
        this.ezStatusFilter = allowed.includes(status) ? status : 'all';
        this.ezRenderTable();
        this.ezSyncFilterUI();
        if (options.scroll) {
            const toolbar = document.getElementById('ezStatusFilterTabs')?.closest('.ez-table-toolbar');
            if (toolbar && typeof toolbar.scrollIntoView === 'function') {
                toolbar.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }

    // 點擊 KPI 卡：切換「只看 Safety Qty = 1」／返回全部
    ezToggleOneQtyFilter() {
        if (this.ezStatusFilter === 'ONE') {
            this.ezSetStatusFilter('all');
            return;
        }
        const oneCount = (this.ezRows || []).filter(r => r.safetyQty === 1).length;
        if (oneCount === 0) {
            this.ezShowToast('✅ 目前沒有 Safety Qty = 1 的店舖');
            return;
        }
        this.ezSetStatusFilter('ONE', { scroll: true });
    }

    // 同步篩選分頁、KPI 卡啟用狀態及 Safety = 1 篩選提示
    ezSyncFilterUI() {
        const filter = this.ezStatusFilter || 'all';
        const oneQtyCount = (this.ezRows || []).filter(r => r.safetyQty === 1).length;
        document.querySelectorAll('#ezStatusFilterTabs .ez-ftab').forEach(btn => {
            const active = (btn.dataset.status || 'all') === filter;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        const oneCard = document.getElementById('ezKpiOneCard');
        if (oneCard) {
            const active = filter === 'ONE';
            oneCard.classList.toggle('is-active', active);
            oneCard.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        const oneHint = document.getElementById('ezOneFilterHint');
        if (oneHint) oneHint.style.display = filter === 'ONE' ? '' : 'none';
        const kpiHint = document.getElementById('ezKpiOneHint');
        if (kpiHint) {
            if (filter === 'ONE') kpiHint.textContent = '✓ 篩選中｜再點取消';
            else if (oneQtyCount > 0) kpiHint.textContent = `🔍 點擊只看這 ${oneQtyCount} 間`;
            else kpiHint.textContent = '🔍 點擊只看 Safety = 1 店舖';
        }
    }

    ezUpdateGmroiAlert(targetQty, activeCount) {
        const alertEl = document.getElementById('ezGmroiAlert');
        if (!alertEl) return;

        if (!(targetQty > 0 && targetQty <= 500)) {
            alertEl.style.display = 'none';
            alertEl.innerHTML = '';
            return;
        }

        const avgPerStore = activeCount > 0 ? (targetQty / activeCount) : 0;
        const avgText = avgPerStore.toFixed(1);

        // 當月銷目標 <= 500 且派貨店數偏多（平均每店月銷 < 10 件），提示避免全線 RF 以免拉低 GMROI
        if (activeCount === 0) {
            alertEl.className = 'ez-gmroi-alert';
            alertEl.innerHTML = `
                <div class="ez-gmroi-alert-title">⚠️ 目前所有店舖均設為不派 (ND)</div>
                <p class="ez-gmroi-alert-body">請於步驟 3 保留需要派貨的重點店舖。</p>`;
        } else if (avgPerStore < 10) {
            alertEl.className = 'ez-gmroi-alert';
            alertEl.innerHTML = `
                <div class="ez-gmroi-alert-title">⚠️ 貨量偏少（≤ 500 件）：請評估是否需要全線 RF，否則易拖低 GMROI</div>
                <p class="ez-gmroi-alert-body">以現時 <strong>${activeCount} 間</strong>派貨店計算，平均每店月銷僅約 <strong>${avgText} 件</strong>。建議於下方「步驟 3」集中派發重點店舖（例如只派遊客區或排除本地民生／小型店舖），其餘設為 <strong>ND</strong>。</p>
                <p class="ez-gmroi-alert-note">💡 <strong>全線配貨的影響：</strong>① 各店基本 Display＋Safety 會佔用大量庫存、拉低周轉率，直接拖低 <strong>GMROI（毛利率 × 周轉率）</strong>；② 小型店舖容易出現滯銷積壓，高流量大店反而存貨不足。</p>`;
        } else {
            alertEl.className = 'ez-gmroi-alert is-ok';
            alertEl.innerHTML = `
                <div class="ez-gmroi-alert-title">✅ 已集中派貨至 ${activeCount} 間重點店舖（平均每店月銷約 ${avgText} 件）</div>
                <p class="ez-gmroi-alert-body">貨量偏少時集中派貨、其餘店舖設 ND，有助減少無效 Display 庫存及維持較佳 GMROI。</p>`;
        }
        alertEl.style.display = '';
    }

    ezRenderTable() {
        const tbody = document.getElementById('ezPreviewBody');
        if (!tbody) return;

        const firstAllocEnabled = Boolean(this.firstAllocEnabled);
        const colSpan = firstAllocEnabled ? 11 : 10;
        const hasData = this.ezTargetQty > 0 || Object.keys(this.ezManualOverrides).length > 0;
        if (!hasData) {
            tbody.innerHTML = `<tr>
                <td colspan="${colSpan}" class="ez-empty-cell">
                    👆 請於上方步驟 1 輸入 <strong>Target Qty</strong>（月銷售目標），系統會立即自動計算各店 Safety Qty 及 RF / ND 標記
                </td>
            </tr>`;
            return;
        }

        const q = this.ezSearchText;
        const statusFilter = this.ezStatusFilter || 'all';
        // 表頭排序（未設定時保留預設順序：RF 先，再 Site Code）
        let sortKey = this.ezSortKey;
        if (sortKey === 'firstAllocQty' && !firstAllocEnabled) sortKey = null;
        const sortDir = this.ezSortDir === 'desc' ? -1 : 1;
        const sourceRows = sortKey
            ? [...this.ezRows].sort((a, b) => {
                const cmp = this.ezCompareRows(a, b, sortKey);
                return cmp !== 0 ? cmp * sortDir : a.site.localeCompare(b.site);
            })
            : this.ezRows;
        const filtered = sourceRows.filter(r => {
            if (statusFilter === 'ONE') {
                if (r.safetyQty !== 1) return false;
            } else if (statusFilter !== 'all' && r.status !== statusFilter) {
                return false;
            }
            if (q) {
                const hay = `${r.site} ${r.shop} ${r.om} ${r.region} ${r.storeClass} ${r.typeLabel} ${r.status}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            let emptyMsg = '沒有符合條件的店舖';
            if (statusFilter === 'ONE') {
                emptyMsg = q
                    ? '沒有符合搜尋條件的 Safety Qty = 1 店舖'
                    : '🎉 目前沒有 Safety Qty = 1 的店舖，全部已調整好！';
            }
            tbody.innerHTML = `<tr><td colspan="${colSpan}" class="ez-empty-cell">${emptyMsg}</td></tr>`;
            return;
        }

        const skuDisplay = this.ezSku ? escapeHtml(this.ezSku) : '<span style="opacity:0.45">—</span>';

        tbody.innerHTML = filtered.map(r => {
            const badge = r.status === 'RF'
                ? '<span class="ez-badge-rf">RF</span>'
                : '<span class="ez-badge-nd">ND</span>';
            const specialIcon = isSpecialAttentionStore(r.store)
                ? ` <span title="${escapeHtml(specialAttentionTitle())}">⭐</span>`
                : '';
            const saleIcon = getSaleStoreNote(r.site)
                ? ' <span title="特賣場：新產品一般無須派貨">🏷️</span>'
                : '';
            const omConsultIcon = isOmConsultStore(r.site)
                ? ` <span class="ez-om-consult-badge" title="${escapeHtml(getOmConsultTitle(r.site))}">⚠️ 先問OM</span>`
                : '';
            const firstAllocCell = firstAllocEnabled
                ? `<td class="ez-cell-firstalloc${r.firstAllocQty > 0 ? '' : ' is-zero'}" title="${r.firstAllocQty > 0 ? `Safety Qty ${r.safetyQty} × ${this.firstAllocPct}%（四捨五入）；Buyer 需自行開 STO / PO` : '沒有 Safety Qty，無需首次派貨'}">${r.firstAllocQty > 0 ? r.firstAllocQty.toLocaleString() : '0'}</td>`
                : '';
            return `<tr class="${r.status === 'ND' ? 'ez-row-nd' : ''}${isOmConsultStore(r.site) ? ' ez-row-om-consult' : ''}">
                <td class="ez-cell-mono">${skuDisplay}</td>
                <td class="ez-cell-mono">${escapeHtml(r.site)}</td>
                <td class="ez-cell-qty">
                    <input type="number" min="0" step="1" class="ez-qty-input ${r.hasManual ? 'is-manual' : ''}${r.safetyQty === 1 ? ' is-one' : ''}" data-site="${escapeHtml(r.site)}" value="${r.safetyQty}" aria-label="${escapeHtml(r.site)} Safety Qty">
                </td>
                ${firstAllocCell}
                <td>${escapeHtml(r.shop)}${omConsultIcon}${saleIcon}${specialIcon}</td>
                <td>${escapeHtml(r.typeLabel)}</td>
                <td><strong>${escapeHtml(r.storeClass)}</strong></td>
                <td>${badge}</td>
                <td>${escapeHtml(r.region)}</td>
                <td>${escapeHtml(r.size)}</td>
                <td>${escapeHtml(r.om)}</td>
            </tr>`;
        }).join('');
    }

    ezCopyRfColumns() {
        const rfRows = this.ezRows.filter(r => r.status === 'RF');
        if (rfRows.length === 0) {
            alert('目前未有 RF（Safety Qty > 0）店舖，請先輸入 Target Qty。');
            return;
        }
        const lines = rfRows.map(r => `${this.ezSku}\t${r.site}\t${r.safetyQty}`);
        const text = lines.join('\n');

        const onSuccess = () => this.ezShowToast(`📋 已複製 ${rfRows.length} 間 RF 店舖（SKU / Site Code / Safety Qty）`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onSuccess).catch(() => this.ezFallbackCopy(text, onSuccess));
        } else {
            this.ezFallbackCopy(text, onSuccess);
        }
    }

    ezCopyFirstAllocColumns() {
        if (!this.firstAllocEnabled) {
            alert('請先開啟「首次派貨模式」再複製首次派貨剪貼欄。');
            return;
        }
        const rows = this.ezRows.filter(r => r.firstAllocQty > 0);
        if (rows.length === 0) {
            alert('目前未有首次派貨數量大於 0 的店舖，請先輸入 Target Qty。');
            return;
        }
        const text = rows.map(r => `${this.ezSku}\t${r.site}\t${r.firstAllocQty}`).join('\n');
        const onSuccess = () => this.ezShowToast(`📋 已複製 ${rows.length} 間店舖首次派貨（SKU / Site Code / 首次派貨 Qty，${this.firstAllocPct}%）；Buyer 需自行開 STO / PO`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onSuccess).catch(() => this.ezFallbackCopy(text, onSuccess));
        } else {
            this.ezFallbackCopy(text, onSuccess);
        }
    }

    ezFallbackCopy(text, onSuccess) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy');
            if (onSuccess) onSuccess();
        } catch (e) {
            alert('複製失敗，請改用「匯出 Excel」功能。');
        } finally {
            document.body.removeChild(ta);
        }
    }

    ezExportCsvFallback() {
        const firstAllocEnabled = Boolean(this.firstAllocEnabled);
        const header = ['SKU', 'Site Code', 'Safety Qty'];
        if (firstAllocEnabled) header.push('首次派貨 Qty');
        header.push('店舖名稱', '類別', 'Class', 'RF/ND', '區域', '面積', 'OM', '備註');
        const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [header.map(esc).join(',')];
        this.ezRows.forEach(r => {
            const row = [this.ezSku, r.site, r.safetyQty];
            if (firstAllocEnabled) row.push(r.firstAllocQty);
            row.push(r.shop, r.typeLabel, r.storeClass, r.status, r.region, r.size, r.om, r.note);
            lines.push(row.map(esc).join(','));
        });
        if (firstAllocEnabled) {
            const actualTotal = this.ezRows.reduce((sum, r) => sum + (Number(r.safetyQty) || 0), 0);
            const totalFirstAlloc = this.ezRows.reduce((sum, r) => sum + r.firstAllocQty, 0);
            lines.push('');
            lines.push(['合計', '', actualTotal, totalFirstAlloc, '', '', '', '', '', '', '', `⚠️ 首次派貨需由 Buyer 自行開 STO/PO（比例 ${this.firstAllocPct}%）`].map(esc).join(','));
        }
        const csv = '\uFEFF' + lines.join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const safeSku = this.ezSku ? `${this.ezSku.replace(/[^a-zA-Z0-9_-]/g, '')}_` : '';
        const now = new Date();
        const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        this.downloadBlob(blob, `SafetyStock_${safeSku}${this.ezDays}d_${dateStr}.csv`);
    }

    confirmAndRunExport(exportFn, options = {}) {
        const firstAllocNote = document.getElementById('ezExportNoticeFirstAlloc');
        if (firstAllocNote) firstAllocNote.style.display = options.showFirstAlloc ? '' : 'none';
        const modal = document.getElementById('ezExportNoticeModal');
        if (modal) {
            this._pendingExportAction = exportFn;
            modal.style.display = 'flex';
        } else if (typeof exportFn === 'function') {
            exportFn();
        }
    }

    advCopyRfColumns() {
        if (this.results.length === 0) this.calculate({ silent: true });
        const rfRows = this.results
            .filter(r => r.safetyStock > 0)
            .sort((a, b) => a.code.localeCompare(b.code));
        if (rfRows.length === 0) {
            alert('目前未有 RF（Safety Qty > 0）店舖，請先選擇店舖並計算。');
            return;
        }
        const text = rfRows.map(r => `${this.ezSku || ''}\t${r.code}\t${r.safetyStock}`).join('\n');
        const onSuccess = () => this.ezShowToast(`📋 已複製 ${rfRows.length} 間 RF 店舖（SKU / Site Code / Safety Qty）`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onSuccess).catch(() => this.ezFallbackCopy(text, onSuccess));
        } else {
            this.ezFallbackCopy(text, onSuccess);
        }
    }

    advCopyFirstAllocColumns() {
        if (!this.firstAllocEnabled) {
            alert('請先開啟「首次派貨模式」再複製首次派貨剪貼欄。');
            return;
        }
        if (this.results.length === 0) this.calculate({ silent: true });
        const rows = this.results
            .map(r => ({ code: r.code, fa: this.calcFirstAllocQty(r.safetyStock) }))
            .filter(r => r.fa > 0)
            .sort((a, b) => a.code.localeCompare(b.code));
        if (rows.length === 0) {
            alert('目前未有首次派貨數量大於 0 的店舖，請先選擇店舖並計算。');
            return;
        }
        const text = rows.map(r => `${this.ezSku || ''}\t${r.code}\t${r.fa}`).join('\n');
        const onSuccess = () => this.ezShowToast(`📋 已複製 ${rows.length} 間店舖首次派貨（SKU / Site Code / 首次派貨 Qty，${this.firstAllocPct}%）；Buyer 需自行開 STO / PO`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onSuccess).catch(() => this.ezFallbackCopy(text, onSuccess));
        } else {
            this.ezFallbackCopy(text, onSuccess);
        }
    }

    qrCopyRfColumns() {
        const mode = this.calculationMode;
        const checkedRows = Array.from(document.querySelectorAll('#qrTableBody .qr-chk:checked'))
            .filter(chk => !chk.closest('tr')?.classList.contains('qr-row-hidden'));
        const rfRows = checkedRows.map(chk => {
            const store = this.stores[parseInt(chk.dataset.idx, 10)];
            const ss = this.getStoreSafetyStock(store, mode);
            return { site: store.Site, ss };
        }).filter(r => r.ss > 0).sort((a, b) => a.site.localeCompare(b.site));

        if (rfRows.length === 0) {
            alert('目前未有已勾選且 Safety Qty > 0 的 RF 店舖。');
            return;
        }
        const text = rfRows.map(r => `${this.ezSku || ''}\t${r.site}\t${r.ss}`).join('\n');
        const onSuccess = () => this.ezShowToast(`📋 已複製 ${rfRows.length} 間 RF 店舖（SKU / Site Code / Safety Qty）`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onSuccess).catch(() => this.ezFallbackCopy(text, onSuccess));
        } else {
            this.ezFallbackCopy(text, onSuccess);
        }
    }

    qrCopyFirstAllocColumns() {
        if (!this.firstAllocEnabled) {
            alert('請先開啟「首次派貨模式」再複製首次派貨剪貼欄。');
            return;
        }
        const mode = this.calculationMode;
        const checkedRows = Array.from(document.querySelectorAll('#qrTableBody .qr-chk:checked'))
            .filter(chk => !chk.closest('tr')?.classList.contains('qr-row-hidden'));
        const rows = checkedRows.map(chk => {
            const store = this.stores[parseInt(chk.dataset.idx, 10)];
            const ss = this.getStoreSafetyStock(store, mode);
            return { site: store.Site, fa: this.calcFirstAllocQty(ss) };
        }).filter(r => r.fa > 0).sort((a, b) => a.site.localeCompare(b.site));
        if (rows.length === 0) {
            alert('目前未有已勾選且首次派貨數量大於 0 的店舖。');
            return;
        }
        const text = rows.map(r => `${this.ezSku || ''}\t${r.site}\t${r.fa}`).join('\n');
        const onSuccess = () => this.ezShowToast(`📋 已複製 ${rows.length} 間店舖首次派貨（SKU / Site Code / 首次派貨 Qty，${this.firstAllocPct}%）；Buyer 需自行開 STO / PO`);
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onSuccess).catch(() => this.ezFallbackCopy(text, onSuccess));
        } else {
            this.ezFallbackCopy(text, onSuccess);
        }
    }

    ezPromptAndExportExcel() {
        const hasData = this.ezTargetQty > 0 || Object.keys(this.ezManualOverrides).length > 0;
        if (!hasData) {
            alert('請先輸入 Target Qty（月銷售目標）再匯出 Excel。');
            return;
        }
        this.confirmAndRunExport(() => this.ezExportExcel(), { showFirstAlloc: this.firstAllocEnabled });
    }

    ezCloseExportModal() {
        this._pendingExportAction = null;
        const modal = document.getElementById('ezExportNoticeModal');
        if (modal) modal.style.display = 'none';
    }

    ezExportExcel() {
        const hasData = this.ezTargetQty > 0 || Object.keys(this.ezManualOverrides).length > 0;
        if (!hasData) {
            alert('請先輸入 Target Qty（月銷售目標）再匯出 Excel。');
            return;
        }

        if (!this.handleMissingXLSX(() => this.ezExportCsvFallback(), '簡易計算 Excel 匯出')) {
            return;
        }

        const firstAllocEnabled = Boolean(this.firstAllocEnabled);
        const firstAllocPct = this.firstAllocPct || 150;

        const wb = XLSX.utils.book_new();
        const now = new Date();
        const hkTime = new Intl.DateTimeFormat('zh-TW', {
            timeZone: 'Asia/Hong_Kong',
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit'
        }).format(now);

        const actualTotal = this.ezRows.reduce((s, r) => s + (Number(r.safetyQty) || 0), 0);
        const firstAllocTotal = firstAllocEnabled
            ? this.ezRows.reduce((s, r) => s + (Number(r.firstAllocQty) || 0), 0)
            : 0;

        // Sheet 1: 剪貼清單（第 1 列直接係標題，方便直接剪貼 SKU / Site Code / Safety Qty）
        const mainHeader = ['SKU', 'Site Code', 'Safety Qty'];
        if (firstAllocEnabled) mainHeader.push('首次派貨 Qty');
        mainHeader.push('店舖名稱', '類別', 'Class', 'RF/ND', '區域', '面積', 'OM', '備註');
        const mainAoa = [mainHeader];
        this.ezRows.forEach(r => {
            const row = [this.ezSku, r.site, r.safetyQty];
            if (firstAllocEnabled) row.push(r.firstAllocQty);
            row.push(r.shop, r.typeLabel, r.storeClass, r.status, r.region, r.size, r.om, r.note);
            mainAoa.push(row);
        });
        if (firstAllocEnabled) {
            // 首次派貨：新增合計行（首次派貨數量總計）＋ 提示 Buyer 自行開 STO/PO
            mainAoa.push([]);
            mainAoa.push([
                '合計', '', actualTotal, firstAllocTotal,
                '', '', '', '', '', '', '',
                '⚠️ 首次派貨數量需由 Buyer 自行開 STO / PO（此工具不會自動下單）'
            ]);
        }

        const wsMain = XLSX.utils.aoa_to_sheet(mainAoa);
        wsMain['!cols'] = firstAllocEnabled
            ? [
                { wch: 16 }, // SKU
                { wch: 11 }, // Site Code
                { wch: 12 }, // Safety Qty
                { wch: 14 }, // 首次派貨 Qty
                { wch: 16 }, // 店舖名稱
                { wch: 11 }, // 類別
                { wch: 8 },  // Class
                { wch: 9 },  // RF/ND
                { wch: 7 },  // 區域
                { wch: 7 },  // 面積
                { wch: 10 }, // OM
                { wch: 42 }  // 備註
            ]
            : [
                { wch: 16 }, // SKU
                { wch: 11 }, // Site Code
                { wch: 12 }, // Safety Qty
                { wch: 16 }, // 店舖名稱
                { wch: 11 }, // 類別
                { wch: 8 },  // Class
                { wch: 9 },  // RF/ND
                { wch: 7 },  // 區域
                { wch: 7 },  // 面積
                { wch: 10 }, // OM
                { wch: 18 }  // 備註
            ];
        XLSX.utils.book_append_sheet(wb, wsMain, 'Safety Stock 剪貼清單');

        // Sheet 2: 計算摘要
        const rfCount = this.ezRows.filter(r => r.status === 'RF').length;
        const ndCount = this.ezRows.length - rfCount;
        const targetTotal = Math.round((this.ezTargetQty / 30) * this.ezDays);
        const scenario = this.ezGetScenarioMeta(this.ezDays);

        const summaryRows = [
            ['New SKU Safety Stock 計算摘要'],
            ['⚠️ 重要提示：此工具僅協助計算，並非直接申請！Buyer 更改 Safety Stock 必須於 X:/to RP team 填寫並提交申請表。'],
            [],
            ['項目', '數值'],
            ['SKU 編號', this.ezSku || '（未填寫）'],
            ['月銷售目標 (Target Qty)', this.ezTargetQty],
            ['Safety Stock 日數', `${this.ezDays} 日`],
            ['選用情景', scenario.label],
            ['配貨偏重設定', this.ezGetBiasSummaryText()],
            ['目標總 Safety Qty', targetTotal],
            ['實際總 Safety Qty', actualTotal]
        ];
        if (firstAllocEnabled) {
            summaryRows.push(
                ['首次派貨模式', `開啟（Safety Qty × ${firstAllocPct}%，逐店四捨五入）`],
                ['首次派貨總數量（實際）', firstAllocTotal],
                ['首次派貨提示', '⚠️ Buyer 需自行開 STO / PO（此工具僅協助計算，不會自動下單或提交申請）']
            );
        }
        summaryRows.push(
            ['派貨店舖數 (RF)', rfCount],
            ['不派店舖數 (ND)', ndCount],
            ['總店舖數', this.ezRows.length],
            ['生成時間 (HK)', hkTime]
        );
        if (getOmConsultSites().length > 0) {
            summaryRows.push(['⚠️ 重點提示（先問OM）', getOmConsultReminderText()]);
        }
        const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
        wsSummary['!cols'] = [{ wch: 24 }, { wch: firstAllocEnabled ? 52 : 42 }];
        XLSX.utils.book_append_sheet(wb, wsSummary, '計算摘要');

        // Sheet 3: OM 彙總
        const omMap = {};
        this.ezRows.forEach(r => {
            const om = r.om || '未分配';
            if (!omMap[om]) omMap[om] = { om, rf: 0, nd: 0, qty: 0 };
            if (r.status === 'RF') omMap[om].rf++;
            else omMap[om].nd++;
            omMap[om].qty += r.safetyQty;
        });
        const omAoa = [['營運經理 (OM)', '派貨店數 (RF)', '不派店數 (ND)', 'Safety Qty 總計', '佔比']];
        Object.values(omMap).sort((a, b) => b.qty - a.qty).forEach(item => {
            const pct = actualTotal > 0 ? ((item.qty / actualTotal) * 100).toFixed(1) + '%' : '0%';
            omAoa.push([item.om, item.rf, item.nd, item.qty, pct]);
        });
        omAoa.push(['合計', rfCount, ndCount, actualTotal, actualTotal > 0 ? '100%' : '0%']);
        const wsOm = XLSX.utils.aoa_to_sheet(omAoa);
        wsOm['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 10 }];
        XLSX.utils.book_append_sheet(wb, wsOm, 'OM彙總');

        // Sheet 4（僅首次派貨模式開啟時）：首次派貨清單，方便 Buyer 自行開 STO / PO
        if (firstAllocEnabled) {
            const faHeader = ['SKU', 'Site Code', '首次派貨 Qty', 'Safety Qty', '比例', '店舖名稱', '區域', 'OM', '備註'];
            const faAoa = [faHeader];
            this.ezRows.filter(r => r.firstAllocQty > 0).forEach(r => {
                faAoa.push([
                    this.ezSku, r.site, r.firstAllocQty, r.safetyQty, `${firstAllocPct}%`,
                    r.shop, r.region, r.om, 'Buyer 自行開 STO / PO'
                ]);
            });
            faAoa.push([]);
            faAoa.push([
                '合計', '', firstAllocTotal, actualTotal, '',
                '', '', '', '⚠️ 首次派貨僅供計算參考，需由 Buyer 自行開 STO / PO'
            ]);
            const wsFirstAlloc = XLSX.utils.aoa_to_sheet(faAoa);
            wsFirstAlloc['!cols'] = [
                { wch: 16 }, // SKU
                { wch: 11 }, // Site Code
                { wch: 14 }, // 首次派貨 Qty
                { wch: 10 }, // Safety Qty
                { wch: 7 },  // 比例
                { wch: 16 }, // 店舖名稱
                { wch: 7 },  // 區域
                { wch: 10 }, // OM
                { wch: 42 }  // 備註
            ];
            XLSX.utils.book_append_sheet(wb, wsFirstAlloc, '首次派貨 (需自行開STO-PO)');
        }

        const safeSku = this.ezSku ? `${this.ezSku.replace(/[^a-zA-Z0-9_-]/g, '')}_` : '';
        const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        const fileName = `SafetyStock_${safeSku}${this.ezDays}d_${dateStr}.xlsx`;
        XLSX.writeFile(wb, fileName);
        this.ezShowToast(`✅ 已匯出 Excel：${fileName}`);
    }

    ezShowToast(message) {
        if (typeof this.showToast === 'function') {
            this.showToast(message);
            return;
        }
        const existing = document.querySelector('.ez-toast');
        if (existing) existing.remove();
        const el = document.createElement('div');
        el.className = 'ez-toast';
        el.textContent = message;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 2800);
    }
}

// ==========================================================================
// 多 SKU 暫存清單（多個 SKU 各自儲存不派店舖／配貨偏重／手動改值，一次過匯出 Excel）
// ==========================================================================
/* ==========================================================================
   多 SKU 暫存清單
   - 介面完全沿用「簡易計算」頁（不派店舖、配貨偏重、手動改值、表格…）
   - 每個暫存 = 一個 SKU 快照：SKU / Target Qty / 日數 / 不派店舖 / 配貨偏重 / 手動改值
   - 載入快照只還原該 SKU 的設定；其他暫存不受影響
   - 多 SKU Excel：剪貼清單（沿用單 SKU 欄位）、SKU 摘要、OM彙總、首次派貨（如開啟）
   ========================================================================== */
(function () {
    'use strict';

    var STORAGE_KEY = 'safetyStock_multiSku_v1';
    var state = { staged: [], editingId: null };
    var _lastUndo = null;
    var calc = null;
    var storeMap = {};
    var _panelRaf = null;

    // ---------------- 小工具 ----------------
    function el(id) { return document.getElementById(id); }
    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function fmt(n) { return Number(n || 0).toLocaleString('en-US'); }
    var _idc = 0;
    function uid() { _idc++; return 's' + Date.now().toString(36) + _idc.toString(36); }
    function toast(msg) { if (calc && typeof calc.ezShowToast === 'function') calc.ezShowToast(msg); }
    function dateStr() {
        var d = new Date();
        return String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    }
    function hkNowStr() {
        try {
            return new Intl.DateTimeFormat('zh-TW', {
                timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
                hour: '2-digit', minute: '2-digit', second: '2-digit'
            }).format(new Date());
        } catch (e) { return new Date().toLocaleString(); }
    }

    // ---------------- 首次派貨（全頁共用設定，同單 SKU 行為） ----------------
    function faEnabled() { return Boolean(calc && calc.firstAllocEnabled); }
    function faPct() { return (calc && calc.firstAllocPct) || 150; }
    function faQty(safetyQty) {
        if (!faEnabled()) return 0;
        var ss = Number(safetyQty) || 0;
        if (ss <= 0) return 0;
        return Math.round(ss * faPct() / 100);
    }

    // ---------------- 淨化與純計算（不觸碰表單 DOM／localStorage） ----------------
    function sanitizeExcluded(list) {
        if (!Array.isArray(list)) return [];
        var seen = {};
        var out = [];
        list.forEach(function (site) {
            var s = String(site || '');
            if (storeMap[s] && !seen[s]) {
                seen[s] = true;
                out.push(s);
            }
        });
        return out;
    }

    function sanitizeManual(manual, excludedList) {
        var out = {};
        if (!manual || typeof manual !== 'object') return out;
        var ex = {};
        (excludedList || []).forEach(function (site) { ex[site] = true; });
        Object.keys(manual).forEach(function (site) {
            if (!storeMap[site] || ex[site]) return;
            var v = Number(manual[site]);
            if (isFinite(v) && v >= 0) out[site] = Math.round(v);
        });
        return out;
    }

    function cloneBias(b) {
        b = b || {};
        return {
            region: Array.isArray(b.region) ? b.region.filter(function (v) { return v === 'HK' || v === 'MO'; }) : [],
            class: Array.isArray(b.class) ? b.class.filter(function (v) { return ['A', 'B', 'C', 'D'].indexOf(v) >= 0; }) : [],
            type: Array.isArray(b.type) ? b.type.filter(function (v) { return ['T', 'M', 'L'].indexOf(v) >= 0; }) : [],
            size: Array.isArray(b.size) ? b.size.filter(function (v) { return ['XL', 'L', 'M', 'S', 'XS'].indexOf(v) >= 0; }) : [],
            strength: [1.4, 1.75].indexOf(Number(b.strength)) >= 0 ? Number(b.strength) : 1.4
        };
    }

    function buildBiasedMatrixFor(baseMatrix, bias) {
        bias = cloneBias(bias);
        if (biasIsDefault(bias)) return baseMatrix;
        var boost = bias.strength || 1.4;
        var regions = ['HK', 'MO'];
        var categories = ['A', 'B', 'C', 'D'];
        var types = ['T', 'M', 'L'];
        var sizes = ['XL', 'L', 'M', 'S', 'XS'];
        var rSet = new Set(bias.region);
        var cSet = new Set(bias.class);
        var tSet = new Set(bias.type);
        var sSet = new Set(bias.size);
        var result = {};
        regions.forEach(function (region) {
            result[region] = {};
            var regionMul = rSet.has(region) ? boost : 1;
            categories.forEach(function (cat) {
                result[region][cat] = {};
                var classMul = cSet.has(cat) ? boost : 1;
                types.forEach(function (type) {
                    result[region][cat][type] = {};
                    var typeMul = tSet.has(type) ? boost : 1;
                    sizes.forEach(function (size) {
                        var sizeMul = sSet.has(size) ? boost : 1;
                        var baseVal = (baseMatrix && baseMatrix[region] && baseMatrix[region][cat] &&
                            baseMatrix[region][cat][type] && baseMatrix[region][cat][type][size]) || 0;
                        result[region][cat][type][size] = baseVal * classMul * typeMul * sizeMul * regionMul;
                    });
                });
            });
        });
        return result;
    }

    /** 依設定純計算店舖列（完全對齊 ezRecalculate 邏輯，不改動上方表單與 DOM） */
    function computeRowsForConfig(cfg) {
        var targetQty = Math.max(0, Math.round(Number(cfg.targetQty) || 0));
        var days = Math.min(90, Math.max(1, Math.round(Number(cfg.days) || 7)));
        var targetTotal = targetQty > 0 ? Math.round((targetQty / 30) * days) : 0;
        var excluded = sanitizeExcluded(cfg.excluded);
        var excludedSet = new Set(excluded);
        var manual = sanitizeManual(cfg.manual, excluded);
        var activeStores = calc.stores.filter(function (s) { return !excludedSet.has(s.Site); });
        var baseMatrix = (calc.safetyStockMatrix && calc.safetyStockMatrix.HK)
            ? calc.safetyStockMatrix
            : SAFETY_STOCK_MATRIX;
        var effectiveMatrix = buildBiasedMatrixFor(baseMatrix, cfg.bias);
        var scaledMatrix = targetTotal > 0
            ? calc.ezScaleMatrixForStores(effectiveMatrix, targetTotal, activeStores)
            : {};

        var rows = calc.stores.map(function (store) {
            var isExcluded = excludedSet.has(store.Site);
            var type = store.Type || 'M';
            var autoQty = 0;
            if (!isExcluded && targetTotal > 0) {
                autoQty = (scaledMatrix && scaledMatrix[store.Regional] && scaledMatrix[store.Regional][store.Class] &&
                    scaledMatrix[store.Regional][store.Class][type] && scaledMatrix[store.Regional][store.Class][type][store.Size]) || 0;
            }
            var hasManual = !isExcluded && Object.prototype.hasOwnProperty.call(manual, store.Site);
            var safetyQty = Math.max(0, Math.round(Number(hasManual ? manual[store.Site] : autoQty) || 0));
            var status = safetyQty > 0 ? 'RF' : 'ND';
            var notes = [];
            if (isExcluded) notes.push('不派(已排除)');
            if (typeof isOmConsultStore === 'function' && isOmConsultStore(store.Site)) notes.push('⚠️ 先問OM');
            if (typeof getSaleStoreNote === 'function' && getSaleStoreNote(store.Site)) notes.push('特賣場');
            if (typeof isSpecialAttentionStore === 'function' && isSpecialAttentionStore(store)) notes.push('需特別關注');
            return {
                site: store.Site,
                shop: store.Shop,
                typeLabel: calc.ezFormatTypeLabel(type),
                storeClass: store.Class,
                status: status,
                region: store.Regional,
                size: store.Size,
                om: store.OM || '',
                safetyQty: safetyQty,
                note: notes.join(' / ')
            };
        });
        rows.sort(function (a, b) {
            if (a.status !== b.status) return a.status === 'RF' ? -1 : 1;
            return a.site.localeCompare(b.site);
        });
        return rows;
    }

    function cloneSnap(s) {
        return {
            id: s.id,
            sku: s.sku,
            targetQty: s.targetQty,
            days: s.days,
            excluded: (s.excluded || []).slice(),
            bias: cloneBias(s.bias),
            manual: Object.assign({}, s.manual || {}),
            rows: (s.rows || []).map(function (r) { return Object.assign({}, r); }),
            savedAt: s.savedAt
        };
    }

    // ---------------- 讀取當前表單設定（完整） ----------------
    function readCurrentConfig() {
        var excluded = sanitizeExcluded(Array.from(calc.ezExcludedSites || []));
        return {
            sku: String(calc.ezSku || '').trim(),
            targetQty: Math.max(0, Math.round(Number(calc.ezTargetQty) || 0)),
            days: Math.min(90, Math.max(1, Math.round(Number(calc.ezDays) || 7))),
            excluded: excluded,
            bias: cloneBias({
                region: Array.from((calc.ezBias && calc.ezBias.region) || []),
                class: Array.from((calc.ezBias && calc.ezBias.class) || []),
                type: Array.from((calc.ezBias && calc.ezBias.type) || []),
                size: Array.from((calc.ezBias && calc.ezBias.size) || []),
                strength: Number(calc.ezBias && calc.ezBias.strength) || 1.4
            }),
            manual: sanitizeManual(calc.ezManualOverrides || {}, excluded)
        };
    }

    function rowsFromCalc() {
        return (calc.ezRows || []).map(function (r) {
            return {
                site: r.site, shop: r.shop, typeLabel: r.typeLabel, storeClass: r.storeClass,
                status: r.status === 'RF' ? 'RF' : 'ND', region: r.region, size: r.size,
                om: r.om || '', safetyQty: Math.max(0, Math.round(Number(r.safetyQty) || 0)), note: r.note || ''
            };
        });
    }

    /** 用當前表單狀態建立快照（若 ezRows 與店鋪數不一致則自動重算） */
    function snapshotFromCalc(cfg, usePure) {
        cfg = cfg || readCurrentConfig();
        var excluded = sanitizeExcluded(cfg.excluded);
        var manual = sanitizeManual(cfg.manual, excluded);
        var bias = cloneBias(cfg.bias);
        var rows = (!usePure && Array.isArray(calc.ezRows) && calc.ezRows.length === calc.stores.length)
            ? rowsFromCalc()
            : computeRowsForConfig({ targetQty: cfg.targetQty, days: cfg.days, excluded: excluded, bias: bias, manual: manual });
        return {
            id: uid(),
            sku: String(cfg.sku || '').trim(),
            targetQty: Math.max(0, Math.round(Number(cfg.targetQty) || 0)),
            days: Math.min(90, Math.max(1, Math.round(Number(cfg.days) || 7))),
            excluded: excluded,
            bias: bias,
            manual: manual,
            rows: rows,
            savedAt: Date.now()
        };
    }

    // ---------------- 把設定套入正式計算器（含完整 UI 還原） ----------------
    function applyConfig(cfg) {
        cfg = cfg || {};
        var excluded = sanitizeExcluded(cfg.excluded || []);
        var manual = sanitizeManual(cfg.manual || {}, excluded);
        var b = cloneBias(cfg.bias);
        calc.ezSku = String(cfg.sku || '').trim();
        calc.ezTargetQty = Math.max(0, Math.round(Number(cfg.targetQty) || 0));
        calc.ezDays = Math.min(90, Math.max(1, Math.round(Number(cfg.days) || 7)));
        calc.ezExcludedSites = new Set(excluded);
        calc.ezBias = {
            region: new Set(b.region),
            class: new Set(b.class),
            type: new Set(b.type),
            size: new Set(b.size),
            strength: b.strength
        };
        calc.ezManualOverrides = manual;
        calc.ezStatusFilter = 'all';
        calc.ezSearchText = '';
        calc.ezSortKey = null;
        calc.ezSortDir = 'asc';
        ['ezExcludeInput', 'ezPickerFilter', 'ezTableSearch'].forEach(function (id) {
            var e = el(id);
            if (e) e.value = '';
        });
        var ac = el('ezAutocompleteList');
        if (ac) ac.style.display = 'none';

        calc.ezSaveState();
        calc.ezSyncInputsToUI();     // SKU / Target Qty / 日數 / 偏重按鈕 / 首次派貨控制
        calc.ezRenderExcludedUI();   // 不派 chips、快捷鍵 active、點選名單
        calc.ezSyncFilterUI();
        calc.ezSyncSortUI();
        calc.ezRecalculate();        // 表格、KPI、佔比預覽
    }

    /** 加入暫存後清空表單（保留日數／不派／偏重方便下一個 SKU，清走手動改值免污染） */
    function clearCurrentFormKeepSettings() {
        calc.ezSku = '';
        calc.ezTargetQty = 0;
        calc.ezManualOverrides = {};
        calc.ezStatusFilter = 'all';
        calc.ezSearchText = '';
        calc.ezSortKey = null;
        calc.ezSortDir = 'asc';
        var s = el('ezTableSearch');
        if (s) s.value = '';
        var ac = el('ezAutocompleteList');
        if (ac) ac.style.display = 'none';
        calc.ezSaveState();
        calc.ezSyncInputsToUI();
        calc.ezSyncFilterUI();
        calc.ezSyncSortUI();
        calc.ezRecalculate();
    }

    // ---------------- 快照衍生數據 ----------------
    function targetTotalOf(snap) {
        return snap.targetQty > 0 ? Math.round((snap.targetQty / 30) * snap.days) : 0;
    }
    function statsOfSnap(snap) {
        var actual = 0, rf = 0, nd = 0, one = 0;
        (snap.rows || []).forEach(function (r) {
            var qty = Number(r.safetyQty) || 0;
            actual += qty;
            if (r.status === 'RF') rf++; else nd++;
            if (qty === 1) one++;
        });
        return { targetTotal: targetTotalOf(snap), actual: actual, rf: rf, nd: nd, one: one };
    }
    function faTotalOfSnap(snap) {
        if (!faEnabled()) return 0;
        var t = 0;
        (snap.rows || []).forEach(function (r) { t += faQty(r.safetyQty); });
        return t;
    }
    function excludedText(list) {
        var arr = Array.isArray(list) ? list : [];
        if (!arr.length) return '全派 ' + calc.stores.length + ' 間';
        return '不派 ' + arr.length + ' 間';
    }
    function excludedTitle(list) {
        if (!list || !list.length) return '預設全部照派';
        return list.slice().sort().map(function (site) {
            var st = storeMap[site];
            return site + (st ? ' ' + st.Shop : '');
        }).join('、');
    }
    function biasIsDefault(b) {
        b = b || {};
        return !(b.region && b.region.length) && !(b.class && b.class.length) && !(b.type && b.type.length) && !(b.size && b.size.length);
    }
    function biasText(b) {
        b = b || {};
        if (biasIsDefault(b)) return '標準（均衡）';
        var parts = [];
        if (b.region && b.region.length) parts.push('區域 ' + b.region.join('/'));
        if (b.class && b.class.length) parts.push(b.class.join('/') + ' 級');
        if (b.type && b.type.length) parts.push('客源 ' + b.type.join('/'));
        if (b.size && b.size.length) parts.push('面積 ' + b.size.join('/'));
        return parts.join('、') + ' +' + Math.round(((Number(b.strength) || 1.4) - 1) * 100) + '%';
    }
    function manualTitle(manual) {
        var keys = Object.keys(manual || {}).sort();
        if (!keys.length) return '';
        return keys.map(function (site) { return site + ' = ' + manual[site]; }).join('、');
    }

    // ---------------- 匯出清單（暫存 ＋ 當前表單） ----------------
    function currentDraftSnap() {
        var cfg = readCurrentConfig();
        if (!(cfg.targetQty > 0)) return null;
        var rows = (Array.isArray(calc.ezRows) && calc.ezRows.length === calc.stores.length)
            ? rowsFromCalc()
            : computeRowsForConfig(cfg);
        return {
            id: '__current__', sku: cfg.sku, targetQty: cfg.targetQty, days: cfg.days,
            excluded: cfg.excluded, bias: cfg.bias, manual: cfg.manual, rows: rows
        };
    }
    function skuKey(sku) {
        return String(sku == null ? '' : sku).trim().toLowerCase();
    }
    /** 找出與 sku 相同（忽略大小寫／前後空白）的暫存索引；excludeIdx 用於編輯中排除自己 */
    function findDuplicateSkuIndex(sku, excludeIdx) {
        var key = skuKey(sku);
        if (!key) return -1;
        for (var i = 0; i < state.staged.length; i++) {
            if (i === excludeIdx) continue;
            if (skuKey(state.staged[i].sku) === key) return i;
        }
        return -1;
    }
    function getExportDrafts() {
        var cur = currentDraftSnap();
        var editingIdx = state.editingId ? findIdx(state.editingId) : -1;
        // 當前表單 SKU 與其他暫存重複（例如取消編輯後保留表單、或未按「更新暫存」就改 SKU）：
        // 同一 SKU 只保留一筆，不把重複的當前表單再納入匯出，避免重複計數／重複欄位。
        var curDupOther = cur ? findDuplicateSkuIndex(cur.sku, editingIdx) : -1;
        var list = state.staged.map(function (s, i) {
            if (cur && i === editingIdx && curDupOther < 0) {
                // 編輯中：以當前表單（即時修改值）取代該筆暫存快照，
                // 避免同一 SKU 同時以「暫存」及「當前表單」重複出現在匯出／複製清單
                var live = Object.assign({}, cur, { id: s.id });
                return { source: 'staged', snap: live, stats: statsOfSnap(live) };
            }
            return { source: 'staged', snap: s, stats: statsOfSnap(s) };
        });
        if (cur && editingIdx < 0 && curDupOther < 0) {
            list.push({ source: 'current', snap: cur, stats: statsOfSnap(cur) });
        }
        return list;
    }

    // ---------------- 儲存（精簡格式 v2：只存設定參數，載入時依最新店鋪名單重算） ----------------
    function saveStored() {
        try {
            var compact = state.staged.map(function (s) {
                return {
                    id: s.id,
                    sku: s.sku,
                    targetQty: s.targetQty,
                    days: s.days,
                    excluded: s.excluded,
                    bias: s.bias,
                    manual: s.manual,
                    savedAt: s.savedAt
                };
            });
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, staged: compact }));
        } catch (e) {
            console.warn('[多 SKU] 儲存暫存清單失敗', e);
            toast('⚠️ 瀏覽器儲存空間不足或受限，暫存清單未能寫入本機記憶（重新整理頁面後可能會遺失）');
        }
    }
    function loadStored() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            var d = JSON.parse(raw);
            return d && typeof d === 'object' ? d : null;
        } catch (e) { return null; }
    }
    function validateSnap(s) {
        if (!s || typeof s !== 'object') return null;
        var q = Number(s.targetQty);
        if (!(isFinite(q) && q > 0)) return null;
        var excluded = sanitizeExcluded(s.excluded);
        var bias = cloneBias(s.bias);
        var manual = sanitizeManual(s.manual, excluded);
        var snap = {
            id: String(s.id || uid()),
            sku: String(s.sku || '').trim(),
            targetQty: Math.round(q),
            days: Math.min(90, Math.max(1, Math.round(Number(s.days) || 7))),
            excluded: excluded,
            bias: bias,
            manual: manual,
            rows: [],
            savedAt: Number(s.savedAt) || Date.now()
        };
        // 依最新店鋪名單重算 rows，確保新增／移除／更改 OM 或店名時暫存清單完全同步
        snap.rows = computeRowsForConfig(snap);
        if (!snap.rows.length) return null;
        return snap;
    }
    function refreshAllStagedForStores() {
        state.staged = state.staged.map(function (s) {
            var excluded = sanitizeExcluded(s.excluded);
            var manual = sanitizeManual(s.manual, excluded);
            var bias = cloneBias(s.bias);
            return Object.assign({}, s, {
                excluded: excluded,
                manual: manual,
                bias: bias,
                rows: computeRowsForConfig({
                    targetQty: s.targetQty,
                    days: s.days,
                    excluded: excluded,
                    bias: bias,
                    manual: manual
                })
            });
        });
        saveStored();
    }

    // ---------------- 動作 ----------------
    function findIdx(id) {
        for (var i = 0; i < state.staged.length; i++) if (state.staged[i].id === id) return i;
        return -1;
    }

    function commitManualInputFocus() {
        var active = document.activeElement;
        if (active && active.classList && active.classList.contains('ez-qty-input')) {
            try { active.blur(); } catch (e) {}
        }
    }

    function onAddOrUpdate() {
        commitManualInputFocus();
        var cfg = readCurrentConfig();
        if (!cfg.sku) {
            toast('⚠️ 請先輸入 SKU 編號（暫存清單靠佢識別）');
            var skuEl = el('ezSkuInput');
            if (skuEl) skuEl.focus();
            return;
        }
        if (!(cfg.targetQty > 0)) {
            toast('⚠️ 請先輸入大於 0 的 Target Qty（月銷售目標）');
            var qtyEl = el('ezTargetQty');
            if (qtyEl) qtyEl.focus();
            return;
        }
        var snap = snapshotFromCalc(cfg);
        if (state.editingId) {
            var i = findIdx(state.editingId);
            if (i >= 0) {
                var dupOther = findDuplicateSkuIndex(cfg.sku, i);
                if (dupOther >= 0) {
                    toast('⚠️ SKU ' + cfg.sku + ' 已存在於暫存 #' + (dupOther + 1) + '，請改用不同 SKU 或先刪除重複項目');
                    var dupSkuEl = el('ezSkuInput');
                    if (dupSkuEl) dupSkuEl.focus();
                    return;
                }
                snap.id = state.staged[i].id;
                state.staged[i] = snap;
                toast('💾 已更新暫存 #' + (i + 1) + '（SKU ' + cfg.sku + '）');
            }
            state.editingId = null;
        } else {
            var dup = findDuplicateSkuIndex(cfg.sku, -1);
            if (dup >= 0) {
                snap.id = state.staged[dup].id;
                state.staged[dup] = snap;
                toast('♻️ SKU ' + cfg.sku + ' 已在暫存清單，已覆蓋更新（同一 SKU 只保留一筆）');
            } else {
                state.staged.push(snap);
                toast('✅ 已加入暫存清單（第 ' + state.staged.length + ' 個 SKU）；表單已清空，可繼續輸入下一個 SKU');
            }
        }
        _lastUndo = null;
        clearCurrentFormKeepSettings();
        saveStored();
        renderPanel();
        var f = el('ezSkuInput');
        if (f) f.focus();
    }

    /** 編輯模式中把目前表單另存為新暫存（保留原暫存不被覆蓋） */
    function onSaveAsNew() {
        commitManualInputFocus();
        var cfg = readCurrentConfig();
        if (!cfg.sku) {
            toast('⚠️ 請先輸入新的 SKU 編號');
            var skuEl = el('ezSkuInput');
            if (skuEl) skuEl.focus();
            return;
        }
        if (!(cfg.targetQty > 0)) {
            toast('⚠️ 請先輸入大於 0 的 Target Qty（月銷售目標）');
            var qtyEl = el('ezTargetQty');
            if (qtyEl) qtyEl.focus();
            return;
        }
        var dup = findDuplicateSkuIndex(cfg.sku, -1);
        if (dup >= 0) {
            toast('⚠️ SKU ' + cfg.sku + ' 已存在於暫存 #' + (dup + 1) + '，請輸入不同的新 SKU 編號');
            var dupSkuEl = el('ezSkuInput');
            if (dupSkuEl) dupSkuEl.focus();
            return;
        }
        var snap = snapshotFromCalc(cfg);
        state.staged.push(snap);
        state.editingId = null;
        _lastUndo = null;
        clearCurrentFormKeepSettings();
        saveStored();
        renderPanel();
        toast('✅ 已另存為新暫存（第 ' + state.staged.length + ' 個 SKU：' + snap.sku + '），原暫存保持不變');
        var f = el('ezSkuInput');
        if (f) f.focus();
    }

    function onLoad(id) {
        var i = findIdx(id);
        if (i < 0) return;
        var snap = state.staged[i];
        var wasSame = state.editingId === snap.id;
        state.editingId = snap.id;
        applyConfig(snap);
        renderPanel();
        try {
            var wrap = document.querySelector('#tab-easy .ez-wrapper');
            if (wrap) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (e) {}
        toast(wasSame
            ? '↺ 已還原暫存 #' + (i + 1) + '（SKU ' + snap.sku + '）為已儲存的數值'
            : '📂 已載入暫存 #' + (i + 1) + '（SKU ' + snap.sku + '）— 不派店舖／配貨偏重／手動改值已還原；改完撳「💾 更新暫存」');
    }

    function onCancelEdit() {
        if (!state.editingId) return;
        state.editingId = null;
        renderPanel();
        toast('✖ 已取消編輯（表單數值保留，可繼續修改或再加入暫存）');
    }

    function onDelete(id) {
        var i = findIdx(id);
        if (i < 0) return;
        var sku = state.staged[i].sku;
        _lastUndo = {
            staged: state.staged.map(cloneSnap),
            editingId: state.editingId,
            label: '已刪除 SKU ' + sku
        };
        state.staged.splice(i, 1);
        if (state.editingId === id) state.editingId = null;
        saveStored();
        renderPanel();
        toast('🗑 已刪除暫存 SKU ' + sku + '（可於面板按「↩ 復原」）');
    }

    function onMove(id, dir) {
        var i = findIdx(id);
        if (i < 0) return;
        var j = i + dir;
        if (j < 0 || j >= state.staged.length) return;
        var tmp = state.staged[i];
        state.staged[i] = state.staged[j];
        state.staged[j] = tmp;
        saveStored();
        renderPanel();
    }

    function onClear() {
        if (state.staged.length > 0) {
            _lastUndo = {
                staged: state.staged.map(cloneSnap),
                editingId: state.editingId,
                label: '已清空 ' + state.staged.length + ' 個暫存 SKU'
            };
        }
        state.staged = [];
        state.editingId = null;
        saveStored();
        renderPanel();
        toast('🧹 已清空暫存清單（表單唔受影響；可按「↩ 復原」）');
    }

    function onUndo() {
        if (!_lastUndo) return;
        state.staged = _lastUndo.staged.map(cloneSnap);
        state.editingId = (_lastUndo.editingId && findIdx(_lastUndo.editingId) >= 0) ? _lastUndo.editingId : null;
        var label = _lastUndo.label;
        _lastUndo = null;
        saveStored();
        renderPanel();
        toast('↩ 已復原暫存清單（' + label + '）');
    }

    function onDismissUndo() {
        _lastUndo = null;
        renderPanel();
    }

    // ---------------- 示範資料 ----------------
    function buildSampleSnapshots() {
        var moSites = calc.stores.filter(function (s) { return s.Regional === 'MO'; }).map(function (s) { return s.Site; });
        var saleBorder = calc.stores.filter(function (s) {
            return Boolean(getSaleStoreNote(s.Site)) || isBorderStore(s.Site);
        }).map(function (s) { return s.Site; });
        var cfgs = [
            {
                sku: '109876502001', targetQty: 500, days: 7,
                excluded: [], bias: { region: [], class: [], type: [], size: [], strength: 1.4 }, manual: {}
            },
            {
                sku: '208765431002', targetQty: 1200, days: 14,
                excluded: moSites, bias: { region: [], class: ['A'], type: ['T'], size: [], strength: 1.4 }, manual: {}
            },
            {
                sku: '309876543003', targetQty: 300, days: 5,
                excluded: saleBorder, bias: { region: [], class: ['C'], type: [], size: [], strength: 1.75 },
                manual: { HA19: 3, HA33: 2 }
            }
        ];
        return cfgs.map(function (cfg) {
            var snap = snapshotFromCalc(cfg, true);
            snap.id = 'seed_' + cfg.sku;
            return snap;
        });
    }
    var SAMPLE_FORM_CFG = {
        sku: '409876504004', targetQty: 800, days: 7,
        excluded: [], bias: { region: [], class: [], type: [], size: [], strength: 1.4 }, manual: {}
    };

    function onLoadSamples() {
        var before = readCurrentConfig();
        state.staged = buildSampleSnapshots();
        state.editingId = null;
        _lastUndo = null;
        // 只在表單空白時才填入示範 SKU；已有輸入則原樣保留（完全不改動篩選／排序／表單）
        if (!before.sku && !(before.targetQty > 0)) {
            applyConfig(SAMPLE_FORM_CFG);
        }
        saveStored();
        renderPanel();
        toast('↺ 已載入示範資料（3 個暫存 SKU）');
    }

    // ---------------- 複製全部 SKU 剪貼欄 ----------------
    function copyTextWithFeedback(text, okMsg) {
        var onOk = function () { toast(okMsg); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(onOk).catch(function () { calc.ezFallbackCopy(text, onOk); });
        } else {
            calc.ezFallbackCopy(text, onOk);
        }
    }

    function onCopyAll() {
        var drafts = getExportDrafts();
        var lines = [];
        drafts.forEach(function (d) {
            d.snap.rows.forEach(function (r) {
                if (r.status === 'RF') lines.push((d.snap.sku || '') + '\t' + r.site + '\t' + r.safetyQty);
            });
        });
        if (!lines.length) { toast('目前未有 RF 店舖可複製，請先輸入 Target Qty。'); return; }
        copyTextWithFeedback(
            lines.join('\n'),
            '📋 已複製 ' + fmt(lines.length) + ' 行（' + drafts.length + ' 個 SKU：SKU／Site Code／Safety Qty）'
        );
    }

    function onCopyAllFirstAlloc() {
        if (!faEnabled()) { toast('請先開啟「首次派貨模式」。'); return; }
        var drafts = getExportDrafts();
        var lines = [];
        drafts.forEach(function (d) {
            d.snap.rows.forEach(function (r) {
                var q = faQty(r.safetyQty);
                if (q > 0) lines.push((d.snap.sku || '') + '\t' + r.site + '\t' + q);
            });
        });
        if (!lines.length) { toast('目前未有首次派貨數量大於 0 的店舖可複製。'); return; }
        copyTextWithFeedback(
            lines.join('\n'),
            '📋 已複製 ' + fmt(lines.length) + ' 行首次派貨（' + drafts.length + ' 個 SKU：SKU／Site Code／首次派貨 Qty ' + faPct() + '%）'
        );
    }

    // ---------------- 多 SKU Excel ----------------
    function buildSheets(drafts) {
        var faOn = faEnabled();
        var pct = faPct();
        var hkTime = hkNowStr();
        var sheets = [];

        // ① Safety Stock 剪貼清單（欄位順序同單 SKU 匯出一致）
        var mainHeader = ['SKU', 'Site Code', 'Safety Qty'];
        if (faOn) mainHeader.push('首次派貨 Qty');
        mainHeader.push('店舖名稱', '類別', 'Class', 'RF/ND', '區域', '面積', 'OM', '備註');
        var mainRows = [];
        drafts.forEach(function (d) {
            d.snap.rows.forEach(function (r) {
                var row = [d.snap.sku || '', r.site, r.safetyQty];
                if (faOn) row.push(faQty(r.safetyQty));
                row.push(r.shop, r.typeLabel, r.storeClass, r.status, r.region, r.size, r.om, r.note || '');
                mainRows.push(row);
            });
        });
        sheets.push({
            name: 'Safety Stock 剪貼清單',
            aoa: [mainHeader].concat(mainRows),
            cols: (faOn ? [16, 11, 12, 14, 16, 11, 8, 9, 7, 7, 10, 42] : [16, 11, 12, 16, 11, 8, 9, 7, 7, 10, 24]).map(function (w) { return { wch: w }; })
        });

        // ② SKU 摘要（新增）
        var sumHeader = ['#', 'SKU', '月銷售目標 (Target Qty)', 'Safety Stock 日數', '目標總 Safety', '實際總 Safety'];
        if (faOn) sumHeader.push('首次派貨總數');
        sumHeader.push('不派店舖', '配貨偏重設定', '手動改值店數', 'RF 店舖數', 'ND 店舖數', 'Safety = 1 店舖數', '來源');
        var tot = { qty: 0, target: 0, actual: 0, fa: 0, manual: 0, rf: 0, nd: 0, one: 0 };
        var sumRows = drafts.map(function (d, i) {
            var s = d.snap, st = d.stats;
            var faTotal = faTotalOfSnap(s);
            var manualCnt = Object.keys(s.manual || {}).length || 0;
            var row = [i + 1, s.sku || '（未填 SKU）', s.targetQty, s.days + ' 日', st.targetTotal, st.actual];
            if (faOn) row.push(faTotal);
            row.push(
                s.excluded.length ? ('不派 ' + s.excluded.length + ' 間（' + s.excluded.slice().sort().join(', ') + '）') : ('全派 ' + calc.stores.length + ' 間'),
                biasText(s.bias),
                manualCnt,
                st.rf, st.nd, st.one,
                d.source === 'current' ? '當前表單（匯出時自動納入）' : '已暫存'
            );
            tot.qty += s.targetQty; tot.target += st.targetTotal; tot.actual += st.actual;
            tot.fa += faTotal; tot.manual += manualCnt; tot.rf += st.rf; tot.nd += st.nd; tot.one += st.one;
            return row;
        });
        var sumTotal = ['合計', '共 ' + drafts.length + ' 個 SKU', tot.qty, '', tot.target, tot.actual];
        if (faOn) sumTotal.push(tot.fa);
        sumTotal.push('', '', tot.manual, tot.rf, tot.nd, tot.one, '');
        var summaryAoa = [
            ['New SKU Safety Stock — 多 SKU 計算摘要'],
            ['⚠️ 重要提示：此工具僅協助計算，並非直接申請！Buyer 更改 Safety Stock 必須於 X:/to RP team 填寫並提交申請表。' + (getOmConsultReminderText() ? '  ' + getOmConsultReminderText() : '')],
            [],
            sumHeader
        ].concat(sumRows, [sumTotal, [], ['生成時間 (HK)', hkTime],
            ['首次派貨模式', faOn ? ('開啟（Safety Qty × ' + pct + '%，逐店四捨五入）；首次派貨需由 Buyer 自行開 STO / PO') : '未開啟']
        ]);
        var sumCols = [{ wch: 5 }, { wch: 16 }, { wch: 17 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
        if (faOn) sumCols.push({ wch: 13 });
        sumCols.push({ wch: 42 }, { wch: 26 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 15 }, { wch: 24 });
        sheets.push({ name: 'SKU 摘要', aoa: summaryAoa, cols: sumCols, headerIndex: 3 });

        // ③ OM彙總（跨 SKU 對照）
        var omNames = [], seen = {};
        calc.stores.forEach(function (s) {
            var om = String(s.OM || '').trim() || '未分配';
            if (!seen[om]) { seen[om] = true; omNames.push(om); }
        });
        var omData = omNames.map(function (om) {
            return { om: om, per: drafts.map(function () { return 0; }), total: 0 };
        });
        var omIdx = {};
        omData.forEach(function (o, i) { omIdx[o.om] = i; });
        drafts.forEach(function (d, di) {
            d.snap.rows.forEach(function (r) {
                var om = String(r.om || '').trim() || '未分配';
                if (omIdx[om] === undefined) {
                    omIdx[om] = omData.length;
                    omData.push({ om: om, per: drafts.map(function () { return 0; }), total: 0 });
                }
                omData[omIdx[om]].per[di] += r.safetyQty;
                omData[omIdx[om]].total += r.safetyQty;
            });
        });
        omData.sort(function (a, b) { return b.total - a.total || a.om.localeCompare(b.om); });
        var grand = 0;
        omData.forEach(function (o) { grand += o.total; });
        var omHeader = ['營運經理 (OM)'];
        drafts.forEach(function (d) { omHeader.push((d.snap.sku || '（未填 SKU）') + ' Safety Qty'); });
        omHeader.push('全部 SKU 合計', '佔比');
        var omRows = omData.map(function (o) {
            var row = [o.om];
            o.per.forEach(function (v) { row.push(v); });
            row.push(o.total, grand > 0 ? (o.total / grand * 100).toFixed(1) + '%' : '0%');
            return row;
        });
        var omColSums = drafts.map(function (_, di) {
            var sum = 0;
            omData.forEach(function (o) { sum += o.per[di]; });
            return sum;
        });
        omRows.push(['合計'].concat(omColSums, [grand, grand > 0 ? '100%' : '0%']));
        var omCols = [{ wch: 16 }];
        drafts.forEach(function () { omCols.push({ wch: 16 }); });
        omCols.push({ wch: 16 }, { wch: 9 });
        sheets.push({ name: 'OM彙總', aoa: [omHeader].concat(omRows), cols: omCols });

        // ④ 首次派貨（僅開啟時）
        if (faOn) {
            var faHeader = ['SKU', 'Site Code', '首次派貨 Qty', 'Safety Qty', '比例', '店舖名稱', '區域', 'OM', '備註'];
            var faRows = [], sumFa = 0, sumSafety = 0;
            drafts.forEach(function (d) {
                d.snap.rows.forEach(function (r) {
                    var q = faQty(r.safetyQty);
                    if (q > 0) {
                        faRows.push([d.snap.sku || '', r.site, q, r.safetyQty, pct + '%', r.shop, r.region, r.om, 'Buyer 自行開 STO / PO']);
                        sumFa += q;
                        sumSafety += r.safetyQty;
                    }
                });
            });
            sheets.push({
                name: '首次派貨 (需自行開STO-PO)',
                aoa: [faHeader].concat(faRows, [[], ['合計', '', sumFa, sumSafety, '', '', '', '', '⚠️ 首次派貨僅供計算參考，需由 Buyer 自行開 STO / PO']]),
                cols: [{ wch: 16 }, { wch: 11 }, { wch: 14 }, { wch: 10 }, { wch: 7 }, { wch: 16 }, { wch: 7 }, { wch: 10 }, { wch: 42 }]
            });
        }
        return sheets;
    }

    function exportMultiCsvFallback(drafts) {
        var faOn = faEnabled();
        var header = ['SKU', 'Site Code', 'Safety Qty'];
        if (faOn) header.push('首次派貨 Qty');
        header.push('店舖名稱', '類別', 'Class', 'RF/ND', '區域', '面積', 'OM', '備註');
        var csvEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
        var lines = [header.map(csvEsc).join(',')];
        drafts.forEach(function (d) {
            d.snap.rows.forEach(function (r) {
                var row = [d.snap.sku || '', r.site, r.safetyQty];
                if (faOn) row.push(faQty(r.safetyQty));
                row.push(r.shop, r.typeLabel, r.storeClass, r.status, r.region, r.size, r.om, r.note || '');
                lines.push(row.map(csvEsc).join(','));
            });
        });
        var csv = '\uFEFF' + lines.join('\r\n');
        var fileName = 'SafetyStock_MultiSKU_' + drafts.length + 'SKU_' + (faOn ? 'FirstAlloc' + faPct() + '_' : '') + dateStr() + '.csv';
        if (calc && typeof calc.downloadBlob === 'function') {
            calc.downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), fileName);
            toast('✅ SheetJS 未載入，已改用 CSV 匯出：' + fileName + '（' + drafts.length + ' 個 SKU）');
        } else {
            alert('SheetJS 未載入（CDN 失敗），未能產生 .xlsx，亦無法下載檔案。');
        }
    }

    function exportMultiExcel(drafts) {
        drafts = drafts && drafts.length ? drafts : getExportDrafts();
        if (!drafts.length) { toast('未有可匯出的 SKU'); return; }
        if (typeof XLSX === 'undefined') {
            exportMultiCsvFallback(drafts);
            return;
        }
        try {
            var wb = XLSX.utils.book_new();
            buildSheets(drafts).forEach(function (sh) {
                var ws = XLSX.utils.aoa_to_sheet(sh.aoa);
                if (sh.cols) ws['!cols'] = sh.cols;
                XLSX.utils.book_append_sheet(wb, ws, sh.name);
            });
            var faOn = faEnabled();
            var fileName = 'SafetyStock_MultiSKU_' + drafts.length + 'SKU_' + (faOn ? 'FirstAlloc' + faPct() + '_' : '') + dateStr() + '.xlsx';
            XLSX.writeFile(wb, fileName);
            toast('✅ 已匯出多 SKU Excel：' + fileName + '（' + drafts.length + ' 個 SKU）');
        } catch (err) {
            console.error('[多 SKU] Excel 匯出失敗', err);
            toast('⚠️ Excel 產生失敗（' + (err && err.message ? err.message : '未知錯誤') + '），已改用 CSV 匯出');
            exportMultiCsvFallback(drafts);
        }
    }

    function onExport() {
        var drafts = getExportDrafts();
        if (!drafts.length) { toast('未有可匯出的 SKU'); return; }
        // 沿用現有單 SKU 嘅合規提示視窗
        if (typeof calc.confirmAndRunExport === 'function') {
            calc.confirmAndRunExport(function () { exportMultiExcel(drafts); }, { showFirstAlloc: faEnabled() });
        } else {
            exportMultiExcel(drafts);
        }
    }

    // ---------------- 面板渲染 ----------------
    function schedulePanelRender() {
        if (_panelRaf) return;
        _panelRaf = requestAnimationFrame(function () {
            _panelRaf = null;
            try { renderPanel(); } catch (err) { console.warn('[multi-sku] render error', err); }
        });
    }

    function renderPanel() {
        var panel = el('emPanel');
        if (!panel || !calc) return;

        var drafts = getExportDrafts();
        var stagedDrafts = drafts.filter(function (d) { return d.source === 'staged'; });
        var cur = null;
        drafts.forEach(function (d) { if (d.source === 'current') cur = d; });

        var faOn = faEnabled();
        var pct = faPct();
        var n = state.staged.length;

        var editingIdx = state.editingId ? findIdx(state.editingId) : -1;
        if (state.editingId && editingIdx < 0) {
            state.editingId = null;
            editingIdx = -1;
        }
        var curCfg = readCurrentConfig();
        var dupStagedIdx = (curCfg.sku && curCfg.targetQty > 0)
            ? findDuplicateSkuIndex(curCfg.sku, editingIdx)
            : -1;
        var editingEmptyQty = editingIdx >= 0 && !(curCfg.targetQty > 0);
        var editingSkuChanged = editingIdx >= 0 && curCfg.sku && skuKey(curCfg.sku) !== skuKey(state.staged[editingIdx].sku);

        // 表格合計（只計已暫存 N 筆）
        var tStaged = { qty: 0, target: 0, actual: 0, fa: 0, rf: 0, nd: 0, one: 0 };
        stagedDrafts.forEach(function (d) {
            var s = d.stats, sn = d.snap;
            tStaged.qty += sn.targetQty; tStaged.target += s.targetTotal; tStaged.actual += s.actual;
            tStaged.rf += s.rf; tStaged.nd += s.nd; tStaged.one += s.one; tStaged.fa += faTotalOfSnap(sn);
        });

        // 上方摘要 pills 合計（與即將匯出的 drafts 完全一致：含當前表單）
        var tExport = { qty: 0, target: 0, actual: 0, fa: 0, rf: 0, nd: 0, one: 0, faRows: 0 };
        drafts.forEach(function (d) {
            var s = d.stats, sn = d.snap;
            tExport.qty += sn.targetQty; tExport.target += s.targetTotal; tExport.actual += s.actual;
            tExport.rf += s.rf; tExport.nd += s.nd; tExport.one += s.one;
            if (faOn) {
                sn.rows.forEach(function (r) {
                    var q = faQty(r.safetyQty);
                    if (q > 0) { tExport.fa += q; tExport.faRows++; }
                });
            }
        });

        var h = '';
        h += '<div class="em-head">' +
            '<div class="em-head-left">' +
                '<span class="em-badge">🗂</span>' +
                '<div>' +
                    '<div class="em-title">多 SKU 暫存清單 <span class="em-count">' + n + '</span>' +
                        (editingIdx >= 0 ? '<span class="em-editing-tag">✏️ 編輯中 #' + (editingIdx + 1) + '</span>' : '') +
                    '</div>' +
                    '<div class="em-sub">每個暫存 = 一個 SKU 快照：<strong>SKU、Target Qty、日數、不派店舖、配貨偏重、手動改值</strong>全部各自儲存。「載入」只還原該 SKU 嘅設定，<strong>其他暫存唔受影響</strong>；上面步驟 1–4 介面同單 SKU 完全一樣，只係多咗呢層暫存。</div>' +
                '</div>' +
            '</div>' +
            (n > 0
                ? '<div class="em-head-actions">' +
                      '<button type="button" class="btn btn-secondary btn-sm" data-em-act="clear" title="清空全部暫存（不影響上方表單）">🧹 清空暫存</button>' +
                  '</div>'
                : '') +
        '</div>';

        if (_lastUndo) {
            h += '<div class="em-undo-banner">' +
                '<span>🕘 ' + esc(_lastUndo.label) + '</span>' +
                '<div class="em-undo-actions">' +
                    '<button type="button" class="btn btn-secondary btn-sm" data-em-act="undo">↩ 復原</button>' +
                    '<button type="button" class="em-link-btn" data-em-act="dismiss-undo">關閉</button>' +
                '</div>' +
            '</div>';
        }

        if (editingIdx >= 0) {
            var origSku = state.staged[editingIdx].sku;
            var skuLabel = editingSkuChanged
                ? esc(origSku) + ' → ' + esc(curCfg.sku)
                : esc(origSku);
            h += '<div class="em-editing-banner">' +
                '<span>✏️ 正在編輯暫存 <strong>#' + (editingIdx + 1) + ' · SKU ' + skuLabel + '</strong> — 上面步驟 1–4 已還原呢個 SKU 嘅「不派店舖／配貨偏重／手動改值」；改完後撳上方「💾 更新暫存 #' + (editingIdx + 1) + '」' +
                (editingSkuChanged && dupStagedIdx < 0 && curCfg.targetQty > 0
                    ? '、或 <button type="button" class="em-link-btn" data-em-act="save-as-new">➕ 另存為新暫存</button>'
                    : '') +
                ' 或 <button type="button" class="em-link-btn" data-em-act="cancel-edit">取消編輯</button></span>' +
            '</div>';
        }

        h += '<div class="em-pills">';
        h += '<span class="em-pill">🗂 已暫存 ' + n + ' 個 SKU</span>';
        if (cur) h += '<span class="em-pill em-pill-amber">✏️ 當前表單 1 個（未暫存，匯出時自動納入）</span>';
        else if (dupStagedIdx >= 0) h += '<span class="em-pill em-pill-amber" title="同一 SKU 只保留一筆；請按上方『覆蓋更新暫存』或改 SKU">⚠️ 當前表單 SKU 與暫存 #' + (dupStagedIdx + 1) + ' 重複，未計入匯出</span>';
        else if (editingEmptyQty) h += '<span class="em-pill em-pill-amber">⚠️ 編輯中暫存 #' + (editingIdx + 1) + ' 的 Target Qty 為空，匯出將沿用原本已存數值</span>';
        h += '<span class="em-pill em-pill-gray">月銷目標合計 ' + fmt(tExport.qty) + ' 件</span>';
        h += '<span class="em-pill em-pill-green">Safety 合計 ' + fmt(tExport.actual) + ' 件（目標 ' + fmt(tExport.target) + '）</span>';
        if (tExport.one > 0) h += '<span class="em-pill em-pill-amber" title="SAP 自動補貨不建議設定 1 件 Safety，可點「載入」調整">⚠️ Safety=1 共 ' + fmt(tExport.one) + ' 店</span>';
        if (faOn) h += '<span class="em-pill em-pill-amber">🚚 首次派貨合計 ' + fmt(tExport.fa) + ' 件（' + pct + '%）</span>';
        h += '</div>';

        if (n === 0) {
            h += '<div class="em-empty">' +
                '<div class="em-empty-icon">🗂</div>' +
                '<p class="em-empty-title">暫存清單暫時係空</p>' +
                '<p class="em-empty-sub">在上面照舊計完一個 SKU（包括不派店舖／配貨偏重／表格手動改值），然後撳「➕ 加入暫存清單（多 SKU）」，就可以繼續輸入下一個 SKU；全部加完再一次過匯出 Excel。</p>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-em-act="samples">↺ 載入示範資料</button>' +
            '</div>';
        } else {
            h += '<div class="em-table-wrap"><table class="em-table"><thead><tr>' +
                '<th class="em-c" style="width:34px">#</th><th>SKU 編號</th><th class="em-r">Target Qty</th><th class="em-c">日數</th>' +
                '<th>不派店舖</th><th>配貨偏重</th><th class="em-c">手動改</th>' +
                '<th class="em-r">目標總 Safety</th><th class="em-r">實際總 Safety</th>' + (faOn ? '<th class="em-r">首次派貨</th>' : '') +
                '<th class="em-r">RF</th><th class="em-r">ND</th><th class="em-c" style="width:168px">操作</th>' +
                '</tr></thead><tbody>';
            stagedDrafts.forEach(function (d, i) {
                var c = d.snap, s = d.stats;
                var isEd = c.id === state.editingId;
                var manualCount = Object.keys(c.manual || {}).length;
                var faTotal = faTotalOfSnap(c);
                h += '<tr class="' + (isEd ? 'em-row-editing' : '') + '">' +
                    '<td class="em-c em-muted">' + (i + 1) + '</td>' +
                    '<td class="em-mono em-strong">' + esc(c.sku) +
                        (isEd ? '<span class="em-edit-flag">編輯中</span>' : '') +
                        (s.one > 0 ? '<span class="em-one-flag" title="有 ' + s.one + ' 間店舖 Safety Qty = 1（不建議），可點「載入」調整">⚠️ ' + s.one + '店=1</span>' : '') +
                    '</td>' +
                    '<td class="em-r">' + fmt(c.targetQty) + '</td>' +
                    '<td class="em-c"><span class="em-day">' + c.days + ' 日</span></td>' +
                    '<td class="em-small"><span class="em-tag' + (c.excluded.length ? ' em-tag-warn' : '') + '" title="' + esc(excludedTitle(c.excluded)) + '">' + esc(excludedText(c.excluded)) + '</span></td>' +
                    '<td class="em-small"><span class="em-tag' + (biasIsDefault(c.bias) ? '' : ' em-tag-blue') + '" title="' + esc(biasText(c.bias)) + '">' + esc(biasText(c.bias)) + '</span></td>' +
                    '<td class="em-c em-small">' + (manualCount ? '<span class="em-tag em-tag-purple" title="' + esc(manualTitle(c.manual)) + '">' + manualCount + ' 店</span>' : '<span class="em-muted">—</span>') + '</td>' +
                    '<td class="em-r">' + fmt(s.targetTotal) + '</td>' +
                    '<td class="em-r em-strong">' + fmt(s.actual) + '</td>' +
                    (faOn ? '<td class="em-r">' + fmt(faTotal) + '</td>' : '') +
                    '<td class="em-r em-rf">' + s.rf + '</td>' +
                    '<td class="em-r em-nd">' + s.nd + '</td>' +
                    '<td class="em-c em-actions">' +
                        '<button type="button" class="em-icon-btn" data-em-act="up" data-id="' + esc(c.id) + '" title="上移（提早匯出）"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
                        '<button type="button" class="em-icon-btn" data-em-act="down" data-id="' + esc(c.id) + '" title="下移（延後匯出）"' + (i === n - 1 ? ' disabled' : '') + '>↓</button>' +
                        '<button type="button" class="em-icon-btn em-text" data-em-act="load" data-id="' + esc(c.id) + '" title="' + (isEd ? '放棄未儲存修改，還原為已存設定' : '把呢個 SKU 嘅全部設定載入上方表單（步驟 1–4）修改') + '">' + (isEd ? '還原' : '載入') + '</button>' +
                        '<button type="button" class="em-icon-btn em-text em-danger" data-em-act="del" data-id="' + esc(c.id) + '" title="刪除此暫存">刪除</button>' +
                    '</td></tr>';
            });
            h += '</tbody><tfoot><tr>' +
                '<td></td><td>合計（' + n + ' 個 SKU）</td>' +
                '<td class="em-r">' + fmt(tStaged.qty) + '</td><td></td><td></td><td></td><td></td>' +
                '<td class="em-r">' + fmt(tStaged.target) + '</td><td class="em-r">' + fmt(tStaged.actual) + '</td>' +
                (faOn ? '<td class="em-r">' + fmt(tStaged.fa) + '</td>' : '') +
                '<td class="em-r">' + fmt(tStaged.rf) + '</td><td class="em-r">' + fmt(tStaged.nd) + '</td><td></td>' +
            '</tr></tfoot></table></div>';
        }

        var total = drafts.length, curN = cur ? 1 : 0;
        var totalRf = 0, totalRows = 0;
        drafts.forEach(function (d) { totalRf += d.stats.rf; totalRows += d.snap.rows.length; });
        h += '<div class="em-export-bar">' +
            '<button type="button" class="btn btn-apply" data-em-act="export"' + (total === 0 ? ' disabled' : '') + '>' +
                (total > 0
                    ? '📊 一次過匯出 ' + total + ' 個 SKU 的 Excel' + (curN && n ? '（暫存 ' + n + ' ＋ 當前 1）' : '')
                    : '📊 一次過匯出 Excel（未有 SKU）') +
            '</button>' +
            '<button type="button" class="btn btn-info" data-em-act="copy"' + (totalRf === 0 ? ' disabled' : '') + '>📋 複製全部 SKU 剪貼欄（' + total + ' SKU・' + fmt(totalRf) + ' 行 RF）</button>' +
            (faOn
                ? '<button type="button" class="btn btn-warning" data-em-act="copy-fa"' + (tExport.faRows === 0 ? ' disabled' : '') + '>📋 複製全部首次派貨（' + total + ' SKU・' + fmt(tExport.faRows) + ' 行）</button>'
                : '') +
            '<span class="em-export-note">' + (total > 0
                ? '會匯出 <strong>' + total + '</strong> 個 SKU、合共 <strong>' + fmt(totalRows) + '</strong> 行店舖列；工作表：<strong>Safety Stock 剪貼清單</strong>（沿用單 SKU 欄位順序）＋ <strong>SKU 摘要</strong>＋ <strong>OM彙總</strong>' + (faOn ? '＋ <strong>首次派貨</strong>' : '') + '。匯出前會先彈出跟單 SKU 一樣嘅合規提示。'
                : '先輸入 SKU 及 Target Qty，或加入暫存清單，才可匯出。') +
            '</span>' +
        '</div>';

        panel.innerHTML = h;

        // 同步上方「加入暫存清單」按鈕
        var addBtn = el('emAddBtn');
        var cancelBtn = el('emCancelEditBtn');
        if (addBtn) {
            if (editingIdx >= 0) {
                if (dupStagedIdx >= 0) {
                    addBtn.textContent = '⚠️ SKU 與暫存 #' + (dupStagedIdx + 1) + ' 重複';
                    addBtn.classList.add('em-add-update');
                    addBtn.title = '此 SKU 已存在於暫存 #' + (dupStagedIdx + 1) + '，請改用不同 SKU 或先刪除重複項目';
                } else {
                    addBtn.textContent = '💾 更新暫存 #' + (editingIdx + 1);
                    addBtn.classList.add('em-add-update');
                    addBtn.title = '用現有表單內容（連同不派店舖／偏重／手動改值）覆蓋暫存 #' + (editingIdx + 1);
                }
            } else if (dupStagedIdx >= 0) {
                addBtn.textContent = '♻️ 覆蓋更新暫存 #' + (dupStagedIdx + 1);
                addBtn.classList.add('em-add-update');
                addBtn.title = 'SKU 已存在於暫存 #' + (dupStagedIdx + 1) + '（同一 SKU 只保留一筆）；按此會以當前表單內容覆蓋該筆暫存';
            } else {
                addBtn.textContent = '➕ 加入暫存清單（多 SKU）';
                addBtn.classList.remove('em-add-update');
                addBtn.title = '把當前 SKU 連同不派店舖／配貨偏重／手動改值加入暫存清單，然後表單清空可輸入下一個 SKU';
            }
        }
        if (cancelBtn) cancelBtn.style.display = editingIdx >= 0 ? '' : 'none';
    }

    // ---------------- 事件 ----------------
    function bindEvents() {
        var panel = el('emPanel');
        if (panel) {
            panel.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-em-act]');
                if (!btn || btn.disabled) return;
                var act = btn.dataset.emAct;
                var id = btn.dataset.id;
                if (act === 'up') onMove(id, -1);
                else if (act === 'down') onMove(id, 1);
                else if (act === 'load') onLoad(id);
                else if (act === 'del') onDelete(id);
                else if (act === 'samples') onLoadSamples();
                else if (act === 'clear') onClear();
                else if (act === 'undo') onUndo();
                else if (act === 'dismiss-undo') onDismissUndo();
                else if (act === 'save-as-new') onSaveAsNew();
                else if (act === 'cancel-edit') onCancelEdit();
                else if (act === 'export') onExport();
                else if (act === 'copy') onCopyAll();
                else if (act === 'copy-fa') onCopyAllFirstAlloc();
            });
        }
        var addBtn = el('emAddBtn');
        if (addBtn) addBtn.addEventListener('click', onAddOrUpdate);
        var cancelBtn = el('emCancelEditBtn');
        if (cancelBtn) cancelBtn.addEventListener('click', onCancelEdit);
    }

    // ---------------- 初始化 ----------------
    // 回傳 true 表示已就緒（或已完成初始化）；false 表示 window.calculator 尚未建立（HTTP 名單 fetch 仍進行中）
    function init() {
        calc = window.calculator;
        if (!calc) return false;
        if (calc._emInitialized) return true;
        calc._emInitialized = true;
        storeMap = {};
        calc.stores.forEach(function (s) { storeMap[s.Site] = s; });

        // 每當正式計算器重新計算（改 Target/日數/不派/偏重/手動改值/首次派貨…）就同步刷新暫存面板
        var origRecalc = calc.ezRecalculate.bind(calc);
        calc.ezRecalculate = function () {
            var out = origRecalc();
            schedulePanelRender();
            return out;
        };
        calc._onEzSkuChange = function () {
            schedulePanelRender();
        };
        calc._onEzReset = function () {
            if (state.editingId) {
                state.editingId = null;
            }
            schedulePanelRender();
        };
        calc._onStoresUpdated = function () {
            storeMap = {};
            calc.stores.forEach(function (s) { storeMap[s.Site] = s; });
            refreshAllStagedForStores();
            schedulePanelRender();
        };

        var saved = loadStored();
        state.staged = (saved && Array.isArray(saved.staged))
            ? saved.staged.map(validateSnap).filter(Boolean)
            : [];
        bindEvents();
        renderPanel();
        console.log('[多 SKU] 暫存清單已載入 — 暫存數：' + state.staged.length);
        return true;
    }

    // v2.5.0 起名單改為 async 載入，calculator 一定遲於 DOMContentLoaded 才建立；
    // 必須輪詢等待，否則 init 會取不到 calc 直接 return 而令整個多 SKU 功能永久失效
    function bootInit(attempts) {
        if (init()) return;
        if ((attempts || 0) >= 600) { // 約 30 秒安全上限
            console.warn('[多 SKU] 等待計算器初始化逾時，暫存清單功能未啟用');
            return;
        }
        setTimeout(function () { bootInit((attempts || 0) + 1); }, 50);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { bootInit(0); });
    } else {
        bootInit(0);
    }

    // 測試／除錯用
    window.__em = {
        getState: function () { return state; },
        getDrafts: getExportDrafts,
        buildSheets: function () { return buildSheets(getExportDrafts()); },
        calc: function () { return calc; }
    };
})();

// 頁面加載時初始化應用
document.addEventListener('DOMContentLoaded', async () => {
    // 正常頁面只允許一個 calculator instance，避免按鈕被重複綁定
    if (window.calculator) return;

    // 先自動載入店鋪名單（HTTP：stores-template.csv → file://：stores-template.js；皆失敗才退回 config.js），
    // 成功即以載入結果取代 config.js 內置名單，再初始化應用。
    let storesLoadInfo = null;
    try {
        storesLoadInfo = await loadStoresAtStartup();
    } catch (err) {
        storesLoadInfo = { source: 'config', loaded: false, count: 0, errors: [], reason: String(err && err.message ? err.message : err) };
    }

    if (storesLoadInfo && storesLoadInfo.loaded) {
        const fromLabel = storesLoadInfo.source === 'bridge'
            ? 'stores-template.js（由 stores-template.csv 生成）'
            : STORES_CSV_FILE;
        console.log(`%c📄 店鋪名單已由 ${fromLabel} 自動載入（${storesLoadInfo.count} 間）`, 'color: #166534; font-weight: bold;');
        if (storesLoadInfo.source === 'bridge' && storesLoadInfo.reason) {
            console.warn(`[SafetyStock] ${storesLoadInfo.reason}`);
        }
        if (storesLoadInfo.errors && storesLoadInfo.errors.length > 0) {
            console.warn(`[SafetyStock] 店鋪名單有 ${storesLoadInfo.errors.length} 行資料有誤，已略過：\n` + storesLoadInfo.errors.join('\n'));
        }
    } else {
        console.warn(`[SafetyStock] 未能自動載入店鋪名單（${(storesLoadInfo && storesLoadInfo.reason) || '未知原因'}），已改用 config.js 內置店鋪名單`);
    }

    window.calculator = new SafetyStockCalculator({ storesLoadInfo });
    
    // 在控制台輸出診斷命令提示
    console.log('%c🔍 系統診斷命令已可用', 'color: #4CAF50; font-weight: bold; font-size: 14px;');
    console.log('%c執行以下命令進行全面診斷：', 'color: #2196F3;');
    console.log('%cwindow.calculator.runDiagnostics()', 'background: #222; color: #0f0; padding: 5px; font-family: monospace;');
});

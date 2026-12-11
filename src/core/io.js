import { writeFile, readdir, readFile, mkdir } from 'fs/promises';
import path from 'path';
import { GAME_PATH, DATA_PATH, LOG_STATS, REGEX_UID, REGEX_EXT } from './state.js';

// Helper: 格式化Log
export function writeLog(level, msg, errMsg = null) {
  switch (level) {
    case 'info':
      console.log(`\u001b[1;32m${msg}\u001b[0m`);
      break;
    case 'log':
      console.log(msg);
      break;
    case 'warn':
      LOG_STATS.warn++;
      console.warn(`\u001b[1;33m${msg}\u001b[0m`);
      break;
    case 'error':
      LOG_STATS.error++;
      console.error(`\u001b[1;31m${msg}\u001b[0m`, errMsg ? `\n${errMsg}` : '');
      break;
  }
}

// Helper: 除去UID及(如果有).json副檔名
export function removeUid(name) {
  return name.replace(REGEX_UID, '');
}

// Helper: 除去.json.lua副檔名
export function removeExt(fileName) {
  return fileName.replace(REGEX_EXT, '');
}

// Helper: 讀取Json清單
export async function getJsonList(dir) {
  try {
    const files = await readdir(path.join(GAME_PATH, 'ExportData', dir));
    const jsons = files.filter((file) => path.extname(file).toLowerCase() === '.json');

    if (jsons.length === 0) {
      writeLog('warn', `No json files found with the folder "${dir}".`);
      return [];
    }
    return jsons;
  } catch (err) {
    writeLog('error', `Reading files from folder "${dir}" failed.`, err.message);
    return [];
  }
}

// Helper: 讀取Json檔案
export async function loadJson(filePath, errMsg = true) {
  try {
    const dataRaw = await readFile(filePath, 'utf-8');
    return JSON.parse(dataRaw);
  } catch (err) {
    if (errMsg) writeLog('error', `Loading or parsing "${path.basename(filePath)}" failed.`, err.message);
  }
}

// 記憶體快取：遊戲原始 JSON（Promise 層級，避免並發重複讀檔與 JSON.parse）與已建立目錄
const GAME_JSON_CACHE = new Map();
const CREATED_DIRS = new Map();
export const IO_CONCURRENCY = 64;

// Helper: 有限並發執行器（保持回傳順序與 Promise.all 一致）
export async function mapWithConcurrency(items, worker, limit = IO_CONCURRENCY) {
  const results = new Array(items.length);
  let index = 0;
  const runner = async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await worker(items[current], current);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner));
  return results;
}

// Helper: 讀取遊戲輸出Json檔案
export async function getGameJson(fileName, dir) {
  const cleanName = removeExt(fileName);
  const filePath = path.join(GAME_PATH, 'ExportData', dir, `${cleanName}.json`);
  // 跳過大型 Localizations 檔案快取，避免長期佔用記憶體
  if (dir.startsWith('..')) {
    return await loadJson(filePath);
  }
  const cacheKey = `${dir}/${cleanName}`;
  let promise = GAME_JSON_CACHE.get(cacheKey);
  if (!promise) {
    promise = loadJson(filePath);
    GAME_JSON_CACHE.set(cacheKey, promise);
  }
  return await promise;
}

// Helper: 讀取自訂資料Json檔案
export async function getDataJson(fileName, dir = 'custom', nullable = true) {
  return (await loadJson(path.join(DATA_PATH, dir, `${fileName}.json`), !nullable)) ?? (nullable ? {} : null);
}

// Helper: 建立缺少的資料夾（快取已建立路徑避免重複 mkdir syscall）
export async function createFolder(dir) {
  const dirPath = path.join(DATA_PATH, dir);
  let promise = CREATED_DIRS.get(dirPath);
  if (!promise) {
    promise = mkdir(dirPath, { recursive: true }).catch((err) => {
      CREATED_DIRS.delete(dirPath);
      writeLog('error', `Creating folder "${dir}" failed.`, err.message);
    });
    CREATED_DIRS.set(dirPath, promise);
  }
  return await promise;
}

// Helper: 輸出Json檔案
export async function exportJson(data, fileName, dir = '', minify = false, log = true) {
  const filePath = path.join(DATA_PATH, dir, `${fileName}.json`);
  try {
    await createFolder(dir);
    await writeFile(filePath, minify ? JSON.stringify(data) : JSON.stringify(data, null, 2));
    if (log) writeLog('info', `"${fileName}" exported successfully!`);
  } catch (err) {
    writeLog('error', `"${fileName}" exported failed.`, err.message);
  }
}

// Helper: 檢查Json讀取成功
export function isValidJson(json, name, skippable = true) {
  if (!json) {
    if (skippable) writeLog('warn', `"${name}" skipped.`);
    else writeLog('error', `Reading "${name}" failed.`);
    return false;
  }
  return true;
}

// Helper: 排序物件第一層鍵值
export function sortKeys(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  return Object.keys(obj)
    .sort()
    .reduce((sorted, key) => {
      sorted[key] = obj[key];
      return sorted;
    }, {});
}

// Helper: 更新命名草稿項目
export function updateNameDraftItem(draft, id, ref = '', ori = id) {
  draft[id] = { ori, name: draft?.[id]?.name ?? '', ref, desc: draft?.[id]?.desc ?? '', keywords: draft?.[id]?.keywords ?? '' };
}

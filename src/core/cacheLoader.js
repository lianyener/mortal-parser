import { CACHE, CACHE_FULFILL, CACHE_PRIORITY } from './state.js';
import { getDataJson, writeLog } from './io.js';

let PARSER_MAP = {};

// 註冊各類別解析器 [解析策略, 解析函式]
export function registerParsers(map) {
  PARSER_MAP = { ...PARSER_MAP, ...map };
}

// 記錄進行中的解析函式 Promise，避免共用同一 parseFn 的類型（如 MISSION/TRIGGER）並發重複執行
const INFLIGHT_PARSERS = new Map();

export async function runParseFn(parseFn, ...args) {
  if (INFLIGHT_PARSERS.has(parseFn)) {
    return await INFLIGHT_PARSERS.get(parseFn);
  }
  const promise = parseFn(...args).finally(() => {
    INFLIGHT_PARSERS.delete(parseFn);
  });
  INFLIGHT_PARSERS.set(parseFn, promise);
  return await promise;
}

// Helper: 強制解析
export async function executeDirectly(parseFn, _, doUpdate) {
  await runParseFn(parseFn, doUpdate);
}

// Helper: 非強制解析
export async function executeOptionally(parseFn, type, doUpdate) {
  // 再次檢查
  if (CACHE_FULFILL[type]) return;

  if (!doUpdate) {
    // 嘗試讀取檔案
    const data = await getDataJson(type.toLowerCase(), '', false);
    if (data) {
      CACHE[type] = data;
      CACHE_FULFILL[type] = true;

      // 確認一併讀取完整版
      const dataFull = await getDataJson(`${type.toLowerCase()}Full`, '', true);
      if (Object.keys(dataFull).length > 0) {
        CACHE[`${type}_FULL`] = dataFull;
      }
      return;
    }
  }
  // 再次檢查是否已由其他共用同一 parseFn 的流程完成
  if (CACHE_FULFILL[type]) return;
  // 指定更新資料或讀不到檔案
  await runParseFn(parseFn);
}

// Helper: 預載全域Cache變數
export async function loadCache(inputTypes, doUpdate = false) {
  // 確認是否已有完整Cache
  const pendingTypes = new Set(inputTypes.filter((t) => !CACHE_FULFILL[t]));
  if (pendingTypes.size === 0) return;

  // 取得Cache程序
  const process = async (type) => {
    const fnSet = PARSER_MAP[type];
    if (fnSet) {
      const [strategyFn, parseFn] = fnSet;
      await strategyFn(parseFn, type, doUpdate);
    }
  };

  // 並行處理
  const typesText = [...pendingTypes].join('", "');
  writeLog('log', `Loading cache of "${typesText}"...`);
  for (const types of CACHE_PRIORITY) {
    const filteredTypes = types.filter((t) => pendingTypes.has(t));
    if (filteredTypes.length > 0) await Promise.all(filteredTypes.map(process));
  }
  writeLog('log', `Cache of "${typesText}" load completed.`);
}

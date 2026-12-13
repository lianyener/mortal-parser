import path from 'path';
import * as OpenCC from 'opencc-js';
import { GAME_PATH } from '../core/state.js';
import { getDataJson, getGameJson, loadJson, exportJson } from '../core/io.js';

// 收尾整理在地化用詞表
export async function parseLocalization() {
  // 初始化
  const regexHan = /\p{Script=Han}/u;
  const regexEnd = /\/_$/;
  const regexEnd0 = /(\/0)?\/$/;
  const converter = OpenCC.Converter({ from: 'twp', to: 'cn' });

  // 讀取來源
  const [
    battleName,
    combatName,
    effectName,
    combatCustom,
    triggerCustom,
    missionCustom,
    missionName,
    scriptCustom,
    scriptFree,
    scriptName,
    groupCustom,
    option,
    dialog,
    flagCustom,
    termCustom,
    term,
    position,
    about
  ] = await Promise.all([
    getDataJson('battleName'),
    getDataJson('combatName'),
    getDataJson('effectName'),
    getDataJson('combatCustom'),
    getDataJson('triggerCustom'),
    getDataJson('missionCustom'),
    getDataJson('missionName'),
    getDataJson('scriptCustom'),
    getDataJson('scriptFree'),
    getDataJson('scriptName'),
    getDataJson('groupCustom'),
    getDataJson('option'),
    getDataJson('dialog', ''),
    getDataJson('flagCustom'),
    getDataJson('termCustom'),
    getDataJson('term', ''),
    getDataJson('position', ''),
    getDataJson('about')
  ]);

  // Helper: 檢查物件
  const isObject = (item) => item && typeof item === 'object' && !Array.isArray(item);

  // Helper: 深層合併物件
  const deepMerge = (target, ...sources) => {
    if (!sources.length) return target;
    const source = sources.shift();

    if (isObject(target) && isObject(source)) {
      for (const key in source) {
        if (isObject(source[key])) {
          if (!isObject(target[key])) target[key] = {};
          deepMerge(target[key], source[key]);
        } else {
          Object.assign(target, { [key]: source[key] });
        }
      }
    }
    return deepMerge(target, ...sources);
  };

  // 基礎用詞表
  const zhtw = {
    Mission: { Name: {}, Desc: {}, Keywords: {}, Remark: {} },
    Trigger: { Name: {}, Desc: {}, Keywords: {}, Remark: {} },
    Battle: { Name: {}, Desc: {}, Keywords: {}, Remark: {} },
    Combat: { Name: {}, Desc: {}, Keywords: {}, Remark: {} },
    Script: { Name: {}, Desc: {}, Keywords: {}, Remark: {} },
    Position: { Action: {} },
    Free: {},
    GroupStat: {},
    Flag: {},
    Story: {}
  };
  deepMerge(zhtw, term, termCustom);
  Object.assign(zhtw.Free, scriptFree);

  for (const key in option.Story) {
    zhtw.Story[key] = option.Story[key].short;
  }

  // Helper: 寫入實體名稱/描述/關鍵字與備註
  const assignEntityMeta = (target, source) => {
    for (const key in source ?? {}) {
      target.Name[key] = source[key].name || source[key].ori;
      target.Desc[key] = source[key].desc;
      target.Keywords[key] = source[key].keywords;
    }
  };
  const assignRemarks = (target, source) => {
    for (const key in source ?? {}) {
      if (source[key]?.remark?.length) {
        target.Remark[key] = {};
        source[key].remark.forEach((r, i) => (target.Remark[key][i] = r));
      }
    }
  };

  assignEntityMeta(zhtw.Battle, battleName);
  assignEntityMeta(zhtw.Combat, combatName);
  assignEntityMeta(zhtw.Script, scriptName);
  assignEntityMeta(zhtw.Mission, missionName.mission);
  assignEntityMeta(zhtw.Trigger, missionName.trigger);

  // 補齊決鬥效果缺漏名稱與描述 (來自 Data/custom/effectName.json)
  for (const [key, item] of Object.entries(effectName ?? {})) {
    const finalName = item.name || item.ori;
    const finalDesc = item.desc || item.oriDesc;
    if (finalName && (item.name || !zhtw.CombatSkill.Name[key])) zhtw.CombatSkill.Name[key] = finalName;
    if (finalDesc && (item.desc || !zhtw.CombatSkill.Desc[key])) zhtw.CombatSkill.Desc[key] = finalDesc;
    if (item.keywords) {
      zhtw.CombatSkill.Keywords ??= {};
      zhtw.CombatSkill.Keywords[key] = item.keywords;
    }
  }

  assignRemarks(zhtw.Trigger, triggerCustom);
  assignRemarks(zhtw.Mission, missionCustom);
  assignRemarks(zhtw.Script, scriptCustom);
  assignRemarks(zhtw.Combat, combatCustom);

  for (const key in position) {
    zhtw.Position.Action[key] = position[key].action;
  }

  for (const key in groupCustom) {
    const id = groupCustom[key].id;
    if (id) {
      zhtw.GroupStat[groupCustom[key].id] = { _: groupCustom[key].text, Desc: groupCustom[key].name };
    }
  }

  // 處理旗標
  for (const key in flagCustom) {
    zhtw.Flag[key] = { _: flagCustom[key].data[0].name || key, Desc: flagCustom[key].data[0].desc };
    flagCustom[key].data.forEach((flagData, index) => {
      zhtw.Flag[key][index] = { _: flagData.name || key, Desc: flagData.desc };
      Object.assign(zhtw.Flag[key][index], flagData.value);
    });
  }

  // helper: 巢狀處理用詞
  const buildNestedI18n = (data, prefix) => {
    if (typeof data === 'string') {
      // 字串
      return { indexNode: prefix, dictNode: data };
    } else if (Array.isArray(data)) {
      // 陣列
      const indexNode = [];
      const dictNode = {};
      data.forEach((item, index) => {
        const res = buildNestedI18n(item, `${prefix}.${index}`);
        indexNode.push(res.indexNode);
        dictNode[index.toString()] = res.dictNode;
      });
      return { indexNode, dictNode };
    } else if (typeof data === 'object' && data !== null) {
      // 物件
      const indexNode = {};
      const dictNode = {};
      for (const key in data) {
        const res = buildNestedI18n(data[key], `${prefix}.${key}`);
        indexNode[key] = res.indexNode;
        dictNode[key] = res.dictNode;
      }
      return { indexNode, dictNode };
    }

    // 其他型別
    return { indexNode: data, dictNode: data };
  };

  // 網站資訊
  const { indexNode: aboutIndex, dictNode: aboutDict } = buildNestedI18n(about, 'About');
  zhtw.About = aboutDict;
  await exportJson(aboutIndex, 'about', 'public/web', true);

  // 讀取其他語系
  const [zhcnTerm, krTerm, jpTerm, krXlat, jpXlat] = await Promise.all([
    getGameJson('zh-cn', '../Localizations'),
    getGameJson('kr', '../Localizations'),
    getGameJson('jp', '../Localizations'),
    getDataJson('kr'),
    getDataJson('jp')
  ]);

  const regexParamN = /{(\d+):N0}/g;
  const regexParamP = /{(\d+):P0}/g;
  const zhcn = {};
  const kr = {};
  const jp = {};

  // Helper: 處理{0:N0}參數
  const replaceParam = (prefix, text) => {
    if (!text || prefix !== 'UpgradeItemRelationDesc/') return text;
    return text.replace(regexParamN, '{$1}').replace(regexParamP, '{$1}%');
  };

  // Helper: 深層替換物件（同步遞迴，避免不必要 Promise 排程與暫時物件配置）
  const deepReplace = (targetZhcn, targetKr, targetJp, targetKrXlat, targetJpXlat, source, prefix) => {
    if (isObject(source)) {
      for (const key in source) {
        const val = source[key];
        if (isObject(val)) {
          if (!isObject(targetZhcn[key])) targetZhcn[key] = {};
          if (!isObject(targetKr[key])) targetKr[key] = {};
          if (!isObject(targetKrXlat[key])) targetKrXlat[key] = {};
          if (!isObject(targetJp[key])) targetJp[key] = {};
          if (!isObject(targetJpXlat[key])) targetJpXlat[key] = {};
          deepReplace(targetZhcn[key], targetKr[key], targetJp[key], targetKrXlat[key], targetJpXlat[key], val, `${prefix}${key}/`);
        } else {
          const hasChinese = regexHan.test(val);
          if (hasChinese) {
            const pathKey = `${prefix}${key}`.replace(regexEnd, '');
            const label = key === '_' ? prefix.replace(regexEnd0, '') : key;
            const krVal = replaceParam(prefix, krTerm?.[pathKey]) ?? targetKrXlat[key];
            const jpVal = replaceParam(prefix, jpTerm?.[pathKey]) ?? targetJpXlat[key];
            targetZhcn[key] = replaceParam(prefix, zhcnTerm?.[pathKey]) ?? converter(val);
            targetKr[key] = krVal || label;
            targetKrXlat[key] = krVal ?? '';
            targetJp[key] = jpVal || label;
            targetJpXlat[key] = jpVal ?? '';
          } else {
            targetZhcn[key] = val;
            targetKr[key] = val;
            targetKrXlat[key] = val;
            targetJp[key] = val;
            targetJpXlat[key] = val;
          }
        }
      }
    }
  };
  deepReplace(zhcn, kr, jp, krXlat, jpXlat, zhtw, '');

  // 並行輸出結果
  await Promise.all([
    exportJson(zhtw, 'zh-tw', 'public/locales', true),
    exportJson(zhcn, 'zh-cn', 'public/locales', true),
    exportJson(kr, 'kr', 'public/locales', true),
    exportJson(jp, 'jp', 'public/locales', true),
    exportJson(krXlat, 'kr'),
    exportJson(jpXlat, 'jp')
  ]);

  // 額外生成完整版本
  for (const key in option.Story) {
    zhtw.Story[key] = option.Story[key];
  }
  deepMerge(zhtw, dialog);
  await exportJson(zhtw, 'zh-tw', 'public/full/locales', true);
}

import { CACHE, CACHE_FULFILL, REF_MAP } from '../core/state.js';
import { getJsonList, getGameJson, isValidJson, removeExt, mapWithConcurrency, sortKeys, exportJson, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation, extractMainCharacter } from '../core/relation.js';
import { queryItemId, getStat, getCondition, convertComparison } from '../core/expression.js';
import { bankersRound, evaluateCurve } from '../core/math.js';

// Helper: 解析僅含 _id 與 _cost 的道具資料（雜物/寶物共用）
async function parseCostItems({ dir, cacheKey, exportName, logLabel, doExport }) {
  const files = await getJsonList(dir);
  if (files.length === 0) return;

  let result = {};
  const ref = {};

  // 主要處理流程
  const process = async (file) => {
    try {
      const data = await getGameJson(file, dir);
      if (!isValidJson(data, file)) return;

      // 記錄資料
      const id = data._id;
      result[id] = { cost: data._cost };
      ref[removeExt(file)] = id;
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err);
    }
  };

  // 並行處理所有檔案
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', `"${logLabel}" parsed successfully!`);

  if (doExport) await exportJson(result, exportName);
  CACHE[cacheKey] = result;
  CACHE_FULFILL[cacheKey] = true;
  REF_MAP[cacheKey] = ref;
}

// 解析雜物資料
export async function parseMisc(doExport = true) {
  await parseCostItems({ dir: 'Misc', cacheKey: 'MISC', exportName: 'misc', logLabel: 'Misc', doExport });
}

// 解析寶物/貴重品資料
export async function parseSpecial(doExport = true) {
  await parseCostItems({ dir: 'SpecialItem', cacheKey: 'SPECIAL', exportName: 'special', logLabel: 'Special', doExport });
}

// 解析天賦/技能資料
export async function parseTalent(doExport = true) {
  // 取得檔案清單
  const [files] = await Promise.all([getJsonList('PlayerTalentData'), loadCache(['EFFECT'])]);
  if (files.length === 0) return;

  // 初始化
  let result = {};
  const ref = {};

  // 主要處理流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'PlayerTalentData');
      if (!isValidJson(data, file)) return;

      // 記錄資料
      const id = data._id;
      result[id] = { level: data._displayLevel ? data._maxLevel : 0, skills: [], low: [], rel: { post: { Effect: [] } } };
      ref[removeExt(file)] = id;

      // 決鬥技能
      if (data._combatSkill) {
        for (let i = 0; i <= result[id].level; i++) {
          let skillId;
          if (i === 0) {
            if (data._displayLevel) {
              result[id].skills[0] = [];
              continue;
            } else {
              skillId = data._combatSkillKey;
            }
          } else {
            skillId = `${data._combatSkillKey}_${i}`;
          }
          result[id].skills[i] = [skillId];
          result[id].rel.post.Effect.push(skillId);

          // 紀錄後續效果
          const relSkills = CACHE.EFFECT?.[skillId]?.rel?.post?.Effect;
          if (relSkills) {
            result[id].skills[i].push(...relSkills);
            result[id].rel.post.Effect.push(...relSkills);
          }
        }
      }

      // 紀錄下位技能
      for (const item of data._lowLevelTalent ?? []) {
        const lowId = await queryItemId(item._name, ref, 'PlayerTalentData');
        result[id].low.push(lowId);
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err);
    }
  };

  // 並行處理所有檔案
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Talent" parsed successfully!');

  // 輸出結果
  if (doExport) await exportJson(result, 'talent');
  CACHE.TALENT = result;
  CACHE_FULFILL.TALENT = true;
  REF_MAP.TALENT = ref;
}

// 解析秘笈/書籍資料 (可使用天賦/雜物Cache)
export async function parseBook(doExport = true) {
  // 取得檔案清單
  const files = await getJsonList('Book');
  if (files.length === 0) return;

  // 初始化
  let result = {};
  const ref = {};
  const typeMap = { 特殊: 'Etc', 內功: 'Internal', 拳掌: 'Fist', 刀劍: 'Sword', 暗器: 'Weapon' };

  // Helper: 產生完整的各等級提升數值陣列
  const generateLevelData = (target, statName, curveData, maxLevel) => {
    let currentTotal = 0;

    // 等級從 1 開始遍歷到上限
    for (let level = 1; level <= maxLevel; level++) {
      const time = level / maxLevel;
      const rawValue = evaluateCurve(curveData, time);
      const roundedValue = bankersRound(rawValue);
      const gain = roundedValue - currentTotal;

      // 紀錄提升量
      if (gain !== 0) {
        const sign = gain < 0 ? '' : '+';
        target[level - 1].effect.unshift(`${statName}${sign}${gain}`);
      }

      // 更新當前總和供下一輪計算
      currentTotal = roundedValue;
    }
  };

  // 主要處理流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'Book');
      if (!isValidJson(data, file)) return;

      // 記錄資料
      const id = data._id;
      result[id] = { cost: data._cost, martial: data._martial, type: data._martial ? typeMap?.[data._martialType] : '', level: data._martialLevelData.length, levels: [], rel: { pre: {}, post: {} } };
      ref[removeExt(file)] = id;

      // 紀錄等級資料
      for (let i = 0; i < data._martialLevelData.length; i++) {
        const levelItem = data._martialLevelData[i];
        const levelFile = levelItem._name;
        const levelData = await getGameJson(levelFile, 'MartialLevelData');
        if (!isValidJson(levelData, levelFile)) continue;

        const conditionFile = levelData._condition?._name;
        const conditionData = conditionFile ? await getGameJson(conditionFile, 'MartialLearnCondition') : null;
        if (!isValidJson(conditionData, conditionFile ?? levelFile)) continue;

        result[id].levels[i] = { point: levelData._points, condition: '', effect: [] };

        // 紀錄條件
        const rules = [];
        for (const item of conditionData._list ?? []) {
          const rule = [];
          for (const subItem of item._itemList) {
            const stat = await getStat(subItem._stat);
            const statement = `[%${stat.name}${convertComparison(subItem._compareOp)}${subItem._value}%]`;
            rule.push(statement);
            mergeRelation(result[id].rel.pre, stat.rel);
          }

          if (rule.length > 0) rules.push(rule.join('[*Custom.Or*]'));
          else writeLog('warn', `1 rule of Condition "${conditionFile}" skipped.`);
        }
        if (rules.length === 0) result[id].levels[i].condition = '[*System.NA*]';
        else result[id].levels[i].condition = rules.join('[*Custom.And*]');

        // 紀錄額外影響
        for (const statItem of levelData._levelupStats ?? []) {
          const stat = await getStat(statItem._stat);
          const val = statItem._value;
          const sign = statItem?._center ? '±' : !Number.isNaN(val) && val < 0 ? '' : '+';
          result[id].levels[i].effect.push(`${stat.name}${sign}${val}`);
          mergeRelation(result[id].rel.post, stat.rel);
        }
      }

      // 紀錄影響
      for (const statItem of data._relationStatConvert ?? []) {
        const statFile = statItem._name;
        const statData = await getGameJson(statFile, statItem._type);
        if (!isValidJson(statData, statFile)) continue;

        const stat = await getStat(statData._relationStat);

        // 等級資料重複紀錄，這邊跳過
        if (stat.type === 'Talent') continue;

        generateLevelData(result[id].levels, stat.name, statData._curve, result[id].level);
        mergeRelation(result[id].rel.post, stat.rel);
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理所有檔案
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Book" parsed successfully!');

  // 輸出結果
  if (doExport) await exportJson(result, 'book');
  CACHE.BOOK = result;
  CACHE_FULFILL.BOOK = true;
  REF_MAP.BOOK = ref;
}

// 解析裝備/開發項目資料 (可使用寶物Cache)
export async function parseEquip(doExport = true) {
  // 取得檔案清單
  const files = await getJsonList('UpgradeItemData');
  if (files.length === 0) return;

  // 初始化
  let result = {};
  const ref = {};
  const typeMap = { 煉丹: 'Medi', 毒術: 'Poison', 陷阱: 'Trap', 拋射: 'Projectile', 平射: 'Dart', 防具: 'Equip', 武器: 'Melee' };

  // Helper: 產生完整的各等級提升數值陣列
  const generateLevelData = (target, type, statDesc, curveData1, curveData2, maxLevel) => {
    // 判斷數值2倍率
    let multiplier2 = 1;
    if (curveData2 && curveData2.length > 0) {
      const maxValue = curveData2[curveData2.length - 1].value;
      if (maxValue > 0 && maxValue <= 1) multiplier2 = 100;
    }

    // 修復最終值進位（避免直接修改原曲線陣列）
    let effectiveCurve1 = curveData1;
    if (curveData1.length > 0 && curveData1[curveData1.length - 1].value === 0.5) {
      effectiveCurve1 = [...curveData1.slice(0, -1), { ...curveData1[curveData1.length - 1], value: 0.501 }];
    }

    // 等級從 1 開始遍歷到上限
    for (let level = 1; level <= maxLevel; level++) {
      const time = level / maxLevel;
      const rawValue1 = evaluateCurve(effectiveCurve1, time);
      const rawValue2 = curveData2 ? evaluateCurve(curveData2, time) * multiplier2 : null;
      const roundedValue1 = bankersRound(rawValue1);
      const roundedValue2 = rawValue2 !== null ? bankersRound(rawValue2) : null;

      // 紀錄提升量
      target[level - 1][type].push(`[*UpgradeItemRelationDesc.${statDesc},${roundedValue1}${roundedValue2 !== null ? `,${roundedValue2}` : ''}*]`);
    }
  };

  // 主要處理流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'UpgradeItemData');
      if (!isValidJson(data, file)) return;

      // 記錄資料
      const id = data._key;
      result[id] = {
        type: typeMap[data._itemType] ?? '',
        faction: data._requiredSectlevel,
        cost: data._costMoney,
        level: data._upgradeLevels.length,
        levels: [],
        evolution: [],
        rel: { pre: {}, post: {} }
      };
      ref[removeExt(file)] = id;

      // 記錄等級資料
      for (const levelItem of data._upgradeLevels ?? []) {
        result[id].levels.push({ point: levelItem._levelPoints, combat: [], battle: [], effect: [] });
      }

      // 記錄影響
      const processRelationItems = async (items, field) => {
        for (const relItem of items ?? []) {
          const relFile1 = relItem._statConvert[0]._name;
          const relData1 = await getGameJson(relFile1, 'UpgradeItemStatConvertData');
          if (!isValidJson(relData1, relFile1)) continue;

          const relFile2 = relItem._statConvert?.[1]?._name;
          const relData2 = relFile2 ? await getGameJson(relFile2, 'UpgradeItemStatConvertData') : null;

          generateLevelData(result[id].levels, field, relItem._descKey, relData1._curve, relData2?._curve, result[id].level);
        }
      };
      await processRelationItems(data._combatRelationItem, 'combat');
      await processRelationItems(data._battleRelationItem, 'battle');

      // 記錄生成雜物
      for (const item of data._itemModify ?? []) {
        const miscId = await queryItemId(item._item._name, REF_MAP.MISC, 'Misc');
        result[id].levels[result[id].level - 1].effect.push(`[*Label.Misc,${miscId}*]+${item._count}`);
        mergeRelation(result[id].rel.post, { Misc: [miscId] });
      }

      // 記錄重置
      if (data._resetWhenMaxLevel) result[id].levels[result[id].level - 1].effect.push('※[*Custom.ResetLevel*]');

      // 記錄可轉換開發項目
      for (const item of data._evolutionItems ?? []) {
        const evoId = await queryItemId(item._nextItem._name, ref, 'UpgradeItemData');
        const evoItem = { name: `[*Label.Equip,${evoId}*]`, condition: [] };
        mergeRelation(result[id].rel.post, { Equip: [evoId] });

        // 等級要求
        const evoLevel = item._requiredLevel;
        if (evoLevel) evoItem.condition.push(`[%[*Label.Equip,${id}*]LV≥${evoLevel}%]`);

        // 其他條件
        if (item._conditions.length) {
          const condition = await getCondition(item._conditions, file);
          evoItem.condition.push(condition.name);
          mergeRelation(result[id].rel.pre, condition.rel);
        }

        result[id].evolution.push(evoItem);
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理所有檔案
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"Equip" parsed successfully!');

  // 輸出結果
  if (doExport) await exportJson(result, 'equip');
  CACHE.EQUIP = result;
  CACHE_FULFILL.EQUIP = true;
  REF_MAP.EQUIP = ref;
}

// 解析戰役技能
export async function parseBattleSkill(doExport = true) {
  // 取得檔案清單
  const files = await getJsonList('BattleSkillData');
  if (files.length === 0) return;

  // 初始化
  const regexCharIcon = /Sprite\/icon_(?:head|headframe)_(\w+)\.png/;
  const regexPostfix = /_\w+/;
  let result = {};

  // 主要處理流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'BattleSkillData');
      if (!isValidJson(data, file)) return;

      // 記錄資料
      const id = data._key;
      result[id] = { cooldown: data._cooldownTime };

      const matched = data._icon.match(regexCharIcon);
      if (matched) {
        result[id].character = extractMainCharacter(matched[1]);
      }
      if (!result[id].character) {
        result[id].character = extractMainCharacter(id.replace(regexPostfix, ''));
      }
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
    }
  };

  // 並行處理所有檔案
  await mapWithConcurrency(files, process);
  result = sortKeys(result);
  writeLog('log', '"BattleSkill" parsed successfully!');

  // 輸出結果
  if (doExport) await exportJson(result, 'skill');
  CACHE.SKILL = result;
  CACHE_FULFILL.SKILL = true;
}


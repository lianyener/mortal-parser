import { CACHE, CACHE_FULFILL, REF_MAP } from '../core/state.js';
import { getJsonList, getGameJson, isValidJson, removeExt, removeUid, mapWithConcurrency, sortKeys, exportJson, writeLog } from '../core/io.js';
import { loadCache } from '../core/cacheLoader.js';
import { mergeRelation, mergeCharacterRelation } from '../core/relation.js';
import { queryItemId } from '../core/expression.js';
import { bankersRound } from '../core/math.js';

// 解析敵人戰鬥數值 (可使用天賦Cache)
export async function parseEnemy(doExport = true) {
  // 取得檔案清單 (跳過 Player_ 主角設定檔)
  const files = (await getJsonList('CombatStat')).filter((file) => file.startsWith('Enemy_')).sort();
  if (files.length === 0) return;

  // 初始化
  let result = {};
  const ref = {};
  const regexEnemySeq = /^Enemy_.*?(\d+)_\d+\.json$/;
  const balanceMap = { BOSS: 'Boss', 菁英: 'Elite', 雜魚: 'Mob' };

  // 主要處理流程
  const process = async (file) => {
    try {
      // 讀取資料
      const data = await getGameJson(file, 'CombatStat');
      if (!isValidJson(data, file)) return null;

      // 擷取編號與基本ID
      const match = file.match(regexEnemySeq);
      if (!match) {
        writeLog('warn', `CombatCharacter filename "${file}" format not matched, skipped.`);
        return null;
      }
      const baseId = `${data.Name}_${match[1]}`;

      // 記錄天賦與關聯資料
      const talents = [];
      const rel = { intra: {} };
      mergeCharacterRelation(rel.intra, data.Name);

      for (const item of data.TalentItems ?? []) {
        const key = item?.Data?._name;
        if (!key) continue;
        const talentId = await queryItemId(key, REF_MAP.TALENT, 'PlayerTalentData');
        talents.push({ id: talentId, level: item.Level });
        mergeRelation(rel.intra, { Talent: [talentId] });
      }

      // 轉換數值平衡類型
      const balanceKey = removeUid(data.StatBalanceData?._name ?? '');
      const balance = balanceMap[balanceKey] ?? '';

      // 計算衍生戰鬥數值
      const computed = {
        'combat-attack': data.Sword + bankersRound(data.Stamina * 0.6) + bankersRound(data.Fist * 0.6) + data.AttackDamageAddition,
        'combat-defence': data.Defence + bankersRound(data.Strength * 0.2) + bankersRound(data.Fist * 0.6) + data.DefenceAddition,
        'combat-ultimate':
          bankersRound(data.Stamina * 1.5) +
          bankersRound(data.Disposition * 1.5) +
          bankersRound(data.Sword * 0.75) +
          bankersRound(data.Fist * 0.75) +
          bankersRound(data.MartialWeapon * 0.75) +
          bankersRound(data.Strength * 0.3),
        'combat-attack-dice': data.AttackDiceAddition,
        'combat-weapon': bankersRound(data.MartialWeapon * 0.2) + data.WeaponDamageAddition,
        'combat-weapon-dice': bankersRound(data.MartialWeapon * 0.5) + data.WeaponDiceAddition
      };

      // 組合資料
      const entry = {
        name: data.Name,
        hp: data.MaxHealth,
        sp: data.MaxStamina,
        life: data.Strength,
        stamina: data.Stamina,
        dexterity: data.Dexterity,
        'm-sword': data.Sword,
        'm-fist': data.Fist,
        'm-projectile': data.MartialWeapon,
        'poison-value': data.WeaponPoisonValue,
        'paralysis-value': data.WeaponParalyzedValue,
        'poison-resistance': data.PoisonResist,
        'paralysis-resistance': data.ParalyzedResist,
        talking: data.Talking,
        disposition: data.Disposition,
        training: data.Training,
        karma: data.Karma,
        behaviour: data.Behaviour,
        internal: data.Internal,
        'base-defence': data.Defence,
        'weapon-hit-addition': data.WeaponHitAddition,
        'weapon-addition': data.WeaponDamageAddition,
        'weapon-dice-addition': data.WeaponDiceAddition,
        'attack-addition': data.AttackDamageAddition,
        'attack-dice-addition': data.AttackDiceAddition,
        'block-dodge-addition': data.BlockDodgeAddition,
        'block-parry-addition': data.BlockParryAddition,
        'attack-parry-addition': data.AttackParryAddition,
        'ultimate-damage-rate': data.UltimateDamageRate,
        'defence-addition': data.DefenceAddition,
        actionRate: { curse: data.TalkRate, attack: data.AttackRate, weapon: data.WeaponkRate, ultimate: data.UltimateRate, block: data.BlockRate },
        balance,
        talents,
        computed,
        rel
      };

      return { file, baseId, entry };
    } catch (err) {
      writeLog('error', `Processing file "${file}" failed.`, err.stack);
      return null;
    }
  };

  // 並行讀取並依檔名順序寫入 (避免重複ID競爭與覆蓋)
  const items = await mapWithConcurrency(files, process);
  for (const item of items) {
    if (!item) continue;

    let id = `${item.baseId}_0`;
    if (id in result) {
      let seq = 1;
      while (`${item.baseId}_${seq}` in result) seq++;
      id = `${item.baseId}_${seq}`;
      writeLog('warn', `Duplicate enemy id "${item.baseId}" for "${item.file}", renamed to "${id}".`);
    }

    result[id] = item.entry;
    ref[removeExt(item.file)] = id;
  }

  result = sortKeys(result);
  writeLog('log', '"CombatCharacter" parsed successfully!');

  // 輸出結果
  if (doExport) await exportJson(result, 'combatCharacter');
  CACHE.COMBATCHARACTER = result;
  CACHE_FULFILL.COMBATCHARACTER = true;
  REF_MAP.COMBATCHARACTER = ref;
}


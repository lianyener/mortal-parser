import { CACHE } from '../../core/state.js';
import { getJsonList, getGameJson, getDataJson, isValidJson, removeUid, mapWithConcurrency, sortKeys } from '../../core/io.js';

// 建立 effectKey -> { id, level } 天賦對應表（直接讀取 PlayerTalentData，避免與 parseTalent 循環相依）
async function buildTalentSkillMap() {
  const files = await getJsonList('PlayerTalentData');
  const map = new Map();
  await mapWithConcurrency(files, async (file) => {
    const t = await getGameJson(file, 'PlayerTalentData');
    if (!isValidJson(t, file) || !t._combatSkill || !t._combatSkillKey) return;
    const maxLv = t._displayLevel ? t._maxLevel : 0;
    if (maxLv === 0) {
      map.set(t._combatSkillKey, { id: t._id, level: 0 });
    } else {
      for (let i = 1; i <= maxLv; i++) {
        map.set(`${t._combatSkillKey}_${i}`, { id: t._id, level: i });
      }
    }
  });
  return map;
}

// 建立簡易用詞渲染器（供 ref 摘要呈現可讀中文）
function createTokenRenderer(termDict) {
  const lookup = (keyPath) => {
    const parts = keyPath.split('.');
    let cur = termDict;
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[p];
    }
    if (cur && typeof cur === 'object' && '_' in cur) return cur._;
    return typeof cur === 'string' ? cur : undefined;
  };

  const render = (text, depth = 0) => {
    if (depth > 6 || typeof text !== 'string') return text ?? '';
    return text.replace(/\[\*([^\[\]\*]+)\*\]/g, (m, inner) => {
      const [rawKey, ...args] = inner.split(',');
      const key = rawKey.trim();
      let val = lookup(key);
      if (val === undefined) {
        if (args[0]) return args[0].trim();
        if (key.startsWith('Flag.')) return key.slice(5);
        return key.split('.').pop();
      }
      // 比照前端 createAppTranslator：含 '.' 的參數先進行巢狀翻譯，否則保留原字串
      args.forEach((rawArg, i) => {
        const trimmed = rawArg.trim();
        let resolved = trimmed;
        if (trimmed.includes('.')) {
          const argVal = lookup(trimmed);
          if (argVal !== undefined) resolved = render(argVal, depth + 1);
        }
        val = val.replaceAll(`{${i}}`, resolved);
      });
      return render(val, depth + 1);
    });
  };

  return render;
}

// 將 logic content 樹壓成單行精簡摘要（支援渲染成中文或保留 [*...*] 詞語參照）
function summarizeContent(nodes, render, { phaseLeft = '[', phaseRight = ']', condJoin = '且' } = {}) {
  const parts = [];
  const cleanCond = (raw) => {
    const label = render(raw).replace(/\[%|%\]/g, '').trim();
    return label === '1' || label === '是' || label === '[*Custom.True*]' ? '' : label;
  };
  const joinCond = (a, b) => (a && b ? `${a}${condJoin}${b}` : a || b);
  const walk = (list, condPrefix = '') => {
    for (const n of list ?? []) {
      if (n.form === 'effect') {
        const txt = render(n.text);
        parts.push(condPrefix ? `${condPrefix}→${txt}` : txt);
      } else if (n.form === 'branch') {
        for (const b of n.branches ?? []) {
          const label = cleanCond(b.text);
          if (n.type === 'Effect') {
            const subParts = [];
            const collectSub = (subList, subCond = '') => {
              for (const s of subList ?? []) {
                if (s.form === 'effect') {
                  const t = render(s.text);
                  subParts.push(subCond ? `${subCond}→${t}` : t);
                } else if (s.form === 'branch') {
                  for (const sb of s.branches ?? []) {
                    const sLabel = cleanCond(sb.text);
                    collectSub(sb.content, joinCond(subCond, sLabel));
                  }
                }
              }
            };
            collectSub(b.content);
            if (subParts.length > 0) parts.push(`${phaseLeft}${label}${phaseRight} ${subParts.join('；')}`);
          } else {
            walk(b.content, joinCond(condPrefix, label));
          }
        }
      }
    }
  };
  walk(nodes);
  return parts.join(' | ');
}

// 從檔名解析中文名稱與等級（如 T002_勇者模式_01 -> { baseName: '勇者模式', level: 1 }）
function parseFileNameInfo(fileStem, id, allIds) {
  // 去掉開頭英文數字代碼（如 A0008_、S161_、C939_）
  const withoutPrefix = fileStem.replace(/^[A-Za-z0-9]+_/, '');
  // 去掉尾端純數字分段（如 _01、_01_01）
  const baseName = withoutPrefix.replace(/(?:_\d+)+$/, '');
  const lvMatch = id.match(/^(.+)_(\d+)$/);
  let level = 0;
  if (lvMatch) {
    const prefix = lvMatch[1];
    // 同前綴有兩個以上數字子項時視為等級（如 T002_1、T002_2 -> Lv1、Lv2）
    const siblingCount = [...allIds].filter((k) => k.startsWith(`${prefix}_`) && /^\d+$/.test(k.slice(prefix.length + 1))).length;
    if (siblingCount >= 2) level = Number(lvMatch[2]);
  }
  return { baseName: baseName || id, level };
}

// 產出缺少 Name 或 Desc 的決鬥效果命名草稿 (effectName.json)
export async function buildEffectNameDraft({ rawList, logicResult, directPostEffects, metaIndex }) {
  const [existingDraft, termCustom, termJson, flagCustom, talentBySkill] = await Promise.all([
    getDataJson('effectName'),
    getDataJson('termCustom'),
    getDataJson('term', ''),
    getDataJson('flagCustom'),
    buildTalentSkillMap()
  ]);

  const allNames = { ...(termJson?.CombatSkill?.Name ?? {}), ...(CACHE.TERM.COMBAT_SKILL ?? {}), ...(termCustom?.CombatSkill?.Name ?? {}) };
  const allDescs = { ...(termJson?.CombatSkill?.Desc ?? {}), ...(CACHE.TERM.COMBAT_SKILL_DESC ?? {}), ...(termCustom?.CombatSkill?.Desc ?? {}) };
  const allTalentNames = { ...(termJson?.PlayerTalent?.Name ?? {}), ...(CACHE.TERM.TALENT_NAME ?? {}) };
  const allTalentDescs = { ...(termJson?.PlayerTalent?.Desc ?? {}), ...(CACHE.TERM.TALENT_DESC ?? {}) };
  const allIds = new Set(Object.keys(logicResult));

  // 建立渲染用詞表（合併 term、termCustom 與 flagCustom）
  const mergedDict = {};
  for (const src of [termJson, termCustom]) {
    for (const [k, v] of Object.entries(src ?? {})) {
      mergedDict[k] = typeof v === 'object' && v !== null ? { ...(mergedDict[k] ?? {}), ...v } : v;
    }
  }
  mergedDict.CombatSkill = {
    Name: allNames,
    Desc: allDescs
  };
  mergedDict.Flag = { ...(mergedDict.Flag ?? {}) };
  for (const [key, item] of Object.entries(flagCustom ?? {})) {
    const first = item?.data?.[0];
    mergedDict.Flag[key] = { _: first?.name || key, Desc: first?.desc };
    item?.data?.forEach((flagData, index) => {
      mergedDict.Flag[key][index] = { _: flagData?.name || key, Desc: flagData?.desc, ...(flagData?.value ?? {}) };
    });
  }
  const render = createTokenRenderer(mergedDict);

  const nameDraft = {};

  for (const { file, data } of rawList) {
    const id = data._key;
    const hasName = Boolean(allNames[id]);
    const hasDesc = Boolean(allDescs[id]);
    if (hasName && hasDesc) continue;

    const fileStem = removeUid(file);
    const prev = existingDraft?.[id] ?? {};
    const logicItem = logicResult[id];
    const directChildren = directPostEffects.get(id) ?? [];

    // 依優先級推導建議名稱與描述（oriDesc 全採詞語參照；命中規則時精簡呈現，行為摘要補充在 ref）
    const hidePrefix = data._show ? '' : '[*EffectText.HiddenEffect*] ';
    const isPermanent = data._type === '常駐' || data._rounds < 0;
    const isResident = data._type === '常駐';
    const behaviorSummary = summarizeContent(logicItem?.content, render);
    const flattenDesc = (s) => (s ?? '').replace(/([，。、：；！？\]】])\r?\n+/g, '$1').replace(/\r?\n+/g, ' ').trim();
    const effectRefToken = (eid) => {
      const m = metaIndex.byKey.get(eid);
      return m ? `[*Label.${m.state},${eid}*]` : `[*CombatSkill.Name.${eid}*]`;
    };

    let suggestedName = '';
    let suggestedDesc = '';
    let sourceRef = '';
    let linkedDescRef = '';

    const sub1 = `${id}_1`;
    const talent = talentBySkill.get(id);
    // 篩選同為 Buff/Support 的直接子狀態（排除套在對方身上的 Debuff，如 D005/D012）
    const buffChild = directChildren.find((cid) => {
      const m = metaIndex.byKey.get(cid);
      return m && m.state !== 'Debuff' && allNames[cid];
    });
    const parentId = id.includes('_') ? id.replace(/_\d+$/, '') : '';

    if (allNames[sub1]) {
      // Tier 1: 直接子狀態 {id}_1
      const subName = allNames[sub1];
      suggestedName = `[*CombatSkill.Name.${sub1}*]`;
      sourceRef = `參照子狀態 ${sub1}(${subName})`;
      if (allDescs[sub1]) linkedDescRef = `關聯原文:${flattenDesc(allDescs[sub1])}`;
      const suffix = directChildren.includes(sub1)
        ? (isPermanent ? '[*EffectText.ResidentTrigger*]' : '[*EffectText.Trigger*]')
        : (isResident ? '[*EffectText.ResidentEffect*]' : '[*EffectText.EffectOf*]');
      suggestedDesc = `${hidePrefix}${effectRefToken(sub1)}${suffix}`;
    } else if (talent) {
      // Tier 2: 對應天賦 PlayerTalentData
      const lvText = talent.level > 0 ? `Lv${talent.level}` : '';
      const talentBaseName = allTalentNames[talent.id] ?? '';
      suggestedName = `[*PlayerTalent.Name.${talent.id}*]${lvText}`;
      sourceRef = `對應天賦 ${talent.id}(${talentBaseName}${lvText ? ' ' + lvText : ''})`;
      if (allTalentDescs[talent.id]) linkedDescRef = `天賦原文:${flattenDesc(allTalentDescs[talent.id])}`;
      const suffix = buffChild
        ? (isPermanent ? '[*EffectText.ResidentTrigger*]' : '[*EffectText.Trigger*]')
        : (isResident ? '[*EffectText.ResidentEffect*]' : '[*EffectText.EffectOf*]');
      suggestedDesc = `${hidePrefix}[*Label.Talent,${talent.id}*]${lvText}${suffix}`;
    } else if (buffChild) {
      // Tier 3: 觸發之自身 Buff 子狀態
      const childName = allNames[buffChild];
      suggestedName = `[*CombatSkill.Name.${buffChild}*]`;
      sourceRef = `觸發狀態 ${buffChild}(${childName})`;
      if (allDescs[buffChild]) linkedDescRef = `關聯原文:${flattenDesc(allDescs[buffChild])}`;
      const suffix = isPermanent ? '[*EffectText.ResidentTrigger*]' : '[*EffectText.Trigger*]';
      suggestedDesc = `${hidePrefix}${effectRefToken(buffChild)}${suffix}`;
    } else if (parentId && allNames[parentId]) {
      // Tier 4: 同前綴父狀態（如 S161_1 -> S161、C939_1_1 -> C939_1）
      const parentName = allNames[parentId];
      suggestedName = `[*CombatSkill.Name.${parentId}*]`;
      sourceRef = `參照父狀態 ${parentId}(${parentName})`;
      if (allDescs[parentId]) linkedDescRef = `父狀態原文:${flattenDesc(allDescs[parentId])}`;
      const isSpawnedByParent = (directPostEffects.get(parentId) ?? []).includes(id);
      const suffix = isSpawnedByParent ? '[*EffectText.SubEffect*]' : '[*EffectText.DerivedEffect*]';
      suggestedDesc = `${hidePrefix}${effectRefToken(parentId)}${suffix}`;
    } else {
      // Tier 5: 檔名中文解析（無關聯規則，以詞語參照行為摘要作為 oriDesc）
      const { baseName, level } = parseFileNameInfo(fileStem, id, allIds);
      suggestedName = level > 0 ? `${baseName}Lv${level}` : baseName;
      sourceRef = '檔名解析';
      const tokenSummary = summarizeContent(logicItem?.content, (t) => t, {
        phaseLeft: '【',
        phaseRight: '】',
        condJoin: '[*Custom.And*]'
      });
      suggestedDesc = `${hidePrefix}${tokenSummary}`;
    }

    // 組合參考資訊 ref（來源、檔名、原註、狀態型別、行為摘要、關聯原文）
    const metaTag = `${data._stateType}/${data._type}${data._rounds > 0 ? `${data._rounds}回合` : ''}`;
    const rawDescTag = data._desc ? `原註:${data._desc}` : '';
    const refParts = [sourceRef, `檔名:${fileStem}`, rawDescTag, metaTag, behaviorSummary, linkedDescRef].filter(Boolean);

    nameDraft[id] = {
      ori: hasName ? allNames[id] : suggestedName,
      oriDesc: hasDesc ? allDescs[id] : suggestedDesc,
      name: prev.name ?? '',
      ref: refParts.join(' | '),
      desc: prev.desc ?? '',
      keywords: prev.keywords ?? ''
    };
  }

  return sortKeys(nameDraft);
}

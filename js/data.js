'use strict';
/* ====== 定数・データ定義 ====== */
const T = { WATER: 0, SAND: 1, GRASS: 2, FOREST: 3, HILL: 4, MOUNT: 5 };
const B = { NONE: 0, HUT: 1, HOUSE: 2, APT: 3, TOWER: 4, FARM: 5, FACTORY: 6, HOSP: 7, SHELTER: 8, MIL: 9, EXO: 10, FIRE: 11, ROAD: 12 };
const WATERLINE = 0.30;

// cap: 人口収容 / hp: 耐久 / flam: 燃えやすさ / h: 描画高さ
const BI = [];
BI[B.NONE]    = { cap: 0,   hp: 1,    flam: 0,   h: 0,  name: '空き地' };
BI[B.HUT]     = { cap: 10,  hp: 25,   flam: .95, h: 7,  name: '小屋' };
BI[B.HOUSE]   = { cap: 28,  hp: 60,   flam: .6,  h: 13, name: '住宅' };
BI[B.APT]     = { cap: 100, hp: 140,  flam: .3,  h: 28, name: '集合住宅' };
BI[B.TOWER]   = { cap: 320, hp: 260,  flam: .12, h: 58, name: '高層ビル' };
BI[B.FARM]    = { cap: 5,   hp: 20,   flam: .7,  h: 2,  name: '農地' };
BI[B.FACTORY] = { cap: 40,  hp: 120,  flam: .5,  h: 18, name: '工場' };
BI[B.HOSP]    = { cap: 50,  hp: 150,  flam: .2,  h: 24, name: '病院' };
BI[B.SHELTER] = { cap: 260, hp: 420,  flam: 0,   h: 4,  name: 'シェルター' };
BI[B.MIL]     = { cap: 60,  hp: 220,  flam: .15, h: 14, name: '軍事基地' };
BI[B.EXO]     = { cap: 80,  hp: 200,  flam: .1,  h: 40, name: '脱出施設' };
BI[B.FIRE]    = { cap: 20,  hp: 90,   flam: .1,  h: 12, name: '消防署' };
BI[B.ROAD]    = { cap: 0,   hp: 99999, flam: 0,  h: 0,  name: '道路' };

const TERRAIN_NAME = ['海', '砂浜', '草原', '森', '丘', '山'];
const TERRAIN_FUEL = [0, 0, 0.3, 1.0, 0.25, 0.05];

const CAUSES = {
  fire: ['火災', '#ff7a1a'], flood: ['洪水・海面上昇', '#3d8bff'], quake: ['地震', '#b08968'],
  lava: ['火山', '#e0301e'], meteor: ['隕石', '#ffd166'], blast: ['核爆発', '#fff3a0'],
  rad: ['放射能', '#9bff3d'], plague: ['疫病', '#b84dff'], zombie: ['ゾンビ', '#5a8f3a'],
  famine: ['飢餓・困窮', '#c9a227'], war: ['暴動・戦争', '#ff4d6d'], ufo: ['宇宙人', '#4df0ff'],
  robot: ['AI反乱', '#9aa7b5'], smite: ['天罰', '#ffffff']
};

// 災害ツール(解放はワールド番号 min から)
const TOOLS = [
  { id: 'fire', icon: '🔥', name: '山火事', cost: 12, cd: 5, mode: 'point', min: 0, desc: 'クリック地点に着火。森や木造の街は燃え広がる。' },
  { id: 'quake', icon: '🫨', name: '地震', cost: 25, cd: 14, mode: 'point', min: 0, desc: '建物を倒壊させる。火災や津波も誘発。' },
  { id: 'flood', icon: '🌊', name: '洪水・津波', cost: 30, cd: 18, mode: 'point', min: 0, desc: '周囲の低地を水没させる。高台は無事。' },
  { id: 'volcano', icon: '🌋', name: '火山噴火', cost: 50, cd: 40, mode: 'point', min: 0, desc: '山・丘を噴火させる。溶岩流と火山灰(日照低下)。' },
  { id: 'meteor', icon: '☄️', name: '隕石', cost: 30, cd: 10, mode: 'point', min: 0, desc: '小隕石を落とす。衝撃と火災。' },
  { id: 'plague', icon: '🦠', name: '疫病', cost: 40, cd: 12, mode: 'point', min: 0, desc: '感染者ゼロ号を置く。右の「ウイルス進化」で強化。' },
  { id: 'smite', icon: '⚡', name: '天罰', cost: 8, cd: 3, mode: 'point', min: 0, desc: '建物を1棟破壊し住民を殺す。脱出施設や病院を狙え。' },
  { id: 'famine', icon: '🌾', name: '作物疫病', cost: 35, cd: 60, mode: 'global', min: 1, desc: '農作物を壊滅させ、食料危機を起こす。' },
  { id: 'riot', icon: '✊', name: '扇動(暴動)', cost: 28, cd: 20, mode: 'point', min: 1, desc: '暴動と内戦を広げ、人類同士で殺し合わせる。' },
  { id: 'zombie', icon: '🧟', name: 'ゾンビ', cost: 55, cd: 30, mode: 'point', min: 1, desc: '死者を蘇らせる。噛まれた人はゾンビに。' },
  { id: 'bigmeteor', icon: '💥', name: '巨大隕石', cost: 110, cd: 60, mode: 'point', min: 1, desc: '大規模衝突。衝撃で広域壊滅し、塵が日光を遮る。' },
  { id: 'climate', icon: '🌡️', name: '気候崩壊', cost: 80, cd: 200, mode: 'global', min: 2, desc: '気温が上がり、海面上昇と凶作が長く続く。' },
  { id: 'nuke', icon: '☢️', name: '核ミサイル', cost: 70, cd: 25, mode: 'point', min: 3, desc: '核爆発。爆心地は壊滅し、放射能が残る。' },
  { id: 'nukewar', icon: '🚀', name: '核戦争', cost: 170, cd: 400, mode: 'global', min: 3, desc: '大国が互いに核を撃ち合う。主要都市を一斉攻撃。' },
  { id: 'ufo', icon: '🛸', name: 'UFO襲来', cost: 85, cd: 80, mode: 'point', min: 3, desc: '宇宙人の艦隊が出現し、人口密集地を焼き払う。' },
  { id: 'ai', icon: '🤖', name: 'AI反乱', cost: 90, cd: 150, mode: 'global', min: 3, desc: '防衛網をハッキングし、工場から殺人ロボを量産。' },
];

const TRAITS = [
  { id: 'inf', name: '感染力', desc: '広がりやすくなる', base: 30 },
  { id: 'leth', name: '致死性', desc: '感染者がより死ぬ', base: 35 },
  { id: 'res', name: '薬剤耐性', desc: '治療薬の開発を遅らせ、進捗を後退させる', base: 40 },
  { id: 'stealth', name: '潜伏性', desc: '発見が遅れ、警戒されにくい', base: 30 },
];

const META = [
  { id: 'pow', name: '破壊の才能', desc: '災害の威力 +12% / Lv', max: 5 },
  { id: 'dp', name: '終末の資金', desc: '獲得DP +15% / Lv', max: 5 },
  { id: 'cd', name: '迅速な災厄', desc: 'クールダウン -8% / Lv', max: 5 },
  { id: 'start', name: '潤沢な初期資金', desc: '開始時DP +40 / Lv', max: 5 },
];

// 世界設定
const WORLDS = [
  {
    name: '石器の谷', dpScale: 0.6, villages: 6, era: '石器時代', year: -10000, size: 36, seed: 7, dispPop: 2400, cities: 3, cityR: 4,
    tiers: [B.HUT], roads: false, init: { hosp: 0, mil: 0, fire: 0, shelter: 0, fact: 0 },
    tech: { research: 0, fire: 0.25, mil: 0, shelterMax: 0, meteorDef: 0, missileDef: 0, quar: 0, travel: 0.12, melee: 0.01, eco: 0.35, ufoDef: 0 },
    names: { exo: '丸木舟の港', hosp: '呪術師の祠', mil: '戦士の砦', fire: '水汲み場' }, exoName: '丸木舟で海を渡る計画', exoRate: 0.035,
    intro: '火を使い、石を削り、人類はまだ谷に身を寄せ合っている。数千人の小さな部族——だが彼らは丸木舟で新天地へ旅立つ準備を始めている。',
    hint: 'まずは火と洪水で。疫病はゆっくり広がるが、治療法は存在しない。',
  },
  {
    name: '中世の王国', dpScale: 0.7, villages: 8, era: '中世', year: 1250, size: 40, seed: 21, dispPop: 3200000, cities: 4, cityR: 5,
    tiers: [B.HUT, B.HOUSE], roads: true, init: { hosp: 1, mil: 1, fire: 0, shelter: 0, fact: 0 },
    tech: { research: 0.02, fire: 0.35, mil: 0.5, shelterMax: 0, meteorDef: 0, missileDef: 0, quar: 0.2, travel: 0.35, melee: 0.03, eco: 0.5, ufoDef: 0 },
    names: { exo: '大船団の港', hosp: '教会', mil: '城塞', fire: '消防隊' }, exoName: '大船団で新大陸へ', exoRate: 0.04,
    intro: '城壁と教会の時代。人々は祈り、薬草を煎じ、騎士が街を守る。だが王は大船団を組んで新大陸へ逃れようとしている。',
    hint: '黒死病の時代。ゾンビと暴動で人間同士を疑心暗鬼にさせよう。',
  },
  {
    name: '蒸気の都', dpScale: 0.85, villages: 8, era: '産業革命', year: 1860, size: 44, seed: 33, dispPop: 1200000000, cities: 5, cityR: 5,
    tiers: [B.HOUSE, B.APT], roads: true, init: { hosp: 1, mil: 1, fire: 1, shelter: 0, fact: 4 },
    tech: { research: 0.1, fire: 0.7, mil: 0.9, shelterMax: 4, meteorDef: 0, missileDef: 0, quar: 0.45, travel: 0.7, melee: 0.05, eco: 0.8, ufoDef: 0 },
    names: { exo: '飛行船発着場', hosp: '病院', mil: '兵営', fire: '消防署' }, exoName: '飛行船団で空へ逃れる計画', exoRate: 0.045,
    intro: '煙突が空を黒く染め、鉄道が国々を結ぶ。病院と消防署が現れ、人類は災害に立ち向かう術を手に入れ始めた。',
    hint: '工業化は気候崩壊の好機。人口が多いほど疫病は効く。',
  },
  {
    name: '現代の大都市圏', villages: 10, era: '現代', year: 2026, size: 50, seed: 45, dispPop: 7800000000, cities: 6, cityR: 6,
    tiers: [B.HOUSE, B.APT, B.TOWER], roads: true, init: { hosp: 2, mil: 2, fire: 2, shelter: 1, fact: 4 },
    tech: { research: 0.14, fire: 1.0, mil: 1.4, shelterMax: 8, meteorDef: 0.12, missileDef: 0.1, quar: 0.7, travel: 1.0, melee: 0.05, eco: 1.0, ufoDef: 0.6 },
    names: { exo: '宇宙港', hosp: '病院', mil: '軍事基地', fire: '消防署' }, exoName: '火星移住ロケット計画', exoRate: 0.05,
    intro: '80億の人類が高層ビルに暮らす。衛星が空を監視し、ワクチンは数ヶ月で作られ、軍は核を抱える。人類は強い——だが脆い。',
    hint: '核・AI・UFOが解禁。防衛網をAIで麻痺させ、核と疫病を重ねよう。',
  },
  {
    name: '未来の星間都市', villages: 12, era: '未来', year: 2250, size: 56, seed: 57, dispPop: 12000000000, cities: 7, cityR: 6,
    tiers: [B.APT, B.TOWER], roads: true, init: { hosp: 2, mil: 2, fire: 2, shelter: 2, fact: 3 },
    tech: { research: 0.3, fire: 1.2, mil: 2.0, shelterMax: 14, meteorDef: 0.5, missileDef: 0.35, quar: 0.85, travel: 1.0, melee: 0.07, eco: 1.3, ufoDef: 1.0 },
    names: { exo: '星間方舟の港', hosp: 'ナノ医療センター', mil: '防衛要塞', fire: '消防ドローン基地' }, exoName: '星間方舟で他の星へ', exoRate: 0.055,
    intro: '最終世界。軌道上の防衛レーザーが隕石を撃ち落とし、ナノ医療が疫病を数日で潰す。人類は星の海へ逃れようとしている。これが最後の抵抗だ。',
    hint: '防衛網を先に壊せ。AIのハッキング中は隕石迎撃も治療も止まる。',
  },
];

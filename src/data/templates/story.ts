import { createProject } from '../../core/project'
import { newNode, type StoryConfig, type StoryKind, type StoryNode } from '../../core/engines/story/schema'
import { themePreset } from '../themes'

function make(type: StoryKind, id: string, name: string, text: string, x: number, y: number, next = ''): StoryNode {
  return { ...newNode(type, 0, id), name, text, x, y, next }
}

export function lanternConfig(): StoryConfig {
  const choice = make('choice', 'choice', '灯塔的讯号', '海雾压低了视线。你可以走进潮湿的机房，也可以请码头边的老船工帮忙。', 260, 130)
  choice.options = [
    { id: 'repair', label: '自行点亮灯塔', description: '爬过护栏，检查停转的齿轮。勇气 +15。', changes: { courage: 15 }, next: 'check' },
    { id: 'ask', label: '向老船工求助', description: '让熟悉潮汐的人引你绕行。勇气 +3。', changes: { courage: 3 }, next: 'check' },
  ]
  const check = make('condition', 'check', '勇气达到 10？', '', 490, 130, 'harbor')
  check.rules = [{ id: 'bright', variable: 'courage', op: '>=', value: 10, next: 'light' }]
  return { startId: 'start', variables: [{ id: 'courage', name: '勇气', initial: 0 }], nodes: [
    make('start', 'start', '潮水退去之前', '最后一班船快靠岸了，整座码头却等不到灯塔下一次转亮。', 30, 130, 'choice'),
    choice, check,
    make('ending', 'light', '归航的光', '你在轴轮上找到一枚生锈的别针。灯再一次划亮海面，迟归的船贴着光安全靠岸。', 725, 50),
    make('ending', 'harbor', '岸边的约定', '老船工领你摸过两段近岸陆地。你们点起三盏提灯，用熟悉的节奏引船回家。', 725, 230),
  ] }
}

export function lanternProduct() {
  const product = createProject('story', themePreset('archive'))
  return { ...product, config: lanternConfig(), info: { ...product.info,
    name: '雾港最后一盏灯', subtitle: '一则关于选择与归航的短篇', description: '海雾漫上旧码头。你会如何指引最后一班船靠岸？',
    opening: '入夜后，旧灯塔的光绕了半圈便停下。港口的钟仍然响着。',
    duration: '约 3 分钟 · 2 个结局', resultNote: '重新开始，试试另一条归航路线。',
  } }
}

export function adventureProduct() {
  const product = createProject('story', themePreset('kinfolk'))
  const crossing = make('choice', 'crossing', '雨水漫过路标', '送往山村的种子装在防水木盒里。前方有一条高悬的旧栈道，还有一条穿过幽深石谷的猎人小径。', 240, 140)
  crossing.options = [
    { id: 'boardwalk', label: '走高处旧栈道', description: '借栈道避开湍急积水，但木板湿滑需格外留神。路程耗时 +1，种子完好度 +5。', next: 'pavilion', changes: { time: 1, vitality: 5 } },
    { id: 'valley', label: '沿石谷穿行', description: '在嶙峋岩石间跳跃借力，路途曲折但风力较小。路程耗时 +2。', next: 'stream', changes: { time: 2 } },
  ]
  const pavilion = make('choice', 'pavilion', '山腰避雨亭的微光', '栈道中段的旧木亭里亮着一盏马灯，守林老人正烘烤草药。他看出你怀里的木盒受了潮气。', 470, 60)
  pavilion.options = [
    { id: 'warm', label: '停下用草木灰替木盒除湿', description: '花半刻钟封好蜂蜡。路程耗时 +1，种子完好度 +15。', next: 'scene', changes: { time: 1, vitality: 15 } },
    { id: 'hurry', label: '向老人借一柄油纸伞直接赶路', description: '不耽误脚程，趁夜色穿过竹林。', next: 'scene', changes: { vitality: 5 } },
  ]
  const stream = make('choice', 'stream', '石谷暗河的渡口', '谷底溪流暴涨淹没了跳石。不远处有一棵横跨溪面的古松树干，岸边也停着一只无人竹筏。', 470, 240)
  stream.options = [
    { id: 'pine', label: '护紧木盒走古松独木桥', description: '步伐轻快通过。种子完好度 +10。', next: 'check-vitality', changes: { vitality: 10 } },
    { id: 'raft', label: '撑竹筏顺浅滩渡河', description: '水流湍急溅湿了包裹，但发现了河湾野生菌群。路程耗时 +1。', next: 'valley-ending', changes: { time: 1 } },
  ]
  const scene = make('scene', 'scene', '护栏边的接应灯火', '栈道尽头有人提着风灯久候，是村里常来修木桥的匠人。他接过你的行囊，引你快步走向山坳里的苗圃。', 700, 60, 'check-vitality')
  const check = make('condition', 'check-vitality', '种子完好度达到 95？', '', 700, 160, 'boardwalk-ending')
  check.rules = [{ id: 'prime', variable: 'vitality', op: '>=', value: 95, next: 'golden-ending' }]

  const nodes = [
    make('start', 'start', '山里的来信', '村里的苗圃今年缺种，你答应在明早以前把珍贵的云杉与草药木盒送到。', 20, 140, 'crossing'),
    crossing, pavilion, stream, scene, check,
    make('ending', 'golden-ending', '破晓的新芽', '蜂蜡封存的木盒滴水未进。天光微亮时，老匠人与全村人在温棚里播下饱满的良种，今春的山谷将迎来最繁茂的林海。', 930, 30),
    make('ending', 'boardwalk-ending', '灯下交接', '你在夜里平安抵达苗圃。邻居把最先要播的种子挑出来，请你一起在空苗床上划出新的一行。', 930, 150),
    make('ending', 'valley-ending', '沿谷迎晨', '清晨雾散时你走出石谷，恰好赶上村里的第一声钟。大家在门口晾开湿衣，后来这条水路也成了运种的新路线。', 930, 270),
  ]
  return {
    ...product,
    config: {
      startId: 'start',
      nodes,
      variables: [
        { id: 'time', name: '路程耗时', initial: 0 },
        { id: 'vitality', name: '种子完好度', initial: 80 },
      ],
    },
    info: {
      ...product.info,
      name: '送往山谷的种子',
      subtitle: '一只防水木盒，两条夜雨山路与三个黎明',
      description: '暴雨之后，通往山村的旧路涨了水。你要带着一盒种子，在天亮前抵达苗圃。',
      opening: '雨点敲打着背囊上的桐油布，远山雾气弥漫，怀里的木盒还带着下山时的余温。',
      duration: '约 3 分钟 · 3 个结局',
      resultNote: '重新开始，尝试不同的山路与护种抉择。',
    },
  }
}

export function cyberMysteryProduct() {
  const product = createProject('story', themePreset('tarot'))
  const enter = make('choice', 'inspect', '柜台上的棱镜胶卷', '来客披着滴水的深灰斗篷，将一枚闪烁幽蓝微光的记忆棱镜推到天平中央：「我想赎回三年前雨夜被当掉的那十分钟。」', 250, 150)
  enter.options = [
    { id: 'decode', label: '接入星盘读取棱镜表层索引', description: '用精神力强行共鸣。碎片线索 +20，心神稳固 -10。', next: 'vault', changes: { clue: 20, sanity: -10 } },
    { id: 'question', label: '先观察对方袖口的铜怀表印记', description: '不动声色套取来客身份。碎片线索 +10，心神稳固 +10。', next: 'vault', changes: { clue: 10, sanity: 10 } },
  ]
  const vault = make('choice', 'vault', '暗阁深处的双生匣', '你转身步入挂满风铃的暗阁，编号「零柒」的丝绒匣里竟然并排放着两枚一模一样的记忆晶片——一枚贴着朱砂封条，一枚刻着白鸦。', 490, 150)
  vault.options = [
    { id: 'crimson', label: '开启朱砂封条的禁忌晶片', description: '直面被抹去的真相核心。碎片线索 +25，心神稳固 -15。', next: 'mirror', changes: { clue: 25, sanity: -15 } },
    { id: 'raven', label: '取出白鸦印记的备份晶片', description: '以稳妥方式还原当年契约。碎片线索 +10，心神稳固 +5。', next: 'mirror', changes: { clue: 10, sanity: 5 } },
  ]
  const mirror = make('scene', 'mirror', '铜镜里的倒影重叠', '当晶片嵌入放映底座，光雾在当铺中央凝结成三年前的人影——那个在雨夜签下典当契约的人，面容竟与你自己一模一样。', 710, 150, 'judge')
  const judge = make('condition', 'judge', '核验线索与心神阈值', '', 910, 150, 'ending-keeper')
  judge.rules = [
    { id: 'truth', variable: 'clue', op: '>=', value: 50, next: 'ending-truth' },
    { id: 'calm', variable: 'sanity', op: '>=', value: 85, next: 'ending-peace' },
  ]

  const nodes = [
    make('start', 'start', '子夜钟声与第零号当铺', '老街午夜十二点的钟声敲响时，只有遗忘过重要之物的人，才能推开这扇镶着星象铜环的门。', 20, 150, 'inspect'),
    enter, vault, mirror, judge,
    make('ending', 'ending-truth', '破镜重圆的守夜人', '你拼齐了所有被封印的碎片：原来当年为了封印失控的时隙，你亲手将搭档的记忆分装保存。斗篷客摘下兜帽，久违的故友终于重逢。', 1120, 30),
    make('ending', 'ending-peace', '温柔的善意谎言', '你守住了平稳的心神，将那段充满悲伤的过往留在了暗阁，只把一缕温暖的旧日幻影交给来客。对方释然微笑，推门步入黎明。', 1120, 150),
    make('ending', 'ending-keeper', '永夜当铺的契约回环', '钟摆重新归于寂静。你合上账册，在微光中继续擦拭那枚棱镜，等待下一个雨夜再次有人叩响门环。', 1120, 270),
  ]

  return {
    ...product,
    config: {
      startId: 'start',
      nodes,
      variables: [
        { id: 'clue', name: '碎片线索', initial: 10 },
        { id: 'sanity', name: '心神稳固', initial: 70 },
      ],
    },
    info: {
      ...product.info,
      name: '记忆当铺的午夜来客',
      subtitle: '用一段不愿记起的往事，交换一个被隐藏的真相',
      description: '在只对遗忘者开放的神秘当铺里，一位神秘来客要求赎回三年前的雨夜记忆。你的每次鉴定都将改写结局。',
      opening: '铜铃轻响，雨水顺着来客的伞尖滴落在古老的星象地砖上。',
      duration: '约 3 分钟 · 3 个结局',
      resultNote: '不同线索收集度与心神稳固值将解锁截然不同的真相。',
    },
  }
}

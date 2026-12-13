import { createProject } from '../../core/project'
import { newResult, newQuestion } from '../../services/products'
import { asQuiz } from '../../core/engines/registry'
import { themePreset } from '../themes'

type DimSpec = { id: string; name: string; description: string }
type OptionSpec = { text: string; description?: string; scores: Record<string, number> }
type QuestionSpec = { title: string; description?: string; options: OptionSpec[] }
type ResultSpec = {
  name: string; subtitle: string; era?: string; identity?: string; occupation?: string; traits?: string
  story: string; wish?: string; mapping: string; keywords: string[]; profile: Record<string, number>; weights?: Record<string, number>
}
type QuizTemplateSpec = {
  title: string; subtitle: string; description: string; opening: string; duration: string; theme: string
  labels?: Partial<{ era: string; identity: string; occupation: string; traits: string; story: string; wish: string; mapping: string }>
  dimensions: DimSpec[]; questions: QuestionSpec[]; results: ResultSpec[]
}

function buildQuizTemplate(spec: QuizTemplateSpec) {
  const project = createProject('quiz', themePreset(spec.theme))
  const config = {
    ...project.config,
    dimensions: spec.dimensions,
    reportLabels: {
      ...project.config.reportLabels,
      era: '能量场域',
      identity: '核心角色',
      occupation: '最佳拍档',
      traits: '特质标签',
      story: '深度解读',
      wish: '潜在盲区',
      mapping: '行动指南',
      ...spec.labels,
    },
  }
  const quiz = asQuiz({ ...project, config })
  config.questions = spec.questions.map((q, index) => {
    const base = newQuestion(quiz)
    return {
      ...base,
      id: 'q' + (index + 1),
      title: q.title,
      description: q.description ?? '',
      options: q.options.map((opt, optIdx) => ({
        id: String.fromCharCode(97 + optIdx),
        text: opt.text,
        description: opt.description ?? '',
        image: '',
        scores: { ...Object.fromEntries(spec.dimensions.map(d => [d.id, 0])), ...opt.scores },
      })),
    }
  })
  config.results = spec.results.map((r, index) => {
    const base = newResult(quiz)
    const defaultWeights = Object.fromEntries(spec.dimensions.map(d => [d.id, 1]))
    return {
      ...base,
      id: 'r' + (index + 1),
      name: r.name,
      subtitle: r.subtitle,
      era: r.era ?? '',
      identity: r.identity ?? '',
      occupation: r.occupation ?? '',
      traits: r.traits ?? '',
      story: r.story,
      wish: r.wish ?? '',
      mapping: r.mapping,
      keywords: r.keywords,
      profile: r.profile,
      weights: { ...defaultWeights, ...r.weights },
    }
  })
  return {
    ...project,
    config,
    info: {
      ...project.info,
      name: spec.title,
      subtitle: spec.subtitle,
      description: spec.description,
      opening: spec.opening,
      duration: spec.duration,
      instructions: '每道题请选择最符合你真实第一反应的一项。提交前可随时返回修改。',
      resultNote: '你可以将结果保存为长图海报，记录当下的状态切面。',
      disclaimer: '本测评基于日常行为偏好提供自我观察视角，仅供娱乐与启发。',
    },
  }
}

export function personalityProduct() {
  return buildQuizTemplate({
    title: '社交充电方式',
    subtitle: '热闹过后，什么最能帮你找回内心的秩序与能量？',
    theme: 'editorial',
    duration: '约 3 分钟',
    description: '从独处留白、深度对话到临时决定的微习惯，测量你在「外向联结」「心流专注」与「秩序规划」三个维度的能量恢复光谱。',
    opening: '忙碌的一周终于按下暂停键，接下来的时间完全由你支配。回想最近几次让你感到「真正缓过劲来」的时刻。',
    dimensions: [
      { id: 'social', name: '外部联结度', description: '从人群互动与思想碰撞中获取活力的倾向。' },
      { id: 'focus', name: '沉浸内省度', description: '通过独处、深度思考与感官留白恢复能量的倾向。' },
      { id: 'rhythm', name: '即兴松弛度', description: '面对变化时随遇而安、享受无计划探索的弹性。' },
    ],
    questions: [
      {
        title: '周末突然空出整个下午，你的第一反应是怎样度过？',
        description: '不需要考虑工作与家务，完全按当下的心情选择。',
        options: [
          { text: '约一两位聊得来的朋友去逛新展或喝咖啡', description: '在轻松的交谈中把积攒的分享欲释放出来', scores: { social: 2, focus: 0, rhythm: 1 } },
          { text: '关掉消息提醒，窝在熟悉的空间看书或听歌', description: '把外界声音调至静音，独自待满几个小时', scores: { social: 0, focus: 2, rhythm: 0 } },
          { text: '不设目的地出门散步，走到哪算哪', description: '钻进没去过的小巷或书店，看偶遇的风景', scores: { social: 1, focus: 1, rhythm: 2 } },
        ],
      },
      {
        title: '团队或朋友讨论一件新计划时，你通常扮演什么角色？',
        options: [
          { text: '边聊边抛点子，用热情把大家的情绪带动起来', scores: { social: 2, focus: 0, rhythm: 2 } },
          { text: '先安静听完一轮，在脑海里理清脉络后再给建议', scores: { social: 0, focus: 2, rhythm: 0 } },
          { text: '负责捕捉大家没注意到的趣味细节，随时补充灵感', scores: { social: 1, focus: 1, rhythm: 2 } },
        ],
      },
      {
        title: '旅行第一天的晚餐结束后，你最舒服的收尾方式是？',
        options: [
          { text: '和旅伴沿着晚风再逛一条夜市街，边走边聊', scores: { social: 2, focus: 0, rhythm: 1 } },
          { text: '提早回房间泡澡或整理照片，享受安静的独处时间', scores: { social: 0, focus: 2, rhythm: 0 } },
          { text: '自己戴上耳机去海边或露台吹吹风，放空大脑', scores: { social: 0, focus: 1, rhythm: 2 } },
        ],
      },
      {
        title: '碰到一个拿不定主意的决定时，你更习惯怎么梳理？',
        options: [
          { text: '找信任的人完整聊一遍，在对话中听清自己的想法', scores: { social: 2, focus: 0, rhythm: 1 } },
          { text: '打开备忘录或纸笔，列出利弊清单独自权衡', scores: { social: 0, focus: 2, rhythm: 0 } },
          { text: '先放一放去睡一觉或散个步，相信直觉给出的答案', scores: { social: 1, focus: 1, rhythm: 2 } },
        ],
      },
      {
        title: '连续高强度工作三天后，哪种场景最能让你瞬间回血？',
        options: [
          { text: '一场不用动脑、充满笑声的熟人聚餐或桌游局', scores: { social: 2, focus: 0, rhythm: 1 } },
          { text: '拼乐高、做料理、写手账等双手忙碌而大脑安静的事', scores: { social: 0, focus: 2, rhythm: 0 } },
          { text: '临时买张票去邻近城市或郊外待半天，换个空气', scores: { social: 1, focus: 0, rhythm: 2 } },
        ],
      },
      {
        title: '在社交场合认识新朋友时，你的舒适区在哪里？',
        options: [
          { text: '主动破冰找共同话题，很快能和全场聊成一片', scores: { social: 2, focus: 0, rhythm: 1 } },
          { text: '和角落里气场相合的一两个人进行深入的一对一交谈', scores: { social: 0, focus: 2, rhythm: 0 } },
          { text: '看现场氛围决定，有感兴趣的话题就加入，累了就旁观', scores: { social: 1, focus: 1, rhythm: 2 } },
        ],
      },
    ],
    results: [
      {
        name: '静屿漫游者',
        subtitle: '给自己留一座不被打扰的安静岛屿',
        era: '深夜书房 · 雨后窗台',
        identity: '内省型深潜充电者',
        occupation: '温和的倾听者与共鸣伙伴',
        traits: '敏锐 · 边界感清晰 · 精神富足',
        story: '你的能量核心建立在「内部秩序」之上。热闹的社交对你而言不是不能参与，而是需要消耗额外的注意力去接收外界情绪。只有当房门关上、感官刺激降到最低时，你才能把白天散落的思绪重新归位。',
        wish: '有时会因为不好意思拒绝临时邀约而陷入隐形内耗。',
        mapping: '每次大型聚会或高密度会议后，强制为自己预留至少 90 分钟的「无日程空白期」。',
        keywords: ['独处留白', '深度心流', '精神岛屿', '低噪生活'],
        profile: { social: 15, focus: 90, rhythm: 25 },
      },
      {
        name: '篝火共鸣家',
        subtitle: '在真实的对话与笑声中重燃生命力',
        era: '街角酒馆 · 露营篝火旁',
        identity: '联结型社交发电站',
        occupation: '善于倾听也能接梗的行动派',
        traits: '热忱 · 感染力强 · 擅长破冰',
        story: '人际间的真实流动是你最好的充电宝。一个人闷太久反而会让你觉得思维停滞。只要和同频的伙伴坐下来交换近况、碰撞点子，你就能在说话与倾听的过程中迅速找回掌控感与方向感。',
        wish: '独处时容易无意识刷手机来填补安静，忽略了深层疲惫。',
        mapping: '建立一份「低消耗好友名单」，疲惫时优先约无需寒暄的熟人散步或吃顿便饭。',
        keywords: ['同频共振', '对话回血', '鲜活联结', '气氛火种'],
        profile: { social: 90, focus: 20, rhythm: 65 },
      },
      {
        name: '旷野追风者',
        subtitle: '打破既定轨道，用新鲜感冲刷疲惫',
        era: '傍晚天台 · 陌生街巷',
        identity: '自由型感官探索者',
        occupation: '随叫随到的灵感旅伴',
        traits: '松弛 · 好奇心旺盛 · 拒绝死板',
        story: '真正消耗你的从来不是社交或独处本身，而是「一成不变的重复感」。当生活变成按部就班的流水线，你的能量就会迅速见底；而一次临时的改道、一场说走就走的短途漫游，就能让你满血复活。',
        wish: '在压力大时容易通过冲动消费或熬夜来寻找掌控感。',
        mapping: '每周在日程表里留出半天「盲盒时间」，去一个从未下过车的地铁站或新开的小店。',
        keywords: ['即兴漫游', '反套路', '感官刷新', '自由呼吸'],
        profile: { social: 55, focus: 45, rhythm: 95 },
      },
      {
        name: '潮汐平衡师',
        subtitle: '在热闹与安静之间自由切换呼吸节奏',
        era: '午后咖啡馆 · 城市绿道',
        identity: '双栖型能量调节者',
        occupation: '既能并肩作战也能彼此留白的人',
        traits: '通透 · 适应力强 · 进退自如',
        story: '你拥有难得的「潮汐式能量系统」——既能享受聚光灯下的思想交锋，也能在散场后迅速切换回独处频道。你很清楚自己什么时候需要人群的温度，什么时候需要退回壳里静静消化。',
        wish: '偶尔会因为照顾所有人的节奏，而把自己的真实需求排在最后。',
        mapping: '顺应自己的能量潮汐：状态饱满时大胆社交，电量低于 30% 时坦然开启勿扰模式。',
        keywords: ['潮汐节律', '动静皆宜', '高维平衡', '温柔坚定'],
        profile: { social: 65, focus: 80, rhythm: 60 },
      },
    ],
  })
}

export function relationshipProduct() {
  return buildQuizTemplate({
    title: '亲密关系沟通节奏',
    subtitle: '同一份在乎，藏在不同的开口时机与回应方式里',
    theme: 'botanical',
    duration: '约 3 分钟',
    labels: {
      era: '关系底色',
      identity: '沟通人格',
      occupation: '互补伴侣',
      traits: '爱的语言',
      story: '关系画像解读',
      wish: '容易踩中的误区',
      mapping: '升温练习建议',
    },
    description: '围绕临时改约、情绪摩擦、日常道谢与未来规划等真实片段，看清你在亲密关系中的「即时倾诉欲」「安全边界感」与「行动表达力」。',
    opening: '想起一段你很珍惜的关系。当计划突然被打乱，或者一条消息迟迟没有回复时，你内心的第一反应通常是什么？',
    dimensions: [
      { id: 'direct', name: '即时沟通欲', description: '第一时间把感受摊开、通过对话化解不确定性的倾向。' },
      { id: 'space', name: '缓冲边界感', description: '在情绪波动时先退后一步、消化好再开口的自我保护需求。' },
      { id: 'action', name: '行动治愈力', description: '比起甜言蜜语，更习惯用具体照料与实际行动表达爱意。' },
    ],
    questions: [
      {
        title: '对方因为临时加班取消了期待已久的约会，你先想做什么？',
        options: [
          { text: '直接表达失落，并和对方马上敲定下一次补上的时间', scores: { direct: 2, space: 0, action: 1 } },
          { text: '嘴上说没关系，但需要自己安静待一会儿消化失落感', scores: { direct: 0, space: 2, action: 0 } },
          { text: '给对方点一份热饮或夜宵外卖，等忙完再聊', scores: { direct: 0, space: 1, action: 2 } },
        ],
      },
      {
        title: '你们在微信消息里产生了小误会，气氛有点僵，你会怎么处理？',
        options: [
          { text: '立刻打语音或约见面，今天之内把心结聊透', scores: { direct: 2, space: 0, action: 0 } },
          { text: '先把手机放一边冷静几小时，整理成一段温和完整的长消息', scores: { direct: 0, space: 2, action: 0 } },
          { text: '买好对方爱吃的零食带过去，用一个拥抱或台阶先缓和气氛', scores: { direct: 1, space: 0, action: 2 } },
        ],
      },
      {
        title: '当你心里很感激对方的付出时，你最自然的表达方式是？',
        options: [
          { text: '当面认真看着对方，具体说出这件事让你有多感动', scores: { direct: 2, space: 0, action: 0 } },
          { text: '在纪念日卡片或深夜聊天时，把攒下的心意慢慢写出来', scores: { direct: 0, space: 2, action: 1 } },
          { text: '默默记下对方最近提过想要的东西，下次直接准备好惊喜', scores: { direct: 0, space: 1, action: 2 } },
        ],
      },
      {
        title: '自己工作遇到委屈、情绪低落时，你希望伴侣怎么做？',
        options: [
          { text: '停下手头的事陪我吐槽，站在我这边一起回应情绪', scores: { direct: 2, space: 0, action: 0 } },
          { text: '给我一个安静不被追问的角落，等我缓过来再主动找TA', scores: { direct: 0, space: 2, action: 0 } },
          { text: '不用多问细节，帮我把晚饭或家务接过去，陪在身边就好', scores: { direct: 0, space: 1, action: 2 } },
        ],
      },
      {
        title: '讨论下一次长假去哪里玩时，你更偏爱哪种推进方式？',
        options: [
          { text: '两个人坐在一起边看攻略边敲定，享受碰撞期待的过程', scores: { direct: 2, space: 0, action: 1 } },
          { text: '各自先列几个想去的地方，留出自由活动的独处半天', scores: { direct: 0, space: 2, action: 0 } },
          { text: '我先把机酒和路线框架查好，给出两三个稳妥方案让对方挑', scores: { direct: 0, space: 1, action: 2 } },
        ],
      },
      {
        title: '当你察觉到伴侣今天似乎有些心事重重，你会？',
        options: [
          { text: '温和但直接地问出口：「你今天是不是遇到什么烦心事了？」', scores: { direct: 2, space: 0, action: 0 } },
          { text: '不刻意戳破，保持平时的相处节奏，给对方安全感等TA开口', scores: { direct: 0, space: 2, action: 1 } },
          { text: '泡杯热茶或削好水果放在桌边，用无声的陪伴传递支持', scores: { direct: 0, space: 1, action: 2 } },
        ],
      },
    ],
    results: [
      {
        name: '沉淀型表达者',
        subtitle: '给情绪一点缓冲时间，爱意在深思后更显真诚',
        era: '静谧森林 · 慢火煲汤',
        identity: '慢热深情的安全感守护者',
        occupation: '情绪稳定、尊重个人空间的伴侣',
        traits: '克制 · 念旧 · 谋定后动',
        story: '你在关系中非常看重「情绪的准确性」。比起在气头上脱口而出伤人的话，你更习惯先退回自己的安全洞穴把情绪过滤一遍。你的冷淡从来不是不在乎，而是为了在开口时给出最负责任的回应。',
        wish: '沉默缓冲期如果缺乏预告，容易让急脾气的伴侣误以为被冷暴力。',
        mapping: '需要独处消化时，先给对方一颗定心丸：「我很在乎你，让我安静半小时理清思绪，晚点我们接着聊。」',
        keywords: ['情绪缓冲', '深思熟虑', '温柔边界', '长情陪伴'],
        profile: { direct: 15, space: 92, action: 45 },
      },
      {
        name: '同频直球派',
        subtitle: '在坦诚的对话里消除猜忌，让爱意实时抵达',
        era: '晴朗午后 · 并肩散步',
        identity: '高透明度的情感连接者',
        occupation: '愿意积极回应、不逃避沟通的伴侣',
        traits: '坦率 · 敏锐 · 拒绝隔夜仇',
        story: '你相信「沟通是通往亲密最短的桥」。无论是喜欢、想念还是小小的委屈，你都希望第一时间在两人之间流动起来。透明的反馈能让你充满安全感，而猜来猜去的暧昧或沉默则会迅速消耗你的热情。',
        wish: '急于在当下立刻解决问题时，有时会无意间压缩了对方整理思绪的空间。',
        mapping: '开口前先用一句话确认对方的状态：「我现在有点小情绪想和你聊聊，你现在方便听吗？」',
        keywords: ['坦诚直球', '实时确认', '透明安全感', '高频共鸣'],
        profile: { direct: 92, space: 15, action: 35 },
      },
      {
        name: '笃实行者派',
        subtitle: '把所有的温柔与偏爱，都藏进一日三餐的细节里',
        era: '暖光厨房 · 雨天屋檐',
        identity: '润物无声的行动派爱人',
        occupation: '能看见细节付出、懂得双向奔赴的伴侣',
        traits: '可靠 · 务实 · 细节控',
        story: '你不一定是那个最会说情话的人，但一定是暴雨天最先去接对方的那个人。在你看来，爱不是悬在半空的承诺，而是记住对方的忌口、随手拧开的瓶盖和关键时刻扛事的肩膀。',
        wish: '习惯默默付出而不说出口，有时会让需要言语肯定的伴侣感受不到你的汹涌爱意。',
        mapping: '在做完一件贴心小事后，试着多加一句口头表达：「看到这个就想到你肯定喜欢。」',
        keywords: ['细节偏爱', '行动至上', '坚实后盾', '日常浪漫'],
        profile: { direct: 30, space: 45, action: 95 },
      },
      {
        name: '暖阳共情家',
        subtitle: '既有随时接住情绪的拥抱，也有进退有度的分寸',
        era: '春日庭院 · 壁炉火光',
        identity: '高感知力的关系掌舵人',
        occupation: '同样成熟真诚、珍视共同成长的伴侣',
        traits: '包容 · 通透 · 刚柔并济',
        story: '你在亲密关系中展现出极高的成熟度——既能大方表达爱意与脆弱，也懂得在伴侣疲惫时留出呼吸的缝隙，更能用切实际的行动托底。你让一段关系既保持着热恋的温度，又拥有挚友般的松弛。',
        wish: '因为总是擅长照顾关系大局，偶尔会忽略自己也需要当一个无理取闹的小孩。',
        mapping: '偶尔卸下「懂事」的铠甲，向对方提一个具体而微小任性的要求，享受被照顾的感觉。',
        keywords: ['高维共情', '双向滋养', '松弛亲密', '温柔笃定'],
        profile: { direct: 45, space: 45, action: 55 },
      },
    ],
  })
}

export function wealthProduct() {
  return buildQuizTemplate({
    title: '搞钱天赋与副业基因测评',
    subtitle: '测测你骨子里的财富杠杆：靠认知变现、作品破圈还是资源操盘？',
    theme: 'dopamine',
    duration: '约 3 分钟',
    labels: {
      era: '主场赛道',
      identity: '搞钱人设',
      occupation: '黄金搭档',
      traits: '天赋筹码',
      story: '财富基因深度拆解',
      wish: '破局避坑指南',
      mapping: '首月副业启动清单',
    },
    description: '从商业嗅觉、内容表达、系统执行与风险博弈四个维度，拆解你最容易拿到结果的变现路径与副业杠杆模型。',
    opening: '如果现在给你一笔启动资金和每周 10 小时的自由支配时间，抛开死工资，你最想用什么方式赚到第一桶独立收入？',
    dimensions: [
      { id: 'insight', name: '商业嗅觉力', description: '发现信息差、痛点需求与底层变现逻辑的敏锐度。' },
      { id: 'creation', name: '内容感染力', description: '通过文字、审美、视频或个人IP打动人心、吸引流量的能力。' },
      { id: 'execution', name: '系统交付力', description: '把复杂想法拆解为标准化流程、稳定复利产出的硬核执行力。' },
      { id: 'leverage', name: '资源整合力', description: '连接人脉、撮合交易与借力放大商业价值的操盘天赋。' },
    ],
    questions: [
      {
        title: '刷到一个突然爆火的小红书/短视频赛道时，你的第一反应是？',
        options: [
          { text: '立刻拆解它的变现闭环：引流去哪、客单价多少、成本多高', scores: { insight: 2, creation: 0, execution: 1, leverage: 1 } },
          { text: '关注它的选题角度、视觉网感和文案钩子为什么让人想点赞', scores: { insight: 0, creation: 2, execution: 0, leverage: 0 } },
          { text: '思考如果把这套打法整理成SOP模板，能不能批量复制', scores: { insight: 1, creation: 0, execution: 2, leverage: 0 } },
          { text: '盘算身边有没有懂供应链或懂流量的朋友，可以组局一起做', scores: { insight: 1, creation: 0, execution: 0, leverage: 2 } },
        ],
      },
      {
        title: '朋友向你请教一个你很擅长的领域问题，你通常会怎么帮TA？',
        options: [
          { text: '一针见血指出核心卡点，帮TA重新定好投入产出比最高的策略', scores: { insight: 2, creation: 0, execution: 1, leverage: 0 } },
          { text: '用生动好懂的案例和金句讲清楚，顺便写成一篇干货笔记发出来', scores: { insight: 0, creation: 2, execution: 0, leverage: 1 } },
          { text: '直接发给TA一份我平时整理好的工具表、清单或操作步骤文档', scores: { insight: 0, creation: 0, execution: 2, leverage: 0 } },
          { text: '直接拉个群，把圈子里最懂这一块的专家引荐给TA对接', scores: { insight: 0, creation: 0, execution: 0, leverage: 2 } },
        ],
      },
      {
        title: '如果要在 30 天内赚到额外的 5000 元，你最倾向选择哪条路？',
        options: [
          { text: '挖掘一个冷门高需求的信息差品类，做精准低成本投放测试', scores: { insight: 2, creation: 0, execution: 1, leverage: 1 } },
          { text: '高频更新垂直自媒体账号，靠爆款内容接商单或卖美学数字产品', scores: { insight: 0, creation: 2, execution: 0, leverage: 0 } },
          { text: '接几单高确定性的专业技能交付（编程、设计、咨询、代运营）', scores: { insight: 0, creation: 0, execution: 2, leverage: 0 } },
          { text: '帮有好产品的朋友做分销或资源撮合，按成交拿高比例佣金', scores: { insight: 1, creation: 0, execution: 0, leverage: 2 } },
        ],
      },
      {
        title: '在推进一个新项目的过程中，哪件事最能让你产生成就感？',
        options: [
          { text: '别人还没看懂的时候，我已经算清账并悄悄跑通了MVP闭环', scores: { insight: 2, creation: 0, execution: 1, leverage: 0 } },
          { text: '做出的作品或内容收到大量真实用户的喜爱、转发和催更', scores: { insight: 0, creation: 2, execution: 0, leverage: 0 } },
          { text: '把原本混乱的工作流打磨成自动化、零失误的高效运转系统', scores: { insight: 0, creation: 0, execution: 2, leverage: 0 } },
          { text: '把不同背景的人攒在一起，谈成了一笔双赢的大合作', scores: { insight: 0, creation: 1, execution: 0, leverage: 2 } },
        ],
      },
      {
        title: '面对副业初期的「0 正反馈冷启动期」，你最可能靠什么撑过去？',
        options: [
          { text: '不断调整测试假设，用数据反推哪里出了问题直到跑通转化', scores: { insight: 2, creation: 0, execution: 1, leverage: 0 } },
          { text: '表达欲和审美热爱本身就能滋养我，边记录成长边等待破圈', scores: { insight: 0, creation: 2, execution: 0, leverage: 0 } },
          { text: '制定每天雷打不动的定量打卡计划，靠习惯和纪律性稳步推进', scores: { insight: 0, creation: 0, execution: 2, leverage: 0 } },
          { text: '找几个同频创业伙伴互相监督、共享渠道，借团队势能破局', scores: { insight: 0, creation: 0, execution: 0, leverage: 2 } },
        ],
      },
      {
        title: '你理想中的「被动收入 / 睡后收入」长什么样？',
        options: [
          { text: '一套精准卡位细分刚需的付费工具、测评站点或投放套利模型', scores: { insight: 2, creation: 0, execution: 1, leverage: 0 } },
          { text: '持续长尾传播的爆款课程、专栏、视觉模板或高粘性个人品牌', scores: { insight: 0, creation: 2, execution: 0, leverage: 1 } },
          { text: '一套高度标准化的数字资产库（软件插件、自动化脚本、资料库）', scores: { insight: 0, creation: 0, execution: 2, leverage: 0 } },
          { text: '入股或孵化几个靠谱的小团队，作为资源方和操盘手共享分红', scores: { insight: 1, creation: 0, execution: 0, leverage: 2 } },
        ],
      },
    ],
    results: [
      {
        name: '爆款造浪主理人',
        subtitle: '用审美与故事构建引力场，把个人影响力变成超级资产',
        era: '小红书 / 播客 / 独立数字品牌',
        identity: 'IP 内容型创作者',
        occupation: '懂流量投放与后端SOP交付的运营官',
        traits: '网感极佳 · 共情力强 · 审美在线',
        story: '你天生拥有把枯燥知识或普通体验包装成「让人一眼心动」作品的能力。在注意力稀缺的时代，你的表达欲、审美品味和人设魅力就是最稀缺的流量入口。比起闷头苦干，你更适合站在台前用内容吸引同频买家。',
        wish: '容易在单个作品的细节上过度死磕，或只顾着涨粉而忘了设计高毛利的变现产品。',
        mapping: '先确定一款单价 19–99 元的轻量数字产品（模板/手册/测评），再围绕痛点连发 10 篇种草笔记测试转化。',
        keywords: ['超级个体', '审美溢价', '内容杠杆', '爆款引力'],
        profile: { insight: 40, creation: 95, execution: 35, leverage: 50 },
      },
      {
        name: '暗线套利捕手',
        subtitle: '一眼看穿热闹背后的供需缝隙，用最小成本跑通高ROI闭环',
        era: '细分垂类电商 / 信息差服务 / 独立开发',
        identity: '策略型商业洞察家',
        occupation: '执行力强、能快速落地页面的技术或内容手',
        traits: '冷静敏锐 · 数据导向 · 极重ROI',
        story: '当大多数人还在看热闹时，你已经在算流量成本和转化率了。你对「未被满足的细分痛点」有着猎犬般的嗅觉，擅长在不显眼的角落发现高毛利的信息差生意，用最小的最小可行性产品（MVP）快速验证拿结果。',
        wish: '有时因为看得太清楚、算得太精明，反而容易在动手前毙掉太多方案而陷入分析瘫痪。',
        mapping: '挑一个你最近发现的细分痛点，限制自己在 48 小时内上线一个极简购买页或闲鱼/小红书商品链接测出第一单。',
        keywords: ['商业嗅觉', '降维套利', 'MVP闭环', '高维认知'],
        profile: { insight: 95, creation: 35, execution: 65, leverage: 45 },
      },
      {
        name: '精密复利构建师',
        subtitle: '把经验锻造成可无限复制的数字资产，靠系统赢得长期复利',
        era: '数字产品工厂 / 自动化工具 / 垂直知识库',
        identity: '产品型系统架构师',
        occupation: '擅长前端吆喝、能帮你带来流量的内容主理人',
        traits: '逻辑严密 · 交付极稳 · 长期主义',
        story: '你的核心护城河是「把非标经验标准化」。别人做一次咨询只能赚一份辛苦钱，而你擅长把解决问题的方法沉淀为模板、工具、SOP或自动化系统。一旦齿轮咬合运转起来，你的边际成本就会趋近于零。',
        wish: '容易陷入「闭门造车」的完美主义，花三个月打磨产品却不好意思开口去卖。',
        mapping: '把你手头最常被请教的一项技能封装成「一份可直接使用的新手工具包」，先卖给 10 个种子用户收集反馈。',
        keywords: ['系统复利', '数字资产', '零边际成本', '硬核交付'],
        profile: { insight: 60, creation: 30, execution: 95, leverage: 30 },
      },
      {
        name: '高维组局操盘手',
        subtitle: '不亲自下场拧螺丝，而是连接流量与产品放大十倍势能',
        era: '社群主理人 / 品牌联名 / 渠道分销撮合',
        identity: '杠杆型资源连接者',
        occupation: '手握优质产品但缺乏渠道的匠人或开发者',
        traits: '格局开阔 · 擅长破冰 · 借力打力',
        story: '你深谙「所有生意的本质都是连接」。你不需要自己从零写每一行代码或每一篇文案，你最强大的是识别谁有好货、谁有流量，并用合理的分润机制把各方攒成一个赚钱的局。人在哪里，你的商业杠杆就在哪里。',
        wish: '如果手里缺乏核心抓手或自营基本盘，纯靠撮合容易面临合作方跳单的风险。',
        mapping: '梳理你通讯录里最懂产品和最懂流量的各 3 位朋友，主动设计一个轻量联合发售方案并牵头落地。',
        keywords: ['资源杠杆', '攒局高手', '渠道操盘', '合作共赢'],
        profile: { insight: 65, creation: 55, execution: 35, leverage: 95 },
      },
    ],
  })
}

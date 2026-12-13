import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  partyKey,
  partyRoleAbilities,
  partyRoleAbilityNames,
  partySubGames,
  partyTeamNames,
  partyTeams,
  partyWinModeNames,
  partyWinModes,
  type PartyConfig,
  type PartyPrompt,
  type PartyRole,
  type PartyRoleAbility,
  type PartySubGame,
  type PartyTeam,
  type PartyWinMode,
  type TacitQuestion,
  type UndercoverPair,
} from '../../core/engines/party/schema'
import { createPartyMatch, createSeededRng, currentPrompt } from '../../core/engines/party/run'
import { Field, NumberField, Panel, SelectField } from '../fields'

type Props = { config: PartyConfig; edit: (update: (config: PartyConfig) => PartyConfig) => void }

const subGameLabels: Record<PartySubGame, string> = {
  'truth-dare': '真心话大冒险',
  undercover: '谁是卧底',
  tacit: '默契挑战',
  lottery: '随机抽签',
}

function ToolboxLinesField<T>({
  label, valueText, parse, onCommit, placeholder,
}: {
  label: string; valueText: string; parse: (text: string) => T[]; onCommit: (next: T[]) => void; placeholder?: string
}) {
  const [draft, setDraft] = useState(valueText)
  const internalRef = useRef(false)
  useEffect(() => {
    if (internalRef.current) {
      internalRef.current = false
      return
    }
    setDraft(valueText)
  }, [valueText])
  return <Field
    label={label}
    value={draft}
    multi
    placeholder={placeholder}
    onChange={nextText => {
      setDraft(nextText)
      internalRef.current = true
      onCommit(parse(nextText))
    }}
  />
}

function serializePairs(pairs: UndercoverPair[]) {
  return pairs.map(p => `${p.civilian} / ${p.spy}${p.hint ? ` | ${p.hint}` : ''}`).join('\n')
}

function parsePairs(text: string, existing: UndercoverPair[]): UndercoverPair[] {
  return text
    .split('\n')
    .map((raw, idx) => {
      const line = raw.trim()
      if (!line) return null
      const [pairPart, ...hintParts] = line.split('|')
      const [civ, spy] = pairPart.split('/').map(s => s.trim())
      if (!civ || !spy) return null
      return {
        id: existing[idx]?.id || partyKey('pair'),
        civilian: civ,
        spy,
        hint: hintParts.join('|').trim(),
      }
    })
    .filter((item): item is UndercoverPair => Boolean(item))
}

function serializeTacit(questions: TacitQuestion[]) {
  return questions.map(q => `${q.text} | ${q.options.join(' / ')}`).join('\n')
}

function parseTacit(text: string, existing: TacitQuestion[]): TacitQuestion[] {
  return text
    .split('\n')
    .map((raw, idx) => {
      const line = raw.trim()
      if (!line) return null
      const sep = line.indexOf('|')
      if (sep < 0) return null
      const qText = line.slice(0, sep).trim()
      const options = line.slice(sep + 1).split('/').map(s => s.trim()).filter(Boolean).slice(0, 4)
      if (!qText || options.length < 2) return null
      return {
        id: existing[idx]?.id || partyKey('tacit'),
        text: qText,
        options,
      }
    })
    .filter((item): item is TacitQuestion => Boolean(item))
}

function Remove({ label, action }: { label: string; action: () => void }) {
  return <button className="icon-btn danger" type="button" aria-label={label} title={label}
    onClick={() => { if (window.confirm(`确定${label}？`)) action() }}><Trash2 size={15} /></button>
}

export function PartyRules({ config, edit }: Props) {
  const patch = (changes: Partial<PartyConfig>) => edit(current => ({ ...current, ...changes }))
  const patchOutcomes = (changes: Partial<PartyConfig['outcomes']>) =>
    edit(current => ({ ...current, outcomes: { ...current.outcomes, ...changes } }))
  return <>
    <Panel title="人数与回合规则" description="配置参与人数上限、回合数、倒计时与胜负判定模式。">
      <div className="form-grid">
        <NumberField label="最少玩家人数" min={2} max={16} step={1} value={config.minPlayers} onChange={minPlayers => patch({ minPlayers })} />
        <NumberField label="最多玩家人数" min={2} max={16} step={1} value={config.maxPlayers} onChange={maxPlayers => patch({ maxPlayers })} />
        <NumberField label="总回合数" min={1} max={20} step={1} value={config.rounds} onChange={rounds => patch({ rounds })} />
        <NumberField label="单轮倒计时（秒）" min={10} max={600} step={5} value={config.turnSeconds} onChange={turnSeconds => patch({ turnSeconds })} />
      </div>
      <SelectField
        label="胜负判定模式"
        value={config.winMode}
        choices={partyWinModes.map(mode => [mode, partyWinModeNames[mode]])}
        onChange={value => patch({ winMode: value as PartyWinMode })}
      />
      <label className="check">
        <input type="checkbox" checked={config.allowSkip} onChange={event => patch({ allowSkip: event.target.checked })} />
        <span>允许回合内点击「换一题」切换随机题卡</span>
      </label>
    </Panel>
    <Panel title="胜负结算文案" description="用于终局战报页与离线战报分享图。">
      <Field label="平民 / 好人阵营获胜文案" value={config.outcomes.civilianWin} multi onChange={civilianWin => patchOutcomes({ civilianWin })} />
      <Field label="潜伏 / 卧底阵营获胜文案" value={config.outcomes.spyWin} multi onChange={spyWin => patchOutcomes({ spyWin })} />
      <Field label="积分竞速模式获胜文案" value={config.outcomes.pointsWin} multi onChange={pointsWin => patchOutcomes({ pointsWin })} />
      <Field label="平局收官文案" value={config.outcomes.draw} multi onChange={draw => patchOutcomes({ draw })} />
    </Panel>
    <Panel title="免法官全自动狼人杀模式" description="启用后导出 HTML 支持创建联网房间，夜晚自动主持狼人袭击、预言家查验、女巫双药、守卫守护与天亮投票结算。">
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(config.werewolf?.enabled)}
          onChange={event => patch({
            werewolf: {
              nightSeconds: 45,
              witchSelfHeal: true,
              ...config.werewolf,
              enabled: event.target.checked,
            },
          })}
        />
        <span>启用免法官全自动狼人杀模式</span>
      </label>
      {config.werewolf?.enabled && <>
        <div className="form-grid">
          <NumberField
            label="夜晚行动倒计时（秒）"
            min={15}
            max={180}
            step={5}
            value={config.werewolf.nightSeconds}
            onChange={nightSeconds => patch({ werewolf: { ...config.werewolf!, nightSeconds } })}
          />
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={config.werewolf.witchSelfHeal}
            onChange={event => patch({ werewolf: { ...config.werewolf!, witchSelfHeal: event.target.checked } })}
          />
          <span>允许女巫首夜使用解药自救</span>
        </label>
        <p className="muted">
          当前夜间角色配置：{(['wolf', 'seer', 'witch', 'guard', 'none'] as const).map(ab => {
            const total = config.roles.filter(r => (r.ability ?? 'none') === ab).reduce((s, r) => s + r.count, 0)
            const names: Record<PartyRoleAbility, string> = { wolf: '狼人', seer: '预言家', witch: '女巫', guard: '守卫', none: '平民' }
            return `${names[ab]} ${total} 位`
          }).join(' · ')}
        </p>
      </>}
    </Panel>
    <Panel title="4 合 1 聚会百宝箱模式" description="启用后首页展示真心话大冒险、谁是卧底、默契挑战与随机抽签大厅，共享同一组玩家姓名。">
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(config.toolbox?.enabled)}
          onChange={event => patch({
            toolbox: {
              games: ['truth-dare', 'undercover', 'tacit', 'lottery'],
              truths: [],
              dares: [],
              undercoverPairs: [],
              tacitQuestions: [],
              lotteryItems: [],
              ...config.toolbox,
              enabled: event.target.checked,
            },
          })}
        />
        <span>启用 4 合 1 百宝箱合集模式</span>
      </label>
      {config.toolbox?.enabled && <>
        <div className="form-grid">
          {partySubGames.map(gameId => {
            const checked = config.toolbox!.games.includes(gameId)
            return <label key={gameId} className="check">
              <input
                type="checkbox"
                checked={checked}
                onChange={event => {
                  const next = event.target.checked
                    ? [...config.toolbox!.games, gameId]
                    : config.toolbox!.games.filter(id => id !== gameId)
                  patch({ toolbox: { ...config.toolbox!, games: partySubGames.filter(id => next.includes(id)) } })
                }}
              />
              <span>启用「{subGameLabels[gameId]}」</span>
            </label>
          })}
        </div>
        <p className="muted">
          当前内置题库：真心话 {config.toolbox.truths.length} 条 · 大冒险 {config.toolbox.dares.length} 条 ·
          卧底词对 {config.toolbox.undercoverPairs.length} 组 · 默契题 {config.toolbox.tacitQuestions.length} 道 ·
          抽签签文 {config.toolbox.lotteryItems.length} 条
        </p>
        <Field
          label="真心话题库（每行一条）"
          value={config.toolbox.truths.join('\n')}
          multi
          onChange={value => patch({ toolbox: { ...config.toolbox!, truths: value.split('\n').map(s => s.trim()).filter(Boolean) } })}
        />
        <Field
          label="大冒险题库（每行一条）"
          value={config.toolbox.dares.join('\n')}
          multi
          onChange={value => patch({ toolbox: { ...config.toolbox!, dares: value.split('\n').map(s => s.trim()).filter(Boolean) } })}
        />
        <ToolboxLinesField
          label="谁是卧底词对（每行一组：平民词 / 卧底词 | 提示）"
          valueText={serializePairs(config.toolbox.undercoverPairs)}
          parse={text => parsePairs(text, config.toolbox!.undercoverPairs)}
          onCommit={undercoverPairs => patch({ toolbox: { ...config.toolbox!, undercoverPairs } })}
          placeholder="例如：茉莉花茶 / 乌龙茶 | 饮品"
        />
        <ToolboxLinesField
          label="默契挑战题库（每行一题：题目 | 选项1 / 选项2 / 选项3）"
          valueText={serializeTacit(config.toolbox.tacitQuestions)}
          parse={text => parseTacit(text, config.toolbox!.tacitQuestions)}
          onCommit={tacitQuestions => patch({ toolbox: { ...config.toolbox!, tacitQuestions } })}
          placeholder="例如：聚会宵夜首选？ | 烧烤 / 火锅 / 奶茶"
        />
        <Field
          label="随机抽签签文（每行一条）"
          value={config.toolbox.lotteryItems.join('\n')}
          multi
          onChange={value => patch({ toolbox: { ...config.toolbox!, lotteryItems: value.split('\n').map(s => s.trim()).filter(Boolean) } })}
        />
      </>}
    </Panel>
  </>
}

export function PartyRoles({ config, edit }: Props) {
  const updateRole = (id: string, changes: Partial<PartyRole>) =>
    edit(current => ({ ...current, roles: current.roles.map(role => role.id === id ? { ...role, ...changes } : role) }))
  const addRole = () => edit(current => ({
    ...current,
    roles: [...current.roles, { id: partyKey('role'), name: '新身份', team: 'civilian', ability: 'none', count: 1, secretWord: '', hint: '', description: '' }],
  }))
  return <Panel title="角色与隐藏身份卡" description="发牌阶段按人数随机洗牌分配，每位玩家单独查看自己的隐藏身份与密词；狼人杀模式下还会按「夜晚技能」自动调度夜间行动。">
    <div className="list-heading">
      <span>共 {config.roles.length} 类角色</span>
      <button type="button" className="btn compact solid" disabled={config.roles.length >= 20} onClick={addRole}>
        <Plus size={16} />新增角色
      </button>
    </div>
    {config.roles.map(role => <section className="editor-item" key={role.id} id={role.id}>
      <div className="list-heading">
        <strong>{role.name || '未命名角色'}</strong>
        <Remove label="删除角色" action={() => edit(current => ({ ...current, roles: current.roles.filter(item => item.id !== role.id) }))} />
      </div>
      <div className="form-grid">
        <Field label="角色名称" value={role.name} onChange={name => updateRole(role.id, { name })} />
        <SelectField label="所属阵营" value={role.team} choices={partyTeams.map(t => [t, partyTeamNames[t]])} onChange={value => updateRole(role.id, { team: value as PartyTeam })} />
        <SelectField label="夜晚技能（狼人杀模式）" value={role.ability ?? 'none'} choices={partyRoleAbilities.map(a => [a, partyRoleAbilityNames[a]])}
          onChange={value => updateRole(role.id, { ability: value as PartyRoleAbility })} />
        <NumberField label="配置人数" min={1} max={20} step={1} value={role.count} onChange={count => updateRole(role.id, { count })} />
        <Field label="隐藏密词 / 身份定位（可选）" value={role.secretWord} onChange={secretWord => updateRole(role.id, { secretWord })} placeholder="如：狼人阵营 或 茉莉花茶" />
      </div>
      <Field label="身份提示" value={role.hint} onChange={hint => updateRole(role.id, { hint })} />
      <Field label="玩法说明" value={role.description} multi onChange={description => updateRole(role.id, { description })} />
    </section>)}
  </Panel>
}

export function PartyPrompts({ config, edit }: Props) {
  const updatePrompt = (id: string, changes: Partial<PartyPrompt>) =>
    edit(current => ({ ...current, prompts: current.prompts.map(item => item.id === id ? { ...item, ...changes } : item) }))
  const addPrompt = () => edit(current => ({
    ...current,
    prompts: [...current.prompts, { id: partyKey('prompt'), category: '话题卡', text: '', seconds: null }],
  }))
  const promptDesc = config.werewolf?.enabled
    ? '狼人杀模式下此题库用作白天发言阶段提示卡（留 1–3 张引导文案即可，不会作为问答回合题库）。'
    : config.toolbox?.enabled
      ? '4 合 1 百宝箱的专属题库可在「局势规则」中编辑；此处题卡仅用于独立发牌回退模式。'
      : '开局自动洗牌，每回合抽出一张题卡并启动倒计时。'
  return <Panel title="随机题库卡片" description={promptDesc}>
    <div className="list-heading">
      <span>共 {config.prompts.length} 张题卡</span>
      <button type="button" className="btn compact solid" disabled={config.prompts.length >= 120} onClick={addPrompt}>
        <Plus size={16} />新增题卡
      </button>
    </div>
    {config.prompts.map((prompt, index) => <section className="editor-item" key={prompt.id} id={prompt.id}>
      <div className="list-heading">
        <strong>{prompt.category || `题卡 ${index + 1}`}</strong>
        <Remove label="删除题卡" action={() => edit(current => ({ ...current, prompts: current.prompts.filter(item => item.id !== prompt.id) }))} />
      </div>
      <div className="form-grid">
        <Field label="题卡分类" value={prompt.category} onChange={category => updatePrompt(prompt.id, { category })} placeholder="如：第一印象 / 焦点质询" />
        <NumberField label="本题时长（秒，0 表示沿用默认）" min={0} max={600} step={5} value={prompt.seconds ?? 0}
          onChange={val => updatePrompt(prompt.id, { seconds: val >= 10 ? val : null })} />
      </div>
      <Field label="题目内容" value={prompt.text} multi onChange={text => updatePrompt(prompt.id, { text })} />
    </section>)}
  </Panel>
}

export function PartySimulation({ config }: { config: PartyConfig }) {
  const [summary, setSummary] = useState('')
  const isWerewolf = Boolean(config.werewolf?.enabled)
  const isToolbox = Boolean(config.toolbox?.enabled)
  const desc = isWerewolf
    ? '模拟一局狼人杀身份与夜晚技能分配，确认阵营平衡无误。'
    : isToolbox
      ? '4 合 1 百宝箱运行各自专属题库；可在此试跑其中的「谁是卧底」词对与身份发牌。'
      : '模拟一局随机发牌与首轮抽题，确认身份分配与题库无误。'
  return <Panel
    title={isWerewolf ? '狼人杀发牌与身份试跑' : '发牌与题库试跑'}
    description={desc}
  >
    <div className="button-row">
      <button type="button" className="btn" onClick={() => {
        const count = Math.max(config.minPlayers, Math.min(config.maxPlayers, isWerewolf ? 6 : 4))
        const match = createPartyMatch(config, Array.from({ length: count }, (_, i) => `玩家${i + 1}`), createSeededRng(Date.now()))
        const rolesText = match.players.map(p => (
          isWerewolf && p.ability && p.ability !== 'none' ? `${p.name}=${p.roleName}[${p.ability}]` : `${p.name}=${p.roleName}`
        )).join('，')
        const first = currentPrompt(match)
        setSummary(isWerewolf
          ? `已按狼人杀发牌（${count}人）：${rolesText}。`
          : isToolbox
            ? `百宝箱已就绪（真心话 ${config.toolbox!.truths.length} · 大冒险 ${config.toolbox!.dares.length} · 词对 ${config.toolbox!.undercoverPairs.length} · 默契题 ${config.toolbox!.tacitQuestions.length}）。卧底试跑（${count}人）：${rolesText}。`
            : `已发牌（${count}人）：${rolesText}。首轮题卡：${first?.text || '无题卡'}`)
      }}>{isWerewolf ? '模拟一局狼人杀发牌' : '模拟一局发牌'}</button>
    </div>
    {summary && <p role="status">{summary}</p>}
  </Panel>
}

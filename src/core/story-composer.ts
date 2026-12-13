import type { Answers, scoreQuiz } from './scoring'
import type { StoryComposer, StoryFragment, StoryFragmentSlot } from './schema'

type ScoreReport = ReturnType<typeof scoreQuiz>
const storyFragmentSlots: readonly StoryFragmentSlot[] = ['opening', 'turning', 'detail', 'ending']

export const storySlotLabels: Record<StoryFragmentSlot, string> = {
  opening: '序幕片段',
  turning: '转折片段',
  detail: '器物 / 细节',
  ending: '余韵收束',
}

export type ComposedStoryItem = {
  slot: StoryFragmentSlot
  fragment: StoryFragment
}

function matchesFragment(
  fragment: StoryFragment,
  report: Pick<ScoreReport, 'scores' | 'result'>,
  answers: Answers,
): boolean {
  if (!fragment.text.trim()) return false
  if (fragment.resultIds && fragment.resultIds.length > 0) {
    if (!report.result || !fragment.resultIds.includes(report.result.id)) return false
  }
  if (fragment.dimensionId && fragment.dimensionId.trim()) {
    const score = report.scores[fragment.dimensionId]
    if (typeof score !== 'number' || !Number.isFinite(score)) return false
    if (fragment.minScore !== undefined && score < fragment.minScore) return false
    if (fragment.maxScore !== undefined && score > fragment.maxScore) return false
  }
  if (fragment.questionId && fragment.questionId.trim()) {
    const picked = answers[fragment.questionId]
    if (!picked) return false
    if (fragment.optionId && fragment.optionId.trim() && picked !== fragment.optionId) return false
  }
  return true
}

/**
 * Pure post-scoring story fragment composer.
 * Reads scoreQuiz() report + user answers without modifying any scoring logic.
 */
export function composeStoryFragments(
  composer: StoryComposer | undefined,
  report: Pick<ScoreReport, 'scores' | 'result'>,
  answers: Answers,
): ComposedStoryItem[] {
  if (!composer || !composer.enabled || composer.fragments.length === 0) return []
  const items: ComposedStoryItem[] = []
  for (const slot of storyFragmentSlots) {
    const candidates = composer.fragments
      .map((fragment, index) => ({ fragment, index }))
      .filter(({ fragment }) => fragment.slot === slot && matchesFragment(fragment, report, answers))
      .sort((a, b) => (b.fragment.priority ?? 10) - (a.fragment.priority ?? 10) || a.index - b.index)
    if (candidates[0]) items.push({ slot, fragment: candidates[0].fragment })
  }
  return items
}

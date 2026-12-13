import { buildImagePlanPrompt, missingImageSlots, parseImagePlanResponse, recommendImagePlan, type ImagePlanResult } from '../core/image-slots'
import type { Project } from '../core/project'
import { requestConfiguration, type ApiSettings } from './completion'
import { parseModelJson, requestValidatedConfiguration } from './structured-generation'

export async function requestImagePlan({ api, project, signal, request = requestConfiguration }: {
  api: ApiSettings
  project: Project
  signal: AbortSignal
  request?: typeof requestConfiguration
}): Promise<ImagePlanResult> {
  if (missingImageSlots(project).length === 0) return recommendImagePlan(project)
  const { prompt, idMap } = buildImagePlanPrompt(project)
  return requestValidatedConfiguration({
    api,
    prompt,
    signal,
    request,
    repair: '请严格输出包含 summary 和 decisions 数组的 JSON 对象；decisions 中每项必须使用清单里的 id、布尔值 recommended 和简短中文 reason。',
    parse: raw => parseImagePlanResponse(parseModelJson(raw), project, idMap),
  })
}

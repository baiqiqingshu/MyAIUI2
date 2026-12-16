import type { MessagePart } from '../../domain/message'

export const CLOUD_LABEL = '网络检索 AI'

type Source = { title: string; url: string; snippet: string }
interface ResearchResult {
  requestId: string
  answer: string
  sources: Source[]
  status: 'complete' | 'partial'
}

const ERROR_MESSAGES: Record<string, string> = {
  method: '云端检索接口不可用。',
  origin: '云端检索只允许同源访问。',
  config: '云端检索尚未由部署者配置。',
  auth: '检索访问码无效，请重新输入。',
  input: '查询无效，请确认简短的公开问题（不超过 500 字）。',
  limit: '检索额度或并发已达上限，请稍后重试。',
  duplicate: '该请求已经受理，请勿重复提交。',
  evidence: '没有找到可核验的 HTTPS 来源，请修改问题。',
  search: '云端检索服务暂时不可用。',
  model: '云端归纳服务暂时不可用。',
  providerLimit: '上游检索或归纳服务额度不足。',
  timeout: '云端检索超时，请稍后重试。',
}

function isSource(value: unknown): value is Source {
  if (!value || typeof value !== 'object') return false
  const source = value as Partial<Source>
  if (typeof source.title !== 'string' || source.title.length > 2048 ||
    typeof source.snippet !== 'string' || source.snippet.length > 500 ||
    typeof source.url !== 'string') return false
  try {
    const url = new URL(source.url)
    return source.url.length <= 2048 && url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

function isResult(value: unknown, requestId: string): value is ResearchResult {
  if (!value || typeof value !== 'object') return false
  const result = value as Partial<ResearchResult>
  return result.requestId === requestId &&
    typeof result.answer === 'string' && !!result.answer.trim() && result.answer.length <= 5000 &&
    (result.status === 'complete' || result.status === 'partial') &&
    Array.isArray(result.sources) && result.sources.length > 0 && result.sources.length <= 5 &&
    result.sources.every(isSource)
}

/** Only the approved, edited query and one-time access code go to our same-origin function. */
export async function runCloudResearch(
  query: string,
  accessCode: string,
  signal: AbortSignal,
): Promise<MessagePart[]> {
  if (window.go || !accessCode || !query.trim() || query.length > 500) {
    throw new Error('云端检索仅支持 Web，且需要简短问题和访问码。')
  }
  const requestId = crypto.randomUUID()
  let response: Response
  try {
    response = await fetch('/api/research', {
      method: 'POST',
      credentials: 'same-origin', // Support deployment protection; never send cookies to providers.
      headers: { 'content-type': 'application/json', 'x-research-access-key': accessCode },
      body: JSON.stringify({ requestId, query }),
      signal,
    })
  } catch {
    if (signal.aborted) throw new DOMException('已停止', 'AbortError')
    throw new Error('无法连接云端检索接口，请检查部署和网络。')
  }
  if (signal.aborted) throw new DOMException('已停止', 'AbortError')
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new Error('云端检索服务未部署或返回了非 JSON 响应。')
  }
  let data: unknown
  try {
    const raw = await response.text()
    if (raw.length > 32_768) throw new Error('large response')
    data = JSON.parse(raw) as unknown
  } catch {
    if (signal.aborted) throw new DOMException('已停止', 'AbortError')
    throw new Error('云端检索返回了无效响应。')
  }
  if (signal.aborted) throw new DOMException('已停止', 'AbortError')
  if (!response.ok) {
    const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : ''
    throw new Error(typeof code === 'string' ? ERROR_MESSAGES[code] ?? '云端检索失败。' : '云端检索失败。')
  }
  if (!isResult(data, requestId)) throw new Error('云端检索响应与本次请求不匹配或来源无效。')

  // The text contains the URLs needed by the next conversation (buildMessages reads text only).
  // Search-result parts render the same sources as clickable cards without making a second turn.
  const citations = data.sources.map((source, i) => `[${i + 1}] ${source.title} — ${source.url}`).join('\n')
  const text = `${CLOUD_LABEL}${data.status === 'partial' ? '（部分结果，尚需核验）' : ''}\n\n${data.answer}\n\n来源：\n${citations}`
  return [
    { type: 'text', text },
    ...data.sources.map((source) => ({ type: 'search-result' as const, ...source })),
  ]
}

import { useEffect, useRef, useState } from 'react'
import { Bot, Search, User } from 'lucide-react'
import { appApi } from '../../bridge/appApi'
import { Button, Modal, Spinner } from '../../components/ui'
import { navigateToChatSearchHit, type ChatSearchHit } from './chatSearchNavigation'
import './chatSearch.css'

const PAGE_SIZE = 20
const DEBOUNCE_MS = 280

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function displayTime(timestamp: number): string {
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function dateTimeValue(timestamp: number): string | undefined {
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

export function ChatSearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ChatSearchHit[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [searched, setSearched] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [navigatingId, setNavigatingId] = useState('')
  const generation = useRef(0)
  const paging = useRef(false)
  const navigating = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)

  // Modal 使用项目统一的弹窗原语；在这里补齐搜索弹窗的初始焦点、焦点循环及关闭后还焦。
  useEffect(() => {
    if (!open) return
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = inputRef.current?.closest('.ui-modal')
    dialog?.setAttribute('aria-label', '搜索聊天记录')
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const dialog = inputRef.current?.closest('.ui-modal')
      if (!dialog) return
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => element.getClientRects().length > 0)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', trapFocus, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', trapFocus, true)
      dialog?.removeAttribute('aria-label')
      previousFocus.current?.focus()
    }
  }, [open])

  const searchPage = async (term: string, offset: number, request: number) => {
    if (offset === 0) setLoading(true)
    else {
      paging.current = true
      setLoadingMore(true)
    }
    setError('')
    try {
      const response = await appApi.SearchChatHistory({ Query: term, Offset: offset, Limit: PAGE_SIZE })
      if (generation.current !== request) return
      setResults((previous) => offset === 0 ? response.Results ?? [] : [...previous, ...(response.Results ?? [])])
      setHasMore(response.HasMore)
      setSearched(true)
    } catch (err) {
      if (generation.current === request) setError(`搜索失败：${errorText(err)}`)
    } finally {
      if (generation.current === request) {
        setLoading(false)
        setLoadingMore(false)
        paging.current = false
      }
    }
  }

  useEffect(() => {
    if (!open || !query.trim()) return
    const request = ++generation.current
    const timer = window.setTimeout(() => void searchPage(query.trim(), 0, request), DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      generation.current += 1
    }
  }, [open, query])

  const changeQuery = (value: string) => {
    generation.current += 1 // 立即作废在途回包，不等待 debounce effect 的 cleanup
    paging.current = false
    setQuery(value)
    setResults([])
    setHasMore(false)
    setSearched(false)
    setLoading(false)
    setLoadingMore(false)
    setError('')
  }

  const close = () => {
    if (navigating.current) return
    generation.current += 1
    changeQuery('')
    onClose()
  }

  const loadMore = () => {
    if (paging.current || loading || !hasMore || !query.trim()) return
    void searchPage(query.trim(), results.length, generation.current)
  }

  const retry = () => {
    if (loading || loadingMore || !query.trim()) return
    const request = ++generation.current
    void searchPage(query.trim(), results.length && hasMore ? results.length : 0, request)
  }

  const pick = async (hit: ChatSearchHit) => {
    if (navigating.current) return
    navigating.current = true
    setNavigatingId(hit.MessageID)
    setError('')
    try {
      await navigateToChatSearchHit(hit)
      navigating.current = false
      close()
    } catch (err) {
      setError(`定位失败：${errorText(err)}`)
    } finally {
      navigating.current = false
      setNavigatingId('')
    }
  }

  return (
    <Modal open={open} title="搜索聊天记录" width={640} onClose={close}>
      <div className="chat-search" aria-busy={!!navigatingId}>
        <label className="chat-search__label" htmlFor="chat-search-input">搜索所有助手的聊天记录</label>
        <div className="chat-search__input-wrap">
          <Search size={16} aria-hidden="true" />
          <input
            id="chat-search-input"
            ref={inputRef}
            className="ui-input chat-search__input"
            type="search"
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            placeholder="输入消息中的文字"
            autoComplete="off"
            maxLength={500}
            disabled={!!navigatingId}
            aria-controls="chat-search-results"
          />
        </div>
        <p className="chat-search__hint">仅检索本机聊天记录，不发送到网络。按 Esc 关闭。</p>
        <div className="chat-search__status" role="status" aria-live="polite">
          {navigatingId ? '正在打开消息…' : loading ? '正在搜索…' : searched ? `找到 ${results.length} 条${hasMore ? '，还有更多' : ''}` : ''}
        </div>
        {error ? (
          <div className="chat-search__error" role="alert">
            <span>{error}</span>
            {!navigatingId && query.trim() && error.startsWith('搜索失败') ? (
              <Button size="sm" onClick={retry}>重试</Button>
            ) : null}
          </div>
        ) : null}
        <div className="chat-search__results scroll-area" id="chat-search-results">
          {!query.trim() ? (
            <p className="chat-search__empty">输入关键词，查找任意助手、话题和分支中的消息。</p>
          ) : searched && results.length === 0 && !loading && !error ? (
            <p className="chat-search__empty">没有找到匹配的消息。</p>
          ) : null}
          {results.length ? (
            <ul className="chat-search__list">
              {results.map((hit) => (
                <li key={`${hit.TopicID}:${hit.MessageID}`}>
                  <button
                    type="button"
                    className="chat-search__result"
                    onClick={() => void pick(hit)}
                    disabled={!!navigatingId}
                    aria-label={`打开 ${hit.AssistantName} · ${hit.TopicTitle} 中的${hit.Role === 'user' ? '我' : '助手'}的消息：${hit.Snippet}`}
                  >
                    <span className="chat-search__meta">
                      <strong title={hit.AssistantName}>{hit.AssistantName || '未命名助手'}</strong>
                      <span aria-hidden="true">/</span>
                      <span className="chat-search__topic" title={hit.TopicTitle}>{hit.TopicTitle || '未命名话题'}</span>
                      <time dateTime={dateTimeValue(hit.CreatedAt)}>{displayTime(hit.CreatedAt)}</time>
                    </span>
                    <span className="chat-search__excerpt">
                      {hit.Role === 'user' ? <User size={14} aria-hidden="true" /> : <Bot size={14} aria-hidden="true" />}
                      <span className="chat-search__role">{hit.Role === 'user' ? '我' : '助手'}</span>
                      <span className="chat-search__snippet">{hit.Snippet || '（无文字预览）'}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {loading || loadingMore ? <div className="chat-search__waiting"><Spinner size={14} />{loadingMore ? '加载更多…' : '正在搜索…'}</div> : null}
          {hasMore && !loading && results.length > 0 ? (
            <div className="chat-search__more">
              <Button size="sm" disabled={!!navigatingId || loadingMore} onClick={loadMore}>加载更多</Button>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}

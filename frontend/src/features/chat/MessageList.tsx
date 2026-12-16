import { useEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { parseParts } from '../../domain/message'
import type { MessageDTO } from '../../domain/dto'
import { Spinner } from '../../components/ui'
import { useUiStore } from '../../app/uiStore'
import {
  clearChatSearchFocus,
  getChatSearchFocus,
  subscribeChatSearchFocus,
  type ChatSearchFocus,
} from '../search/chatSearchNavigation'
import { MessageItem } from './MessageItem'
import { useChatStore, type StreamState } from './chatStore'

export interface MessageListProps {
  messages: MessageDTO[]
  loading: boolean
  stream: StreamState | null
  canRegenerate: boolean
  onCopy: (text: string) => void
  onRegenerate: (messageId: string) => void
  onEdit: (messageId: string, text: string) => Promise<boolean> | void
  editDisabled: boolean
  /** 批量管理态：行首渲染勾选框、隐藏行内操作（缺省＝普通态，UI 零变化） */
  selectMode?: boolean
  /** 已勾选的消息 ID 集合（含被连带勾选的不可见后代） */
  checkedSet?: ReadonlySet<string>
  onToggleCheck?: (messageId: string) => void
  empty: ReactNode
  /** 可选：外部传入滚动容器 ref（如 MessageDots 需要共享容器做观察/滚动定位）；
      缺省用内部 ref，贴底逻辑不变。 */
  scrollRef?: RefObject<HTMLDivElement | null>
}

export function MessageList({
  messages,
  loading,
  stream,
  canRegenerate,
  onCopy,
  onRegenerate,
  onEdit,
  editDisabled,
  selectMode,
  checkedSet,
  onToggleCheck,
  empty,
  scrollRef: externalScrollRef,
}: MessageListProps) {
  const internalScrollRef = useRef<HTMLDivElement>(null)
  const scrollRef = externalScrollRef ?? internalScrollRef
  // 兄弟变体信息来自消息树：无树或该位置只有一个版本时返回 null
  const siblingsFor = useChatStore((s) => s.siblingsFor)
  const chatTopicId = useChatStore((s) => s.activeTopicId)
  const uiTopicId = useUiStore((s) => s.activeTopicId)
  const focus = useSyncExternalStore(subscribeChatSearchFocus, getChatSearchFocus)
  const highlighted = useRef<{ request: ChatSearchFocus; row: HTMLElement; timer: number; hadTabIndex: boolean } | null>(null)

  // 新消息/流式增量到达时贴底
  useEffect(() => {
    // 定位中的消息不能再被后续 loading / 流式更新拉回到底部。
    if (getChatSearchFocus()?.topicId === chatTopicId && chatTopicId === uiTopicId) return
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, stream, loading, chatTopicId, uiTopicId, scrollRef])

  useEffect(() => {
    const previous = highlighted.current
    if (previous && (previous.request !== focus ||
        previous.request.topicId !== chatTopicId || previous.request.topicId !== uiTopicId)) {
      window.clearTimeout(previous.timer)
      previous.row.classList.remove('chat-search-highlight')
      if (!previous.hadTabIndex) previous.row.removeAttribute('tabindex')
      highlighted.current = null
    }
    if (focus && (focus.topicId !== chatTopicId || focus.topicId !== uiTopicId)) {
      clearChatSearchFocus(focus)
      return
    }
    if (!focus || loading || focus.topicId !== chatTopicId || focus.topicId !== uiTopicId ||
        !messages.some((message) => message.ID === focus.messageId)) return
    const row = Array.from(scrollRef.current?.querySelectorAll<HTMLElement>('[data-mid]') ?? [])
      .find((element) => element.dataset.mid === focus.messageId)
    if (!row || (highlighted.current?.request === focus && highlighted.current.row === row)) return
    const hadTabIndex = row.hasAttribute('tabindex')
    row.classList.add('chat-search-highlight')
    row.tabIndex = -1
    row.scrollIntoView({ behavior: 'auto', block: 'center' })
    row.focus({ preventScroll: true })
    const timer = window.setTimeout(() => clearChatSearchFocus(focus), 2400)
    highlighted.current = { request: focus, row, timer, hadTabIndex }
  }, [focus, loading, messages, chatTopicId, uiTopicId, scrollRef])

  useEffect(() => () => {
    const previous = highlighted.current
    if (!previous) return
    window.clearTimeout(previous.timer)
    previous.row.classList.remove('chat-search-highlight')
    if (!previous.hadTabIndex) previous.row.removeAttribute('tabindex')
    clearChatSearchFocus(previous.request)
  }, [])

  return (
    <div className="chat-scroll scroll-area" ref={scrollRef}>
      {loading ? (
        <div className="chat-loading">
          <Spinner size={14} />
          <span>正在加载消息…</span>
        </div>
      ) : null}
      {!loading && messages.length === 0 ? <div className="chat-empty">{empty}</div> : null}
      <div className="chat-list">
        {messages.map((message) => {
          const isStreaming = !!stream && stream.messageId === message.ID
          const parts = isStreaming && stream ? stream.parts : parseParts(message.PartsJSON)
          return (
            <MessageItem
              key={message.ID}
              message={message}
              parts={parts}
              streaming={isStreaming}
              siblings={siblingsFor(message.ID)}
              canRegenerate={canRegenerate && message.Role !== 'user'}
              onCopy={onCopy}
              onRegenerate={onRegenerate}
              onEdit={onEdit}
              editDisabled={editDisabled}
              selectMode={selectMode}
              checkedSet={checkedSet}
              onToggleCheck={onToggleCheck}
            />
          )
        })}
      </div>
    </div>
  )
}

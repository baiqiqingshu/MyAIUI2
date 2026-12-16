import { useEffect, useState } from 'react'
import { Bot, MessageSquare, Pencil, Plus, Search, Server } from 'lucide-react'
import clsx from 'clsx'
import { useUiStore } from '../../app/uiStore'
import { IconButton } from '../../components/ui'
import { AssistantAvatar } from '../../components/icons/AssistantAvatar'
import { ChatSearchDialog } from '../search/ChatSearchDialog'
import './assistants.css'

/** 最左侧 64px 助手栏：全局搜索在聊天和模型服务视图均可用。 */
export function AssistantRail() {
  const [searchOpen, setSearchOpen] = useState(false)
  const assistants = useUiStore((s) => s.assistants)
  const activeAssistantId = useUiStore((s) => s.activeAssistantId)
  const selectAssistant = useUiStore((s) => s.selectAssistant)
  const openDrawer = useUiStore((s) => s.openDrawer)
  const mainView = useUiStore((s) => s.mainView)
  const setMainView = useUiStore((s) => s.setMainView)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      setSearchOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <aside className="as-rail" aria-label="助手">
      {/* 品牌块：全局仅有的两处渐变位之一（另一处是头像列的选中指示条），纯装饰 */}
      <div className="as-rail__brand" aria-hidden="true">
        <span className="as-rail__brand-mark">
          <Bot size={18} />
        </span>
      </div>
      <div className="as-rail__list scroll-area">
        {assistants.map((assistant) => {
          const active = assistant.ID === activeAssistantId
          return (
            <div key={assistant.ID} className={clsx('as-rail__cell', active && 'is-active')}>
              <button
                type="button"
                className={clsx('as-rail__item', active && 'is-active')}
                title={assistant.Name}
                aria-label={assistant.Name}
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  selectAssistant(assistant.ID)
                  // 模型服务页里点助手直接切回聊天视图。
                  if (mainView === 'models') setMainView('chat')
                }}
              >
                <AssistantAvatar value={assistant.Emoji} size={30} />
              </button>
              <button
                type="button"
                className="as-rail__edit"
                title={`编辑助手：${assistant.Name}`}
                aria-label={`编辑助手：${assistant.Name}`}
                onClick={() => openDrawer({ kind: 'assistant', assistantId: assistant.ID })}
              >
                <Pencil size={11} />
              </button>
            </div>
          )
        })}
      </div>
      <div className="as-rail__foot">
        <IconButton title="搜索聊天（Ctrl/Cmd+K）" onClick={() => setSearchOpen(true)}>
          <Search size={18} />
        </IconButton>
        <IconButton
          title="添加助手"
          onClick={() => openDrawer({ kind: 'assistant', assistantId: '' })}
        >
          <Plus size={18} />
        </IconButton>
        <IconButton title="聊天" active={mainView === 'chat'} onClick={() => setMainView('chat')}>
          <MessageSquare size={18} />
        </IconButton>
        <IconButton
          title="模型服务"
          active={mainView === 'models'}
          onClick={() => setMainView('models')}
        >
          <Server size={18} />
        </IconButton>
      </div>
      <ChatSearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </aside>
  )
}

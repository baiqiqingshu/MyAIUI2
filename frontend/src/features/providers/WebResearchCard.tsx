import { useEffect, useState } from 'react'
import { Eye, EyeOff, SearchCheck } from 'lucide-react'
import { Button, Field, IconButton, Input, Toggle } from '../../components/ui'
import { appApi } from '../../bridge/appApi'
import { useUiStore } from '../../app/uiStore'
import type { SearchSettingsDTO } from '../../domain/dto'
import { describeError } from './errors'

// Web 专用「联网检索服务」配置：密钥仅保存在浏览器 localStorage，
// 由浏览器直连 TinyFish；显式云端检索的归纳步骤复用当前助手绑定的模型。
export function WebResearchCard() {
  const showToast = useUiStore((s) => s.showToast)
  const [settings, setSettings] = useState<SearchSettingsDTO | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [apiKey, setAPIKey] = useState('')
  const [keyVisible, setKeyVisible] = useState(false)
  const [clearKey, setClearKey] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    appApi.GetSearchSettings()
      .then((result) => {
        if (!alive) return
        setSettings(result)
        // 首次配置默认启用；保存时仍会校验是否填写了 TinyFish API Key。
        setEnabled(result.ServiceID === 'tinyfish' ? result.Enabled : true)
      })
      .catch((err: unknown) => {
        if (alive) setLoadError(describeError(err))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const hasStoredKey = settings?.ServiceID === 'tinyfish' && settings.HasAPIKey

  async function save() {
    if (loading || saving || loadError) return
    const enteredKey = apiKey.trim()
    if (enabled && !enteredKey && (!hasStoredKey || clearKey)) {
      setError('启用前请填写 TinyFish API Key')
      return
    }
    setError('')
    setKeyVisible(false)
    setSaving(true)
    try {
      const result = await appApi.SaveSearchSettings({
        Enabled: enabled,
        ServiceID: 'tinyfish',
        BaseURL: '',
        APIKey: enteredKey,
        ClearAPIKey: clearKey,
        MaxResults: settings?.MaxResults ?? 5,
      })
      setSettings(result)
      setEnabled(result.Enabled)
      setAPIKey('')
      setClearKey(false)
      showToast(result.Enabled ? '联网检索已保存并启用' : '联网检索配置已保存', 'success')
    } catch (err) {
      setError(`保存失败：${describeError(err)}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="provider-card proxy-card" aria-busy={loading || saving}>
      <header className="provider-card__head">
        <div className="relay-card__icon" aria-hidden="true"><SearchCheck size={18} /></div>
        <div className="provider-card__title">
          <div className="provider-card__name">联网检索服务 <span className="provider-tag">云端检索</span></div>
          <div className="proxy-card__hint">
            TinyFish Search API；密钥只保存在本浏览器 localStorage，由浏览器直连，不经过部署端。
          </div>
        </div>
      </header>
      <form className="proxy-card__form" onSubmit={(event) => { event.preventDefault(); void save() }}>
        <Field
          label="TinyFish API Key"
          hint={
            hasStoredKey && !clearKey
              ? '已配置密钥，留空表示不修改；可在 https://agent.tinyfish.ai/api-keys 创建或管理。'
              : '在 https://agent.tinyfish.ai/api-keys 创建；仅保存在本浏览器 localStorage。'
          }
        >
          <div className="ui-field__row">
            <Input
              type={keyVisible ? 'text' : 'password'}
              value={apiKey}
              onChange={(value) => { setAPIKey(value); setError('') }}
              placeholder={hasStoredKey && !clearKey ? '已配置，留空表示不修改' : '粘贴 TinyFish API Key'}
              disabled={loading || saving || !!loadError || clearKey}
            />
            <IconButton
              title={keyVisible ? '隐藏 API Key' : '显示 API Key'}
              onClick={() => setKeyVisible((value) => !value)}
              disabled={loading || saving || !!loadError || clearKey}
            >
              {keyVisible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </IconButton>
          </div>
        </Field>
        <div className="research-card__switches">
          <Toggle
            checked={enabled}
            onChange={(value) => { setEnabled(value); setError('') }}
            label="启用云端检索"
            disabled={loading || saving || !!loadError}
          />
          {hasStoredKey ? (
            <Toggle
              checked={clearKey}
              onChange={(checked) => {
                setClearKey(checked)
                if (checked) {
                  setAPIKey('')
                  setEnabled(false)
                }
                setError('')
              }}
              label="清除已保存的密钥"
              disabled={loading || saving || !!loadError}
            />
          ) : null}
        </div>
        <p className="proxy-card__hint">
          使用当前助手绑定的文本模型归纳结果；查询、最多 5 条摘要、聊天历史与系统提示词会发往该模型，不发送附件或图片。密钥不写入聊天记录或消息数据。
        </p>
        {loadError ? <div className="relay-card__error" role="alert">配置获取失败：{loadError}</div> : null}
        {error ? <div className="relay-card__error" role="alert">{error}</div> : null}
        <div className="proxy-card__actions">
          <span className="proxy-card__hint" role="status">
            {loading ? '正在读取检索配置…' : saving ? '正在保存…' : settings
              ? (settings.ServiceID === 'tinyfish' && settings.Enabled
                ? (hasStoredKey ? '当前已启用联网检索' : '已启用但缺少密钥')
                : (hasStoredKey ? '已保存密钥但未启用' : '当前未启用联网检索'))
              : ''}
          </span>
          <Button type="submit" size="sm" variant="primary" loading={saving} disabled={loading || saving || !!loadError}>
            保存配置
          </Button>
        </div>
      </form>
    </section>
  )
}

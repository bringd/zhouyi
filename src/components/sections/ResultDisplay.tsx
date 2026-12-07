import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { RESULT_VIEWS } from '@/components/appearances/registry'
import { useAppearance } from '@/contexts/AppearanceContext'
import { getHexagramById } from '@/lib/divination'
import { getRecord, saveRecord, setRecordClientKey } from '@/lib/storage'
import { generateInterpretation, AIError } from '@/lib/ai'
import { downloadCardPng, cardDataFromIds } from '@/lib/imageGen'
import { publishPost, type PublishInput } from '@/lib/feed'
import { saveCloudRecord } from '@/lib/records'
import { createClientKey, isClientKey } from '@/lib/clientKey'
import { getNickname, isNicknameSet } from '@/lib/nickname'
import {
  PublishConfirm,
  type PublishFieldView,
} from '@/components/sections/PublishConfirm'
import type { UserRecord, HexagramId } from '@/types'

export interface ResultDisplayProps {
  recordId: string
}

export function ResultDisplay({ recordId }: ResultDisplayProps) {
  const [record, setRecord] = useState<UserRecord | null>(() =>
    getRecord(recordId)
  )
  const [toast, setToast] = useState<string | null>(null)
  const [downloadBusy, setDownloadBusy] = useState(false)
  const [publishBusy, setPublishBusy] = useState(false)
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false)
  const [publishedId, setPublishedId] = useState<string | null>(null)
  const [savedCloudId, setSavedCloudId] = useState<string | null>(null)
  const [saveRecordBusy, setSaveRecordBusy] = useState(false)
  const [aiText, setAiText] = useState<string | null>(
    record?.aiInterpretation ?? null
  )
  const [aiStatus, setAiStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [aiPhase, setAiPhase] = useState<'idle' | 'thinking' | 'streaming'>(
    'idle'
  )
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiSaved, setAiSaved] = useState(Boolean(record?.aiInterpretation?.trim()))
  const [storageWarning, setStorageWarning] = useState<string | null>(null)
  const { appearance } = useAppearance()
  const ResultView = RESULT_VIEWS[appearance]

  if (!record) {
    return (
      <div className="result-empty">
        <BookOpen size={31} strokeWidth={1.2} aria-hidden="true" />
        <h1>未找到该起卦记录</h1>
        <p>这条记录可能已被清理，或保存在其他设备中。</p>
        <Link to="/divination">
          <Button>重新起卦</Button>
        </Link>
      </div>
    )
  }

  const main = getHexagramById(record.mainHexagramId as HexagramId)
  const changed = getHexagramById(record.changedHexagramId as HexagramId)
  if (!main || !changed) {
    return <div className="text-center py-12 text-ink-light">卦象数据缺失</div>
  }

  const timestampText = new Date(record.createdAt).toLocaleString('zh-CN')
  const aiSummarySource = record.aiInterpretation?.trim()
    ? record.aiInterpretation.trim().slice(0, 280)
    : undefined

  /**
   * Everything that *could* be published, one row per whitelist key.
   * Optional rows with no content are omitted so the dialog stays honest
   * about what exists.
   */
  const publishFields: PublishFieldView[] = [
    {
      name: 'mainHexagramId',
      label: '本卦',
      value: `${main.name}（第 ${main.id} 卦）`,
      required: true,
    },
    {
      name: 'changedHexagramId',
      label: '变卦',
      value: `${changed.name}（第 ${changed.id} 卦）`,
      required: true,
    },
    {
      name: 'movingLine',
      label: '动爻',
      value: `第 ${record.movingLine} 爻`,
      required: true,
    },
    ...(record.question?.trim()
      ? [{ name: 'question', label: '所问之事', value: record.question }]
      : []),
    ...(aiSummarySource
      ? [{ name: 'summary', label: 'AI 解读摘要', value: aiSummarySource }]
      : []),
    ...(record.userNote?.trim()
      ? [{ name: 'note', label: '我的备注', value: record.userNote }]
      : []),
    ...(isNicknameSet()
      ? [{ name: 'nickname', label: '显示昵称', value: getNickname() }]
      : []),
  ]

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 1800)
  }

  const handleInterpret = async () => {
    if (aiStatus === 'loading') return
    setAiError(null)
    setStorageWarning(null)
    setAiStatus('loading')
    setAiPhase('thinking')
    setAiText('')
    try {
      let accumulated = ''
      const result = await generateInterpretation(
        {
          mainHexagram: main,
          changedHexagram: changed,
          movingLine: record.movingLine as 1 | 2 | 3 | 4 | 5 | 6,
          question: record.question,
        },
        null,
        (chunk) => {
          accumulated += chunk
          setAiPhase('streaming')
          setAiText(accumulated)
        },
        () => {
          // Reasoning streamed first; keep the view in its "thinking" state
          // so the placeholder can say what is actually happening.
          setAiPhase((phase) => (phase === 'streaming' ? phase : 'thinking'))
        }
      )
      setAiText(result.text)
      setAiStatus('idle')
      setAiPhase('idle')
      const updated: UserRecord = { ...record, aiInterpretation: result.text }
      setRecord(updated)
      const saved = saveRecord(updated)
      setAiSaved(saved)
      if (!saved) {
        setStorageWarning('解读已生成，但未能保存到浏览器，请先下载卦象卡或收藏到云端。')
      }
    } catch (err) {
      let msg: string
      if (err instanceof AIError) {
        switch (err.code) {
          case 'no-api-key':
          case 'missing-api-key':
            msg = err.message || '请先在设置中填写 API Key'
            break
          case 'invalid-api-key':
          case 'unauthorized':
            msg = err.message || 'API Key 无效或已过期'
            break
          case 'rate-limit':
            msg = err.message || '请求过于频繁，请稍后再试'
            break
          case 'timeout':
            msg = '请求超时'
            break
          case 'server-error':
            msg = 'AI 服务暂时不可用，请稍后再试'
            break
          case 'content-filtered':
          case 'input-filtered':
            msg = err.message || '内容触发了安全过滤，请调整提问后重试'
            break
          case 'quota-exceeded':
            msg = err.message || 'API 配额已用完'
            break
          case 'upstream-error':
          case 'token-limit':
            msg = err.message || '上游服务返回错误，请稍后再试'
            break
          case 'network-error':
          default:
            msg = err.message || '网络错误，请检查网络后重试'
        }
        // eslint-disable-next-line no-console
        console.error('[ai]', err.code, err.message, err.cause)
      } else {
        msg =
          err instanceof Error ? err.message || '卦象详解失败' : '卦象详解失败'
      }
      setAiError(msg)
      setAiStatus('error')
      setAiPhase('idle')
    }
  }

  const handleDownload = async () => {
    setDownloadBusy(true)
    try {
      const data = cardDataFromIds({
        mainId: main.id,
        changedId: changed.id,
        movingLine: record.movingLine,
        aiSummary: aiSummarySource,
        userNote: record.userNote ?? undefined,
        timestamp: timestampText,
      })
      if (data) {
        await downloadCardPng(data, `易象阁-起卦-${main.name}.png`)
        showToast('已下载卦象卡')
      }
    } catch (err) {
      console.error('[ResultDisplay] download failed:', err)
      showToast('下载失败')
    } finally {
      setDownloadBusy(false)
    }
  }

  /** Opening the dialog is the whole point of this step — no request yet. */
  const handleShare = () => {
    if (publishedId || publishBusy) return
    setPublishConfirmOpen(true)
  }

  /** Publish only the keys the user ticked in the confirmation dialog. */
  const handleConfirmPublish = async (selected: string[]) => {
    if (publishedId || publishBusy) return
    const input: PublishInput = {
      mainHexagramId: main.id,
      changedHexagramId: changed.id,
      movingLine: record.movingLine,
    }
    if (selected.includes('question') && record.question) {
      input.question = record.question
    }
    if (selected.includes('summary') && aiSummarySource) {
      input.summary = aiSummarySource
    }
    if (selected.includes('note') && record.userNote) {
      input.note = record.userNote
    }
    if (selected.includes('nickname') && isNicknameSet()) {
      input.nickname = getNickname()
    }
    setPublishBusy(true)
    try {
      const res = await publishPost(input)
      setPublishedId(res.id)
      setPublishConfirmOpen(false)
      showToast('已发布到社区卦册')
    } catch (err) {
      console.error('[ResultDisplay] publish failed:', err)
      setPublishConfirmOpen(false)
      showToast(err instanceof Error ? err.message : '发布失败')
    } finally {
      setPublishBusy(false)
    }
  }

  /**
   * Explicit "save to the cloud 卦册" action.
   *
   * localStorage already holds this record (DivinationForm wrote it at
   * divination time), so this button only mirrors it to the Worker. A
   * failure therefore degrades to "local only" rather than losing data.
   *
   * 幂等：首次保存时生成 `clientKey` 并写回本地记录，之后任何重试 / 刷新
   * 后再点都复用同一个键，Worker 按 `(user_id, client_key)` 去重（同键重发
   * 返回既有行 200），不会因为重发而多出一条记录。键生成失败时宁可不发
   * `clientKey`（退化成旧客户端行为），也不发一个非法键触发 400。
   */
  const handleSaveToRecords = async () => {
    if (savedCloudId || saveRecordBusy) return
    setSaveRecordBusy(true)
    try {
      // 键必须从存储里读最新值，而不是 state 快照：第一次失败后 state 里的
      // record 还没有键，重试时若按 state 生成新键就会在云端多出一条。
      const storedKey = getRecord(record.id)?.clientKey
      let clientKey = isClientKey(storedKey)
        ? storedKey
        : isClientKey(record.clientKey)
          ? record.clientKey
          : ''
      if (!clientKey) {
        clientKey = createClientKey()
        if (clientKey) setRecordClientKey(record.id, clientKey)
      }
      const saved = await saveCloudRecord({
        type: record.type,
        question: record.question,
        numbers: record.numbers,
        region: record.region,
        timezone: record.timezone,
        mainHexagramId: record.mainHexagramId,
        movingLine: record.movingLine,
        changedHexagramId: record.changedHexagramId,
        aiInterpretation: record.aiInterpretation,
        userNote: record.userNote,
        ...(clientKey ? { clientKey } : {}),
      })
      // 服务端补键（或纠正）时把最终键写回本地，下次重试才能命中同一条。
      if (saved.clientKey && saved.clientKey !== clientKey) {
        setRecordClientKey(record.id, saved.clientKey)
      }
      setSavedCloudId(saved.id)
      showToast('已收藏到云端卦册')
    } catch (err) {
      console.error('[ResultDisplay] save to records failed:', err)
      showToast('云端暂不可用，记录已存本地')
    } finally {
      setSaveRecordBusy(false)
    }
  }

  const hasCache = aiSaved && Boolean(record.aiInterpretation?.trim())
  const isLoading = aiStatus === 'loading'
  const isError = aiStatus === 'error'
  const hasText = Boolean(aiText?.trim())
  return (
    <>
      <ResultView
        record={record}
        main={main}
        changed={changed}
        movingLine={record.movingLine as 1 | 2 | 3 | 4 | 5 | 6}
        timestampText={timestampText}
        aiText={aiText}
        aiStatus={aiStatus}
        aiPhase={aiPhase}
        aiError={aiError}
        storageWarning={storageWarning}
        hasCache={hasCache}
        isLoading={isLoading}
        isError={isError}
        hasText={hasText}
        toast={toast}
        downloadBusy={downloadBusy}
        publishBusy={publishBusy}
        publishedId={publishedId}
        savedCloudId={savedCloudId}
        saveRecordBusy={saveRecordBusy}
        aiSummarySource={aiSummarySource}
        onInterpret={handleInterpret}
        onDownload={handleDownload}
        onShare={handleShare}
        onSaveToRecords={handleSaveToRecords}
      />
      <PublishConfirm
        open={publishConfirmOpen}
        fields={publishFields}
        busy={publishBusy}
        onCancel={() => setPublishConfirmOpen(false)}
        onConfirm={handleConfirmPublish}
      />
    </>
  )
}

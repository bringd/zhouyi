import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { publishPost, withdrawPost, FeedError, type PublishInput } from '@/lib/feed'

const VALID: PublishInput = {
  mainHexagramId: 1,
  changedHexagramId: 2,
  movingLine: 3,
}

const fetchMock = vi.fn()

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function lastRequest(): { url: string; init: RequestInit } {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url, init }
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('publishPost', () => {
  it('sends only canonical whitelist keys', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ post: { id: 'p1', createdAt: 1700000000000 } }, 201))

    await publishPost({
      ...VALID,
      question: '  问前程  ',
      summary: '摘要',
      nickname: '阿青',
    })

    const { url, init } = lastRequest()
    expect(url.endsWith('/api/feed')).toBe(true)
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(init.body as string)).toEqual({
      mainHexagramId: 1,
      changedHexagramId: 2,
      movingLine: 3,
      question: '问前程',
      summary: '摘要',
      nickname: '阿青',
    })
  })

  it('converts the legacy aiSummary key into summary', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: 'p1', createdAt: '2026-12-01T00:00:00.000Z' }, 201))

    const result = await publishPost({ ...VALID, aiSummary: '旧摘要' })

    const body = JSON.parse(lastRequest().init.body as string)
    expect(body.summary).toBe('旧摘要')
    expect(body.aiSummary).toBeUndefined()
    expect(result).toEqual({ id: 'p1', createdAt: '2026-12-01T00:00:00.000Z' })
  })

  it('reads the id from the new { post } envelope', async () => {
    const post = { id: 'p9', createdAt: 1700000000000, question: null }
    fetchMock.mockResolvedValue(jsonResponse({ post }, 201))

    const result = await publishPost(VALID)

    expect(result.id).toBe('p9')
    expect(result.post).toEqual(post)
  })

  it('blocks an unknown field locally without sending a request', async () => {
    await expect(
      publishPost({ ...VALID, privateNote: 'x' } as unknown as PublishInput),
    ).rejects.toMatchObject({ code: 'unknown_field', status: 0 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('blocks a spoofed author field locally', async () => {
    await expect(
      publishPost({ ...VALID, userId: 'someone-else' } as unknown as PublishInput),
    ).rejects.toBeInstanceOf(FeedError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('surfaces feed_write_disabled with the localised message', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'feed_write_disabled' }, 503))

    await expect(publishPost(VALID)).rejects.toMatchObject({
      code: 'feed_write_disabled',
      status: 503,
      message: '社区发布暂时关闭，请稍后再试',
    })
  })

  it('falls back to an http status message when the body has no error code', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }))

    await expect(publishPost(VALID)).rejects.toMatchObject({
      code: 'http_500',
      message: '发布失败（500）',
    })
  })
})

describe('withdrawPost', () => {
  it('resolves on 204 without a body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))

    await expect(withdrawPost('p1')).resolves.toBeUndefined()

    const { url, init } = lastRequest()
    expect(url.endsWith('/api/feed/p1')).toBe(true)
    expect(init.method).toBe('DELETE')
    expect(init.credentials).toBe('include')
  })

  it('maps 403 to not_author', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'not_author' }, 403))

    await expect(withdrawPost('p1')).rejects.toMatchObject({
      code: 'not_author',
      status: 403,
      message: '只能撤回自己发布的内容',
    })
  })

  it('maps 401 to unauthenticated', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'unauthenticated' }, 401))

    await expect(withdrawPost('p1')).rejects.toMatchObject({
      code: 'unauthenticated',
      message: '请先登录后再操作',
    })
  })

  it('maps 404 to PostNotFound', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'PostNotFound' }, 404))

    await expect(withdrawPost('p1')).rejects.toMatchObject({
      code: 'PostNotFound',
      message: '这条发布已不存在',
    })
  })

  it('url-encodes the id', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))

    await withdrawPost('a b/c')

    expect(lastRequest().url).toContain('/api/feed/a%20b%2Fc')
  })
})

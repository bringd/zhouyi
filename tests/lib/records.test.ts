import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  listCloudRecords,
  saveCloudRecord,
  updateCloudRecordNote,
  deleteCloudRecord,
  getCloudRecordByClientKey,
  updateCloudRecordByClientKey,
  deleteCloudRecordByClientKey,
  normaliseRecord,
  RecordsError,
  messageForRecordsError,
} from '@/lib/records'

const KEY = '11111111-1111-4111-8111-111111111111'
const OTHER_KEY = '22222222-2222-4222-8222-222222222222'
/** Same shape, but with hex letters — `toUpperCase()` actually changes it. */
const KEY_WITH_LETTERS = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

interface MockResponseInit {
  ok?: boolean
  status?: number
  statusText?: string
  body?: unknown
}

function mockResponse({
  ok = true,
  status = ok ? 200 : 500,
  statusText = ok ? 'OK' : 'Internal Server Error',
  body = {},
}: MockResponseInit = {}): Response {
  return {
    ok,
    status,
    statusText,
    json: async () => body,
  } as unknown as Response
}

function stubFetchOnce(res: Response) {
  const fetchMock = vi.fn().mockResolvedValueOnce(res)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** Await a request that must reject, and hand back the typed error. */
async function captureError(promise: Promise<unknown>): Promise<RecordsError> {
  try {
    await promise
  } catch (e) {
    return e as RecordsError
  }
  throw new Error('expected the request to reject')
}

describe('listCloudRecords', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('requests the paginated endpoint with credentials', async () => {
    const fetchMock = stubFetchOnce(mockResponse({ body: { records: [] } }))
    await listCloudRecords({ limit: 10, offset: 5 })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/records?limit=10&offset=5')
    expect(init.credentials).toBe('include')
  })

  it('normalises ISO timestamps to epoch ms and decodes numbers_json', async () => {
    stubFetchOnce(
      mockResponse({
        body: {
          records: [
            {
              id: 'r1',
              type: 'three-number',
              question: '此事可行否',
              numbersJson: '[123,456,789]',
              region: 'Asia/Shanghai',
              timezone: 'Asia/Shanghai',
              mainHexagramId: 1,
              movingLine: 2,
              changedHexagramId: 3,
              aiInterpretation: null,
              userNote: '备注',
              createdAt: '2026-10-20T01:00:00.000Z',
              updatedAt: '2026-10-20T02:00:00.000Z',
            },
          ],
        },
      }),
    )

    const [record] = await listCloudRecords()
    expect(record.createdAt).toBe(Date.parse('2026-10-20T01:00:00.000Z'))
    expect(record.updatedAt).toBe(Date.parse('2026-10-20T02:00:00.000Z'))
    expect(typeof record.createdAt).toBe('number')
    expect(record.numbers).toEqual([123, 456, 789])
    expect(record.userNote).toBe('备注')
    expect(record.question).toBe('此事可行否')
  })

  it('tolerates a corrupt numbers_json column (numbers → null)', async () => {
    stubFetchOnce(
      mockResponse({
        body: {
          records: [
            {
              id: 'r1',
              type: 'three-number',
              numbersJson: 'not-json{',
              mainHexagramId: 1,
              movingLine: 1,
              changedHexagramId: 2,
              createdAt: 1_700_000_000_000,
            },
          ],
        },
      }),
    )
    const [record] = await listCloudRecords()
    expect(record.numbers).toBeNull()
    expect(record.createdAt).toBe(1_700_000_000_000)
  })

  it('returns [] when the payload has no records array', async () => {
    stubFetchOnce(mockResponse({ body: {} }))
    expect(await listCloudRecords()).toEqual([])
  })

  it('upgrades legacy second-precision timestamps to ms', async () => {
    stubFetchOnce(
      mockResponse({
        body: {
          records: [
            {
              id: 'legacy',
              type: 'three-number',
              mainHexagramId: 1,
              movingLine: 1,
              changedHexagramId: 2,
              // Written by an older path as `Date.now() / 1000`.
              createdAt: 1_781_872_481,
              updatedAt: 1_781_872_481,
            },
          ],
        },
      }),
    )
    const [record] = await listCloudRecords()
    expect(record.createdAt).toBe(1_781_872_481_000)
    expect(record.updatedAt).toBe(1_781_872_481_000)
    expect(new Date(record.createdAt).getFullYear()).toBe(2026)
  })

  it('throws on a non-2xx response', async () => {
    stubFetchOnce(mockResponse({ ok: false, status: 500 }))
    await expect(listCloudRecords()).rejects.toThrow(/500/)
  })
})

describe('saveCloudRecord', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('POSTs the mapped payload (numbers as a plain array)', async () => {
    const fetchMock = stubFetchOnce(
      mockResponse({
        status: 201,
        body: { id: 'new-id', createdAt: '2026-10-20T03:00:00.000Z' },
      }),
    )

    const saved = await saveCloudRecord({
      type: 'three-number',
      question: '问事业',
      numbers: [111, 222, 333],
      region: 'Asia/Shanghai',
      timezone: 'Asia/Shanghai',
      mainHexagramId: 5,
      movingLine: 3,
      changedHexagramId: 9,
      aiInterpretation: '解读文本',
      userNote: '我的备注',
    })

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/records')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(sent.numbers).toEqual([111, 222, 333])
    expect(sent.mainHexagramId).toBe(5)
    expect(sent.userNote).toBe('我的备注')

    expect(saved.id).toBe('new-id')
    expect(saved.createdAt).toBe(Date.parse('2026-10-20T03:00:00.000Z'))
  })

  it('throws on validation failure (400)', async () => {
    stubFetchOnce(mockResponse({ ok: false, status: 400, statusText: 'Bad Request' }))
    await expect(
      saveCloudRecord({
        type: 'three-number',
        mainHexagramId: 1,
        movingLine: 1,
        changedHexagramId: 2,
      }),
    ).rejects.toThrow(/400/)
  })
})

describe('updateCloudRecordNote', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PATCHes { userNote } and normalises the returned row', async () => {
    const fetchMock = stubFetchOnce(
      mockResponse({
        body: {
          id: 'r1',
          type: 'three-number',
          mainHexagramId: 1,
          movingLine: 1,
          changedHexagramId: 2,
          userNote: '新备注',
          createdAt: '2026-10-20T01:00:00.000Z',
          updatedAt: '2026-10-20T04:00:00.000Z',
        },
      }),
    )

    const updated = await updateCloudRecordNote('r1', '新备注')

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/records/r1')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(String(init.body))).toEqual({ userNote: '新备注' })
    expect(updated.userNote).toBe('新备注')
    expect(updated.updatedAt).toBe(Date.parse('2026-10-20T04:00:00.000Z'))
  })

  it('throws on 404', async () => {
    stubFetchOnce(mockResponse({ ok: false, status: 404, statusText: 'Not Found' }))
    await expect(updateCloudRecordNote('missing', 'x')).rejects.toThrow(/404/)
  })
})

describe('deleteCloudRecord', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves on 204 without parsing a body', async () => {
    const json = vi.fn()
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 204,
      statusText: 'No Content',
      json,
    } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)

    await expect(deleteCloudRecord('r1')).resolves.toBeUndefined()
    expect(json).not.toHaveBeenCalled()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/records/r1')
    expect(init.method).toBe('DELETE')
  })

  it('throws when the delete fails', async () => {
    stubFetchOnce(mockResponse({ ok: false, status: 500 }))
    await expect(deleteCloudRecord('r1')).rejects.toThrow(/500/)
  })
})

describe('normaliseRecord: clientKey / legacy', () => {
  it('keeps a valid key and marks the row non-legacy', () => {
    const record = normaliseRecord({
      id: 'r1',
      clientKey: KEY,
      createdAt: 1_700_000_000_000,
    })
    expect(record.clientKey).toBe(KEY)
    expect(record.legacy).toBe(false)
  })

  it('accepts the snake_case column name', () => {
    const record = normaliseRecord({
      id: 'r1',
      client_key: KEY,
      createdAt: 1_700_000_000_000,
    })
    expect(record.clientKey).toBe(KEY)
    expect(record.legacy).toBe(false)
  })

  it('drops a malformed key and marks the row legacy', () => {
    for (const bad of [
      '',
      'not-a-uuid',
      KEY_WITH_LETTERS.toUpperCase(),
      42,
    ]) {
      const record = normaliseRecord({
        id: 'r1',
        clientKey: bad as unknown as string,
        createdAt: 1_700_000_000_000,
      })
      expect(record.clientKey).toBeNull()
      expect(record.legacy).toBe(true)
    }
  })

  it('treats a row without the column as legacy', () => {
    const record = normaliseRecord({ id: 'r1', createdAt: 1_700_000_000_000 })
    expect(record.clientKey).toBeNull()
    expect(record.legacy).toBe(true)
  })
})

describe('saveCloudRecord: clientKey', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends the clientKey it was given', async () => {
    const fetchMock = stubFetchOnce(
      mockResponse({ status: 201, body: { id: 'r1', createdAt: 1, clientKey: KEY } }),
    )
    await saveCloudRecord({
      type: 'three-number',
      mainHexagramId: 1,
      movingLine: 1,
      changedHexagramId: 2,
      clientKey: KEY,
    })
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String(init.body)).clientKey).toBe(KEY)
  })

  it('reads the key out of the { record } envelope', async () => {
    stubFetchOnce(
      mockResponse({
        status: 200,
        body: {
          id: 'r1',
          createdAt: '2026-10-20T03:00:00.000Z',
          record: { id: 'r1', clientKey: KEY, createdAt: '2026-10-20T03:00:00.000Z' },
        },
      }),
    )
    const saved = await saveCloudRecord({
      type: 'three-number',
      mainHexagramId: 1,
      movingLine: 1,
      changedHexagramId: 2,
      clientKey: KEY,
    })
    expect(saved.id).toBe('r1')
    expect(saved.clientKey).toBe(KEY)
    expect(saved.createdAt).toBe(Date.parse('2026-10-20T03:00:00.000Z'))
  })

  it('reports the server-minted key for an old-style response', async () => {
    stubFetchOnce(
      mockResponse({
        status: 201,
        body: { id: 'r1', createdAt: 1, clientKey: OTHER_KEY },
      }),
    )
    const saved = await saveCloudRecord({
      type: 'three-number',
      mainHexagramId: 1,
      movingLine: 1,
      changedHexagramId: 2,
    })
    expect(saved.clientKey).toBe(OTHER_KEY)
  })

  it('returns null when the response carries no key', async () => {
    stubFetchOnce(mockResponse({ status: 201, body: { id: 'r1', createdAt: 1 } }))
    const saved = await saveCloudRecord({
      type: 'three-number',
      mainHexagramId: 1,
      movingLine: 1,
      changedHexagramId: 2,
    })
    expect(saved.clientKey).toBeNull()
  })
})

describe('error mapping', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('exposes the stable code and a friendly message that still carries the status', async () => {
    const cases: Array<[number, string, string]> = [
      [503, 'records_write_disabled', '云端卦册暂时关闭写入'],
      [401, 'unauthenticated', '请先登录后再操作'],
      [404, 'record_not_found', '这条记录已不存在'],
      [400, 'immutable_field', '不能修改的字段'],
      [400, 'field_invalid', '不符合要求'],
      [400, 'ValidationError', '不符合要求'],
    ]
    for (const [status, code, snippet] of cases) {
      stubFetchOnce(
        mockResponse({ ok: false, status, body: { error: code } }),
      )
      await expect(
        saveCloudRecord({
          type: 'three-number',
          mainHexagramId: 1,
          movingLine: 1,
          changedHexagramId: 2,
        }),
      ).rejects.toMatchObject({ code, status })
      vi.unstubAllGlobals()

      stubFetchOnce(mockResponse({ ok: false, status, body: { error: code } }))
      const err = await captureError(
        saveCloudRecord({
          type: 'three-number',
          mainHexagramId: 1,
          movingLine: 1,
          changedHexagramId: 2,
        }),
      )
      expect(err).toBeInstanceOf(RecordsError)
      expect(err.message).toContain(snippet)
      expect(err.message).toContain(String(status))
      vi.unstubAllGlobals()
    }
  })

  it('falls back to HTTP <status> when the body has no error code', async () => {
    stubFetchOnce(mockResponse({ ok: false, status: 502, statusText: 'Bad Gateway' }))
    await expect(
      saveCloudRecord({
        type: 'three-number',
        mainHexagramId: 1,
        movingLine: 1,
        changedHexagramId: 2,
      }),
    ).rejects.toMatchObject({ code: 'http_502', status: 502 })
  })

  it('falls back when the error body is not JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: async () => {
        throw new SyntaxError('Unexpected token <')
      },
    } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)
    const err = await captureError(
      saveCloudRecord({
        type: 'three-number',
        mainHexagramId: 1,
        movingLine: 1,
        changedHexagramId: 2,
      }),
    )
    expect(err.code).toBe('http_500')
    expect(err.message).toBe('HTTP 500 Internal Server Error')
  })

  it('messageForRecordsError keeps the fallback for unknown codes', () => {
    expect(messageForRecordsError('nope', 'HTTP 418')).toBe('HTTP 418')
    expect(messageForRecordsError('unauthenticated', 'HTTP 401', 401)).toBe(
      '请先登录后再操作（HTTP 401）',
    )
    expect(messageForRecordsError('unauthenticated', 'HTTP 401')).toBe(
      '请先登录后再操作',
    )
  })
})

describe('by-client-key', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('GET returns the normalised record', async () => {
    const fetchMock = stubFetchOnce(
      mockResponse({
        body: {
          record: {
            id: 'r1',
            clientKey: KEY,
            numbersJson: '[1,2,3]',
            createdAt: '2026-10-20T01:00:00.000Z',
            updatedAt: '2026-10-20T02:00:00.000Z',
          },
        },
      }),
    )
    const record = await getCloudRecordByClientKey(KEY)
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[0]).toBe(
      `/api/records/by-client-key/${KEY}`,
    )
    expect(record.id).toBe('r1')
    expect(record.clientKey).toBe(KEY)
    expect(record.legacy).toBe(false)
    expect(record.numbers).toEqual([1, 2, 3])
  })

  it('GET throws record_not_found when the envelope has no record', async () => {
    stubFetchOnce(mockResponse({ body: {} }))
    await expect(getCloudRecordByClientKey(KEY)).rejects.toMatchObject({
      code: 'record_not_found',
      status: 404,
    })
  })

  it('PATCH sends only the patch and returns the record', async () => {
    const fetchMock = stubFetchOnce(
      mockResponse({
        body: { record: { id: 'r1', clientKey: KEY, userNote: '新备注' } },
      }),
    )
    const record = await updateCloudRecordByClientKey(KEY, { userNote: '新备注' })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`/api/records/by-client-key/${KEY}`)
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(String(init.body))).toEqual({ userNote: '新备注' })
    expect(record.userNote).toBe('新备注')
  })

  it('PATCH surfaces immutable_field from the Worker', async () => {
    stubFetchOnce(
      mockResponse({ ok: false, status: 400, body: { error: 'immutable_field', field: 'type' } }),
    )
    await expect(
      updateCloudRecordByClientKey(KEY, { question: 'x' }),
    ).rejects.toMatchObject({ code: 'immutable_field', status: 400 })
  })

  it('DELETE resolves on 204 without parsing a body', async () => {
    const json = vi.fn()
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 204,
      statusText: 'No Content',
      json,
    } as unknown as Response)
    vi.stubGlobal('fetch', fetchMock)

    await expect(deleteCloudRecordByClientKey(KEY)).resolves.toBeUndefined()
    expect(json).not.toHaveBeenCalled()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`/api/records/by-client-key/${KEY}`)
    expect(init.method).toBe('DELETE')
  })

  it('DELETE maps a 404 to record_not_found', async () => {
    stubFetchOnce(
      mockResponse({ ok: false, status: 404, body: { error: 'record_not_found' } }),
    )
    await expect(deleteCloudRecordByClientKey(KEY)).rejects.toMatchObject({
      code: 'record_not_found',
      status: 404,
    })
  })

  it('encodes the key in the path', async () => {
    const fetchMock = stubFetchOnce(mockResponse({ body: { record: { id: 'r1' } } }))
    await getCloudRecordByClientKey('a/b?c')
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[0]).toBe(
      '/api/records/by-client-key/a%2Fb%3Fc',
    )
  })
})

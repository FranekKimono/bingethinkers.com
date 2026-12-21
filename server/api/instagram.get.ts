import { getRuntimeEnv } from '../utils/runtime-env'

function safeHttpsUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' ? parsed.href : ''
  } catch {
    return ''
  }
}

export default defineEventHandler(async (event) => {
  const token = getRuntimeEnv(event, 'INSTAGRAM_TOKEN')
  const accountId = getRuntimeEnv(event, 'INSTAGRAM_ACCOUNT_ID')

  if (!token || !accountId) {
    return { posts: [], error: 'Instagram not configured' }
  }

  try {
    const fields = 'id,caption,media_type,media_url,permalink,thumbnail_url,timestamp'
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(accountId)}/media?fields=${fields}&limit=9`

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })

    if (!res.ok) {
      console.error('Instagram API HTTP error:', res.status)
      return { posts: [], error: 'Instagram feed is unavailable' }
    }

    const data = await res.json()

    if (data.error) {
      console.error('Instagram API error:', data.error)
      return { posts: [], error: 'Instagram feed is unavailable' }
    }

    setResponseHeader(event, 'Cache-Control', 'public, max-age=300')

    return {
      posts: (data.data || [])
        .map((post: any) => ({
          id: String(post.id || ''),
          caption: typeof post.caption === 'string' ? post.caption.slice(0, 120) : '',
          type: String(post.media_type || ''),
          url: safeHttpsUrl(post.media_url),
          permalink: safeHttpsUrl(post.permalink),
          thumbnail: safeHttpsUrl(post.thumbnail_url) || safeHttpsUrl(post.media_url),
          date: String(post.timestamp || ''),
        }))
        .filter((post: { id: string; permalink: string; thumbnail: string }) =>
          post.id && post.permalink && post.thumbnail,
        ),
    }
  } catch (e: any) {
    console.error('Instagram fetch failed:', e)
    return { posts: [], error: 'Instagram feed is unavailable' }
  }
})

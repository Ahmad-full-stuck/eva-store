import type { Env, ProductRow, StoreProduct, ProductColor } from './types'
import { toProduct } from './types'
import { hashPin, hashPassword, ensureAuthSchema } from './auth'
import { blockSubscription, deleteSubscription, ensurePushSchema, listBlockedSubscriptions, listSubscriptions, pushConfigured, saveSubscription, sendPushToAll, unblockSubscription } from './push'

/**
 * Public catalog/content payloads are cached on Cloudflare's edge (see
 * index.ts). Any admin write must drop those entries or the storefront keeps
 * serving the stale copy until the TTL expires.
 */
const CACHE_VERSION = 'v2'
const PUBLIC_CACHE_PATHS = ['/api/products', '/api/categories', '/api/routes', '/api/content', '/api/settings']

const purgePublicCache = async (storeOrigin: string): Promise<void> => {
  const origins = storeOrigin.startsWith('https://al-dafah.')
    ? [storeOrigin]
    : [storeOrigin, 'https://ahmad-full-stuck.github.io', 'https://www.eva-store.com']
  const keys: Request[] = []
  for (const origin of origins) {
    for (const path of PUBLIC_CACHE_PATHS) {
      const url = new URL(`${origin}${path}`)
      // Cache API keys must be fully-qualified URLs — same shape as index.ts.
      url.searchParams.set('__eva', CACHE_VERSION)
      keys.push(new Request(url.toString()))
    }
  }
  await Promise.all(keys.map((key) => caches.default.delete(key).catch(() => false)))
}

const STATUS_LABELS: Record<string, string> = {
  new: 'طلب جديد',
  contacted: 'تم التواصل',
  shipped: 'تم الشحن',
  done: 'مكتمل',
}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

const text = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value.trim() || fallback : fallback

const num = (value: unknown, fallback = 0): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[^\d.-]/g, ''))
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

const flag = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : fallback)

const parseJsonField = <T,>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'object') return value as T
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return fallback
    }
  }
  return fallback
}

const ORDER_STATUSES = ['new', 'contacted', 'shipped', 'done']

// An order counts toward the success rate as soon as it is out for delivery
// (shipped) or fully done — i.e. "shipped and above", not only "done".
const SUCCESS_STATUSES = new Set(['shipped', 'done'])
const isSuccessStatus = (status: string): boolean => SUCCESS_STATUSES.has(status)

const CHANNEL_LABELS: Record<string, string> = {
  web: 'الموقع',
  whatsapp: 'واتساب',
  phone: 'هاتف',
  instagram: 'إنستغرام',
  facebook: 'فيسبوك',
  telegram: 'تيليجرام',
}

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
const AR_MONTHS_SHORT = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس']

// SQLite stores created_at as "YYYY-MM-DD HH:MM:SS" in UTC with no zone suffix,
// so append "Z" and read with the getUTC* accessors to stay timezone-proof.
const orderDateKeys = (value: unknown): { month: string; day: string } | null => {
  const raw = text(value)
  if (!raw) return null
  const base = raw.includes('T') ? raw : raw.replace(' ', 'T')
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(base) ? base : `${base}Z`
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const pad = (n: number) => String(n).padStart(2, '0')
  const month = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
  return { month, day: `${month}-${pad(d.getUTCDate())}` }
}

const monthLabel = (key: string, short = false): string => {
  const [y, m] = key.split('-')
  const idx = Number(m) - 1
  const name = (short ? AR_MONTHS_SHORT : AR_MONTHS)[idx] ?? m
  return `${name} ${y}`
}

// Rounded to one decimal so percentages read cleanly (e.g. 33.3 instead of 33.3333).
const pctOf = (part: number, whole: number): number => (whole ? Math.round((part / whole) * 1000) / 10 : 0)

const slugify = (value: string): string => {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || `item-${Date.now().toString(36)}`
}

const normalizeColors = (value: unknown, stock: number): ProductColor[] => {
  if (!Array.isArray(value)) return []
  return value
    .map((item, index) => {
      const record = (item ?? {}) as Record<string, unknown>
      const hex = text(record.hex, '').toLowerCase()
      return {
        id: text(record.id, `color-${index + 1}`),
        name: text(record.name, `لون ${index + 1}`),
        hex: /^#[0-9a-f]{3,8}$/.test(hex) ? hex : '#8e6e7d',
        available: flag(record.available, true),
        stockMeters: Math.max(0, num(record.stockMeters, stock)),
        image: typeof record.image === 'string' ? record.image : undefined,
      } satisfies ProductColor
    })
    .filter((color) => Boolean(color))
}

interface ProductInput {
  id?: string
  slug?: string
  name?: string
  type?: string
  categoryId?: string
  description?: string
  price?: number | string
  compareAtPrice?: number | string | null
  image?: string
  images?: unknown
  colors?: unknown
  colorsEnabled?: boolean
  specs?: unknown
  faqs?: unknown
  isNew?: boolean
  isFeatured?: boolean
  hidden?: boolean
  stockMeters?: number | string
  sourceUrl?: string
  createdAt?: string
  sort_order?: number
}

const jsonColumn = (value: unknown, fallback: string): string => {
  if (value === undefined || value === null) return fallback
  try {
    return JSON.stringify(value)
  } catch {
    return fallback
  }
}

const buildProduct = (input: ProductInput, existing?: ProductRow) => {
  const slug = text(input.slug, existing ? existing.slug : slugify(text(input.name, '')))
  const name = text(input.name, existing ? existing.name : '')
  const images = Array.isArray(input.images)
    ? (input.images as unknown[]).filter((item): item is string => typeof item === 'string' && item.length > 0)
    : null
  const stock = Math.max(0, num(input.stockMeters, existing ? existing.stock_meters : 10))
  const image = text(input.image, (images && images[0]) || (existing ? existing.image : 'fabrics/hero.jpg'))
  const imagesJson = images
    ? jsonColumn(images.length ? images : [image], existing ? existing.images_json : '[]')
    : existing
      ? existing.images_json
      : jsonColumn([image], '[]')
  const colorsJson =
    input.colors === undefined && existing
      ? existing.colors_json
      : jsonColumn(normalizeColors(input.colors, stock), existing ? existing.colors_json : '[]')
  return {
    id: slug,
    slug,
    name,
    type: text(input.type, existing ? existing.type : 'قماش'),
    categoryId: text(input.categoryId, existing ? existing.category_id : 'plain'),
    description: text(input.description, existing ? existing.description : ''),
    price: Math.max(0, num(input.price, existing ? existing.price : 0)),
    compareAtPrice:
      input.compareAtPrice === null ? null : Number.isFinite(num(input.compareAtPrice, NaN)) ? num(input.compareAtPrice, 0) : (existing?.compare_at_price ?? null),
    image,
    images: imagesJson,
    colors: colorsJson,
    specs: jsonColumn(input.specs, existing ? existing.specs_json : '{}'),
    faqs: jsonColumn(input.faqs, existing ? existing.faqs_json : '[]'),
    colorsEnabled: (input.colorsEnabled === undefined ? existing?.colors_enabled === undefined || existing.colors_enabled === 1 : input.colorsEnabled) ? 1 : 0,
    isNew: (input.isNew === undefined ? existing?.is_new === 1 : input.isNew) ? 1 : 0,
    isFeatured: (input.isFeatured === undefined ? existing ? existing.is_featured === 1 : true : input.isFeatured) ? 1 : 0,
    hidden: (input.hidden === undefined ? existing?.hidden === 1 : input.hidden) ? 1 : 0,
    stock: stock,
    sourceUrl: text(input.sourceUrl, existing ? existing.source_url : ''),
    createdAt: text(input.createdAt, existing ? existing.created_at : new Date().toISOString().slice(0, 10)),
    sortOrder: num(input.sort_order, existing ? existing.sort_order : 0),
  }
}

const UPSERT_SQL = `INSERT INTO products
  (id, slug, name, type, category_id, description, price, compare_at_price, image, images_json, colors_json,
   specs_json, faqs_json, colors_enabled, is_new, is_featured, hidden, stock_meters, source_url, origin,
   sort_order, created_at, updated_at)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, datetime('now'))
  ON CONFLICT(slug) DO UPDATE SET
    name = excluded.name, type = excluded.type, category_id = excluded.category_id,
    description = excluded.description, price = excluded.price, compare_at_price = excluded.compare_at_price,
    image = excluded.image, images_json = excluded.images_json, colors_json = excluded.colors_json,
    specs_json = excluded.specs_json, faqs_json = excluded.faqs_json, colors_enabled = excluded.colors_enabled,
    is_new = excluded.is_new, is_featured = excluded.is_featured, hidden = excluded.hidden,
    stock_meters = excluded.stock_meters, source_url = excluded.source_url, sort_order = excluded.sort_order,
    updated_at = datetime('now')`

const bindProduct = (value: ReturnType<typeof buildProduct>, origin: string) => [
  value.id,
  value.slug,
  value.name,
  value.type,
  value.categoryId,
  value.description,
  value.price,
  value.compareAtPrice,
  value.image,
  value.images,
  value.colors,
  value.specs,
  value.faqs,
  value.colorsEnabled,
  value.isNew,
  value.isFeatured,
  value.hidden,
  value.stock,
  value.sourceUrl,
  origin,
  value.sortOrder,
  value.createdAt,
]

const readBody = async <T>(request: Request): Promise<T | null> => {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

const UPDATE_SQL = `UPDATE products SET
  id = ?1, slug = ?2, name = ?3, type = ?4, category_id = ?5, description = ?6, price = ?7,
  compare_at_price = ?8, image = ?9, images_json = ?10, colors_json = ?11, specs_json = ?12,
  faqs_json = ?13, colors_enabled = ?14, is_new = ?15, is_featured = ?16, hidden = ?17,
  stock_meters = ?18, source_url = ?19, origin = ?20, sort_order = ?21, created_at = ?22,
  updated_at = datetime('now')
WHERE id = ?23`

const findExisting = async (env: Env, keys: string[]): Promise<ProductRow | null> => {
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))]
  if (!unique.length) return null
  const [a, b] = unique
  if (!b) return env.DB.prepare('SELECT * FROM products WHERE id = ?1 OR slug = ?1 LIMIT 1').bind(a).first<ProductRow>()
  return env.DB.prepare('SELECT * FROM products WHERE id = ?1 OR slug = ?1 OR id = ?2 OR slug = ?2 LIMIT 1')
    .bind(a, b)
    .first<ProductRow>()
}

type PersistResult = { ok: true; slug: string; status: number } | { ok: false; error: string }

const persistProduct = async (
  env: Env,
  input: ProductInput,
  existing: ProductRow | null,
  origin: string,
): Promise<PersistResult> => {
  const value = buildProduct(input, existing ?? undefined)
  if (!existing) {
    await env.DB.prepare(UPSERT_SQL).bind(...bindProduct(value, origin)).run()
    return { ok: true, slug: value.slug, status: 201 }
  }
  if (value.slug !== existing.slug || value.id !== existing.id) {
    const clash = await env.DB.prepare('SELECT id FROM products WHERE (id = ?1 OR slug = ?1) AND id != ?2 LIMIT 1')
      .bind(value.slug, existing.id)
      .first<{ id: string }>()
    if (clash) return { ok: false, error: 'رابط مستخدم لمنتج آخر' }
  }
  await env.DB.prepare(UPDATE_SQL).bind(...bindProduct(value, origin), existing.id).run()
  return { ok: true, slug: value.slug, status: 200 }
}

const dataUrlToKey = (dataUrl: string, product: string): { key: string; bytes: number; type: string; data: string } | null => {
  const match = /^data:([^;,]+)?;base64,(.*)$/s.exec(dataUrl)
  if (!match) return null
  const type = (match[1] || 'image/jpeg').toLowerCase()
  if (!/^image\/(jpeg|jpg|png|webp|gif|avif)$/.test(type)) return null
  const extension = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
  const base = product.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'upload'
  const key = `products/${base}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${extension}`
  return { key, bytes: Math.floor((match[2].length * 3) / 4), type, data: match[2] }
}

export async function handleAdmin(
  request: Request,
  env: Env,
  rest: string[],
  method: string,
  ctx?: ExecutionContext,
): Promise<Response> {
  const [resource, id] = rest

  if (resource === 'products') {
    if (method === 'GET') {
      const rows = await env.DB.prepare('SELECT * FROM products ORDER BY sort_order ASC, created_at DESC, name ASC').all<ProductRow>()
      return json({ data: (rows.results ?? []).map(toProduct) })
    }
    if (method === 'POST' && id !== 'import') {
      const body = await readBody<ProductInput>(request)
      if (!body?.name) return json({ error: 'اسم المنتج مطلوب' }, 400)
      const existing = await findExisting(env, [text(body.id), text(body.slug) || slugify(text(body.name))])
      const result = await persistProduct(env, body, existing, existing ? existing.origin : 'admin')
      if (!result.ok) return json({ error: result.error }, 409)
      await purgePublicCache(env.STORE_ORIGIN)
      return json({ data: { slug: result.slug } }, result.status)
    }
    if (method === 'POST' && id === 'import') {
      const body = await readBody<{ products?: ProductInput[] }>(request)
      const list = Array.isArray(body?.products) ? body.products : []
      if (!list.length) return json({ error: 'لا توجد منتجات للاستيراد' }, 400)
      let saved = 0
      for (const item of list) {
        if (!item?.name) continue
        const existing = await findExisting(env, [text(item.id), text(item.slug) || slugify(text(item.name))])
        const result = await persistProduct(env, item, existing, existing ? existing.origin : 'import')
        if (result.ok) saved += 1
      }
      await purgePublicCache(env.STORE_ORIGIN)
      return json({ data: { imported: saved } }, 201)
    }
    if (method === 'PUT' && id) {
      const slug = decodeURIComponent(id)
      const body = await readBody<ProductInput>(request)
      if (!body) return json({ error: 'بيانات غير صالحة' }, 400)
      const existing = await env.DB.prepare('SELECT * FROM products WHERE id = ?1 OR slug = ?1').bind(slug).first<ProductRow>()
      if (!existing) return json({ error: 'المنتج غير موجود' }, 404)
      const result = await persistProduct(env, { ...body, slug: body.slug || slug }, existing, existing.origin)
      if (!result.ok) return json({ error: result.error }, 409)
      await purgePublicCache(env.STORE_ORIGIN)
      return json({ data: { slug: result.slug } })
    }
    if (method === 'DELETE' && id) {
      const slug = decodeURIComponent(id)
      const hard = new URL(request.url).searchParams.get('hard') === '1'
      if (hard) {
        await env.DB.prepare('DELETE FROM products WHERE slug = ?1').bind(slug).run()
      } else {
        await env.DB.prepare('UPDATE products SET hidden = 1, updated_at = datetime(\'now\') WHERE slug = ?1').bind(slug).run()
      }
      await purgePublicCache(env.STORE_ORIGIN)
      return json({ data: { slug, deleted: true } })
    }
  }

  if (resource === 'upload' && method === 'POST') {
    const body = await readBody<{ dataUrl?: string; product?: string }>(request)
    if (!body?.dataUrl) return json({ error: 'لا توجد صورة' }, 400)
    const parsed = dataUrlToKey(body.dataUrl, text(body.product, 'upload'))
    if (!parsed) return json({ error: 'صيغة الصورة غير مدعومة' }, 400)
    if (parsed.bytes > 1700000) return json({ error: 'حجم الصورة يتجاوز 1.7 ميجابايت' }, 413)
    const bytes = Uint8Array.from(atob(parsed.data), (char) => char.charCodeAt(0))
    try {
      await env.DB.prepare('ALTER TABLE media ADD COLUMN content BLOB').run()
    } catch {
      /* exists */
    }
    try {
      await env.DB.prepare("ALTER TABLE media ADD COLUMN type TEXT NOT NULL DEFAULT 'image/jpeg'").run()
    } catch {
      /* exists */
    }
    await env.DB.prepare('INSERT OR REPLACE INTO media (key, url, bytes, product, type, content) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(parsed.key, `/media/${parsed.key}`, parsed.bytes, text(body.product), parsed.type, bytes)
      .run()
    return json({ data: { url: `/media/${parsed.key}`, key: parsed.key } }, 201)
  }

  if (resource === 'upload' && method === 'DELETE') {
    const body = await readBody<{ key?: string }>(request)
    const key = text(body?.key)
    if (!key) return json({ error: 'مفتاح الصورة مطلوب' }, 400)
    const result = await env.DB.prepare('DELETE FROM media WHERE key = ?1').bind(key).run()
    if (env.MEDIA) await env.MEDIA.delete(key)
    if (!result.meta.changes) return json({ error: 'الصورة غير موجودة' }, 404)
    return json({ data: true })
  }

  if (resource === 'content') {
    if (method === 'GET') {
      const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'content'").first<{ value: string }>()
      return json({ data: row ? JSON.parse(row.value) : null })
    }
    if (method === 'PUT') {
      const body = await readBody<Record<string, unknown>>(request)
      if (!body || typeof body !== 'object') return json({ error: 'بيانات غير صالحة' }, 400)
      const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'content'").first<{ value: string }>()
      const merged = { ...(row ? (JSON.parse(row.value) as Record<string, unknown>) : {}), ...body }
      await env.DB.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES ('content', ?1, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
      ).bind(JSON.stringify(merged)).run()
      await purgePublicCache(env.STORE_ORIGIN)
      return json({ data: merged })
    }
  }

  if (resource === 'settings') {
    if (method === 'GET') {
      const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'store'").first<{ value: string }>()
      return json({ data: row ? JSON.parse(row.value) : {} })
    }
    if (method === 'PUT') {
      const body = await readBody<Record<string, unknown>>(request)
      if (!body) return json({ error: 'بيانات غير صالحة' }, 400)
      const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'store'").first<{ value: string }>()
      const merged = { ...(row ? (JSON.parse(row.value) as Record<string, unknown>) : {}), ...body }
      await env.DB.prepare(
        "INSERT INTO settings (key, value, updated_at) VALUES ('store', ?1, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
      ).bind(JSON.stringify(merged)).run()
      await purgePublicCache(env.STORE_ORIGIN)
      return json({ data: merged })
    }
  }

  if (resource === 'pin' && method === 'POST') {
    const body = await readBody<{ pin?: string }>(request)
    const pin = text(body?.pin)
    if (!/^\d{4,12}$/.test(pin)) return json({ error: 'الرمز يجب أن يكون من 4 إلى 12 رقماً' }, 400)
    const hashed = await hashPin(pin)
    await env.DB.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES ('admin_pin', ?1, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')",
    ).bind(hashed).run()
    return json({ data: { changed: true } })
  }

  if (resource === 'admins') {
    await ensureAuthSchema(env)
    if (method === 'GET') {
      const result = await env.DB.prepare('SELECT id, username, display_name, created_at FROM admins ORDER BY created_at ASC').all()
      return json({ data: result.results ?? [] })
    }
    if (method === 'POST') {
      const body = await readBody<{ username?: string; password?: string; displayName?: string }>(request)
      const username = text(body?.username).toLowerCase()
      const password = typeof body?.password === 'string' ? body.password : ''
      if (!/^[a-z0-9_.-]{3,24}$/.test(username)) return json({ error: 'اسم المستخدم: 3-24 حرفاً لاتينياً أو أرقاماً' }, 400)
      if (password.length < 6) return json({ error: 'كلمة المرور: 6 أحرف على الأقل' }, 400)
      const existing = await env.DB.prepare('SELECT id FROM admins WHERE username = ?1').bind(username).first()
      if (existing) return json({ error: 'اسم المستخدم مستخدم بالفعل' }, 409)
      const hash = await hashPassword(password)
      const id = `admin-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      await env.DB.prepare('INSERT INTO admins (id, username, password_hash, display_name) VALUES (?1, ?2, ?3, ?4)')
        .bind(id, username, hash, text(body?.displayName))
        .run()
      return json({ data: { id, username } }, 201)
    }
    if (method === 'PATCH' && id) {
      const target = decodeURIComponent(id)
      const body = await readBody<{ password?: string; displayName?: string }>(request)
      if (typeof body?.password === 'string') {
        if (body.password.length < 6) return json({ error: 'كلمة المرور: 6 أحرف على الأقل' }, 400)
        const hash = await hashPassword(body.password)
        const result = await env.DB.prepare('UPDATE admins SET password_hash = ?1 WHERE id = ?2').bind(hash, target).run()
        if (!result.meta.changes) return json({ error: 'المدير غير موجود' }, 404)
        await env.DB.prepare('DELETE FROM sessions WHERE admin_id = ?1').bind(target).run()
        return json({ data: { id: target, passwordChanged: true } })
      }
      if (typeof body?.displayName === 'string') {
        const result = await env.DB.prepare('UPDATE admins SET display_name = ?1 WHERE id = ?2')
          .bind(text(body.displayName), target)
          .run()
        if (!result.meta.changes) return json({ error: 'المدير غير موجود' }, 404)
        return json({ data: { id: target, displayName: text(body.displayName) } })
      }
      return json({ error: 'لا توجد بيانات للتعديل' }, 400)
    }
    if (method === 'DELETE' && id) {
      const target = decodeURIComponent(id)
      const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first<{ n: number }>()
      if ((count?.n ?? 0) <= 1) return json({ error: 'لا يمكن حذف آخر مدير في المتجر' }, 400)
      const result = await env.DB.prepare('DELETE FROM admins WHERE id = ?1').bind(target).run()
      if (!result.meta.changes) return json({ error: 'المدير غير موجود' }, 404)
      await env.DB.prepare('DELETE FROM sessions WHERE admin_id = ?1').bind(target).run()
      return json({ data: { id: target, deleted: true } })
    }
  }

  if (resource === 'orders') {
    if (method === 'GET') {
      const result = await env.DB.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 500').all()
      return json({ data: result.results ?? [] })
    }
    if (method === 'PATCH' && id) {
      const body = await readBody<{ status?: string }>(request)
      const status = text(body?.status)
      if (!ORDER_STATUSES.includes(status)) return json({ error: 'حالة غير صالحة' }, 400)
      const orderNumber = decodeURIComponent(id)
      const result = await env.DB.prepare("UPDATE orders SET status = ?1, updated_at = datetime('now') WHERE order_number = ?2")
        .bind(status, orderNumber)
        .run()
      if (!result.meta.changes) return json({ error: 'الطلب غير موجود' }, 404)
      // Tell every signed-in device the order moved forward (and the customer
      // picks the same change up on the tracking page, which polls this row).
      if (pushConfigured(env)) {
        const push = sendPushToAll(env, {
          title: `تحديث حالة الطلب • إيفا ستور`,
          body: `#${orderNumber}\n${STATUS_LABELS[status] || status}`,
          data: { orderNumber, status, url: '/#/admin' },
        }).catch((error) => {
          console.log(`[push] order=${orderNumber} status=${status} failed ${error instanceof Error ? error.message : String(error)}`)
          return null
        })
        if (ctx) ctx.waitUntil(push)
        else await push
      }
      return json({ data: { orderNumber, status } })
    }
    if (method === 'DELETE' && id) {
      const result = await env.DB.prepare('DELETE FROM orders WHERE order_number = ?1')
        .bind(decodeURIComponent(id))
        .run()
      if (!result.meta.changes) return json({ error: 'الطلب غير موجود' }, 404)
      return json({ data: { orderNumber: decodeURIComponent(id), deleted: true } })
    }
  }

  if (resource === 'stats' && method === 'GET') {
    const url = new URL(request.url)
    const requestedMonth = text(url.searchParams.get('month'))
    const result = await env.DB.prepare(
      'SELECT status, customer, totals, channel, created_at FROM orders ORDER BY created_at DESC LIMIT 5000',
    ).all()
    const rows = (result.results ?? []) as Record<string, unknown>[]

    interface Stat {
      month: string
      day: string
      status: string
      channel: string
      region: string
      revenue: number
    }

    const parsed: Stat[] = []
    const monthSet = new Set<string>()
    for (const row of rows) {
      const keys = orderDateKeys(row.created_at)
      if (!keys) continue
      const customer = parseJsonField<Record<string, unknown>>(row.customer, {})
      const totals = parseJsonField<Record<string, number>>(row.totals, {})
      const revenue = num(totals.total ?? 0)
      parsed.push({
        month: keys.month,
        day: keys.day,
        status: text(row.status, 'new'),
        channel: text(row.channel, 'web'),
        region: text(customer.governorate) || text(customer.region),
        revenue,
      })
      monthSet.add(keys.month)
    }

    // Last 12 calendar months (UTC), oldest -> newest, for the monthly chart.
    const now = new Date()
    const monthKeys: string[] = []
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
      monthKeys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
    }

    const monthlyAgg = new Map<string, { orders: number; completed: number; revenue: number }>()
    for (const key of monthKeys) monthlyAgg.set(key, { orders: 0, completed: 0, revenue: 0 })
    for (const s of parsed) {
      const b = monthlyAgg.get(s.month)
      if (!b) continue
      b.orders += 1
      if (isSuccessStatus(s.status)) b.completed += 1
      b.revenue += s.revenue
    }
    const monthly = monthKeys.map((key) => {
      const b = monthlyAgg.get(key) ?? { orders: 0, completed: 0, revenue: 0 }
      return { month: key, label: monthLabel(key, true), orders: b.orders, completed: b.completed, revenue: b.revenue }
    })

    const defaultMonth = [...monthSet].sort().pop() ?? monthKeys[monthKeys.length - 1]
    const activeMonth = requestedMonth && (monthSet.has(requestedMonth) || monthKeys.includes(requestedMonth)) ? requestedMonth : defaultMonth
    const inMonth = parsed.filter((s) => s.month === activeMonth)

    const total = inMonth.length
    const completed = inMonth.filter((s) => isSuccessStatus(s.status)).length
    const revenue = inMonth.reduce((sum, s) => sum + s.revenue, 0)

    const statusMap = new Map<string, number>()
    for (const s of inMonth) statusMap.set(s.status, (statusMap.get(s.status) ?? 0) + 1)
    const statusBreakdown = ORDER_STATUSES.map((status) => {
      const count = statusMap.get(status) ?? 0
      return { status, label: STATUS_LABELS[status] ?? status, count, pct: pctOf(count, total) }
    }).filter((row) => row.count > 0)

    const regionMap = new Map<string, { count: number; revenue: number }>()
    for (const s of inMonth) {
      const key = s.region || 'غير محدد'
      const b = regionMap.get(key) ?? { count: 0, revenue: 0 }
      b.count += 1
      b.revenue += s.revenue
      regionMap.set(key, b)
    }
    const sortedRegions = [...regionMap.entries()]
      .map(([region, b]) => ({ region, count: b.count, revenue: b.revenue, pct: pctOf(b.count, total) }))
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    const topRegions = sortedRegions.slice(0, 8)
    const otherCount = sortedRegions.slice(8).reduce((sum, r) => sum + r.count, 0)
    const regions = otherCount
      ? [...topRegions, { region: 'أخرى', count: otherCount, revenue: 0, pct: pctOf(otherCount, total) }]
      : topRegions

    const channelMap = new Map<string, number>()
    for (const s of inMonth) channelMap.set(s.channel, (channelMap.get(s.channel) ?? 0) + 1)
    const sources = [...channelMap.entries()]
      .map(([channel, count]) => ({ channel, label: CHANNEL_LABELS[channel] ?? channel, count, pct: pctOf(count, total) }))
      .sort((a, b) => b.count - a.count)

    const [selY, selM] = activeMonth.split('-').map(Number)
    const daysInMonth = new Date(Date.UTC(selY, selM, 0)).getUTCDate()
    const dailyMap = new Map<string, { orders: number; revenue: number }>()
    for (const s of inMonth) {
      const b = dailyMap.get(s.day) ?? { orders: 0, revenue: 0 }
      b.orders += 1
      b.revenue += s.revenue
      dailyMap.set(s.day, b)
    }
    const daily = Array.from({ length: daysInMonth }, (_, index) => {
      const day = index + 1
      const date = `${activeMonth}-${String(day).padStart(2, '0')}`
      const b = dailyMap.get(date)
      return { day, date, orders: b?.orders ?? 0, revenue: b?.revenue ?? 0 }
    })

    const allCompleted = parsed.filter((s) => isSuccessStatus(s.status)).length
    const allTime = {
      total: parsed.length,
      completed: allCompleted,
      revenue: parsed.reduce((sum, s) => sum + s.revenue, 0),
      completionRate: pctOf(allCompleted, parsed.length),
    }

    return json({
      data: {
        generatedAt: new Date().toISOString(),
        allTime,
        months: [...monthSet].sort().reverse(),
        monthly,
        selected: {
          month: activeMonth,
          label: monthLabel(activeMonth),
          total,
          completed,
          completionRate: pctOf(completed, total),
          revenue,
          avgOrder: total ? Math.round(revenue / total) : 0,
          statusBreakdown,
          regions,
          sources,
          daily,
        },
      },
    })
  }

  if (resource === 'contacts') {
    if (method === 'GET') {
      const result = await env.DB.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 200').all()
      return json({ data: result.results ?? [] })
    }
    if (method === 'DELETE' && id) {
      const result = await env.DB.prepare('DELETE FROM contact_messages WHERE id = ?1').bind(Number(id)).run()
      if (!result.meta.changes) return json({ error: 'الرسالة غير موجودة' }, 404)
      return json({ data: { id: Number(id), deleted: true } })
    }
  }

  if (resource === 'categories' && method === 'GET') {
    const result = await env.DB.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all()
    return json({ data: result.results ?? [] })
  }

  if (resource === 'push') {
    await ensurePushSchema(env)
    if (method === 'GET' && !id) {
      const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first<{ n: number }>()
      return json({ data: { enabled: pushConfigured(env), count: count?.n ?? 0 } })
    }
    if (method === 'GET' && id === 'devices') {
      const [devices, blocked] = await Promise.all([listSubscriptions(env), listBlockedSubscriptions(env)])
      return json({ data: { enabled: pushConfigured(env), devices, blocked } })
    }
    if (method === 'POST' && id === 'subscribe') {
      const body = await readBody<{ subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } } }>(request)
      const sub = body?.subscription
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return json({ error: 'اشتراك غير صالح' }, 400)
      const result = await saveSubscription(env, { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, null, request.headers.get('user-agent') || '')
      if (result.blocked) return json({ error: 'هذا الجهاز محظور من الإشعارات' }, 403)
      return json({ data: { ok: true } }, 201)
    }
    if (method === 'POST' && id === 'unsubscribe') {
      const body = await readBody<{ endpoint?: string }>(request)
      await deleteSubscription(env, text(body?.endpoint))
      return json({ data: { ok: true } })
    }
    if (method === 'POST' && id === 'block') {
      const body = await readBody<{ endpoint?: string }>(request)
      const endpoint = text(body?.endpoint)
      if (!endpoint) return json({ error: 'endpoint مطلوب' }, 400)
      await blockSubscription(env, endpoint)
      return json({ data: { ok: true, endpoint } })
    }
    if (method === 'POST' && id === 'unblock') {
      const body = await readBody<{ endpoint?: string }>(request)
      const endpoint = text(body?.endpoint)
      if (!endpoint) return json({ error: 'endpoint مطلوب' }, 400)
      await unblockSubscription(env, endpoint)
      return json({ data: { ok: true, endpoint } })
    }
    if (method === 'POST' && id === 'test') {
      if (!pushConfigured(env)) return json({ error: 'الإشعارات غير مُهيّأة على الخادم' }, 400)
      const result = await sendPushToAll(env, {
        title: 'إشعار تجريبي • إيفا ستور',
        body: 'الإشعارات تعمل بنجاح ✓',
        data: { url: '/#/admin' },
      })
      return json({ data: result })
    }
    return json({ error: 'المسار غير موجود' }, 404)
  }

  if (resource === 'restore' && method === 'POST') {
    const body = await readBody<{ slugs?: string[] }>(request)
    const slugs = Array.isArray(body?.slugs) ? body.slugs : []
    for (const slug of slugs) {
      await env.DB.prepare("UPDATE products SET hidden = 0, updated_at = datetime('now') WHERE slug = ?1").bind(slug).run()
    }
    await purgePublicCache(env.STORE_ORIGIN)
    return json({ data: { restored: slugs.length } })
  }

  return json({ error: 'المسار غير موجود' }, 404)
}

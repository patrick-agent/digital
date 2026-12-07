import { createClient } from "@supabase/supabase-js"
import * as localBlog from "./blog-local.js"
import { slugify } from "./slug.js"
import {
  BLOG_FULL_SELECT,
  BLOG_SUMMARY_SELECT,
  fromDbPost,
  normalizeTimestamp,
  toDbPatch,
  toDbPost,
} from "./blog-mapper.js"

const TABLE = "blog_posts"
const PAGE_CHUNK_SIZE = 1000
const MAX_SLUG_ATTEMPTS = 50

let supabaseClient = null

function getClient() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    throw new Error(
      "Supabase blog storage is selected but SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing."
    )
  }

  if (!supabaseClient) {
    supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }

  return supabaseClient
}

function throwIfError(error, action) {
  if (!error) return
  const message = error.message || error.details || String(error)
  throw new Error(`Supabase ${action} failed: ${message}`)
}

function applyFilters(query, filters) {
  let next = query

  if (filters.status) next = next.eq("status", filters.status)
  if (filters.persona) next = next.eq("persona", filters.persona)
  if (filters.category) next = next.eq("category", filters.category)

  if (filters.search) {
    // PostgREST or() uses commas/parentheses as syntax; keep user input simple.
    const term = String(filters.search).replace(/[%,()]/g, " ").trim()
    if (term) {
      next = next.or(`title.ilike.%${term}%,excerpt.ilike.%${term}%`)
    }
  }

  return next
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || "")
  )
}

function isSlugConflict(error) {
  if (error?.code !== "23505") return false
  const details = `${error.message || ""} ${error.details || ""}`
  return /slug/i.test(details)
}

function resolvePublishedAtForCreate(data, now) {
  if (data.publishedAt) return normalizeTimestamp(data.publishedAt)
  return data.status === "published" ? now : null
}

function resolvePublishedAtForUpdate(existing, data, now) {
  if (data.publishedAt) return normalizeTimestamp(data.publishedAt)

  const nextStatus = data.status || existing.status
  if (nextStatus === "published" && !existing.publishedAt) return now

  return existing.publishedAt || null
}

function buildCreateRow(data, slug, now) {
  const post = {
    id: crypto.randomUUID(),
    title: data.title || "",
    slug,
    persona: data.persona || "artist",
    content: data.content || "",
    excerpt: data.excerpt || "",
    coverImage: data.coverImage || "",
    tags: Array.isArray(data.tags) ? data.tags : [],
    category: data.category || "",
    status: data.status || "draft",
    publishedAt: resolvePublishedAtForCreate(data, now),
    seoTitle: data.seoTitle || "",
    seoDescription: data.seoDescription || "",
    seoKeywords: Array.isArray(data.seoKeywords) ? data.seoKeywords : [],
    createdAt: now,
    updatedAt: now,
  }

  return { id: post.id, ...toDbPost(post) }
}

async function readWithFallback(operation, label, fallback) {
  try {
    return await operation()
  } catch (error) {
    console.error(
      `[db] Supabase ${label} failed; falling back to bundled local blog.json.`,
      error?.message || error
    )
    return fallback()
  }
}

export async function readPosts(filters = {}) {
  return readWithFallback(
    async () => {
      const client = getClient()
      const page = Math.max(1, Number(filters.page) || 1)
      const limit = Math.max(1, Number(filters.limit) || 50)
      const select = filters.fields === "summary" ? BLOG_SUMMARY_SELECT : BLOG_FULL_SELECT
      const offset = (page - 1) * limit

      let countQuery = client.from(TABLE).select("id", { count: "exact", head: true })
      countQuery = applyFilters(countQuery, filters)
      const { count, error: countError } = await countQuery
      throwIfError(countError, "count blog posts")

      const total = count || 0
      if (total === 0) return { data: [], meta: { page, limit, total } }

      const endExclusive = Math.min(offset + limit, total)
      const rows = []

      for (let start = offset; start < endExclusive; start += PAGE_CHUNK_SIZE) {
        const end = Math.min(start + PAGE_CHUNK_SIZE - 1, endExclusive - 1)
        let query = client
          .from(TABLE)
          .select(select)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(start, end)

        query = applyFilters(query, filters)
        const { data, error } = await query
        throwIfError(error, "read blog posts")
        rows.push(...(data || []))
      }

      return {
        data: rows.map(fromDbPost),
        meta: { page, limit, total },
      }
    },
    "readPosts",
    () => localBlog.readPosts(filters)
  )
}

export async function readPost(idOrSlug) {
  return readWithFallback(
    async () => {
      const client = getClient()
      let data = null
      let error = null

      if (isUuid(idOrSlug)) {
        const result = await client.from(TABLE).select(BLOG_FULL_SELECT).eq("id", idOrSlug).maybeSingle()
        data = result.data
        error = result.error
        if (!error && data) return fromDbPost(data)
      }

      const result = await client.from(TABLE).select(BLOG_FULL_SELECT).eq("slug", idOrSlug).maybeSingle()
      data = result.data
      error = result.error
      throwIfError(error, "read blog post")
      return data ? fromDbPost(data) : null
    },
    "readPost",
    () => localBlog.readPost(idOrSlug)
  )
}

export async function createPost(data) {
  const client = getClient()
  const now = new Date().toISOString()
  const baseSlug = slugify(data.slug || data.title, "untitled")

  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt}`
    const row = buildCreateRow(data, slug, now)
    const { data: inserted, error } = await client.from(TABLE).insert(row).select(BLOG_FULL_SELECT).single()

    if (!error) return fromDbPost(inserted)
    if (isSlugConflict(error)) continue
    throwIfError(error, "create blog post")
  }

  throw new Error(`Supabase create blog post failed: could not find a unique slug for "${baseSlug}".`)
}

export async function updatePost(id, data) {
  const client = getClient()
  const existing = await readPost(id)
  if (!existing) return null

  const now = new Date().toISOString()
  const slugWasProvided = Boolean(data.slug)
  const baseSlug = slugWasProvided
    ? slugify(data.slug, "item")
    : (existing.slug || slugify(data.title || existing.title, "untitled"))
  const shouldRetrySlug = slugWasProvided || !existing.slug

  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt}`
    const merged = {
      ...existing,
      ...data,
      slug,
      publishedAt: resolvePublishedAtForUpdate(existing, data, now),
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: now,
    }

    const { data: updated, error } = await client
      .from(TABLE)
      .update(toDbPatch(merged))
      .eq("id", id)
      .select(BLOG_FULL_SELECT)
      .maybeSingle()

    if (!error) return updated ? fromDbPost(updated) : null
    if (shouldRetrySlug && isSlugConflict(error)) continue
    throwIfError(error, "update blog post")
  }

  throw new Error(`Supabase update blog post failed: could not find a unique slug for "${baseSlug}".`)
}

export async function deletePost(idOrSlug) {
  const client = getClient()
  const { data, error } = isUuid(idOrSlug)
    ? await client.from(TABLE).delete().eq("id", idOrSlug).select("id")
    : await client.from(TABLE).delete().eq("slug", idOrSlug).select("id")

  throwIfError(error, "delete blog post")
  return Array.isArray(data) && data.length > 0
}

export async function duplicatePost(id) {
  const post = await readPost(id)
  if (!post) return null

  const { id: _id, createdAt, updatedAt, ...rest } = post
  return createPost({
    ...rest,
    title: `${rest.title} (Copy)`,
    status: "draft",
  })
}

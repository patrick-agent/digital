import { readJSON, writeJSON } from "./io.js"
import { slugify, generateUniqueSlug } from "./slug.js"
import { estimateReadTime } from "./blog-mapper.js"

const SUMMARY_FIELDS = [
  "id",
  "title",
  "slug",
  "excerpt",
  "coverImage",
  "tags",
  "category",
  "status",
  "publishedAt",
  "createdAt",
  "updatedAt",
]

function toSummary(post) {
  const summary = SUMMARY_FIELDS.reduce((result, field) => {
    result[field] = post[field]
    return result
  }, {})

  summary.readTime = post.readTime || estimateReadTime(post.content)
  return summary
}

function resolveBlogPublishedAtForCreate(data, now) {
  if (data.publishedAt) return data.publishedAt
  return data.status === "published" ? now : null
}

function resolveBlogPublishedAtForUpdate(existing, data, now) {
  if (data.publishedAt) return data.publishedAt

  const nextStatus = data.status || existing.status
  if (nextStatus === "published" && !existing.publishedAt) {
    return now
  }

  return existing.publishedAt || null
}

export async function readPosts(filters = {}) {
  let posts = await readJSON("blog.json")
  const { status, search, persona, category, page = 1, limit = 50, fields = "full" } = filters

  if (status) posts = posts.filter((p) => p.status === status)
  if (persona) posts = posts.filter((p) => p.persona === persona)
  if (category) posts = posts.filter((p) => p.category === category)

  if (search) {
    const q = search.toLowerCase()
    posts = posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.excerpt?.toLowerCase().includes(q)
    )
  }

  posts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))

  const total = posts.length
  const offset = (page - 1) * limit
  let data = posts.slice(offset, offset + limit)

  if (fields === "summary") {
    data = data.map(toSummary)
  }

  return { data, meta: { page, limit, total } }
}

export async function readPost(idOrSlug) {
  const posts = await readJSON("blog.json")
  return posts.find((p) => p.id === idOrSlug || p.slug === idOrSlug) || null
}

export async function createPost(data) {
  const posts = await readJSON("blog.json")
  const now = new Date().toISOString()

  const slug = await generateUniqueSlug(
    data.slug || slugify(data.title, "untitled"),
    posts
  )

  const post = {
    id: crypto.randomUUID(),
    title: data.title || "",
    slug,
    persona: data.persona || "artist",
    content: data.content || "",
    excerpt: data.excerpt || "",
    coverImage: data.coverImage || "",
    tags: data.tags || [],
    category: data.category || "",
    status: data.status || "draft",
    publishedAt: resolveBlogPublishedAtForCreate(data, now),
    seoTitle: data.seoTitle || "",
    seoDescription: data.seoDescription || "",
    seoKeywords: data.seoKeywords || [],
    createdAt: now,
    updatedAt: now,
  }

  posts.push(post)
  await writeJSON("blog.json", posts)
  return post
}

export async function updatePost(id, data) {
  const posts = await readJSON("blog.json")
  const index = posts.findIndex((p) => p.id === id)

  if (index === -1) return null

  const existing = posts[index]
  const now = new Date().toISOString()

  const nextSlug = data.slug
    ? await generateUniqueSlug(data.slug, posts, id)
    : existing.slug || await generateUniqueSlug(slugify(data.title || existing.title, "untitled"), posts, id)

  const nextPublishedAt = resolveBlogPublishedAtForUpdate(existing, data, now)

  posts[index] = {
    ...existing,
    ...data,
    slug: nextSlug,
    publishedAt: nextPublishedAt,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: now,
  }

  await writeJSON("blog.json", posts)
  return posts[index]
}

export async function deletePost(idOrSlug) {
  const posts = await readJSON("blog.json")
  const index = posts.findIndex((p) => p.id === idOrSlug || p.slug === idOrSlug)
  if (index === -1) return false

  posts.splice(index, 1)
  await writeJSON("blog.json", posts)
  return true
}

export async function duplicatePost(id) {
  const post = await readPost(id)
  if (!post) return null

  const { id: _, createdAt, updatedAt, ...rest } = post
  return createPost({
    ...rest,
    title: `${rest.title} (Copy)`,
    status: "draft",
  })
}

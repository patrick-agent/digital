const FIELD_TO_COLUMN = {
  title: "title",
  slug: "slug",
  persona: "persona",
  content: "content",
  excerpt: "excerpt",
  coverImage: "cover_image",
  tags: "tags",
  category: "category",
  status: "status",
  publishedAt: "published_at",
  seoTitle: "seo_title",
  seoDescription: "seo_description",
  seoKeywords: "seo_keywords",
  readTime: "read_time",
  createdAt: "created_at",
  updatedAt: "updated_at",
}

const COLUMN_TO_FIELD = {
  id: "id",
  title: "title",
  slug: "slug",
  persona: "persona",
  content: "content",
  excerpt: "excerpt",
  cover_image: "coverImage",
  tags: "tags",
  category: "category",
  status: "status",
  published_at: "publishedAt",
  seo_title: "seoTitle",
  seo_description: "seoDescription",
  seo_keywords: "seoKeywords",
  read_time: "readTime",
  created_at: "createdAt",
  updated_at: "updatedAt",
}

export const BLOG_SUMMARY_SELECT = [
  "id",
  "title",
  "slug",
  "excerpt",
  "cover_image",
  "tags",
  "category",
  "status",
  "published_at",
  "read_time",
  "created_at",
  "updated_at",
].join(",")

export const BLOG_FULL_SELECT = "*"

export function normalizeTimestamp(value) {
  if (value === null || value === undefined || value === "") return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toISOString()
}

function toStringValue(value) {
  if (value === null || value === undefined) return ""
  return String(value)
}

function toStringArray(value) {
  if (!Array.isArray(value)) return []
  return value.map((item) => String(item)).filter(Boolean)
}

const STRING_COLUMNS = [
  "title",
  "slug",
  "persona",
  "content",
  "excerpt",
  "cover_image",
  "category",
  "status",
  "seo_title",
  "seo_description",
]

function normalizeDbRow(row) {
  for (const column of STRING_COLUMNS) {
    if (column in row) row[column] = toStringValue(row[column])
  }
  if (row.status !== undefined) {
    row.status = row.status === "published" ? "published" : "draft"
  }
  if (row.tags !== undefined) row.tags = toStringArray(row.tags)
  if (row.seo_keywords !== undefined) row.seo_keywords = toStringArray(row.seo_keywords)
  if (row.published_at !== undefined) row.published_at = normalizeTimestamp(row.published_at)
  if (row.read_time !== undefined) {
    const value = Number(row.read_time)
    row.read_time = Number.isFinite(value) && value > 0 ? Math.trunc(value) : 1
  }
  return row
}

export function estimateReadTime(content) {
  if (!content) return 1
  const text = String(content).replace(/<[^>]*>/g, "")
  const words = text.split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(words / 200))
}

export function toDbPost(post = {}) {
  const row = {
    title: "",
    slug: "",
    persona: "artist",
    content: "",
    excerpt: "",
    cover_image: "",
    tags: [],
    category: "",
    status: "draft",
    seo_title: "",
    seo_description: "",
    seo_keywords: [],
    read_time: 1,
  }

  for (const [field, column] of Object.entries(FIELD_TO_COLUMN)) {
    if (!(field in post)) continue
    row[column] = post[field]
  }

  normalizeDbRow(row)
  if (row.read_time === undefined && "content" in post) {
    row.read_time = estimateReadTime(post.content)
  }

  return row
}

export function toDbPatch(patch = {}) {
  const row = {}

  for (const [field, column] of Object.entries(FIELD_TO_COLUMN)) {
    if (!(field in patch)) continue
    row[column] = patch[field]
  }

  normalizeDbRow(row)
  if (row.read_time === undefined && "content" in patch) {
    row.read_time = estimateReadTime(patch.content)
  }

  return row
}

export function fromDbPost(row = {}) {
  const post = {}

  for (const [column, field] of Object.entries(COLUMN_TO_FIELD)) {
    if (column in row) post[field] = row[column]
  }

  post.id = toStringValue(post.id)
  post.title = toStringValue(post.title)
  post.slug = toStringValue(post.slug)
  post.persona = toStringValue(post.persona) || "artist"
  post.content = toStringValue(post.content)
  post.excerpt = toStringValue(post.excerpt)
  post.coverImage = toStringValue(post.coverImage)
  post.tags = toStringArray(post.tags)
  post.category = toStringValue(post.category)
  post.status = toStringValue(post.status) || "draft"
  post.publishedAt = normalizeTimestamp(post.publishedAt)
  post.seoTitle = toStringValue(post.seoTitle)
  post.seoDescription = toStringValue(post.seoDescription)
  post.seoKeywords = toStringArray(post.seoKeywords)
  post.readTime = Number(post.readTime) > 0 ? Math.trunc(Number(post.readTime)) : 1
  post.createdAt = normalizeTimestamp(post.createdAt) || ""
  post.updatedAt = normalizeTimestamp(post.updatedAt) || ""

  return post
}

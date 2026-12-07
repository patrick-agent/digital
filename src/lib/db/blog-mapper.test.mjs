import test from "node:test"
import assert from "node:assert/strict"
import {
  BLOG_SUMMARY_SELECT,
  estimateReadTime,
  fromDbPost,
  normalizeTimestamp,
  toDbPatch,
  toDbPost,
} from "./blog-mapper.js"

test("toDbPost maps camelCase fields and computes read_time from content", () => {
  const row = toDbPost({
    title: "Hello",
    slug: "hello",
    coverImage: "https://example.com/a.jpg",
    tags: ["a", "b"],
    publishedAt: "2026-11-23T10:00:00+07:00",
    seoKeywords: ["x"],
    content: "<p>one two three</p>",
  })

  assert.equal(row.cover_image, "https://example.com/a.jpg")
  assert.deepEqual(row.tags, ["a", "b"])
  assert.deepEqual(row.seo_keywords, ["x"])
  assert.equal(row.published_at, "2026-11-23T03:00:00.000Z")
  assert.equal(row.read_time, 1)
  assert.equal(row.created_at, undefined)
})

test("toDbPost normalizes null string fields before insert", () => {
  const row = toDbPost({
    title: null,
    slug: "slug",
    category: null,
    status: null,
    excerpt: null,
    content: "<p>one two</p>",
  })

  assert.equal(row.title, "")
  assert.equal(row.category, "")
  assert.equal(row.status, "draft")
  assert.equal(row.excerpt, "")
})

test("toDbPatch only maps fields that were supplied", () => {
  const row = toDbPatch({ title: "New title", tags: null })

  assert.deepEqual(row, { title: "New title", tags: [] })
})

test("fromDbPost normalizes nulls, arrays and timestamps", () => {
  const post = fromDbPost({
    id: "id-1",
    title: "Title",
    slug: "title",
    persona: null,
    content: null,
    excerpt: null,
    cover_image: null,
    tags: null,
    category: null,
    status: null,
    published_at: null,
    seo_title: null,
    seo_description: null,
    seo_keywords: null,
    read_time: null,
    created_at: "2026-11-23T03:00:00+00:00",
    updated_at: "2026-11-23T03:00:00+00:00",
  })

  assert.equal(post.persona, "artist")
  assert.equal(post.content, "")
  assert.deepEqual(post.tags, [])
  assert.deepEqual(post.seoKeywords, [])
  assert.equal(post.status, "draft")
  assert.equal(post.publishedAt, null)
  assert.equal(post.readTime, 1)
  assert.equal(post.createdAt, "2026-11-23T03:00:00.000Z")
})

test("summary select includes fields needed by the public cards", () => {
  for (const field of ["id", "title", "slug", "excerpt", "cover_image", "tags", "category", "read_time", "published_at"]) {
    assert.ok(BLOG_SUMMARY_SELECT.includes(field), `missing ${field}`)
  }
  assert.equal(estimateReadTime("<p>" + "word ".repeat(400) + "</p>"), 2)
  assert.equal(normalizeTimestamp(""), null)
})

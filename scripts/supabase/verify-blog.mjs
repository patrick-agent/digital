import { existsSync } from "fs"
import { readFile } from "fs/promises"
import path from "path"
import { getAllRows, getSupabaseClient, loadEnv, projectHost } from "./client.mjs"
import { fromDbPost } from "../../src/lib/db/blog-mapper.js"
import { filterCanonicalBlogPosts } from "../../src/lib/blog/canonical-slugs.js"

const rootDir = process.cwd()
const localPath = path.join(rootDir, "db", "blog.json")

const failures = []
const warnings = []

function fail(message) {
  failures.push(message)
}

function warn(message) {
  warnings.push(message)
}

function groupCounts(posts, key) {
  const counts = new Map()
  for (const post of posts) {
    const value = post[key]
    const keys = Array.isArray(value) ? value : [value]
    for (const item of keys) {
      if (!item) continue
      counts.set(item, (counts.get(item) || 0) + 1)
    }
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "vi"))
}

function duplicateValues(posts, key) {
  const seen = new Set()
  const duplicates = new Set()
  for (const post of posts) {
    const value = post[key]
    if (!value) continue
    if (seen.has(value)) duplicates.add(value)
    seen.add(value)
  }
  return [...duplicates]
}

async function main() {
  await loadEnv()
  const client = await getSupabaseClient()
  const rows = await getAllRows(client)
  const posts = rows.map(fromDbPost)
  const published = posts.filter((post) => post.status === "published")
  const canonical = filterCanonicalBlogPosts(published)

  console.log(`Target: ${projectHost(process.env.SUPABASE_URL)} / public.blog_posts`)
  console.log(`Total rows: ${posts.length}`)
  console.log(`Published: ${published.length}`)
  console.log(`Canonical (publicly visible): ${canonical.length}`)

  if (posts.length === 0) fail("Supabase blog_posts is empty.")
  if (published.length !== posts.length) {
    warn(`${posts.length - published.length} post(s) are not published.`)
  }

  const duplicateIds = duplicateValues(posts, "id")
  const duplicateSlugs = duplicateValues(posts, "slug")
  if (duplicateIds.length > 0) fail(`Duplicate ids: ${duplicateIds.join(", ")}`)
  if (duplicateSlugs.length > 0) fail(`Duplicate slugs: ${duplicateSlugs.join(", ")}`)

  const invalidStatuses = posts.filter((post) => !["draft", "published"].includes(post.status))
  if (invalidStatuses.length > 0) {
    fail(`Invalid statuses: ${invalidStatuses.map((post) => `${post.slug}=${post.status}`).join(", ")}`)
  }

  console.log("\nCategories:")
  for (const [category, count] of groupCounts(canonical, "category")) {
    console.log(`  ${category}: ${count}`)
  }

  const uncategorized = canonical.filter((post) => !post.category)
  console.log(`\nPosts without category: ${uncategorized.length}`)
  for (const post of uncategorized) console.log(`  - ${post.slug}`)

  const expectedUncategorized = ["cach-xac-dinh-hop-am-bai-hat", "dirty-epiano", "monster-piano"]
  for (const slug of expectedUncategorized) {
    if (!posts.some((post) => post.slug === slug)) {
      warn(`Expected source slug is missing from Supabase: ${slug}`)
    }
  }

  console.log("\nTop tags:")
  for (const [tag, count] of groupCounts(canonical, "tags").slice(0, 15)) {
    console.log(`  ${tag}: ${count}`)
  }

  if (existsSync(localPath)) {
    const localPosts = JSON.parse(await readFile(localPath, "utf-8"))
    const remoteSlugs = new Set(posts.map((post) => post.slug))
    const localSlugs = new Set(localPosts.map((post) => post.slug))
    const missingRemote = [...localSlugs].filter((slug) => !remoteSlugs.has(slug))
    const extraRemote = [...remoteSlugs].filter((slug) => !localSlugs.has(slug))

    console.log(`\nLocal snapshot: ${localPosts.length} posts`)
    console.log(`Remote vs local slugs: -${missingRemote.length} / +${extraRemote.length}`)

    if (missingRemote.length > 0) {
      fail(`Local slugs missing from Supabase (${missingRemote.length}): ${missingRemote.slice(0, 10).join(", ")}`)
    }
    if (extraRemote.length > 0) {
      console.log(`Remote-only slugs (${extraRemote.length}): ${extraRemote.slice(0, 10).join(", ")}`)
    }

    const localMax = localPosts.reduce((max, post) => {
      const value = post.updatedAt || post.publishedAt || ""
      return value > max ? value : max
    }, "")
    const remoteMax = posts.reduce((max, post) => {
      const value = post.updatedAt || post.publishedAt || ""
      return value > max ? value : max
    }, "")

    console.log(`Max updatedAt: local ${localMax || "(none)"} / remote ${remoteMax || "(none)"}`)
    if (remoteMax && localMax && remoteMax < localMax) {
      fail("Supabase max updatedAt is older than the local snapshot.")
    }
  }

  if (warnings.length > 0) {
    console.log("\nWarnings:")
    for (const message of warnings) console.log(`  ! ${message}`)
  }

  if (failures.length > 0) {
    console.error("\nFAILED:")
    for (const message of failures) console.error(`  - ${message}`)
    process.exit(1)
  }

  console.log("\nOK: Supabase blog data passed verification.")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

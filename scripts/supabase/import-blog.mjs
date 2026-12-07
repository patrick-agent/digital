import { existsSync } from "fs"
import { readFile } from "fs/promises"
import path from "path"
import { getSupabaseClient, loadEnv, projectHost } from "./client.mjs"
import { toDbPost } from "../../src/lib/db/blog-mapper.js"

const rootDir = process.cwd()
const sourcePath = path.join(rootDir, "db", "blog.json")
const args = process.argv.slice(2)
const dryRun = args.includes("--dry-run")
const allowExisting = args.includes("--update")
const confirmed = args.includes("--yes")
const BATCH_SIZE = 100

function fail(message) {
  console.error(`\nERROR: ${message}`)
  process.exit(1)
}

function maxDate(posts) {
  return posts.reduce((max, post) => {
    const value = post.updatedAt || post.publishedAt
    return value && value > max ? value : max
  }, "")
}

function validate(posts) {
  if (!Array.isArray(posts)) fail("db/blog.json must contain an array.")
  if (posts.length === 0) fail("db/blog.json is empty.")

  const ids = new Set()
  const slugs = new Set()
  const problems = []

  for (const [index, post] of posts.entries()) {
    const label = post?.title || `row ${index + 1}`
    if (!post || typeof post !== "object") {
      problems.push(`${label}: not an object`)
      continue
    }
    if (!post.id) problems.push(`${label}: missing id`)
    if (!post.slug) problems.push(`${label}: missing slug`)
    if (post.status && !["draft", "published"].includes(post.status)) {
      problems.push(`${label}: invalid status "${post.status}"`)
    }
    if (post.id && ids.has(post.id)) problems.push(`${label}: duplicate id ${post.id}`)
    if (post.slug && slugs.has(post.slug)) problems.push(`${label}: duplicate slug ${post.slug}`)
    if (post.id) ids.add(post.id)
    if (post.slug) slugs.add(post.slug)
  }

  if (problems.length > 0) {
    fail(`Source validation failed:\n- ${problems.slice(0, 20).join("\n- ")}`)
  }

  return { ids, slugs }
}

async function main() {
  await loadEnv()

  if (!existsSync(sourcePath)) fail(`Source file not found: ${sourcePath}`)
  const posts = JSON.parse(await readFile(sourcePath, "utf-8"))
  const { slugs } = validate(posts)

  const categories = new Map()
  for (const post of posts) {
    if (post.category) categories.set(post.category, (categories.get(post.category) || 0) + 1)
  }

  console.log(`Source: ${sourcePath}`)
  console.log(`Posts: ${posts.length}`)
  console.log(`Unique slugs: ${slugs.size}`)
  console.log(`Max updatedAt/publishedAt: ${maxDate(posts) || "(none)"}`)
  console.log(`Categories: ${[...categories.entries()].map(([name, count]) => `${name} (${count})`).join(", ")}`)

  if (posts.some((post) => !post.category)) {
    console.log(`Posts without category: ${posts.filter((post) => !post.category).length}`)
  }

  const client = await getSupabaseClient()
  console.log(`Target: ${projectHost(process.env.SUPABASE_URL)} / public.blog_posts`)

  const { count, error: countError } = await client
    .from("blog_posts")
    .select("id", { count: "exact", head: true })
  if (countError) fail(`Cannot read target table: ${countError.message}`)

  console.log(`Target rows before import: ${count || 0}`)

  if (dryRun) {
    console.log("\nDRY RUN: no rows written.")
    return
  }

  if ((count || 0) > 0 && !allowExisting) {
    fail("Target table already has rows. Re-run with --update to upsert by id, or use a fresh project.")
  }

  if (!confirmed) {
    fail("Refusing to write without --yes. Review the source date above first.")
  }

  let written = 0
  for (let index = 0; index < posts.length; index += BATCH_SIZE) {
    const batch = posts.slice(index, index + BATCH_SIZE).map((post) => ({
      id: post.id,
      ...toDbPost(post),
    }))

    const { error } = await client
      .from("blog_posts")
      .upsert(batch, { onConflict: "id", ignoreDuplicates: false })

    if (error) {
      fail(`Import failed at row ${index + 1}: ${error.message}`)
    }

    written += batch.length
    console.log(`Imported ${written}/${posts.length}`)
  }

  console.log(`\nDone. Imported ${written} posts.`)
  console.log("Next: npm run db:blog:verify")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

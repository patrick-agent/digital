import { loadEnv, projectHost } from "./client.mjs"

const args = process.argv.slice(2)
const confirmed = args.includes("--yes")

function fail(message) {
  console.error(`\nERROR: ${message}`)
  process.exit(1)
}

async function main() {
  await loadEnv()

  if (!confirmed) {
    console.log(`Target: ${projectHost(process.env.SUPABASE_URL)} / public.blog_posts`)
    fail("This script writes a temporary draft. Re-run with --yes to confirm.")
  }

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    fail("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.")
  }

  process.env.BLOG_DATA_SOURCE = "supabase"
  const blog = await import("../../src/lib/db/blog-supabase.js")
  const slug = `__test__blog-crud-${Date.now()}`
  let created = null

  try {
    created = await blog.createPost({
      title: "__test__ blog CRUD",
      slug,
      status: "draft",
      content: "<p>temporary test</p>",
      excerpt: "temporary test",
    })

    console.log(`Created: ${created.id} (${created.slug})`)

    const read = await blog.readPost(created.id)
    if (!read || read.id !== created.id) fail("readPost did not return the created row.")

    const updated = await blog.updatePost(created.id, {
      title: "__test__ blog CRUD updated",
      status: "draft",
    })
    if (!updated || updated.title !== "__test__ blog CRUD updated") {
      fail("updatePost did not apply the title change.")
    }

    const deleted = await blog.deletePost(created.id)
    if (!deleted) fail("deletePost returned false.")
    created = null

    console.log("OK: create/read/update/delete passed.")
  } finally {
    if (created?.id) {
      try {
        await blog.deletePost(created.id)
        console.log(`Cleaned up: ${created.id}`)
      } catch (error) {
        console.error("Cleanup failed:", error?.message || error)
      }
    }
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

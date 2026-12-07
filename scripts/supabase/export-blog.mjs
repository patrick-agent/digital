import { createHash } from "crypto"
import { mkdir, writeFile } from "fs/promises"
import path from "path"
import { getAllRows, getSupabaseClient, loadEnv, projectHost } from "./client.mjs"
import { fromDbPost } from "../../src/lib/db/blog-mapper.js"

const rootDir = process.cwd()
const args = process.argv.slice(2)
const outArg = args.find((arg) => arg.startsWith("--out="))
const dryRun = args.includes("--dry-run")
const confirmed = args.includes("--yes")

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-")
}

function fail(message) {
  console.error(`\nERROR: ${message}`)
  process.exit(1)
}

async function main() {
  await loadEnv()
  const client = await getSupabaseClient()
  const rows = await getAllRows(client)

  if (rows.length === 0) {
    console.log("Supabase blog_posts is empty; nothing exported.")
    return
  }

  const posts = rows.map(fromDbPost)
  const json = `${JSON.stringify(posts, null, 2)}\n`
  const checksum = createHash("sha256").update(json).digest("hex")

  const relativeOut = outArg
    ? outArg.slice("--out=".length).trim()
    : path.join(".db-backups", `supabase-export-${timestamp()}`, "blog.json")
  const outPath = path.isAbsolute(relativeOut) ? relativeOut : path.join(rootDir, relativeOut)

  console.log(`Source: ${projectHost(process.env.SUPABASE_URL)} / public.blog_posts`)
  console.log(`Rows: ${posts.length}`)
  console.log(`Max updatedAt: ${posts.reduce((max, post) => (post.updatedAt > max ? post.updatedAt : max), "")}`)
  console.log(`SHA256: ${checksum}`)
  console.log(`Output: ${outPath}`)

  if (dryRun) {
    console.log("\nDRY RUN: no file written.")
    return
  }

  const isLocalDb = path.resolve(outPath) === path.resolve(path.join(rootDir, "db", "blog.json"))
  if (isLocalDb && !confirmed) {
    fail("Refusing to overwrite db/blog.json without --yes. Use the default backup path, or pass --yes.")
  }

  await mkdir(path.dirname(outPath), { recursive: true })
  await writeFile(outPath, json, "utf-8")
  console.log("\nExport complete.")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

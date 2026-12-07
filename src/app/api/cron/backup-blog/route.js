import { createHash } from "node:crypto"
import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { fromDbPost } from "@/lib/db/blog-mapper"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const BUCKET = "blog-backups"
const RETENTION_DAYS = 30
const PAGE_SIZE = 1000

function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
}

function isAuthorized(request) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    return request.headers.get("authorization") === `Bearer ${secret}`
  }
  return Boolean(request.headers.get("x-vercel-cron"))
}

async function fetchAllPosts(supabase) {
  const rows = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("blog_posts")
      .select("*")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1)

    if (error) throw new Error(error.message)
    if (!data || data.length === 0) break

    rows.push(...data)
    if (data.length < PAGE_SIZE) break
  }
  return rows
}

async function ensureBucket(supabase) {
  const { error } = await supabase.storage.createBucket(BUCKET, { public: false })
  if (error && !/already exists|duplicate/i.test(error.message)) {
    throw new Error(error.message)
  }
}

async function pruneOldBackups(supabase) {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .list("", { limit: 1000, sortBy: { column: "name", order: "desc" } })

  if (error || !data) return 0

  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000
  const stale = data
    .filter((file) => {
      const match = file.name.match(/^blog-(\d{4}-\d{2}-\d{2})\.json$/)
      if (!match) return false
      return new Date(`${match[1]}T00:00:00.000Z`).getTime() < cutoff
    })
    .map((file) => file.name)

  if (stale.length === 0) return 0

  const { error: removeError } = await supabase.storage.from(BUCKET).remove(stale)
  return removeError ? 0 : stale.length
}

export async function GET(request) {
  if (!isAuthorized(request)) return unauthorized()

  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    return NextResponse.json(
      { success: false, error: "Supabase is not configured" },
      { status: 503 }
    )
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    const rows = await fetchAllPosts(supabase)
    const posts = rows.map(fromDbPost)
    const json = `${JSON.stringify(posts, null, 2)}\n`
    const checksum = createHash("sha256").update(json).digest("hex")
    const day = new Date().toISOString().slice(0, 10)
    const filename = `blog-${day}.json`

    await ensureBucket(supabase)

    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(filename, json, { contentType: "application/json", upsert: true })

    if (uploadError) throw new Error(uploadError.message)

    const pruned = await pruneOldBackups(supabase)

    return NextResponse.json({
      success: true,
      posts: posts.length,
      file: `${BUCKET}/${filename}`,
      bytes: Buffer.byteLength(json),
      sha256: checksum,
      pruned,
    })
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    )
  }
}

import { existsSync } from "fs"
import { readFile } from "fs/promises"
import path from "path"
import { createClient } from "@supabase/supabase-js"

const rootDir = process.cwd()

export async function loadEnv() {
  for (const filename of [".env.local", ".env"]) {
    const envPath = path.join(rootDir, filename)
    if (!existsSync(envPath)) continue

    const text = await readFile(envPath, "utf-8")
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue

      const eq = trimmed.indexOf("=")
      if (eq === -1) continue

      const key = trimmed.slice(0, eq).trim()
      let value = trimmed.slice(eq + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      if (process.env[key] === undefined) process.env[key] = value
    }
  }
}

export async function getSupabaseClient() {
  await loadEnv()

  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add them to .env (server-only) before running this script."
    )
  }

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function projectHost(url) {
  try {
    return new URL(url).host
  } catch {
    return "(invalid SUPABASE_URL)"
  }
}

export async function getAllRows(client, table = "blog_posts", select = "*") {
  const rows = []
  const pageSize = 1000

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client
      .from(table)
      .select(select)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1)

    if (error) throw new Error(error.message || String(error))
    rows.push(...(data || []))
    if (!data || data.length < pageSize) break
  }

  return rows
}

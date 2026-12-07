import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"

export const dynamic = "force-dynamic"

function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
}

export async function GET(request) {
  const secret = process.env.CRON_SECRET
  const authHeader = request.headers.get("authorization")
  const isVercelCron = Boolean(request.headers.get("x-vercel-cron"))

  if (secret) {
    if (authHeader !== `Bearer ${secret}`) return unauthorized()
  } else if (!isVercelCron) {
    return unauthorized()
  }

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

  const { count, error } = await supabase
    .from("blog_posts")
    .select("id", { count: "exact", head: true })

  if (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 502 })
  }

  return NextResponse.json({
    success: true,
    posts: count ?? 0,
    checkedAt: new Date().toISOString(),
  })
}

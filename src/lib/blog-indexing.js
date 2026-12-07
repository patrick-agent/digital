import { revalidatePath, revalidateTag } from "next/cache"
import { siteMetadata } from "@/lib/seo"
import { publishGoogleIndexingNotification } from "@/lib/google-indexing"
import { submitSitemap } from "@/lib/search-console/service"

function siteUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || siteMetadata.siteUrl
}

export function getBlogPostIndexingPath(post) {
  if (!post?.slug) return ""
  return `/blog/${post.slug}`
}

export function getBlogPostIndexingUrl(post) {
  const path = getBlogPostIndexingPath(post)
  if (!path) return ""
  return new URL(path, siteUrl()).toString()
}

export function revalidateBlogPosts(posts) {
  revalidatePath("/blog")
  revalidatePath("/sitemap.xml")
  revalidateTag("blog-posts", { expire: 0 })

  const categories = new Set()
  for (const post of posts) {
    const slugPath = getBlogPostIndexingPath(post)
    if (slugPath) revalidatePath(slugPath)
    if (post?.category) categories.add(post.category)
  }
  for (const category of categories) revalidatePath(`/blog/${category}`)
}

export function revalidateBlogPost(post) {
  revalidateBlogPosts([post])
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length)
  let nextIndex = 0

  async function run() {
    while (nextIndex < items.length) {
      const index = nextIndex++
      results[index] = await worker(items[index], index)
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => run())
  )
  return results
}

export async function notifyPublishedBlogPosts(posts) {
  const published = (posts || []).filter((post) => post?.status === "published")

  if (published.length === 0) {
    return { success: false, skipped: true, reason: "not-published", results: [] }
  }

  revalidateBlogPosts(published)

  const indexingResults = await mapWithConcurrency(published, 4, async (post) => {
    const url = getBlogPostIndexingUrl(post)
    const result = await publishGoogleIndexingNotification(url)

    if (!result.success && !result.skipped) {
      console.error("Google Indexing API failed:", result.error)
    }

    return { url, ...result }
  })

  let sitemapResult = { success: false, skipped: true, reason: "sitemap-not-submitted" }
  try {
    const sitemapUrl = `${siteUrl()}/sitemap.xml`
    sitemapResult = await submitSitemap({ sitemapUrl })
  } catch (error) {
    console.error("Search Console sitemap ping failed:", error?.message || error)
    sitemapResult = { success: false, skipped: false, error: error?.message || String(error) }
  }

  const overallSuccess =
    indexingResults.some((result) => result.success) || Boolean(sitemapResult.success)
  const allSkipped =
    indexingResults.every((result) => result.skipped) && Boolean(sitemapResult.skipped)

  return {
    success: overallSuccess,
    skipped: allSkipped,
    results: indexingResults,
    sitemap: sitemapResult,
  }
}

export async function notifyPublishedBlogPost(post) {
  if (!post || post.status !== "published") {
    return { success: false, skipped: true, reason: "not-published" }
  }

  revalidateBlogPost(post)

  const url = getBlogPostIndexingUrl(post)
  const results = []

  const indexingResult = await publishGoogleIndexingNotification(url)
  results.push({ layer: "indexing-api", ...indexingResult })

  if (!indexingResult.success && !indexingResult.skipped) {
    console.error("Google Indexing API failed:", indexingResult.error)
  }

  const sitemapUrl = `${siteUrl()}/sitemap.xml`
  const sitemapResult = await submitSitemap({ sitemapUrl })
  results.push({ layer: "search-console", ...sitemapResult })

  const overallSuccess = results.some((r) => r.success)
  const allSkipped = results.every((r) => r.skipped)

  return {
    success: overallSuccess,
    skipped: allSkipped,
    url,
    results,
  }
}

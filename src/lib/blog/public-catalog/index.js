import { unstable_cache } from "next/cache"
import { PublicBlogHandler } from "./handler.js"

const blogHandler = new PublicBlogHandler()
const BLOG_CACHE_TAG = "blog-posts"
const BLOG_CACHE_SECONDS = 300
const cacheOptions = {
  tags: [BLOG_CACHE_TAG],
  revalidate: BLOG_CACHE_SECONDS,
}

export const listPublishedPosts = unstable_cache(
  (input) => blogHandler.list(input),
  ["blog-public-list"],
  cacheOptions
)

export const getPublishedPost = unstable_cache(
  (input) => blogHandler.get(input),
  ["blog-public-post"],
  cacheOptions
)

export const getRelatedPublishedPosts = unstable_cache(
  (input) => blogHandler.related(input),
  ["blog-public-related"],
  cacheOptions
)

export const getBlogCategories = unstable_cache(
  () => blogHandler.categories(),
  ["blog-public-categories"],
  cacheOptions
)

export const getFeaturedPublishedPost = unstable_cache(
  () => blogHandler.featured(),
  ["blog-public-featured"],
  cacheOptions
)

export const getAllPublishedSlugs = unstable_cache(
  () => blogHandler.allSlugs(),
  ["blog-public-slugs"],
  cacheOptions
)

export const getAllBlogTags = unstable_cache(
  () => blogHandler.allTags(),
  ["blog-public-tags"],
  cacheOptions
)

export function estimateReadTime(content) {
  return blogHandler.estimateReadTime(content)
}

import * as localBlog from "./blog-local.js"
import * as supabaseBlog from "./blog-supabase.js"

const useSupabase = process.env.BLOG_DATA_SOURCE === "supabase"
const blogStorage = useSupabase ? supabaseBlog : localBlog

export const readPosts = blogStorage.readPosts
export const readPost = blogStorage.readPost
export const createPost = blogStorage.createPost
export const updatePost = blogStorage.updatePost
export const deletePost = blogStorage.deletePost
export const duplicatePost = blogStorage.duplicatePost

import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, readFile } from "fs/promises"
import path from "path"
import os from "os"
import { fileURLToPath, pathToFileURL } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, "..", "..", "..")

async function importFresh(relativePath) {
  return import(`${pathToFileURL(path.join(projectRoot, relativePath)).href}?t=${Date.now()}-${Math.random()}`)
}

async function withCwd(cwd, callback) {
  const previousCwd = process.cwd()
  process.chdir(cwd)
  try {
    return await callback()
  } finally {
    process.chdir(previousCwd)
  }
}

test("readJSON throws on invalid JSON instead of returning an empty array", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "studio-3d-io-"))
  const dbDir = path.join(tempDir, "db")
  await mkdir(dbDir, { recursive: true })
  await writeFile(path.join(dbDir, "blog.json"), "{invalid", "utf-8")

  const { readJSON } = await importFresh("src/lib/db/io.js")

  await assert.rejects(() => withCwd(tempDir, () => readJSON("blog.json")), (error) => {
    assert.equal(error.name, "StorageError")
    assert.equal(error.code, "FILE_INVALID_JSON")
    return true
  })
})

test("writeJSON persists data that can be read back", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "studio-3d-io-"))
  const dbDir = path.join(tempDir, "db")
  await mkdir(dbDir, { recursive: true })

  const { writeJSON, readJSON } = await importFresh("src/lib/db/io.js")

  await withCwd(tempDir, () => writeJSON("blog.json", [{ id: "post-1", title: "Hello" }]))
  const raw = await readFile(path.join(dbDir, "blog.json"), "utf-8")
  const data = await withCwd(tempDir, () => readJSON("blog.json"))

  assert.match(raw, /post-1/)
  assert.deepEqual(data, [{ id: "post-1", title: "Hello" }])
})

test("readJSON falls back to the bundled local file when Blob is blocked", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "studio-3d-io-"))
  const dbDir = path.join(tempDir, "db")
  await mkdir(dbDir, { recursive: true })
  await writeFile(path.join(dbDir, "blog.json"), JSON.stringify([{ id: "local-post" }]), "utf-8")

  const previousVercel = process.env.VERCEL
  const previousToken = process.env.BLOB_READ_WRITE_TOKEN
  const previousFetch = global.fetch

  process.env.VERCEL = "1"
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_teststore_token"
  global.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => "Your store is blocked",
  })

  try {
    const { readJSON } = await importFresh("src/lib/db/io.js")
    const data = await withCwd(tempDir, () => readJSON("blog.json"))
    assert.deepEqual(data, [{ id: "local-post" }])
  } finally {
    global.fetch = previousFetch
    if (previousVercel === undefined) delete process.env.VERCEL
    else process.env.VERCEL = previousVercel
    if (previousToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN
    else process.env.BLOB_READ_WRITE_TOKEN = previousToken
  }
})

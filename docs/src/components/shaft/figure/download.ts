import url from './figure.glb.bin?url'

/** Stored gzipped because hosts do not compress GLB files, and named `.bin` because some servers unpack `.gz` themselves. */
export async function downloadFigure() {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`The figure could not be downloaded: ${response.status}`)

  const unzipped = response.body!.pipeThrough(new DecompressionStream('gzip'))
  return new Response(unzipped).arrayBuffer()
}

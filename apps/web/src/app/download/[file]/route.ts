import { fetchLatestRelease } from "@/lib/latest-release";
import { DOWNLOAD_ADDRESSES, releaseFiles } from "@/lib/release-files";

/**
 * One lasting address per file, such as /download/windows, that sends the
 * visitor on to the newest one on GitHub. The docs link to these. When the
 * file cannot be found right now, the download page takes over.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> }
): Promise<Response> {
  const { file } = await params;
  if (!DOWNLOAD_ADDRESSES.includes(file)) {
    return new Response("There is no such download.", { status: 404 });
  }
  const found = releaseFiles(await fetchLatestRelease()).find(
    (entry) => entry.address === file
  );
  return new Response(null, {
    headers: { Location: found?.url ?? "/download#files" },
    status: 302,
  });
}

import { renderDownloadLinkEmail } from "@backstage/email";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  reserveDownloadEmail,
  returnDownloadEmail,
} from "@/lib/download-email-budget";

const USESEND_API_KEY = process.env.USESEND_API_KEY;
const USESEND_HOST = process.env.USESEND_HOST ?? "https://send.amajor.ai";
/** The download page hands each visitor the build for their own computer. */
const DOWNLOAD_PAGE_URL = "https://backstage.amajor.ai/download";
const RELEASES_URL = "https://github.com/amajorai/backstage/releases/latest";

export async function POST(req: Request) {
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return NextResponse.json(
          { error: "Request too large" },
          { status: 413 }
        );
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const parsed = z
    .object({
      email: z.email().max(254),
      name: z.string().trim().min(1).max(200),
    })
    .safeParse(
      await Promise.resolve()
        .then(() => JSON.parse(new TextDecoder().decode(bytes)))
        .catch(() => null)
    );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid email or name" },
      { status: 400 }
    );
  }
  const { email, name } = parsed.data;

  if (!USESEND_API_KEY) {
    return NextResponse.json(
      { error: "Email service not configured" },
      { status: 503 }
    );
  }

  const now = new Date();
  try {
    if (!(await reserveDownloadEmail(email, now))) {
      return NextResponse.json(
        {
          error:
            "Download email limit reached. Download directly from GitHub releases.",
        },
        { status: 429 }
      );
    }
  } catch {
    return NextResponse.json(
      {
        error:
          "Email service temporarily unavailable. Download directly from GitHub releases.",
      },
      { status: 503 }
    );
  }

  const { html, subject, text } = await renderDownloadLinkEmail({
    downloadUrl: DOWNLOAD_PAGE_URL,
    name,
    releasesUrl: RELEASES_URL,
  });

  const res = await fetch(`${USESEND_HOST}/api/v1/emails`, {
    signal: AbortSignal.timeout(15_000),
    method: "POST",
    headers: {
      Authorization: `Bearer ${USESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "Backstage <no-reply@amajor.ai>",
      to: email,
      subject,
      html,
      text,
    }),
  }).catch(() => null);

  if (!res) {
    // It may have gone out all the same, so it still counts.
    return NextResponse.json(
      {
        error:
          "The mail service did not answer. Look in your inbox, or download directly from GitHub releases.",
      },
      { status: 504 }
    );
  }
  if (!res.ok) {
    // A refused mail does not count. The answer is the same when that fails.
    await returnDownloadEmail(email, now).catch(() => undefined);
    return NextResponse.json(
      { error: "Failed to send email" },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true });
}

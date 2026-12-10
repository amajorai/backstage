import { describe, expect, test } from "bun:test";
import {
  describeProblem,
  enableApiUrl,
  problemFromBody,
  problemFromSignInCode,
  problemOf,
  YoutubeApiError,
  type YoutubeProblem,
} from "@/lib/youtube-api-error";

/** Google's usual error body, with one reason. */
const body = (status: number, reason: string) => ({
  error: { code: status, errors: [{ reason }] },
});

/** The body Google sends when an API is off in the Cloud project. */
const serviceOff = (service: string, activationUrl: string) => ({
  error: {
    code: 403,
    status: "PERMISSION_DENIED",
    errors: [{ reason: "accessNotConfigured" }],
    details: [
      { reason: "SERVICE_DISABLED", metadata: { service, activationUrl } },
    ],
  },
});

describe("problemFromBody", () => {
  test("an API that is off names the API from Google's service field", () => {
    const data = problemFromBody(
      403,
      serviceOff(
        "youtube.googleapis.com",
        "https://console.developers.google.com/apis/api/youtube.googleapis.com/overview?project=1"
      ),
      "analytics"
    );
    expect(data.problem).toBe("dataApiOff");
    expect(data.activationUrl).toContain("youtube.googleapis.com");

    const analytics = problemFromBody(
      403,
      serviceOff(
        "youtubeanalytics.googleapis.com",
        "https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com"
      ),
      "data"
    );
    expect(analytics.problem).toBe("analyticsApiOff");
    expect(analytics.reason).toBe("accessNotConfigured");
  });

  test("without a service field, the API that answered decides", () => {
    const off = body(403, "accessNotConfigured");
    expect(problemFromBody(403, off, "analytics").problem).toBe(
      "analyticsApiOff"
    );
    expect(problemFromBody(403, off, "data").problem).toBe("dataApiOff");
  });

  test("an activation link is kept only for a Cloud Console page over https", () => {
    const link = (url: string) =>
      problemFromBody(403, serviceOff("youtube.googleapis.com", url), "data")
        .activationUrl;
    expect(link("https://evil.example/apis")).toBeNull();
    expect(link("http://console.cloud.google.com/apis")).toBeNull();
    expect(link("javascript:alert(1)")).toBeNull();
    expect(link("not a url")).toBeNull();
    expect(link("https://console.cloud.google.com/apis/x")).toBe(
      "https://console.cloud.google.com/apis/x"
    );
  });

  test("each reason becomes the problem the page can act on", () => {
    const cases: [number, string, YoutubeProblem][] = [
      [403, "insufficientPermissions", "scope"],
      [403, "ACCESS_TOKEN_SCOPE_INSUFFICIENT", "scope"],
      [403, "quotaExceeded", "quota"],
      [403, "dailyLimitExceeded", "quota"],
      [429, "", "quota"],
      [401, "authError", "signin"],
      [400, "invalidImage", "imageInvalid"],
      [413, "", "imageInvalid"],
      [404, "videoNotFound", "videoNotFound"],
      [404, "", "videoNotFound"],
      [403, "forbidden", "forbidden"],
      [400, "badRequest", "other"],
      [500, "backendError", "other"],
    ];
    for (const [status, reason, problem] of cases) {
      expect(
        problemFromBody(status, body(status, reason), "data").problem
      ).toBe(problem);
    }
  });

  test("a plain 403 on the upload means custom thumbnails are not allowed", () => {
    expect(problemFromBody(403, body(403, "forbidden"), "upload").problem).toBe(
      "thumbnailsNotAllowed"
    );
    expect(
      problemFromBody(403, body(403, "forbidden"), "analytics").problem
    ).toBe("forbidden");
  });

  test("a body that is not Google's shape still has a status", () => {
    const error = problemFromBody(502, null, "data");
    expect(error.problem).toBe("other");
    expect(error.status).toBe(502);
    expect(error.reason).toBe("");
  });

  test("the error carries Google's reason, never its message", () => {
    const error = problemFromBody(
      403,
      {
        error: {
          code: 403,
          message: "secret-ish text from Google",
          errors: [{ reason: "quotaExceeded" }],
        },
      },
      "data"
    );
    expect(error.reason).toBe("quotaExceeded");
    expect(error.message).not.toContain("secret-ish");
  });
});

describe("problemFromSignInCode", () => {
  test("a sign-in that is gone means signing in again", () => {
    for (const code of ["reauth", "not_signed_in", "client_missing"]) {
      expect(problemFromSignInCode(code).problem).toBe("signin");
    }
  });

  test("no connection is offline, anything else is other", () => {
    expect(problemFromSignInCode("offline").problem).toBe("offline");
    expect(problemFromSignInCode("store_failed").problem).toBe("other");
    expect(problemFromSignInCode("internal").reason).toBe("internal");
  });
});

describe("problemOf and describeProblem", () => {
  test("anything that is not a YouTube problem is other", () => {
    expect(problemOf(new Error("boom"))).toBe("other");
    expect(problemOf("quota")).toBe("other");
    expect(problemOf(new YoutubeApiError("quota"))).toBe("quota");
  });

  test("every problem has its own plain title and a sentence on what to do", () => {
    const problems: YoutubeProblem[] = [
      "signin",
      "scope",
      "dataApiOff",
      "analyticsApiOff",
      "quota",
      "thumbnailsNotAllowed",
      "imageInvalid",
      "videoNotFound",
      "noChannel",
      "forbidden",
      "offline",
      "other",
    ];
    const titles = new Set<string>();
    for (const problem of problems) {
      const { title, detail } = describeProblem(problem);
      expect(title.length).toBeGreaterThan(0);
      expect(detail.length).toBeGreaterThan(0);
      expect(`${title} ${detail}`).not.toContain(String.fromCharCode(0x20_14));
      titles.add(title);
    }
    expect(titles.size).toBe(problems.length);
  });
});

describe("enableApiUrl", () => {
  test("only the api-off problems get a link, Google's own when it sent one", () => {
    expect(enableApiUrl(new YoutubeApiError("quota"))).toBeNull();
    expect(enableApiUrl(new Error("boom"))).toBeNull();
    expect(
      enableApiUrl(
        new YoutubeApiError("dataApiOff", {
          activationUrl: "https://console.cloud.google.com/apis/x",
        })
      )
    ).toBe("https://console.cloud.google.com/apis/x");
    expect(enableApiUrl(new YoutubeApiError("analyticsApiOff"))).toContain(
      "youtubeanalytics.googleapis.com"
    );
    expect(enableApiUrl(new YoutubeApiError("dataApiOff"))).toContain(
      "/youtube.googleapis.com"
    );
  });
});

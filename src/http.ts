export type ErrorCode = string;

/** An error with a fixed HTTP status and a stable machine-readable code. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const COMMON_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...COMMON_HEADERS,
      ...extraHeaders,
    },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    const payload: Record<string, unknown> = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ?? {}),
      },
    };
    const headers: Record<string, string> = {};
    if (error.status === 429 || error.status === 503) headers["Retry-After"] = error.status === 429 ? "60" : "30";
    return jsonResponse(error.status, payload, headers);
  }
  const message = error instanceof Error ? error.message : "Unknown error";
  console.error(JSON.stringify({ level: "error", message: "unhandled request error", error: message }));
  return jsonResponse(500, {
    error: {
      code: "INTERNAL_ERROR",
      message: "The server hit an unexpected error. No data was returned.",
    },
  });
}

export function htmlResponse(status: number, html: string): Response {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      ...COMMON_HEADERS,
    },
  });
}

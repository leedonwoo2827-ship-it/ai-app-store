// HTTP 유틸(핸들러 공통) — JSON 바디 읽기·응답 헬퍼.
// 빌더 appfile-endpoint.mjs 의 readJson 패턴 계승.

export function readJson(req, maxBytes = 20_000_000) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error("too_large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", reject);
  });
}

export function sendJson(res, code, obj) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

export function sendText(res, code, text, contentType = "text/plain; charset=utf-8") {
  res.statusCode = code;
  res.setHeader("Content-Type", contentType);
  res.end(text);
}

export function sendBuffer(res, code, buf, contentType, extraHeaders = {}) {
  res.statusCode = code;
  res.setHeader("Content-Type", contentType);
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  res.end(buf);
}

// URL 쿼리 파싱(안전).
export function query(req) {
  try {
    return new URL(req.url, "http://localhost").searchParams;
  } catch {
    return new URLSearchParams();
  }
}

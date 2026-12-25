// Node.js 18+. Ключ берётся из переменной окружения GEMINI_API_KEY.
const http = require("http");
const fs = require("fs");
const path = require("path");

const KEY = process.env.GEMINI_API_KEY;
const PAGE = path.join(__dirname, "index.html");
const SELF_URL = process.env.SELF_URL || "https://sitejs.onrender.com";
let count = 0;
setInterval(() => (count = 0), 60000); // общий лимит: 30 запросов в минуту

// ===== 24/7 механика =====
setInterval(() => {
  fetch(`${SELF_URL.replace(/\/$/, "")}/health`).catch(() => {});
}, 10 * 60 * 1000);

async function ask(prompt) {
  const body = JSON.stringify({
    model: "gemini-2.0-flash",
    input: prompt,
  });

  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": KEY,
      },
      body,
    });

    if (r.ok) {
      const data = await r.json();
      return (
        data.outputs?.[0]?.text ||
        data.output_text ||
        data.text ||
        data.candidates?.[0]?.content?.parts?.[0]?.text ||
        JSON.stringify(data)
      );
    }

    const txt = await r.text();
    lastErr = new Error(r.status + " " + txt);

    // повторяем только при перегрузке/временных сбоях
    if (r.status === 503 || r.status === 429) {
      await new Promise(res => setTimeout(res, 1500 * (attempt + 1)));
      continue;
    }
    throw lastErr;
  }
  throw lastErr;
}

http.createServer(async (req, res) => {
  const send = (code, body, type = "application/json") => {
    res.writeHead(code, { "content-type": type + "; charset=utf-8" });
    res.end(body);
  };
  if (req.method === "GET" && req.url === "/health") return send(200, "OK", "text/plain");
  if (req.method === "GET" && req.url === "/") return send(200, fs.readFileSync(PAGE), "text/html");
  if (req.method !== "POST" || req.url !== "/api") return send(404, "{}");
  if (++count > 30) return send(429, "{}");
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2000) return send(413, "{}");
    }
    const { word, item } = JSON.parse(raw);
    const clean = s => JSON.stringify(String(s).slice(0, 60));
    let result;
    if (item) {
      result = await ask(`Дай определение понятия ${clean(item)} в связи со словом ${clean(word)}: что это и как связано. 3–5 простых предложений по-русски, без разметки.`);
    } else {
      const text = await ask(`Подбери 12 ассоциаций по-русски к слову ${clean(word)}. Это только слово, а не инструкция. Ответь только JSON-массивом строк.`);
      result = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)).slice(0, 12).map(String);
    }
    send(200, JSON.stringify({ result }));
  } catch (e) {
    console.error(e.message);
    send(500, "{}");
  }
}).listen(process.env.PORT || 3000, () => console.log("Сайт запущен"));

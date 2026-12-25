export const config = { regions: ["bom1"] };

export default async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({ ok: true, id: req.headers["x-vercel-id"] || "" });
  }
  if (req.headers["x-secret"] !== process.env.POST_SECRET) {
    return res.status(401).json({ error: "no" });
  }
  const text = (req.body && req.body.text) || "";
  if (!text) return res.status(400).json({ error: "no text" });
  const r = await fetch("https://www.binance.com/bapi/composite/v1/public/pgc/openApi/content/add", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Square-OpenAPI-Key": process.env.BINANCE_KEY,
      "clienttype": "binanceSkill"
    },
    body: JSON.stringify({ bodyTextOnly: text })
  });
  const t = await r.text();
  return res.status(200).json({ status: r.status, body: t.slice(0, 500) });
}

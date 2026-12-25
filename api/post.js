import { put } from "@vercel/blob";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { name, photo } = req.body || {};
  const key = req.query.key;

  if (key !== process.env.ADMIN_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (!name || !photo) {
    return res.status(400).json({ error: "name and photo required" });
  }

  try {
    const filename = "posts/" + Date.now() + ".json";
    await put(
      filename,
      JSON.stringify({ name, photo, createdAt: new Date().toISOString() }),
      { access: "public", contentType: "application/json" }
    );
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

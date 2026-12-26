/** Google Gemini (ücretsiz katman) — sosyal taslak metinleri ve seçimler için. */

const MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"];

export async function geminiText(prompt: string, opts: { json?: boolean; temperature?: number } = {}) {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("GEMINI_API_KEY eksik");
  let last = "";
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: { "content-type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: opts.temperature ?? 0.8,
                ...(opts.json ? { responseMimeType: "application/json" } : {}),
              },
            }),
            signal: AbortSignal.timeout(60_000),
          },
        );
        const body = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
          error?: { code?: number; message?: string };
        };
        const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
        if (res.ok && text) return text;
        last = `${model}: ${body.error?.code ?? res.status} ${body.error?.message?.slice(0, 120) ?? "boş yanıt"}`;
        // 404 = model yok → sıradaki model; 429/503 = bir kez bekle, sonra sıradaki
        if (res.status === 404) break;
      } catch (err) {
        last = `${model}: ${(err as Error).message}`;
      }
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
  throw new Error(`Gemini yanıt vermedi (${last})`);
}

export async function geminiJson<T>(prompt: string, temperature = 0.7): Promise<T> {
  const text = await geminiText(prompt, { json: true, temperature });
  const clean = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return JSON.parse(clean) as T;
}

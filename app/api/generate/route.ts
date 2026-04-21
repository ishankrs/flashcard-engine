import { NextResponse } from "next/server";
import Groq from "groq-sdk";
import {
  CARD_GEN_SYSTEM_PROMPT,
  buildUserPrompt,
  coerceGeneratedCards,
  dedupeCards,
  filterQuality,
} from "@/lib/groq";

export const runtime = "nodejs";
// Vercel Hobby plan caps us at 60s for serverless functions; allow the full budget.
export const maxDuration = 60;

const PRIMARY_MODEL = "llama-3.3-70b-versatile";
const FALLBACK_MODEL = "llama-3.1-8b-instant";

export async function POST(req: Request) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Server is missing GROQ_API_KEY. Add it to environment variables." },
      { status: 500 },
    );
  }

  let body: {
    chunk?: string;
    chunkIndex?: number;
    totalChunks?: number;
    deckTitle?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { chunkIndex = 0, totalChunks = 1, deckTitle } = body;
  const chunk = body.chunk;
  if (!chunk || typeof chunk !== "string" || chunk.trim().length < 50) {
    return NextResponse.json(
      { error: "Chunk is missing or too short." },
      { status: 400 },
    );
  }
  const chunkText: string = chunk;

  const groq = new Groq({ apiKey });

  async function callModel(model: string) {
    return groq.chat.completions.create({
      model,
      temperature: 0.4,
      max_tokens: 2000,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: CARD_GEN_SYSTEM_PROMPT },
        {
          role: "user",
          content: buildUserPrompt(chunkText, chunkIndex, totalChunks, deckTitle),
        },
      ],
    });
  }

  let completion;
  try {
    completion = await callModel(PRIMARY_MODEL);
  } catch (err) {
    // Surface auth / permission errors from Groq directly — retrying won't
    // help and the user needs to know it's a key problem.
    const status = (err as { status?: number })?.status;
    if (status === 401 || status === 403) {
      return NextResponse.json(
        {
          error:
            "Groq rejected the API key. Check GROQ_API_KEY in .env.local (or Vercel env vars).",
        },
        { status: 401 },
      );
    }
    console.warn("Primary model failed, falling back:", err);
    try {
      completion = await callModel(FALLBACK_MODEL);
    } catch (err2) {
      const status2 = (err2 as { status?: number })?.status;
      if (status2 === 401 || status2 === 403) {
        return NextResponse.json(
          {
            error:
              "Groq rejected the API key. Check GROQ_API_KEY in .env.local (or Vercel env vars).",
          },
          { status: 401 },
        );
      }
      console.error("Both Groq models failed:", err2);
      const message =
        err2 instanceof Error ? err2.message : "AI generation failed.";
      return NextResponse.json(
        { error: `AI generation failed: ${message}` },
        { status: 502 },
      );
    }
  }

  const content = completion.choices[0]?.message?.content ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return NextResponse.json(
      { error: "AI returned invalid JSON.", raw: content.slice(0, 300) },
      { status: 502 },
    );
  }

  const raw = coerceGeneratedCards(parsed);
  const cleaned = dedupeCards(filterQuality(raw));

  return NextResponse.json({ cards: cleaned, model: completion.model });
}

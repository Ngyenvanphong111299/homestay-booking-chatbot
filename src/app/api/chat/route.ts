import { NextRequest, NextResponse } from "next/server";
import { handleChatMessage } from "@/lib/chat/orchestrate";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      slug?: string;
      message?: string;
      sessionId?: string;
      provider?: "mock" | "minimax";
    };
    if (!body.slug || !body.message?.trim()) {
      return NextResponse.json(
        { error: "slug and message required" },
        { status: 400 }
      );
    }
    const result = await handleChatMessage({
      slug: body.slug,
      message: body.message,
      sessionId: body.sessionId,
      provider: body.provider,
    });
    if ("error" in result) {
      return NextResponse.json(result, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "chat_failed" },
      { status: 500 }
    );
  }
}

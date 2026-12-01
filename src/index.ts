import { addTagMember, countTagMembers } from "./driver";
import type { Env } from "./redis";

const maxTagLength = 128;
const maxMemberLength = 512;

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URtL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return Response.json({
        message:
          "Tag-based analytics worker: record members by tag and query approximate unique counts.",
      });
    }

    if (url.pathname === "/track" && request.method === "POST") {
      let body: { tag?: unknown; member?: unknown };
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
      }

      if (
        !isNonEmptyString(body.tag, maxTagLength) ||
        !isNonEmptyString(body.member, maxMemberLength)
      ) {
        return Response.json(
          { error: "tag and member must be non-empty strings within the supported length." },
          { status: 400 },
        );
      }

      const added = await addTagMember(env, body.tag, body.member);
      return Response.json({ success: true, added });
    }

    if (url.pathname === "/count" && request.method === "GET") {
      const tag = url.searchParams.get("tag");
      if (!tag || !isNonEmptyString(tag, maxTagLength)) {
        return Response.json(
          { error: "A non-empty tag within the supported length is required." },
          { status: 400 },
        );
      }

      const count = await countTagMembers(env, tag);
      return Response.json({ tag, count });
    }

    if (url.pathname === "/track" || url.pathname === "/count") {
      return Response.json({ error: "Method Not Allowed." }, { status: 405 });
    }

    return Response.json({ error: "Not Found." }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;

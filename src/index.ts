import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export interface Env {
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
}

export interface LimitConfig {
  limit: number;
  id?: string;
  window: `${number} ${"s" | "m" | "h"}`;
}

interface RequestBody {
  clientIP: string;
  userAgent: string;
  id: string;
  limits: LimitConfig[] | "default" | keyof typeof configMap;
}

// Global variable initialized lazily inside fetch
let redis: Redis | null = null;

//  The Config Map: Easily fetch groups of limits by their ID key
const configMap = {
  default: [
    { limit: 5, window: "1 s", id: "burst" },
    { limit: 40, window: "1 m", id: "sustained" }
  ],
  premium: [
    { limit: 20, window: "1 s", id: "premium-burst" },
    { limit: 300, window: "1 m", id: "premium-sustained" }
  ],
  webhooks: [
    { limit: 2, window: "1 s", id: "webhook-drop" },
    { limit: 1000, window: "1 h", id: "webhook-hourly-cap" }
  ],
  heavyEndpoint: [
    { limit: 1, window: "5 s", id: "expensive-calculation-block" }
  ]
} as const;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    let limits: LimitConfig[] = [];
    let trackingData = { clientIP: "", userAgent: "", configId: "" };

    try {
      // Initialize Redis instance lazily
      if (!redis) {
        redis = new Redis({
          url: env.UPSTASH_REDIS_REST_URL,
          token: env.UPSTASH_REDIS_REST_TOKEN,
        });
      }

      const url = new URL(request.url);

      // 🛠️ PATH A: HANDLE GET REQUESTS (Pulls config profile out of URL Search Params)
      if (request.method === "GET") {
        const profileId = (url.searchParams.get("id") || "default") as keyof typeof configMap;
        
        // Check if the requested ID exists in our config map
        if (!(profileId in configMap)) {
          return Response.json({ success: false, error: `Config ID "${profileId}" not found.` }, { status: 404 });
        }

        limits = configMap[profileId] as unknown as LimitConfig[];
        
        // Collect tracking components out of headers since there is no JSON body
        trackingData = {
          clientIP: request.headers.get("CF-Connecting-IP") || "127.0.0.1",
          userAgent: request.headers.get("User-Agent") || "unknown-agent",
          configId: profileId
        };
      } 
      
      //  PATH B: HANDLE POST REQUESTS (Parses configurations out of incoming JSON payloads)
      else if (request.method === "POST") {
        const body = (await request.json()) as RequestBody;

        // Determine if custom limits array was sent, or a text label reference
        if (typeof body.limits === "string") {
          const profileId = body.limits as keyof typeof configMap;
          if (!(profileId in configMap)) {
            return Response.json({ success: false, error: `Config string profile "${profileId}" not recognized.` }, { status: 400 });
          }
          limits = configMap[profileId] as unknown as LimitConfig[];
        } else if (Array.isArray(body.limits) && body.limits.length > 0) {
          limits = body.limits;
        } else {
          return Response.json({ success: false, error: "Invalid limits payload schema configuration." }, { status: 400 });
        }

        trackingData = {
          clientIP: body.clientIP,
          userAgent: body.userAgent,
          configId: body.id
        };
      } 
      
      // Reject any other HTTP methods cleanly
      else {
        return Response.json({ error: "Method Not Allowed. Use GET or POST" }, { status: 405 });
      }

      // Final validation catch-all guard rail
      if (!trackingData.clientIP || !trackingData.userAgent || !trackingData.configId) {
        return Response.json({
          success: false,
          error: "Bad Request: Missing client tracking identifiers (IP, Agent, or Context ID)."
        }, { status: 400 });
      }

      // 📦 EXECUTE THE UPSTASH RATELIMIT ENGINE OVER THE COLLECTED RULES
      const compositeId = `${trackingData.userAgent}:${trackingData.clientIP}`;
      
      const limiters = limits.map((l) =>
        new Ratelimit({
          redis: redis!,
          limiter: Ratelimit.slidingWindow(l.limit, l.window),
          prefix: `rate_limiter_${l.id || l.window}:${trackingData.configId}`
        }).limit(compositeId)
      );

      const ratesRes = await Promise.all(limiters);

      // Let Upstash cleanly complete state persistence frames inside background threads
      ratesRes.forEach((r) => {
        ctx.waitUntil(r.pending);
      });

      const isLimited = ratesRes.some((r) => !r.success);                
      
      return Response.json({
        isLimited,
        success: true,
        error: null
      });

    } catch (e: any) {
      return Response.json(
        {
          success: false,
          error: e.message || "Unknown error",
          isLimited: true
        },
        { status: 500 }
      );
    }
  },
} satisfies ExportedHandler<Env>;
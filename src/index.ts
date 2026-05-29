
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";


const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});


interface LimitConfig {
  limit:number;
  id?:string;
  window:`${number} ${"s" | "m" | "h" }`;

}
const defaultConfig: LimitConfig[] = [
  { limit: 5, window: "1 s", id: "burst" },
  { limit: 40, window: "1 m", id: "sustained" }
];
export default {
 
        async fetch(request, env, ctx): Promise<Response> {
                try {
                  if(request.method !== "POST"){
                    return Response.json({ 
                      error: "Method Not Allowed, use POST" },
                       { status: 405 });
                  }
                 const body = await request.json() as {
        clientIP: string;
        userAgent: string;
        id: string;
        limits: LimitConfig[];
      };
      if(!body.clientIP || !body.userAgent || !body.id || !Array.isArray(body.limits) || body.limits?.length === 0){
        return  Response.json({rateLimit: false,
    success: false,
    error: "Bad Request: Missing client tracking identifiers or limits configuration array."
  }, { status: 400 });
      }
                const id = `${body.userAgent}:${body.clientIP}`;
                const limiters = body.limits.map(l=>  new Ratelimit({
                  redis,
                  limiter:Ratelimit.slidingWindow(l.limit, l.window ),
                  prefix:`rate_limiter_${l.id || l.window}:${body.id}`
                })
                  .limit(id) //extract the promise to use the limiter
                )
                const ratesRes = await Promise.all(limiters);

                ratesRes.forEach(r=>{
                ctx.waitUntil(r.pending);
                });
                const isLimited = ratesRes.some(r=> !r.success);                
                return  Response.json({
                isLimited,
                success:true,
                error:null
                });
           } catch(e){
                return  Response.json({
                success:false,
                error:e.message || "Unkown error",
                isLimited:true
                },
              {status:500});
                }
        },
} satisfies ExportedHandler<Env>;

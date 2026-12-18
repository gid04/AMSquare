import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

// Kontar pings this when a connected business changes. See convex/kontar.ts schedulePingSync.
http.route({
    path: "/kontar/ping",
    method: "POST",
    handler: httpAction(async (ctx, req) => {
        const body: any = await req.json().catch(() => ({}));
        const id = typeof body?.connection_id === "string" ? body.connection_id.slice(0, 64) : "";
        if (id) await ctx.runMutation(internal.kontar.schedulePingSync, { kontarConnectionId: id });
        return new Response(null, { status: 204 });
    }),
});

export default http;

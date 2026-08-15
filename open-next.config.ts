/** @type {import('@opennextjs/cloudflare').CloudflareOptions} */
export default {
  default: {
    // Enable WebSocket support for Durable Objects
    websocket: true,
    
    // Required for Next.js API routes that use Node.js APIs
    compatibilityFlags: ["nodejs_compat"],
    
    // Durable Object binding for realtime coordination
    durableObjects: {
      HUB_DO: "./lib/durable-objects/hub-do#HubDurableObject",
    },
    
    // Override wrapper for Cloudflare Workers
    override: {
      wrapper: "cloudflare-node",
      converter: "edge",
      incrementalCache: "dummy",
      tagCache: "dummy",
      queue: "dummy",
    },
  },
  
  middleware: {
    external: true,
    override: {
      wrapper: "cloudflare-edge",
      converter: "edge",
      proxyExternalRequest: "fetch",
    },
  },
};

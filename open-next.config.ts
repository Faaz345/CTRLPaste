/** @type {import('@opennextjs/cloudflare').CloudflareOptions} */
const config = {
  // Enable WebSocket support for Durable Objects
  websocket: true,
  
  // Required for Next.js API routes that use Node.js APIs
  compatibilityFlags: ["nodejs_compat"],
  
  // Durable Object binding for realtime coordination
  durableObjects: {
    HUB_DO: "./lib/durable-objects/hub-do#HubDurableObject",
  },
};

export default config;

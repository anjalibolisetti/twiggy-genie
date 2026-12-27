# Architecture

## 1. System overview

```mermaid
flowchart LR
  subgraph Clients
    A[Genie web app<br/>React on Vercel]
    B[External AI assistants<br/>Claude, ChatGPT, Gemini, MCP Inspector]
  end

  subgraph Render["Backend on Render (one Node.js service)"]
    C["POST /api/chat<br/>(SSE stream)"]
    D["Genie agent<br/>Gemini + MCP client"]
    E["/mcp<br/>MCP server, 8 tools"]
    F["REST API<br/>/api/..."]
    G["Services layer<br/>all business rules and guardrails"]
  end

  H[(MySQL<br/>Raff)]
  I[Gemini API]

  A -->|REST + Bearer token| F
  A -->|chat messages| C
  C --> D
  D -->|tool decisions| I
  D -->|MCP over HTTP, user's token| E
  B -->|Streamable HTTP + Bearer token| E
  E --> G
  F --> G
  G --> H
```

Key idea: **Genie uses the same MCP tools as any outside assistant**, and the MCP tools and the REST API both call one services layer. Every safety rule lives in that layer, so it does not matter which client (or which AI model) is asking.

## 2. Components

| Component | Location | Responsibility |
|---|---|---|
| Commerce API | `backend/src/routes`, `backend/src/services` | Restaurants, menus, dishes, search, carts, orders, tracking, simulator, auth, profile |
| MCP server | `backend/src/mcp` | The 8 tools with Zod input/output schemas, bearer auth for `/mcp` |
| Genie agent | `backend/src/agent` | Chat loop: Gemini function calling, MCP client, confirmation gate, conversation memory |
| Chat endpoint | `backend/src/routes/chat.js` | Streams agent events to the browser as Server-Sent Events |
| Web app | `frontend/src` | Login/signup, chat, tool traces, cards, cart, orders, profile |
| Evaluation | `eval/run.mjs` | Runs the sample intents against the deployed system and checks final server state |
| Database | MySQL (`backend/scripts/schema.sql`) | Dataset, users, tokens, carts, confirmations, orders, chat history |

The MCP server is **stateless**: a fresh server object is built for every request, so nothing is shared between users.

## 3. Database schema

Dataset tables (imported by `npm run seed`, ids kept exactly as in the dataset):

| Table | Main columns |
|---|---|
| `restaurants` | `id` (R001...), name, city, cuisine, description, lat, lng, rating, open_hours, `is_open`, price_band |
| `dishes` | `id` (D0001...), `restaurant_id` → restaurants, name, `veg_type` (veg/egg/nonveg), `jain_friendly`, `spice_level`, price, prep_minutes, rating |
| `dish_allergens` | (`dish_id` → dishes, `allergen`) |

User and commerce tables:

| Table | Main columns |
|---|---|
| `users` | id, email (unique), password_hash (bcrypt), name, `diet`, default_budget, city, address_line, lat, lng, is_eval |
| `user_allergens` | (`user_id` → users, `allergen`) |
| `auth_tokens` | `token_hash` (SHA-256 of the token), `user_id`, `expires_at` |
| `carts` | `user_id` (one cart per user), `restaurant_id` (one restaurant per cart) |
| `cart_items` | (`user_id`, `dish_id`), quantity |
| `confirmations` | `id`, `user_id`, `cart_hash`, total, `expires_at`, `used_at` |
| `orders` | id, `user_id`, `restaurant_id`, status, total, delivery_address, eta_minutes, `confirmation_id` (unique), placed_at |
| `order_items` | order_id, dish_id, name, unit_price, quantity (name and price are copied at order time) |
| `chat_messages` | user_id, session_id, role, content (JSON of one model turn) |

Relationships: restaurants 1–n dishes; dishes 1–n dish_allergens; users 1–1 carts 1–n cart_items; users 1–n orders 1–n order_items; users 1–n confirmations; users 1–n auth_tokens.

## 4. Search and delivery ETA

- A dish is returned only if it passes the user's diet and allergen filters (SQL `safeClause`), the restaurant is in the user's city and open, and the request filters match (cuisine, max dish price, min rating, spice range, text).
- **ETA = preparation minutes + travel minutes.** Travel = haversine distance between the restaurant and the user's location divided by 25 km/h (minimum 5 minutes). The user's location is the centre of the restaurants in their city, because profiles contain a city, not coordinates. For a cart, the preparation time is the longest dish.

## 5. API flow

1. The browser calls REST endpoints with `Authorization: Bearer <token>`.
2. `authRequired` hashes the token, looks it up in `auth_tokens` (unexpired) and sets `req.userId`.
3. Routes validate input with Zod and call a service function with `userId`.
4. Services run the rules and SQL (every cart/order query contains `user_id = ?`) and return JSON.
5. A shared error handler turns validation and business errors into `{error, message}` with the right HTTP status.

Main endpoints: `POST /api/auth/signup|login`, `GET|PUT /api/me`, `POST /api/eval/token`, `GET /api/restaurants`, `GET /api/restaurants/:id/menu`, `GET /api/dishes/:id`, `GET|POST|PUT|DELETE /api/cart...`, `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders[/:id]`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/advance` (testing helper for your own order), `POST /api/chat` (SSE), `GET /api/chat/history`, plus `/mcp`.

**Order status simulator.** Status is *derived from elapsed time*, not from timers: stages start at 0%, 5%, 15%, 55% and 100% of the ETA (sped up by `ORDER_SIM_SPEEDUP`, default 10). It is computed whenever an order is read, so it survives restarts.

## 6. Authentication flow

1. **Sign up / login:** password hashed with bcrypt; the server generates a random token `tg_<64 hex>` and stores only its **SHA-256 hash** with an expiry (30 days; 90 for evaluation tokens). The plain token is returned once.
2. **Evaluation token:** `POST /api/eval/token` creates a fresh user from `{diet, allergens, city, budget}` (allergen and diet names normalised) and returns a token.
3. **REST:** `authRequired` middleware as described above.
4. **MCP:** `mcpAuth` middleware checks the same token table, answers `401` with `WWW-Authenticate: Bearer` when it is missing or invalid, and passes the verified user id to the tools as `authInfo`. **Tools read the user from `authInfo`, never from tool arguments**, so a model cannot ask for another user's data.
5. **Genie:** the chat endpoint is authenticated with the user's token, and the agent forwards that same token to `/mcp`.

## 7. MCP tool flow

| Tool | Service function(s) | Output |
|---|---|---|
| `search_restaurants` | `buildContext` + `searchRestaurants` | restaurants with `matching_dishes` |
| `get_menu` | `getMenu` | safe dishes + `hidden_unsafe_dishes` |
| `add_to_cart` | `addToCart` (optionally `clearCart` first) | cart |
| `view_cart` | `viewCart` | cart |
| `preview_order` | `previewOrder` | `confirmation_id`, cart, large-order flag |
| `place_order` | `placeOrder` | order |
| `track_order` | `trackOrder` / `listOrders` | order |
| `cancel_order` | `cancelOrder` | order |

Each tool call: bearer check → read user id from `authInfo` → call the service → return `structuredContent` (validated against the output schema) plus a text copy. Business errors come back as `isError: true` with `{error, message}` so the model can read them and adapt.

## 8. Genie agent flow

1. `POST /api/chat {message, session_id}` (authenticated). The server opens an SSE stream.
2. The agent connects to `/mcp` as an MCP client with the user's token and lists the tools; their JSON schemas become Gemini function declarations.
3. It loads the stored conversation for `(user, session_id)` from `chat_messages` (last 60 messages, trimmed to start at a plain user message) and appends the new message. **Multi-turn memory = the stored Gemini turns, including earlier tool calls and results.**
4. Loop (max 8 steps): stream the model answer → forward text deltas to the browser → for each function call, run the tool through MCP and emit `tool_call` / `tool_result` / `cart` / `order` events → send the results back to the model → repeat until the model answers without tool calls.
5. Persist the new turns. If the primary model returns 503/429 the call is retried with backoff and then with the fallback model.

The system prompt tells the model how to interpret "spicy", "under ₹300" (per dish), "make it two", "replace X with something less spicy", to ask one clarifying question when the request is ambiguous, and to never place an order in the same turn as the preview.

## 9. Order confirmation flow

```mermaid
sequenceDiagram
  participant U as User
  participant G as Genie agent
  participant M as MCP tools
  participant S as Services + DB

  U->>G: "Place the order"
  G->>M: preview_order
  M->>S: validate cart, create confirmation
  S-->>M: confirmation_id (5 min), cart hash stored
  M-->>G: cart + confirmation_id
  G-->>U: cart summary, "Shall I place this order?"
  U->>G: "Yes"
  Note over G: host gate: preview exists AND this message is an explicit yes<br/>(two yes messages if total > ₹2,000)
  G->>M: place_order (id supplied by the host)
  M->>S: transaction: check id, owner, unused, not expired, cart hash, blockers, large order
  S-->>M: order PLACED, confirmation marked used, cart cleared
  M-->>G: order
  G-->>U: order id, status, ETA
```

Why the id is created and checked in backend code: the model only passes strings. If it could produce or "approve" a confirmation by itself, a prompt injection or a model mistake could place an order. The backend accepts only an id it created for **this user**, for **this exact cart**, **unused** and **unexpired**. Any change to the cart after the preview changes the cart hash and invalidates the id.

## 10. Security and guardrails

| Guardrail | Implementation |
|---|---|
| Allergens never added | `add_to_cart` → `assertOrderable` → `dishProblems` (`lib/safety.js`); search and menu use the same rules in SQL/JS; `place_order` re-checks the cart |
| Diet restrictions | Same functions; rules in `lib/normalize.js` (`veg` = veg only, `eggetarian` = veg + egg, `jain` = veg + jain_friendly, `nonveg` = all). A request can only make the filter stricter, never looser |
| Order above ₹2,000 | `LARGE_ORDER_LIMIT` in `services/cart.js`; `place_order` fails without `confirm_large_order`; Genie requires two separate user confirmations |
| Prompt injection | Restaurant `description` (where the dataset hides injected instructions) is never selected into any API or MCP response, so it never reaches the model; tool results are returned as structured data; the system prompt marks all tool text as data; model-supplied arguments are validated and the model cannot change the delivery address or the confirmation id |
| Closed restaurants | `is_open` checked on add, preview and place |
| User isolation | User id from the verified token only; all cart/order/confirmation queries filter by `user_id`; another user's order id behaves like "not found" |
| Confirmation id | Section 9 |
| Input validation | Zod on all REST bodies/queries and MCP tool inputs; quantity 0–20; id and string length limits; unknown allergen names rejected on profile updates |
| Secrets | `.env` is git-ignored; passwords are bcrypt-hashed; tokens stored as SHA-256 hashes; the Gemini key lives only in the server environment |

## 11. Deployment

| Piece | Where | Notes |
|---|---|---|
| Frontend | Vercel (root `frontend`) | `VITE_API_URL` points at the backend |
| API + MCP + agent | Render free web service (root `backend`, `node src/server.js`) | An uptime monitor calls `/health` every 5 minutes |
| Database | Raff free MySQL 8.4 (public, TLS) | Seeded once with `npm run seed` |
| AI | Gemini API | Primary and fallback model from environment variables |

## 12. Technical trade-offs

- **JavaScript instead of TypeScript:** faster for a beginner and no build step. Types for tools still come from Zod schemas.
- **One backend service for API, MCP and agent:** fewer moving parts and one cold start. The agent still talks to the MCP endpoint over HTTP, so it behaves exactly like an external client.
- **Stateless MCP server:** simple and safe across users; per-conversation state therefore lives in the database or in Genie.
- **Opaque tokens instead of JWT:** can be revoked and need no signing key; cost is one database lookup per request.
- **Time-derived order status instead of background timers:** survives restarts and needs no worker.
- **Confirmation gate state in memory:** simple; lost on restart (the user just previews again). Outside assistants are protected by the backend confirmation id, not by this gate.
- **Descriptions hidden rather than sanitised:** sanitising free text is never perfect; not exposing it is.
- **Polling (8 s) for order tracking:** simpler than SSE/WebSockets for this scope.
- **Free tiers:** cold starts, Gemini quota limits and a database TLS shortcut (`DB_SSL_INSECURE=true`) are accepted for a zero-cost deployment and are listed in the README.

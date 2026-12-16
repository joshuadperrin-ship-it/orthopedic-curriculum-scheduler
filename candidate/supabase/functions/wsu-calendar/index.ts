import { calendar } from "./handler.js";
Deno.serve((request: Request) =>
  calendar(
    request,
    Deno.env.get("SUPABASE_URL"),
    Deno.env.get("SUPABASE_ANON_KEY"),
  ),
);
